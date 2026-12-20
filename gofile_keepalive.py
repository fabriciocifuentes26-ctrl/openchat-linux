#!/usr/bin/env python3
"""OpenChat Gofile keep-alive worker (lightweight, standard library only).

Gofile deletes guest uploads after 10 days without a completed download.
This script asks the OpenChat server for links that have not been pinged for
5 days, resolves each direct download URL through Gofile's guest API, streams
the whole file to /dev/null (zero disk writes, 64 KB chunks), waits 60 seconds
between downloads, and then marks the link as pinged.

Environment / options:
  ADMIN_SECRET              shared secret for GET /api/gofile/due and
                            POST /api/gofile/pinged/:id (or --secret)
  OPENCHAT_BASE_URL         default https://openchat-pjym.onrender.com
  GOFILE_KEEPALIVE_DELAY    seconds between downloads (default 60)

Crontab entry (run once per day at 03:30):
  30 3 * * * ADMIN_SECRET=your-secret /usr/bin/python3 /home/mrpower/Documents/openchat-v2-main/openchat-v2-main/gofile_keepalive.py >> /home/mrpower/gofile_keepalive.log 2>&1
"""

import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone

DEFAULT_BASE_URL = "https://openchat-pjym.onrender.com"
GOFILE_CONTENTS_URL = "https://api.gofile.io/contents/{file_id}?wt=4fd6sg89d7s6"
CHUNK_SIZE = 64 * 1024  # 64 KB per read: low RAM, no buffering of whole files
REQUEST_TIMEOUT = 60
USER_AGENT = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0 Safari/537.36"
)


def log(message):
    stamp = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")
    print(f"[{stamp}] {message}", flush=True)


def http_json(method, url, secret=None, timeout=REQUEST_TIMEOUT):
    headers = {"Accept": "application/json", "User-Agent": "OpenChat-KeepAlive/1.0"}
    if secret:
        headers["ADMIN_SECRET"] = secret
    data = b"" if method == "POST" else None
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read()
        return resp.status, json.loads(raw.decode("utf-8", "replace") or "{}")


def fetch_due_links(base_url, secret, timeout):
    url = base_url.rstrip("/") + "/api/gofile/due"
    status, payload = http_json("GET", url, secret=secret, timeout=timeout)
    if status < 200 or status >= 300 or not payload.get("success"):
        raise RuntimeError(f"due endpoint returned HTTP {status}: {payload.get('message', 'error')}")
    links = payload.get("due")
    if links is None:
        links = payload.get("links")
    return links if isinstance(links, list) else []


def mark_pinged(base_url, secret, link_id, timeout):
    url = base_url.rstrip("/") + "/api/gofile/pinged/" + urllib.parse.quote(str(link_id), safe="")
    status, payload = http_json("POST", url, secret=secret, timeout=timeout)
    if status < 200 or status >= 300 or not payload.get("success"):
        raise RuntimeError(f"pinged endpoint returned HTTP {status}: {payload.get('message', 'error')}")


def find_direct_link(payload, file_id):
    data = payload.get("data") if isinstance(payload, dict) else None
    if not isinstance(data, dict):
        return ""
    if isinstance(data.get("link"), str) and data["link"].startswith("http"):
        return data["link"]
    children = data.get("children")
    if isinstance(children, dict):
        child = children.get(file_id)
        if isinstance(child, dict) and isinstance(child.get("link"), str) and child["link"].startswith("http"):
            return child["link"]
        for item in children.values():
            if isinstance(item, dict) and isinstance(item.get("link"), str) and item["link"].startswith("http"):
                return item["link"]
    return ""


def resolve_download_url(file_id, guest_token, timeout):
    """Ask Gofile's guest API for the direct download link of one file."""
    url = GOFILE_CONTENTS_URL.format(file_id=urllib.parse.quote(str(file_id), safe=""))
    headers = {
        "Accept": "application/json, text/plain, */*",
        "User-Agent": USER_AGENT,
        "Origin": "https://gofile.io",
        "Referer": "https://gofile.io/",
    }
    if guest_token:
        headers["Authorization"] = "Bearer " + guest_token
        headers["Cookie"] = "accountToken=" + guest_token
    req = urllib.request.Request(url, headers=headers, method="GET")
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        payload = json.loads(resp.read().decode("utf-8", "replace") or "{}")
    status = str(payload.get("status", "")).lower()
    if status and status != "ok":
        raise RuntimeError(f"Gofile contents API error: {payload.get('status')}")
    link = find_direct_link(payload, file_id)
    if not link:
        raise RuntimeError("Gofile contents API did not return a download link.")
    return link


def stream_to_devnull(download_url, guest_token, timeout):
    """Download the complete file and discard the bytes (zero disk writes)."""
    headers = {
        "Accept": "*/*",
        "User-Agent": USER_AGENT,
        "Origin": "https://gofile.io",
        "Referer": "https://gofile.io/",
        "Accept-Encoding": "identity",
    }
    if guest_token:
        headers["Authorization"] = "Bearer " + guest_token
        headers["Cookie"] = "accountToken=" + guest_token
    req = urllib.request.Request(download_url, headers=headers, method="GET")
    total = 0
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        status = getattr(resp, "status", 200)
        if status < 200 or status >= 300:
            raise RuntimeError(f"Gofile download returned HTTP {status}")
        content_type = (resp.headers.get("Content-Type") or "").lower()
        if content_type.startswith("text/html"):
            raise RuntimeError("Gofile download returned an HTML page instead of the file.")
        declared = resp.headers.get("Content-Length")
        with open(os.devnull, "wb") as sink:
            while True:
                chunk = resp.read(CHUNK_SIZE)
                if not chunk:
                    break
                sink.write(chunk)
                total += len(chunk)
    if total <= 0:
        raise RuntimeError("Gofile download was empty.")
    if declared and declared.isdigit() and int(declared) > 0 and total < int(declared):
        raise RuntimeError(f"Gofile download ended early ({total} of {declared} bytes).")
    return total


def process_link(base_url, secret, link, timeout):
    link_id = str(link.get("id") or link.get("_id") or "").strip()
    file_id = str(link.get("fileId") or "").strip()
    guest_token = str(link.get("guestToken") or "").strip()
    name = str(link.get("name") or "file")
    if not link_id or not file_id:
        log(f"SKIP {name}: missing id or fileId")
        return False
    if not guest_token:
        log(f"SKIP {name}: missing guestToken")
        return False
    try:
        direct_url = resolve_download_url(file_id, guest_token, timeout)
        got = stream_to_devnull(direct_url, guest_token, timeout)
        mark_pinged(base_url, secret, link_id, timeout)
        log(f"OK {name} ({link_id}): streamed {got} bytes to /dev/null and marked pinged")
        return True
    except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError, OSError, ValueError, RuntimeError) as err:
        log(f"FAIL {name} ({link_id}): {err}")
        return False


def main():
    parser = argparse.ArgumentParser(description="Keep OpenChat Gofile uploads alive by streaming them to /dev/null.")
    parser.add_argument("--base-url", default=os.environ.get("OPENCHAT_BASE_URL", DEFAULT_BASE_URL))
    parser.add_argument("--secret", default=os.environ.get("ADMIN_SECRET", ""))
    parser.add_argument("--delay", type=int, default=int(os.environ.get("GOFILE_KEEPALIVE_DELAY", "60")))
    parser.add_argument("--timeout", type=int, default=REQUEST_TIMEOUT)
    args = parser.parse_args()

    secret = (args.secret or "").strip()
    if not secret:
        log("ERROR: ADMIN_SECRET is missing. Set the ADMIN_SECRET environment variable or pass --secret.")
        return 2
    delay = max(0, args.delay)

    try:
        links = fetch_due_links(args.base_url, secret, args.timeout)
    except Exception as err:  # network or auth error: report and stop this run
        log(f"ERROR: could not fetch due Gofile links: {err}")
        return 1

    log(f"Found {len(links)} due Gofile link(s).")
    if not links:
        return 0

    ok = 0
    for index, link in enumerate(links):
        if not isinstance(link, dict):
            continue
        if process_link(args.base_url, secret, link, args.timeout):
            ok += 1
        if index < len(links) - 1 and delay:
            log(f"Waiting {delay} seconds before the next Gofile download...")
            time.sleep(delay)

    log(f"Done: {ok} of {len(links)} link(s) pinged.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
