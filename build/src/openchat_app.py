# OpenChat native Linux desktop client (GTK3).
# No browser, no webview, no embedded webpage: talks to the OpenChat HTTP API only.
import base64
import json
import os
import socket
import subprocess
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import cairo
import gi
gi.require_version("Gtk", "3.0")
gi.require_version("Gdk", "3.0")
gi.require_version("GdkPixbuf", "2.0")
from gi.repository import Gdk, GdkPixbuf, GLib, Gtk, Pango

API_BASE = "https://openchat-pjym.onrender.com"
CONFIG_DIR = Path(os.environ.get("XDG_CONFIG_HOME", Path.home() / ".config")) / "openchat"
CONFIG_FILE = CONFIG_DIR / "desktop.json"

CSS = b"""
* { font-family: "Inter", "Segoe UI", "Cantarell", "Noto Sans", sans-serif; }
window { background-color: #0b0d12; color: #e9ebf2; }
.brand { background-image: linear-gradient(135deg, #7c5cff 0%, #6a5cff 45%, #4f8cff 100%); }
.brand-title { color: #ffffff; font-size: 34px; font-weight: 800; }
.brand-sub { color: rgba(255,255,255,0.86); font-size: 14px; }
.brand-feature { color: rgba(255,255,255,0.94); font-size: 13px; }
.brand-foot { color: rgba(255,255,255,0.72); font-size: 11px; }
.panel { background-color: #0b0d12; }
.title { font-size: 26px; font-weight: 800; color: #e9ebf2; }
.subtitle { font-size: 13px; color: #8d95a9; }
.field-label { font-size: 11px; font-weight: 700; color: #8d95a9; }
entry { background-color: #151923; border: 1px solid #262c3b; border-radius: 11px; padding: 10px 12px; color: #e9ebf2; caret-color: #7c5cff; }
entry:focus { border-color: #7c5cff; outline: none; box-shadow: none; }
entry:disabled { color: #6f7891; }
button { background-image: none; box-shadow: none; text-shadow: none; }
button.primary { background-color: #7c5cff; color: #ffffff; border: none; border-radius: 11px; padding: 11px 18px; font-weight: 700; font-size: 13px; }
button.primary:hover { background-color: #8b70ff; }
button.primary:active { background-color: #6c4bf0; }
button.ghost { background-color: #161a24; color: #c8cde0; border: 1px solid #262c3b; border-radius: 11px; padding: 10px 16px; font-size: 12px; font-weight: 600; }
button.ghost:hover { background-color: #1c2130; border-color: #333b52; }
.link { color: #a99bff; font-size: 12px; font-weight: 700; }
.dim { color: #8d95a9; font-size: 12px; }
.tiny { color: #6f7891; font-size: 11px; }
.error { color: #ff5d73; font-size: 12px; }
.ok { color: #3ddc97; font-size: 12px; }
.chip { background-color: #0f131b; border: 1px solid #232838; border-radius: 12px; padding: 8px 12px; }
.sidebar { background-color: #13161d; border-right: 1px solid #232838; }
.sidebar-title { color: #8d95a9; font-size: 10px; font-weight: 800; }
.user-name { font-size: 14px; font-weight: 800; color: #e9ebf2; }
.user-tag { font-size: 11px; color: #8d95a9; }
.avatar { border-radius: 999px; background-color: #7c5cff; color: #ffffff; font-weight: 800; font-size: 14px; }
.brand-logo { border-radius: 999px; background-color: #ffffff; color: #5b3dff; font-weight: 900; font-size: 19px; }
headerbar.titlebar { background-color: #0f131b; background-image: none; border-bottom: 1px solid #232838; box-shadow: none; min-height: 36px; }
headerbar.titlebar button { color: #c8cde0; background-image: none; box-shadow: none; }
.tb-title { color: #e9ebf2; font-weight: 800; font-size: 13px; }
.avatar-sm { border-radius: 999px; background-color: #4f8cff; color: #ffffff; font-weight: 800; font-size: 11px; }
.dot-green { border-radius: 999px; background-color: #3ddc97; }
list { background-color: transparent; }
list row { background-color: transparent; border-radius: 9px; padding: 3px 6px; }
list row:hover { background-color: #1a1f2c; }
list row:selected { background-color: #1f2434; }
.channel-label { font-size: 13px; color: #c8cde0; }
.header { background-color: #0f131b; border-bottom: 1px solid #232838; padding: 12px 18px; }
.header-title { font-size: 17px; font-weight: 800; color: #e9ebf2; }
.header-sub { font-size: 11px; color: #6f7891; }
.chat-area { background-color: #0b0d12; }
.message-row { padding: 7px 12px; border-radius: 12px; }
.message-row:hover { background-color: #10131b; }
.author { color: #a99bff; font-size: 13px; font-weight: 800; }
.msg-time { color: #6f7891; font-size: 10px; }
.msg-body { color: #dfe3ee; font-size: 13px; }
.composer { background-color: #0f131b; border-top: 1px solid #232838; padding: 12px 16px; }
.composer entry { background-color: #161b26; border: 1px solid #2a3143; border-radius: 14px; padding: 12px 14px; font-size: 13px; }
window.dialog, dialog.background, dialog, .dialog { background-color: #13161d; color: #e9ebf2; }
dialog .dialog-vbox { background-color: #13161d; }
dialog label { color: #e9ebf2; }
dialog .dim { color: #8d95a9; }
dialog button { background-image: none; box-shadow: none; text-shadow: none; background-color: #161a24; color: #c8cde0; border: 1px solid #262c3b; border-radius: 10px; padding: 8px 14px; font-size: 12px; font-weight: 600; }
dialog button:hover { background-color: #1c2130; border-color: #333b52; }
dialog button.primary { background-color: #7c5cff; color: #ffffff; border: none; }
dialog button.primary:hover { background-color: #8b70ff; }
.dialog-title { font-size: 19px; font-weight: 800; color: #e9ebf2; }
.code-entry { font-size: 26px; font-weight: 800; letter-spacing: 8px; }
"""


EXTRA_CSS = b"""
.panel-card { background-color: #10131b; border: 1px solid #20263a; border-radius: 18px; }
.rail { background-color: #10131b; border: 1px solid #20263a; border-radius: 22px; padding: 8px; }
.rbtn { min-width: 46px; min-height: 46px; border-radius: 15px; background-color: #1a1f2c; color: #c8cde0; font-weight: 800; font-size: 16px; border: none; padding: 0; box-shadow: none; background-image: none; }
.rbtn:hover { background-color: #242b3d; }
.rbtn.active { background-color: #7c5cff; color: #ffffff; }
.sidebar { background-color: #10131b; border: 1px solid #20263a; border-radius: 18px; }
.side-head { padding: 14px; border-bottom: 1px solid #20263a; }
.side-title { font-size: 15px; font-weight: 800; color: #ffffff; }
.side-sub { font-size: 11px; color: #6f7891; }
.channel-btn { background-color: transparent; background-image: none; border: none; box-shadow: none; padding: 7px 10px; border-radius: 10px; color: #c8cde0; font-size: 13px; text-align: left; }
.channel-btn:hover { background-color: #1a1f2c; }
.channel-btn.active { background-color: #242b3d; color: #ffffff; }
.chat-header { background-color: #0f131b; border-bottom: 1px solid #20263a; padding: 12px 16px; }
.chat-title { font-size: 16px; font-weight: 800; color: #ffffff; }
.chat-sub { font-size: 11px; color: #6f7891; }
.message-row { padding: 8px 10px; border-radius: 10px; }
.message-row:hover { background-color: #0f131b; }
.author { font-size: 13px; font-weight: 800; }
.msg-time { font-size: 10px; color: #6f7891; }
.msg-body { font-size: 13px; color: #dfe3ee; }
.reply-preview { font-size: 11px; color: #8d95a9; border-left: 2px solid #7c5cff; padding-left: 8px; }
.chip-btn { background-color: #161a24; background-image: none; border: 1px solid #262c3b; border-radius: 9px; padding: 8px 12px; color: #c8cde0; font-size: 12px; font-weight: 600; box-shadow: none; }
.chip-btn:hover { background-color: #1c2130; }
.msg-action { background-color: transparent; background-image: none; border: none; box-shadow: none; color: #6f7891; padding: 2px 5px; font-size: 13px; min-height: 20px; }
.profile-name { font-size: 20px; font-weight: 800; color: #ffffff; }
.profile-handle { font-size: 12px; color: #8d95a9; }
.profile-bio { font-size: 13px; color: #dfe3ee; }
.section-label { font-size: 10px; font-weight: 800; color: #8d95a9; }
.badge { border-radius: 5px; padding: 1px 6px; font-size: 9px; font-weight: 800; }
.badge-owner { background-color: #1685e8; color: #ffffff; }
.badge-admin { background-color: #7c5cff; color: #ffffff; }
.badge-bh { background-color: #3ddc97; color: #05261a; }
.badge-bot { background-color: #5865f2; color: #ffffff; }
.badge-brand { background-color: #eb459e; color: #ffffff; }
.badge-local { background-color: #2b3245; color: #c8cde0; }
.settings-side { background-color: #0f131b; border-right: 1px solid #20263a; }
.settings-nav { background-color: transparent; background-image: none; border: none; box-shadow: none; padding: 9px 14px; border-radius: 10px; color: #c8cde0; font-size: 13px; text-align: left; }
.settings-nav:hover { background-color: #1a1f2c; }
.settings-nav.active { background-color: #242b3d; color: #ffffff; }
.list-row { padding: 8px 10px; border-radius: 10px; }
.list-row:hover { background-color: #1a1f2c; }
.crop-frame { background-color: #0b0d12; border: 2px solid #7c5cff; border-radius: 14px; }
.toast-box { background-color: #1c2130; border: 1px solid #333b52; border-radius: 12px; padding: 10px 14px; color: #ffffff; font-size: 12px; font-weight: 600; }
.transparent { background-color: transparent; }
.h3 { font-size: 15px; font-weight: 800; color: #ffffff; }
.win { background-color: #13161d; }
"""


def apply_css():
    screen = Gdk.Screen.get_default()
    if screen is None:
        return
    provider = Gtk.CssProvider()
    provider.load_from_data(CSS + EXTRA_CSS)
    Gtk.StyleContext.add_provider_for_screen(
        screen, provider, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION
    )
    try:
        apply_accent_css((load_config().get("prefs") or {}).get("accentHex") or "#7c5cff")
    except Exception:
        pass


def apply_accent_css(hex_color):
    if not isinstance(hex_color, str) or len(hex_color) != 7 or not hex_color.startswith("#"):
        hex_color = "#7c5cff"
    css = (
        "button.primary, .rbtn.active { background-color: %s; }\n"
        ".reply-preview { border-left-color: %s; }\n"
        ".crop-frame { border-color: %s; }\n"
        ".channel-btn.active { color: %s; }\n" % ((hex_color,) * 4)
    ).encode("utf-8")
    screen = Gdk.Screen.get_default()
    if screen is None:
        return
    provider = Gtk.CssProvider()
    provider.load_from_data(css)
    Gtk.StyleContext.add_provider_for_screen(
        screen, provider, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION + 1
    )


def load_config():
    try:
        return json.loads(CONFIG_FILE.read_text())
    except Exception:
        return {}


def save_config(data):
    try:
        CONFIG_DIR.mkdir(parents=True, exist_ok=True)
        try:
            os.chmod(CONFIG_DIR, 0o700)
        except Exception:
            pass
        CONFIG_FILE.write_text(json.dumps(data, indent=2))
        try:
            os.chmod(CONFIG_FILE, 0o600)
        except Exception:
            pass
    except Exception:
        pass


class Api:
    """Small JSON client for the public OpenChat tunnel.

    The public tunnel can stall for a few seconds while it reconnects, so
    idempotent calls are retried and every call uses a generous timeout.
    Requests that could create duplicate side effects (login/register/send)
    are not retried automatically.
    """

    RETRY_STATUS = (408, 502, 503, 504)

    def __init__(self, token=""):
        self.base = API_BASE.rstrip("/")
        self.token = token or ""

    @staticmethod
    def _network_message(exc):
        text = str(exc) or exc.__class__.__name__
        low = text.lower()
        if isinstance(exc, (socket.timeout, TimeoutError)) or "timed out" in low or "timeout" in low:
            return ("The OpenChat server did not answer in time. The public tunnel may be "
                    "reconnecting. Please wait a moment and try again.")
        if "connection refused" in low or "connection reset" in low or "broken pipe" in low:
            return ("The connection to the OpenChat tunnel was interrupted. "
                    "Please try again in a moment.")
        return "Could not reach the OpenChat server: " + text

    def _request(self, method, path, body=None, auth=True, timeout=30, attempts=1):
        url = self.base + (path if path.startswith("/") else "/" + path)
        headers = {
            "Accept": "application/json",
            "Connection": "close",
            "User-Agent": "OpenChatDesktop/2.0 (Linux; native)",
            "X-OpenChat-Desktop": "1",
            "bypass-tunnel-reminder": "1",
        }
        if auth and self.token:
            headers["Authorization"] = "Bearer " + self.token
        data = None
        if body is not None:
            data = json.dumps(body).encode("utf-8")
            headers["Content-Type"] = "application/json; charset=utf-8"

        attempts = max(1, int(attempts))
        last_error = None
        for attempt in range(attempts):
            req = urllib.request.Request(url, data=data, headers=headers, method=method)
            try:
                with urllib.request.urlopen(req, timeout=timeout) as resp:
                    raw = resp.read().decode("utf-8", "replace")
                try:
                    return json.loads(raw)
                except Exception:
                    raise RuntimeError("The server returned an invalid response.")
            except urllib.error.HTTPError as exc:
                try:
                    raw = exc.read().decode("utf-8", "replace")
                except Exception:
                    raw = ""
                if exc.code in self.RETRY_STATUS and attempt + 1 < attempts:
                    # Short delays: a 502 usually means this request landed on a
                    # stale tunnel edge, so retry quickly to reach another one.
                    time.sleep(0.8 * (attempt + 1))
                    continue
                if exc.code in (502, 503, 504):
                    raise RuntimeError(
                        "The OpenChat tunnel is reconnecting (HTTP %d). "
                        "Please try again in a moment." % exc.code)
                try:
                    parsed = json.loads(raw)
                    message = parsed.get("message") or f"Request failed ({exc.code})"
                except Exception:
                    message = f"Request failed ({exc.code})"
                raise RuntimeError(message)
            except Exception as exc:
                last_error = exc
                if attempt + 1 < attempts:
                    time.sleep(1.5 * (attempt + 1))
                    continue
                raise RuntimeError(self._network_message(exc))
        raise RuntimeError(self._network_message(last_error or Exception("request failed")))

    def health(self):
        return self._request("GET", "/api/health", None, False, timeout=15, attempts=3)

    def login(self, username, email, password):
        return self._request("POST", "/api/auth/login", {"username": username, "email": email, "password": password}, False, timeout=90)

    def register(self, username, email, password):
        return self._request("POST", "/api/auth/register", {"username": username, "email": email, "password": password}, False, timeout=90)

    def verify_code(self, challenge_id, code):
        # Retry on a stalled tunnel. A lost reply after a successful check is
        # handled in the dialog by asking the user to sign in again.
        return self._request("POST", "/api/auth/verify-code", {"challengeId": challenge_id, "code": code}, False, timeout=30, attempts=3)

    def resend_code(self, challenge_id):
        return self._request("POST", "/api/auth/resend-code", {"challengeId": challenge_id}, False, timeout=90)

    def me(self):
        return self._request("GET", "/api/auth/me", timeout=25, attempts=2)

    def session(self):
        # Quick probe used while restoring a saved login.
        return self._request("GET", "/api/auth/me", timeout=15, attempts=1)

    def channels(self):
        return self._request("GET", "/api/chat/channels", timeout=25, attempts=5)

    def messages(self, channel):
        return self._request("GET", "/api/chat/messages?" + urllib.parse.urlencode({"channel": channel}), timeout=25, attempts=5)

    def send_message(self, channel, content):
        return self._request("POST", "/api/chat/messages", {"channel": channel, "content": content}, timeout=30)

    def friends(self):
        return self._request("GET", "/api/friends", timeout=25, attempts=5)

    def dm_messages(self, user_id):
        return self._request("GET", "/api/dm/messages?" + urllib.parse.urlencode({"with": user_id}), timeout=25, attempts=5)

    def send_dm(self, user_id, content):
        return self._request("POST", "/api/dm/messages", {"to": user_id, "content": content}, timeout=30)

    # ---------- full client API (same endpoints as the web UI) ----------
    def get(self, path, timeout=25, attempts=3, auth=True):
        return self._request("GET", path, None, auth, timeout=timeout, attempts=attempts)

    def post(self, path, body=None, timeout=30, attempts=1):
        return self._request("POST", path, body if body is not None else {}, True, timeout=timeout, attempts=attempts)

    def patch(self, path, body=None, timeout=30):
        return self._request("PATCH", path, body if body is not None else {}, True, timeout=timeout, attempts=1)

    def delete(self, path, timeout=30):
        return self._request("DELETE", path, None, True, timeout=timeout, attempts=1)

    def server_config(self):
        return self.get("/api/server/config")

    def update_server_config(self, body):
        return self.patch("/api/server/config", body)

    def servers(self):
        return self.get("/api/servers")

    def members(self, server_id=None):
        path = "/api/chat/members" + (("?server=" + urllib.parse.quote(server_id)) if server_id else "")
        return self.get(path)

    def notifications(self):
        return self.get("/api/notifications")

    def mark_notification(self, nid, body):
        return self.patch("/api/notifications/" + urllib.parse.quote(nid), body)

    def read_all_notifications(self):
        return self.post("/api/notifications/read-all")

    def delete_notification(self, nid):
        return self.delete("/api/notifications/" + urllib.parse.quote(nid))

    def clear_notifications(self):
        return self.delete("/api/notifications")

    def create_server(self, name, description=""):
        return self.post("/api/servers", {"name": name, "description": description})

    def update_server(self, sid, body):
        return self.patch("/api/servers/" + urllib.parse.quote(sid), body)

    def delete_server(self, sid):
        return self.delete("/api/servers/" + urllib.parse.quote(sid))

    def join_server(self, sid):
        return self.post("/api/servers/" + urllib.parse.quote(sid) + "/join")

    def leave_server(self, sid):
        return self.post("/api/servers/" + urllib.parse.quote(sid) + "/leave")

    def create_invite(self, sid):
        return self.post("/api/servers/" + urllib.parse.quote(sid) + "/invites")

    def lookup_invite(self, code):
        return self.get("/api/invites/" + urllib.parse.quote(code))

    def join_invite(self, code):
        return self.post("/api/invites/" + urllib.parse.quote(code) + "/join")

    def update_profile(self, body):
        return self.patch("/api/account/profile", body)

    def upload_avatar(self, data_url):
        return self.post("/api/account/avatar", {"data": data_url}, timeout=60)

    def upload_banner(self, data_url):
        return self.post("/api/account/banner", {"data": data_url}, timeout=60)

    def create_channel(self, name, cat="Text Channels"):
        return self.post("/api/chat/channels", {"name": name, "cat": cat})

    def update_channel(self, cid, body):
        return self.patch("/api/chat/channels/" + urllib.parse.quote(cid), body)

    def delete_channel(self, cid):
        return self.delete("/api/chat/channels/" + urllib.parse.quote(cid))

    def patch_message(self, mid, channel, body):
        return self.patch("/api/chat/messages/" + urllib.parse.quote(mid) + "?channel=" + urllib.parse.quote(channel), body)

    def delete_message(self, mid, channel):
        return self.delete("/api/chat/messages/" + urllib.parse.quote(mid) + "?channel=" + urllib.parse.quote(channel))

    def patch_dm(self, mid, other, body):
        return self.patch("/api/dm/messages/" + urllib.parse.quote(mid) + "?with=" + urllib.parse.quote(other), body)

    def delete_dm(self, mid, other):
        return self.delete("/api/dm/messages/" + urllib.parse.quote(mid) + "?with=" + urllib.parse.quote(other))

    def send_channel_with(self, channel, content, attachment=None, reply_to=None):
        body = {"channel": channel, "content": content or ""}
        if attachment:
            body["attachment"] = attachment
        if reply_to:
            body["replyToId"] = reply_to
        return self.post("/api/chat/messages", body)

    def send_dm_with(self, to, content, attachment=None, reply_to=None):
        body = {"to": to, "content": content or ""}
        if attachment:
            body["attachment"] = attachment
        if reply_to:
            body["replyToId"] = reply_to
        return self.post("/api/dm/messages", body)

    def add_friend(self, username):
        return self.post("/api/friends/request", {"username": username})

    def accept_friend(self, fid):
        return self.post("/api/friends/accept", {"id": fid})

    def remove_friend(self, fid):
        return self.delete("/api/friends/" + urllib.parse.quote(fid))

    def dm_requests(self):
        return self.get("/api/dm/requests")

    def accept_dm_request(self, fid):
        return self.post("/api/dm/requests/accept", {"fromId": fid})

    def decline_dm_request(self, fid):
        return self.post("/api/dm/requests/decline", {"fromId": fid})

    def bots(self):
        return self.get("/api/account/bots")

    def create_bot(self, tag, name, is_bot=True):
        return self.post("/api/account/bots", {"tag": tag, "name": name, "isBot": bool(is_bot)})

    def patch_bot(self, bid, body):
        return self.patch("/api/account/bots/" + urllib.parse.quote(bid), body)

    def bot_token(self, bid):
        return self.post("/api/account/bots/" + urllib.parse.quote(bid) + "/token")

    def bot_avatar(self, bid, data_url):
        return self.post("/api/account/bots/" + urllib.parse.quote(bid) + "/avatar", {"data": data_url}, timeout=60)

    def delete_bot(self, bid):
        return self.delete("/api/account/bots/" + urllib.parse.quote(bid))

    def bot_signin(self, bid):
        return self.post("/api/account/bots/" + urllib.parse.quote(bid) + "/signin")

    def discover(self):
        return self.get("/api/discover")

    def giphy_premade(self):
        return self.get("/api/giphy/premade")

    def giphy_search(self, q, offset=0):
        return self.get("/api/giphy/search?" + urllib.parse.urlencode({"q": q, "offset": offset}))

    def giphy_send(self, gid):
        return self.post("/api/giphy/send", {"id": gid}, timeout=60)

    def save_message(self, scope, message_id, channel=None, with_id=None):
        body = {"scope": scope, "messageId": message_id}
        if channel:
            body["channel"] = channel
        if with_id:
            body["with"] = with_id
        return self.post("/api/messages/saved", body)

    def report_message(self, scope, message_id, channel=None, with_id=None, reason="Other"):
        body = {"scope": scope, "messageId": message_id, "reason": reason}
        if channel:
            body["channel"] = channel
        if with_id:
            body["with"] = with_id
        return self.post("/api/messages/report", body)

    def upload_attachment(self, name, mime, data):
        url = self.base + "/api/attachments?" + urllib.parse.urlencode({"name": name})
        headers = {
            "Accept": "application/json",
            "User-Agent": "OpenChatDesktop/2.0 (Linux; native)",
            "bypass-tunnel-reminder": "1",
            "Content-Type": mime or "application/octet-stream",
        }
        if self.token:
            headers["Authorization"] = "Bearer " + self.token
        req = urllib.request.Request(url, data=data, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=120) as resp:
                return json.loads(resp.read().decode("utf-8", "replace"))
        except urllib.error.HTTPError as exc:
            try:
                parsed = json.loads(exc.read().decode("utf-8", "replace"))
                raise RuntimeError(parsed.get("message") or "Upload failed (%d)" % exc.code)
            except RuntimeError:
                raise
            except Exception:
                raise RuntimeError("Upload failed (%d)" % exc.code)
        except Exception as exc:
            raise RuntimeError(self._network_message(exc))


def ui(callback, *args):
    GLib.idle_add(callback, *args)


def initial_of(name):
    name = (name or "?").strip()
    return name[:1].upper() if name else "?"


def short_time(ts):
    try:
        return time.strftime("%H:%M", time.localtime(float(ts) / 1000.0))
    except Exception:
        return ""


def add_titlebar(window, title="OpenChat"):
    header = Gtk.HeaderBar()
    header.set_show_close_button(True)
    header.get_style_context().add_class("titlebar")
    label = Gtk.Label(label=title)
    label.get_style_context().add_class("tb-title")
    header.set_custom_title(label)
    window.set_titlebar(header)


class VerifyDialog(Gtk.Dialog):
    """Modal verification-code popup. Shown for register and sign-in alike."""

    def __init__(self, parent, challenge_id, masked_email, on_success):
        super().__init__(title="Verify your email", transient_for=parent, flags=Gtk.DialogFlags.MODAL)
        header = Gtk.HeaderBar()
        header.set_show_close_button(True)
        header.get_style_context().add_class("titlebar")
        header_label = Gtk.Label(label="Verify your email")
        header_label.get_style_context().add_class("tb-title")
        header.set_custom_title(header_label)
        self.set_titlebar(header)
        self.set_default_size(440, 270)
        self.set_resizable(False)
        self.set_position(Gtk.WindowPosition.CENTER)
        self.get_style_context().add_class("dialog")
        self.challenge_id = challenge_id
        self.on_success = on_success
        self.api = Api()
        self._slow_source = None
        self._timed_out = False

        box = self.get_content_area()
        box.set_spacing(10)
        box.set_margin_top(22)
        box.set_margin_bottom(10)
        box.set_margin_start(24)
        box.set_margin_end(24)

        title = Gtk.Label(label="Enter verification code")
        title.set_xalign(0)
        title.get_style_context().add_class("dialog-title")
        box.pack_start(title, False, False, 0)

        info = Gtk.Label()
        info.set_xalign(0)
        info.set_line_wrap(True)
        info.set_markup("We sent a 6-digit code to <b>%s</b>. It expires in 10 minutes."
                        % GLib.markup_escape_text(masked_email or "your email"))
        info.get_style_context().add_class("dim")
        box.pack_start(info, False, False, 0)

        self.entry = Gtk.Entry()
        self.entry.set_max_length(6)
        self.entry.set_width_chars(10)
        self.entry.set_alignment(0.5)
        self.entry.set_input_purpose(Gtk.InputPurpose.DIGITS)
        self.entry.get_style_context().add_class("code-entry")
        self.entry.set_placeholder_text("000000")
        self.entry.connect("activate", lambda *_: self.do_verify())
        box.pack_start(self.entry, False, False, 6)

        self.status = Gtk.Label(label="")
        self.status.set_xalign(0)
        self.status.set_line_wrap(True)
        self.status.get_style_context().add_class("dim")
        box.pack_start(self.status, False, False, 0)

        self.add_button("Cancel", Gtk.ResponseType.CANCEL)
        self.resend_button = self.add_button("Resend code", 2)
        self.verify_button = self.add_button("Verify", Gtk.ResponseType.OK)
        self.verify_button.get_style_context().add_class("primary")
        self.set_default_response(Gtk.ResponseType.OK)
        self.connect("response", self.on_response)
        self.connect("destroy", self._on_destroy)
        self.show_all()
        self.entry.grab_focus()

    def set_status(self, message, error=False):
        self.status.set_markup(
            "<span foreground='%s'>%s</span>"
            % ("#ff5d73" if error else "#8d95a9", GLib.markup_escape_text(message))
        )

    def on_response(self, _dialog, response):
        if response == Gtk.ResponseType.OK:
            self.do_verify()
        elif response == 2:
            self.do_resend()
        else:
            self.destroy()

    def do_verify(self):
        code = self.entry.get_text().strip()
        if len(code) != 6 or not code.isdigit():
            self.set_status("Enter the 6-digit code from your email.", True)
            return
        self.verify_button.set_sensitive(False)
        self.set_status("Verifying...")
        self._slow_source = GLib.timeout_add(8000, self._slow_notice)

        def work():
            try:
                result = self.api.verify_code(self.challenge_id, code)
                ui(self.finish_success, result)
            except Exception as exc:
                ui(self.verify_failed, str(exc))

        threading.Thread(target=work, daemon=True).start()

    def _slow_notice(self):
        self._slow_source = None
        try:
            if self.get_visible() and not self.verify_button.get_sensitive():
                self.set_status("Still waiting for the server\u2026 the tunnel may be reconnecting.")
        except Exception:
            pass
        return False

    def _on_destroy(self, *_args):
        self._clear_slow_notice()

    def _clear_slow_notice(self):
        if self._slow_source is not None:
            try:
                GLib.source_remove(self._slow_source)
            except Exception:
                pass
            self._slow_source = None

    def finish_success(self, result):
        self._clear_slow_notice()
        token = result.get("token")
        user = result.get("user") or {}
        self.destroy()
        if token:
            self.on_success(token, user)
        else:
            self.on_success(None, None)

    def verify_failed(self, message):
        self._clear_slow_notice()
        self.verify_button.set_sensitive(True)
        low = (message or "").lower()
        if "did not answer in time" in low or "interrupted" in low or "timed out" in low:
            self._timed_out = True
            self.set_status(message + " Press Verify to try again.", True)
            return
        if self._timed_out and ("expired" in low or "invalid verification code" in low):
            self.set_status(
                "The code may have been accepted, but the reply was lost when the "
                "tunnel dropped. Close this window and sign in again.", True)
            return
        self.set_status(message, True)

    def do_resend(self):
        self.set_status("Sending a new code...")

        def work():
            try:
                self.api.resend_code(self.challenge_id)
                ui(self.set_status, "A new code was sent.")
            except Exception as exc:
                ui(self.set_status, str(exc), True)

        threading.Thread(target=work, daemon=True).start()


class LoginWindow(Gtk.Window):
    def __init__(self, app):
        super().__init__(title="OpenChat")
        self.app = app
        self.api = Api()
        self.challenge_id = None
        self.masked_email = ""
        self.signup = False
        self.set_default_size(980, 660)
        self.set_resizable(True)
        self.set_position(Gtk.WindowPosition.CENTER)
        add_titlebar(self, "OpenChat")
        self.connect("delete-event", self.on_user_close)

        outer = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=0)
        self.add(outer)

        brand = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=0)
        brand.set_size_request(380, -1)
        brand.get_style_context().add_class("brand")
        outer.pack_start(brand, False, False, 0)

        inner = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=0)
        inner.set_margin_top(48)
        inner.set_margin_bottom(40)
        inner.set_margin_start(40)
        inner.set_margin_end(36)
        brand.pack_start(inner, True, True, 0)

        logo = Gtk.Label(label="OC")
        logo.get_style_context().add_class("brand-logo")
        logo.set_size_request(56, 56)
        logo.set_halign(Gtk.Align.START)
        logo.set_valign(Gtk.Align.CENTER)
        inner.pack_start(logo, False, False, 0)

        title = Gtk.Label(label="OpenChat")
        title.set_xalign(0)
        title.get_style_context().add_class("brand-title")
        inner.pack_start(title, False, False, 12)

        sub = Gtk.Label(label="Friends, servers and messages \u2014 without a browser.")
        sub.set_xalign(0)
        sub.set_line_wrap(True)
        sub.set_max_width_chars(30)
        sub.get_style_context().add_class("brand-sub")
        inner.pack_start(sub, False, False, 0)

        spacer = Gtk.Box()
        spacer.set_size_request(-1, 34)
        inner.pack_start(spacer, False, False, 0)

        for icon, text in [
            ("\u25CF", "Direct messages"),
            ("\u25CF", "Servers and channels"),
            ("\u25CF", "Notifications and saved messages"),
            ("\u25CF", "Private, on-device settings"),
        ]:
            row = Gtk.Box(spacing=10)
            dot = Gtk.Label(label=icon)
            dot.get_style_context().add_class("brand-feature")
            row.pack_start(dot, False, False, 0)
            label = Gtk.Label(label=text)
            label.set_xalign(0)
            label.get_style_context().add_class("brand-feature")
            row.pack_start(label, False, False, 0)
            inner.pack_start(row, False, False, 4)

        fill = Gtk.Box()
        inner.pack_start(fill, True, True, 0)

        chip = Gtk.Box(spacing=8)
        chip.get_style_context().add_class("chip")
        dot = Gtk.Label()
        dot.get_style_context().add_class("dot-green")
        dot.set_size_request(8, 8)
        chip.pack_start(dot, False, False, 0)
        self.health_label = Gtk.Label(label="Checking API\u2026")
        self.health_label.get_style_context().add_class("brand-feature")
        chip.pack_start(self.health_label, False, False, 0)
        inner.pack_start(chip, False, False, 10)

        foot = Gtk.Label(label="Linux desktop \u00b7 OpenChat 2")
        foot.set_xalign(0)
        foot.get_style_context().add_class("brand-foot")
        inner.pack_start(foot, False, False, 0)

        right = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=0)
        right.get_style_context().add_class("panel")
        outer.pack_start(right, True, True, 0)

        self.form = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=8)
        self.form.set_margin_top(48)
        self.form.set_margin_bottom(32)
        self.form.set_margin_start(52)
        self.form.set_margin_end(52)
        right.pack_start(self.form, True, True, 0)

        self.form_title = Gtk.Label(label="Welcome back")
        self.form_title.set_xalign(0)
        self.form_title.get_style_context().add_class("title")
        self.form.pack_start(self.form_title, False, False, 0)

        self.form_sub = Gtk.Label(label="Sign in with your username, email and password.")
        self.form_sub.set_xalign(0)
        self.form_sub.set_line_wrap(True)
        self.form_sub.get_style_context().add_class("subtitle")
        self.form.pack_start(self.form_sub, False, False, 4)

        self.status = Gtk.Label(label="")
        self.status.set_xalign(0)
        self.status.set_line_wrap(True)
        self.status.get_style_context().add_class("dim")
        self.form.pack_start(self.status, False, False, 2)

        self.user_entry = self.field("USERNAME", "username")
        self.email_entry = self.field("EMAIL", "you@example.com")
        self.pass_entry = self.field("PASSWORD", "Your password", password=True)

        self.primary = Gtk.Button(label="Sign in")
        self.primary.get_style_context().add_class("primary")
        self.primary.connect("clicked", lambda *_: self.submit())
        self.form.pack_start(self.primary, False, False, 8)

        self.switch = Gtk.Button()
        self.switch.set_relief(Gtk.ReliefStyle.NONE)
        self.switch.get_style_context().add_class("link")
        self.switch.connect("clicked", lambda *_: self.toggle_mode())
        self.form.pack_start(self.switch, False, False, 4)

        if (load_config().get("token") or "").strip():
            saved = Gtk.Button(label="Continue saved session")
            saved.get_style_context().add_class("ghost")
            saved.connect("clicked", lambda *_: self.app.restore_saved())
            self.form.pack_start(saved, False, False, 2)

        server_row = Gtk.Box(spacing=8)
        server_row.get_style_context().add_class("chip")
        server_text = Gtk.Label(label="API SERVER  \u00b7  " + API_BASE)
        server_text.set_xalign(0)
        server_text.get_style_context().add_class("tiny")
        server_row.pack_start(server_text, True, True, 0)
        test = Gtk.Button(label="Test")
        test.get_style_context().add_class("ghost")
        test.connect("clicked", lambda *_: self.check_health())
        server_row.pack_start(test, False, False, 0)
        self.form.pack_start(server_row, False, False, 6)

        self.health_row = Gtk.Label(label="")
        self.health_row.set_xalign(0)
        self.health_row.get_style_context().add_class("tiny")
        self.form.pack_start(self.health_row, False, False, 0)

        self.update_mode_labels()
        self.show_all()
        self.check_health()
        self.pass_entry.connect("activate", lambda *_: self.submit())
        self.email_entry.connect("activate", lambda *_: self.submit())

    def on_user_close(self, *_args):
        Gtk.main_quit()
        return False

    def field(self, label_text, placeholder, password=False):
        label = Gtk.Label(label=label_text)
        label.set_xalign(0)
        label.get_style_context().add_class("field-label")
        self.form.pack_start(label, False, False, 2)
        entry = Gtk.Entry()
        entry.set_placeholder_text(placeholder)
        if password:
            entry.set_visibility(False)
            entry.set_input_purpose(Gtk.InputPurpose.PASSWORD)
        self.form.pack_start(entry, False, False, 0)
        return entry

    def update_mode_labels(self):
        self.form_title.set_text("Create your account" if self.signup else "Welcome back")
        self.form_sub.set_text(
            "Set up an account on this OpenChat server."
            if self.signup
            else "Sign in with your username, email and password."
        )
        self.primary.set_label("Create account" if self.signup else "Sign in")
        self.switch.set_label(
            "Already have an account?  Sign in"
            if self.signup
            else "New to OpenChat?  Create an account"
        )

    def toggle_mode(self):
        self.signup = not self.signup
        self.update_mode_labels()
        self.status.set_text("")

    def set_status(self, text, error=False):
        self.status.set_markup(
            "<span foreground='%s'>%s</span>"
            % ("#ff5d73" if error else "#8d95a9", GLib.markup_escape_text(text))
        )

    def check_health(self):
        self.health_label.set_text("Checking API\u2026")
        self.health_row.set_text("")

        def work():
            try:
                start = time.time()
                self.api.health()
                ms = int((time.time() - start) * 1000)
                ui(self.health_ok, ms)
            except Exception as exc:
                ui(self.health_fail, str(exc))

        threading.Thread(target=work, daemon=True).start()

    def health_ok(self, ms):
        self.health_label.set_text("Connected \u00b7 %d ms" % ms)
        self.health_row.set_markup("<span foreground='#3ddc97'>OpenChat API reachable</span>")

    def health_fail(self, message):
        self.health_label.set_text("API unreachable")
        self.health_row.set_markup(
            "<span foreground='#ff5d73'>%s</span>" % GLib.markup_escape_text(message)
        )

    def submit(self):
        username = self.user_entry.get_text().strip()
        email = self.email_entry.get_text().strip()
        password = self.pass_entry.get_text()
        if not username or not email or not password:
            self.set_status("Username, email, and password are required.", True)
            return
        self.primary.set_sensitive(False)
        self.set_status("Working...")
        signup = self.signup

        def work():
            try:
                if signup:
                    result = self.api.register(username, email, password)
                else:
                    result = self.api.login(username, email, password)
                ui(self.auth_result, result)
            except Exception as exc:
                ui(self.auth_failed, str(exc))

        threading.Thread(target=work, daemon=True).start()

    def auth_failed(self, message):
        self.primary.set_sensitive(True)
        self.set_status(message, True)

    def auth_result(self, result):
        self.primary.set_sensitive(True)
        if not result.get("success"):
            self.set_status(result.get("message", "Sign in failed."), True)
            return
        if result.get("verificationRequired"):
            self.open_verification(result)
            return
        token = result.get("token")
        user = result.get("user") or {}
        if not token:
            self.set_status("Sign in succeeded but no session token was returned.", True)
            return
        self.app.open_main(token, user)

    def open_verification(self, result):
        self.challenge_id = result.get("challengeId")
        self.masked_email = result.get("maskedEmail") or result.get("email") or "your email"
        if not self.challenge_id:
            self.set_status("The server did not return a verification challenge.", True)
            return
        # Non-blocking modal dialog: dialog.run() would return as soon as the
        # user pressed Verify and the following destroy() would kill the dialog
        # before the async verification reply arrives.
        self.verify_dialog = VerifyDialog(
            self, self.challenge_id, self.masked_email, self.verification_done
        )
        self.verify_dialog.present()

    def verification_done(self, token, user):
        if token:
            self.app.open_main(token, user)
        else:
            self.set_status("Verification failed. Please try again.", True)


# =====================================================================
# Shared helpers: images, avatars, badges, markup
# =====================================================================
PRESETS = [
    ("Violet", "#7c5cff"), ("Blue", "#4f8cff"), ("Green", "#3ddc97"),
    ("Rose", "#ff5d73"), ("Orange", "#ff9f43"), ("Pink", "#eb459e"),
    ("Gold", "#f0b232"),
]
RING_STYLES = ["none", "rainbow", "gold", "rose", "ocean", "neon-pink", "neon-green", "aurora", "fire", "ice", "galaxy", "pulse", "dashed"]
STATUSES = ["online", "idle", "dnd", "invisible"]
REACTIONS = ["👍", "❤️", "😂", "🎉", "👀", "🔥"]

_IMAGE_CACHE = {}
_IMAGE_PENDING = set()
_IMAGE_LOCK = threading.Lock()


def esc(text):
    return GLib.markup_escape_text(str(text if text is not None else ""))


def abs_url(path):
    if not path or not isinstance(path, str):
        return ""
    if path.startswith("http://") or path.startswith("https://") or path.startswith("data:"):
        return path
    if path.startswith("/"):
        return API_BASE.rstrip("/") + path
    return ""


def http_get_bytes(url, timeout=25):
    req = urllib.request.Request(url, headers={
        "User-Agent": "OpenChatDesktop/2.0 (Linux; native)",
        "bypass-tunnel-reminder": "1",
    })
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def pixbuf_from_bytes(data, max_w=None, max_h=None):
    loader = GdkPixbuf.PixbufLoader()
    loader.write(data)
    loader.close()
    pix = loader.get_pixbuf()
    if pix is None:
        raise ValueError("bad image")
    w, h = pix.get_width(), pix.get_height()
    if max_w and max_h:
        scale = min(max_w / float(w), max_h / float(h))
        if scale < 1.0:
            pix = pix.scale_simple(max(1, int(w * scale)), max(1, int(h * scale)), GdkPixbuf.InterpType.BILINEAR)
    return pix


def pixbuf_from_data_url(url):
    if not url or not isinstance(url, str) or not url.startswith("data:"):
        return None
    try:
        _head, b64 = url.split(",", 1)
        return pixbuf_from_bytes(base64.b64decode(b64))
    except Exception:
        return None


def make_circle(pix, size):
    if pix.get_width() != size or pix.get_height() != size:
        pix = pix.scale_simple(size, size, GdkPixbuf.InterpType.BILINEAR)
    surface = cairo.ImageSurface(cairo.FORMAT_ARGB32, size, size)
    ctx = cairo.Context(surface)
    ctx.arc(size / 2.0, size / 2.0, size / 2.0, 0, 6.2832)
    ctx.clip()
    Gdk.cairo_set_source_pixbuf(ctx, pix, 0, 0)
    ctx.paint()
    return Gdk.pixbuf_get_from_surface(surface, 0, 0, size, size)


def cover_pixbuf(pix, w, h):
    iw, ih = pix.get_width(), pix.get_height()
    target = w / float(h)
    src = iw / float(ih)
    if src > target:
        sw = int(ih * target)
        sh = ih
        sx = (iw - sw) // 2
        sy = 0
    else:
        sw = iw
        sh = int(iw / target)
        sx = 0
        sy = (ih - sh) // 2
    sub = pix.new_subpixbuf(sx, sy, max(1, sw), max(1, sh))
    return sub.scale_simple(w, h, GdkPixbuf.InterpType.BILINEAR)


def pix_to_data_url(pix, fmt="png", quality=86):
    if fmt == "jpeg":
        ok, buf = pix.save_to_bufferv("jpeg", ["quality"], [str(quality)])
        mime = "jpeg"
    else:
        ok, buf = pix.save_to_bufferv("png", [], [])
        mime = "png"
    if not ok:
        raise RuntimeError("Could not encode image.")
    return "data:image/%s;base64,%s" % (mime, base64.b64encode(buf).decode("ascii"))


def load_image(url, w, h, circle=False, cover=False, cb=None):
    url = abs_url(url)
    if not url:
        return
    if url.startswith("data:"):
        pix = pixbuf_from_data_url(url)
        if pix is not None:
            if cover:
                pix = cover_pixbuf(pix, w, h)
            elif circle:
                pix = make_circle(pix, w)
            elif pix.get_width() > w or pix.get_height() > h:
                pix = pix.scale_simple(max(1, min(pix.get_width(), w)), max(1, min(pix.get_height(), h)), GdkPixbuf.InterpType.BILINEAR)
            if cb:
                cb(pix)
        return
    key = (url, w, h, circle, cover)
    with _IMAGE_LOCK:
        if key in _IMAGE_CACHE:
            cached = _IMAGE_CACHE[key]
            if cached is not None and cb:
                cb(cached)
            return
        if key in _IMAGE_PENDING:
            return
        _IMAGE_PENDING.add(key)

    def work():
        try:
            data = http_get_bytes(url)
            pix = pixbuf_from_bytes(data, w * 2, h * 2)
            if cover:
                pix = cover_pixbuf(pix, w, h)
            elif circle:
                pix = make_circle(pix, w)
            else:
                if pix.get_width() > w or pix.get_height() > h:
                    scale = min(w / float(pix.get_width()), h / float(pix.get_height()))
                    pix = pix.scale_simple(max(1, int(pix.get_width() * scale)), max(1, int(pix.get_height() * scale)), GdkPixbuf.InterpType.BILINEAR)
            with _IMAGE_LOCK:
                _IMAGE_CACHE[key] = pix
                _IMAGE_PENDING.discard(key)
            if cb:
                ui(cb, pix)
        except Exception:
            with _IMAGE_LOCK:
                _IMAGE_CACHE[key] = None
                _IMAGE_PENDING.discard(key)

    threading.Thread(target=work, daemon=True).start()


def set_image(image, url, w, h, circle=False, cover=False):
    def apply(pix):
        try:
            if pix is not None:
                image.set_from_pixbuf(pix)
        except Exception:
            pass
    load_image(url, w, h, circle, cover, apply)


def status_color(status):
    return {
        "online": "#3ddc97", "idle": "#f0b232", "dnd": "#ff5d73",
        "invisible": "#747f8d", "offline": "#747f8d",
    }.get(status or "online", "#3ddc97")


def display_name(user):
    if not isinstance(user, dict):
        return "User"
    return (user.get("displayName") or user.get("name") or user.get("username") or "User")


def handle_of(user):
    if not isinstance(user, dict):
        return ""
    name = user.get("username") or user.get("tag") or ""
    disc = user.get("discriminator")
    return ("@" + name) if name and disc else ("@" + name if name else "")


def fmt_time(ts):
    try:
        ts = float(ts)
    except Exception:
        return ""
    if ts > 1e12:
        ts /= 1000.0
    try:
        return time.strftime("%I:%M %p", time.localtime(ts)).lstrip("0")
    except Exception:
        return ""


def fmt_date(ts):
    try:
        ts = float(ts)
    except Exception:
        return ""
    if ts > 1e12:
        ts /= 1000.0
    try:
        return time.strftime("%B %d, %Y", time.localtime(ts))
    except Exception:
        return ""


def fmt_bytes(n):
    try:
        n = float(n)
    except Exception:
        return ""
    for unit in ("B", "KB", "MB", "GB"):
        if n < 1024 or unit == "GB":
            return ("%d %s" % (n, unit)) if unit == "B" else ("%.1f %s" % (n, unit))
        n /= 1024.0
    return ""


def run_bg(work, done=None, fail=None):
    def runner():
        try:
            res = work()
        except Exception as exc:
            if fail is not None:
                ui(fail, str(exc))
            return
        if done is not None:
            ui(done, res)
    threading.Thread(target=runner, daemon=True).start()


def user_badges(user):
    out = []
    if not isinstance(user, dict):
        return out
    if user.get("isOwner"):
        out.append(("OWNER", "badge-owner"))
    elif user.get("isAdmin"):
        out.append(("ADMIN", "badge-admin"))
    if user.get("bugHunter"):
        out.append(("BUG HUNTER", "badge-bh"))
    if user.get("isBot"):
        out.append(("BOT", "badge-bot"))
    elif user.get("brand"):
        out.append(("BRAND", "badge-brand"))
    if user.get("local"):
        out.append(("LOCAL", "badge-local"))
    return out


def badge_widgets(user, size_group=None):
    out = []
    for label, css in user_badges(user):
        lbl = Gtk.Label(label=label)
        lbl.get_style_context().add_class("badge")
        lbl.get_style_context().add_class(css)
        out.append(lbl)
    return out


def avatar_widget(user, size=36, clickable=None, tooltip=None):
    box = Gtk.Box()
    url = ""
    if isinstance(user, dict):
        url = user.get("avatar") or ""
    if isinstance(url, str) and url:
        img = Gtk.Image()
        img.set_size_request(size, size)
        set_image(img, url, size, size, circle=True)
        box.pack_start(img, False, False, 0)
    else:
        name = ""
        if isinstance(user, dict):
            name = user.get("username") or user.get("name") or user.get("tag") or ""
        lbl = Gtk.Label(label=initial_of(name))
        lbl.set_size_request(size, size)
        lbl.set_xalign(0.5)
        lbl.set_yalign(0.5)
        lbl.get_style_context().add_class("avatar")
        box.pack_start(lbl, False, False, 0)
    if clickable or tooltip:
        ev = Gtk.EventBox()
        ev.add(box)
        if tooltip:
            ev.set_tooltip_text(tooltip)
        if clickable:
            ev.connect("button-press-event", lambda *_: (clickable(), True)[1])
            ev.get_style_context().add_class("transparent")
        ev.show_all()
        return ev
    return box


def format_markup(text):
    import re
    t = esc(text)
    t = re.sub(r"(https?://[^\s<]+)", r'<a href="\1">\1</a>', t)
    t = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", t)
    t = re.sub(r"__(.+?)__", r"<u>\1</u>", t)
    t = re.sub(r"~~(.+?)~~", r"<s>\1</s>", t)
    t = re.sub(r"`([^`]+)`", r'<span font_family="monospace" background="#1c2130">\1</span>', t)
    t = re.sub(r"(?<!\*)\*([^*\n]+)\*(?!\*)", r"<i>\1</i>", t)
    return t


def section_label(text, margin_top=10):
    lbl = Gtk.Label(label=text)
    lbl.set_xalign(0)
    lbl.get_style_context().add_class("section-label")
    lbl.set_margin_top(margin_top)
    lbl.set_margin_start(4)
    return lbl


def text_label(text, css=None, wrap=True, xalign=0.0, selectable=False):
    lbl = Gtk.Label(label=text)
    lbl.set_xalign(xalign)
    if wrap:
        lbl.set_line_wrap(True)
        lbl.set_line_wrap_mode(Pango.WrapMode.WORD_CHAR)
        lbl.set_max_width_chars(80)
    if css:
        lbl.get_style_context().add_class(css)
    if selectable:
        lbl.set_selectable(True)
    return lbl


def clear_box(box):
    for child in box.get_children():
        try:
            child.destroy()
        except Exception:
            pass


def make_menu_item(menu, label, callback, danger=False):
    item = Gtk.MenuItem(label=label)
    item.connect("activate", lambda *_: callback())
    if danger:
        try:
            item.get_child().set_markup("<span foreground='#ff5d73'>%s</span>" % esc(label))
        except Exception:
            pass
    menu.append(item)
    return item


# =====================================================================
# Image crop dialog (drag + zoom, same idea as the web crop window)
# =====================================================================
class CropDialog(Gtk.Window):
    def __init__(self, parent, path, out_w, out_h, fmt, on_done, title="Crop picture"):
        super().__init__(title=title, transient_for=parent, modal=True)
        self.set_default_size(560, 480)
        self.set_position(Gtk.WindowPosition.CENTER)
        self.set_resizable(False)
        self.get_style_context().add_class("win")
        add_titlebar(self, title)
        self.out_w, self.out_h, self.fmt, self.on_done = out_w, out_h, fmt, on_done
        try:
            self.src = GdkPixbuf.Pixbuf.new_from_file(path)
        except Exception as exc:
            self.src = None
            self.err = str(exc)
        else:
            self.err = None
        self.zoom = 1.0
        self.ox = 0.0
        self.oy = 0.0
        self.drag_x = 0.0
        self.drag_y = 0.0
        ratio = out_w / float(out_h)
        if ratio > 1.5:
            self.fw, self.fh = 500, int(500 / ratio)
        else:
            self.fw, self.fh = 340, int(340 / ratio)
        self.fw = max(180, self.fw)
        self.fh = max(160, self.fh)

        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=10)
        box.set_margin_top(16)
        box.set_margin_bottom(16)
        box.set_margin_start(18)
        box.set_margin_end(18)
        self.add(box)

        if self.err:
            box.pack_start(text_label("Could not open that image: " + self.err, "error"), False, False, 0)
            close_btn = Gtk.Button(label="Close")
            close_btn.get_style_context().add_class("ghost")
            close_btn.connect("clicked", lambda *_: self.destroy())
            box.pack_start(close_btn, False, False, 0)
            self.show_all()
            return

        hint = text_label("Drag the picture to move it. Use the slider to zoom.", "dim")
        box.pack_start(hint, False, False, 0)

        self.area = Gtk.DrawingArea()
        self.area.set_size_request(self.fw, self.fh)
        self.area.add_events(Gdk.EventMask.BUTTON_PRESS_MASK | Gdk.EventMask.BUTTON1_MOTION_MASK)
        frame = Gtk.Box()
        frame.get_style_context().add_class("crop-frame")
        frame.pack_start(self.area, False, False, 0)
        box.pack_start(frame, False, False, 0)
        self.area.connect("draw", self.on_draw)
        self.area.connect("button-press-event", self.on_press)
        self.area.connect("motion-notify-event", self.on_move)
        window = self
        self.area.connect("realize", lambda *_: self._attach_cursor())

        self.scale = Gtk.Scale.new_with_range(Gtk.Orientation.HORIZONTAL, 1.0, 3.0, 0.02)
        self.scale.set_value(1.0)
        self.scale.set_hexpand(True)
        self.scale.connect("value-changed", self.on_zoom)
        box.pack_start(self.scale, False, False, 0)

        row = Gtk.Box(spacing=10)
        reset = Gtk.Button(label="Reset")
        reset.get_style_context().add_class("ghost")
        reset.connect("clicked", lambda *_: self.reset())
        row.pack_start(reset, False, False, 0)
        spacer = Gtk.Box()
        row.pack_start(spacer, True, True, 0)
        cancel = Gtk.Button(label="Cancel")
        cancel.get_style_context().add_class("ghost")
        cancel.connect("clicked", lambda *_: self.destroy())
        row.pack_start(cancel, False, False, 0)
        use = Gtk.Button(label="Use picture")
        use.get_style_context().add_class("primary")
        use.connect("clicked", lambda *_: self.confirm())
        row.pack_start(use, False, False, 0)
        box.pack_start(row, False, False, 0)
        self.reset()
        self.show_all()

    def _attach_cursor(self):
        try:
            win = self.area.get_window()
            if win is not None:
                win.set_cursor(Gdk.Cursor.new_from_name(self.area.get_display(), "grab"))
        except Exception:
            pass

    def reset(self):
        self.zoom = 1.0
        iw, ih = self.src.get_width(), self.src.get_height()
        s = self.scale_value()
        self.ox = (self.fw - iw * s) / 2.0
        self.oy = (self.fh - ih * s) / 2.0
        self.clamp()
        try:
            self.scale.set_value(1.0)
        except Exception:
            pass
        self.area.queue_draw()

    def scale_value(self):
        iw, ih = self.src.get_width(), self.src.get_height()
        base = max(self.fw / float(iw), self.fh / float(ih))
        return base * self.zoom

    def clamp(self):
        iw, ih = self.src.get_width(), self.src.get_height()
        s = self.scale_value()
        dw, dh = iw * s, ih * s
        if dw <= self.fw:
            self.ox = (self.fw - dw) / 2.0
        else:
            self.ox = min(0.0, max(self.fw - dw, self.ox))
        if dh <= self.fh:
            self.oy = (self.fh - dh) / 2.0
        else:
            self.oy = min(0.0, max(self.fh - dh, self.oy))

    def on_draw(self, _widget, cr):
        cr.set_source_rgb(0.043, 0.051, 0.071)
        cr.paint()
        s = self.scale_value()
        cr.save()
        cr.rectangle(0, 0, self.fw, self.fh)
        cr.clip()
        cr.translate(self.ox, self.oy)
        cr.scale(s, s)
        Gdk.cairo_set_source_pixbuf(cr, self.src, 0, 0)
        cr.get_source().set_filter(cairo.FILTER_GOOD)
        cr.paint()
        cr.restore()
        return False

    def on_press(self, _widget, event):
        self.drag_x, self.drag_y = event.x, event.y
        return True

    def on_move(self, _widget, event):
        dx, dy = event.x - self.drag_x, event.y - self.drag_y
        self.drag_x, self.drag_y = event.x, event.y
        self.ox += dx
        self.oy += dy
        self.clamp()
        self.area.queue_draw()
        return True

    def on_zoom(self, scale):
        try:
            self.zoom = float(scale.get_value())
        except Exception:
            return
        self.ox = (self.fw - self.src.get_width() * self.scale_value()) / 2.0 + (self.ox - (self.fw - self.src.get_width() * self.scale_value()) / 2.0)
        self.clamp()
        if hasattr(self, "area"):
            self.area.queue_draw()

    def confirm(self):
        s = self.scale_value()
        sx = int(round(-self.ox / s))
        sy = int(round(-self.oy / s))
        sw = int(round(self.fw / s))
        sh = int(round(self.fh / s))
        iw, ih = self.src.get_width(), self.src.get_height()
        sx = max(0, min(sx, iw - 1))
        sy = max(0, min(sy, ih - 1))
        sw = max(1, min(sw, iw - sx))
        sh = max(1, min(sh, ih - sy))
        try:
            sub = self.src.new_subpixbuf(sx, sy, sw, sh)
            out = sub.scale_simple(self.out_w, self.out_h, GdkPixbuf.InterpType.BILINEAR)
            data_url = pix_to_data_url(out, self.fmt)
        except Exception as exc:
            self.on_done(None, str(exc))
            self.destroy()
            return
        self.on_done(data_url, None)
        self.destroy()


def pick_image_file(parent, title="Choose a picture"):
    dialog = Gtk.FileChooserDialog(title=title, transient_for=parent, action=Gtk.FileChooserAction.OPEN)
    dialog.add_buttons("Cancel", Gtk.ResponseType.CANCEL, "Open", Gtk.ResponseType.OK)
    flt = Gtk.FileFilter()
    flt.set_name("Images")
    flt.add_mime_type("image/*")
    flt.add_pattern("*.png")
    flt.add_pattern("*.jpg")
    flt.add_pattern("*.jpeg")
    flt.add_pattern("*.webp")
    flt.add_pattern("*.gif")
    dialog.add_filter(flt)
    path = None
    if dialog.run() == Gtk.ResponseType.OK:
        path = dialog.get_filename()
    dialog.destroy()
    return path


# =====================================================================
# Profile view card
# =====================================================================
class ProfileDialog(Gtk.Window):
    def __init__(self, main, user):
        super().__init__(title=display_name(user), transient_for=main, modal=False)
        self.main = main
        self.user = user or {}
        self.set_default_size(430, 560)
        self.set_position(Gtk.WindowPosition.CENTER_ON_PARENT)
        self.get_style_context().add_class("win")
        add_titlebar(self, "Profile")
        outer = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=0)
        scroller = Gtk.ScrolledWindow()
        scroller.set_policy(Gtk.PolicyType.NEVER, Gtk.PolicyType.AUTOMATIC)
        scroller.add(outer)
        self.add(scroller)

        banner_url = abs_url(self.user.get("bannerImage"))
        banner_box = Gtk.Box()
        banner_box.set_size_request(420, 110)
        if banner_url:
            img = Gtk.Image()
            set_image(img, banner_url, 410, 104, cover=True)
            banner_box.pack_start(img, True, True, 0)
        else:
            area = Gtk.DrawingArea()
            area.set_size_request(410, 104)
            hexcolor = self.user.get("banner")
            try:
                c1 = Gdk.RGBA()
                if not (hexcolor and c1.parse(hexcolor)):
                    c1.parse("#7c5cff")
            except Exception:
                c1 = Gdk.RGBA()
                c1.parse("#7c5cff")
            accent_hex = (main.prefs.get("accentHex") or "#4f8cff")
            c2 = Gdk.RGBA()
            if not c2.parse(accent_hex):
                c2.parse("#4f8cff")
            def draw(_w, cr, a=c1, b=c2):
                grad = cairo.LinearGradient(0, 0, 410, 104)
                grad.add_color_stop_rgb(0, a.red, a.green, a.blue)
                grad.add_color_stop_rgb(1, b.red, b.green, b.blue)
                cr.set_source(grad)
                cr.rectangle(0, 0, 410, 104)
                cr.fill()
                return False
            area.connect("draw", draw)
            banner_box.pack_start(area, True, True, 0)
        outer.pack_start(banner_box, False, False, 0)

        body = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6)
        body.set_margin_top(12)
        body.set_margin_bottom(18)
        body.set_margin_start(18)
        body.set_margin_end(18)
        outer.pack_start(body, False, False, 0)

        head = Gtk.Box(spacing=12)
        head.pack_start(avatar_widget(self.user, 74), False, False, 0)
        names = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=2)
        name_row = Gtk.Box(spacing=6)
        name_row.pack_start(text_label(display_name(self.user), "profile-name", wrap=False), False, False, 0)
        for badge in badge_widgets(self.user):
            name_row.pack_start(badge, False, False, 0)
        names.pack_start(name_row, False, False, 0)
        names.pack_start(text_label(handle_of(self.user), "profile-handle", wrap=False), False, False, 0)
        status_row = Gtk.Box(spacing=5)
        status_row.pack_start(Gtk.Label(label="●"), False, False, 0)
        status_lbl = Gtk.Label()
        status_lbl.set_markup("<span foreground='%s'>●</span>  %s" % (status_color(self.user.get("status")), esc((self.user.get("status") or "online").capitalize())))
        status_row.pack_start(status_lbl, False, False, 0)
        if self.user.get("customStatus"):
            status_row.pack_start(text_label("· " + str(self.user.get("customStatus")), "dim", wrap=False), False, False, 0)
        names.pack_start(status_row, False, False, 0)
        head.pack_start(names, True, True, 0)
        body.pack_start(head, False, False, 0)

        if self.user.get("playingGame"):
            game = Gtk.Box(spacing=6)
            game.get_style_context().add_class("chip")
            game.pack_start(Gtk.Label(label="🎮"), False, False, 0)
            game.pack_start(text_label("Playing " + str(self.user.get("playingGame")), "dim"), False, False, 0)
            body.pack_start(game, False, False, 2)

        if self.user.get("bio"):
            body.pack_start(section_label("ABOUT ME", 12), False, False, 0)
            body.pack_start(text_label(str(self.user.get("bio")), "profile-bio"), False, False, 0)
        body.pack_start(section_label("MEMBER SINCE", 12), False, False, 0)
        body.pack_start(text_label(fmt_date(self.user.get("createdAt")), "dim"), False, False, 0)

        is_self = (main.me or {}).get("id") == self.user.get("id")
        fdata = main.friends_data or {}
        is_friend = any(u.get("id") == self.user.get("id") for u in fdata.get("friends") or [])
        is_incoming = any(u.get("id") == self.user.get("id") for u in fdata.get("incoming") or [])
        is_outgoing = any(u.get("id") == self.user.get("id") for u in fdata.get("outgoing") or [])

        actions = Gtk.Box(spacing=8)
        actions.set_margin_top(12)
        body.pack_start(actions, False, False, 0)

        def act_btn(label, cb, primary=False):
            b = Gtk.Button(label=label)
            b.get_style_context().add_class("primary" if primary else "ghost")
            b.connect("clicked", lambda *_: cb())
            return b

        if is_self:
            actions.pack_start(act_btn("Edit profile", lambda: (self.destroy(), main.open_settings("profile")), True), True, True, 0)
        else:
            actions.pack_start(act_btn("Message", lambda: (self.destroy(), main.open_dm(self.user)), True), True, True, 0)
            if is_friend:
                actions.pack_start(act_btn("Remove friend", lambda: (self.destroy(), main.friend_action("remove", self.user))), True, True, 0)
            elif is_incoming:
                actions.pack_start(act_btn("Accept request", lambda: (self.destroy(), main.friend_action("accept", self.user)), True), True, True, 0)
            elif is_outgoing:
                actions.pack_start(act_btn("Request sent", lambda: None), True, True, 0)
            else:
                actions.pack_start(act_btn("Add friend", lambda: (self.destroy(), main.friend_action("add", self.user))), True, True, 0)
        self.show_all()


# =====================================================================
# Edit profile panel (used in settings)
# =====================================================================
def build_profile_editor(main, parent_window, on_saved=None):
    box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=10)
    box.set_margin_top(18)
    box.set_margin_bottom(18)
    box.set_margin_start(22)
    box.set_margin_end(22)
    me = main.me or {}
    note = Gtk.Label(label="")
    note.set_xalign(0)
    note.set_line_wrap(True)
    note.get_style_context().add_class("dim")

    def set_note(text, ok=True):
        note.set_markup("<span foreground='%s'>%s</span>" % ("#3ddc97" if ok else "#ff5d73", esc(text)))

    box.pack_start(text_label("Profile", "h3", wrap=False), False, False, 0)

    # avatar row
    av_row = Gtk.Box(spacing=12)
    av_holder = Gtk.Box()
    def refresh_av():
        clear_box(av_holder)
        av_holder.pack_start(avatar_widget(main.me or {}, 64), False, False, 0)
        av_holder.show_all()
    refresh_av()
    av_row.pack_start(av_holder, False, False, 0)
    av_btns = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6)
    def change_avatar(*_):
        path = pick_image_file(parent_window, "Choose profile picture")
        if not path:
            return
        def done(data_url, err):
            if err or not data_url:
                set_note(err or "Could not read image.", False)
                return
            def work():
                return main.api.upload_avatar(data_url)
            def ok(res):
                user = (res or {}).get("user")
                if user:
                    main.me = user
                    main.user_cache[user.get("id")] = user
                    main.app.update_account(user)
                refresh_av()
                set_note("Profile picture updated.")
                main.refresh_all_ui()
                if on_saved:
                    on_saved()
            run_bg(work, ok, lambda e: set_note(e, False))
        CropDialog(parent_window, path, 256, 256, "png", done, "Crop profile picture")
    b1 = Gtk.Button(label="Change picture")
    b1.get_style_context().add_class("ghost")
    b1.connect("clicked", change_avatar)
    av_btns.pack_start(b1, False, False, 0)
    b2 = Gtk.Button(label="Remove picture")
    b2.get_style_context().add_class("ghost")
    def remove_av(*_):
        run_bg(lambda: main.api.upload_avatar(None), lambda res: (setattr(main, "me", (res or {}).get("user") or main.me), refresh_av(), main.refresh_all_ui(), set_note("Profile picture removed.")), lambda e: set_note(e, False))
    b2.connect("clicked", remove_av)
    av_btns.pack_start(b2, False, False, 0)
    av_row.pack_start(av_btns, False, False, 0)
    box.pack_start(av_row, False, False, 0)

    # banner row
    ban_row = Gtk.Box(spacing=12)
    ban_holder = Gtk.Box()
    def refresh_banner():
        clear_box(ban_holder)
        url = abs_url((main.me or {}).get("bannerImage"))
        if url:
            img = Gtk.Image()
            img.set_size_request(300, 100)
            set_image(img, url, 300, 100, cover=True)
            ban_holder.pack_start(img, False, False, 0)
        else:
            lbl = Gtk.Label(label="Color banner only")
            lbl.set_size_request(300, 100)
            lbl.get_style_context().add_class("chip")
            ban_holder.pack_start(lbl, False, False, 0)
        ban_holder.show_all()
    refresh_banner()
    ban_row.pack_start(ban_holder, False, False, 0)
    ban_btns = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6)
    def change_banner(*_):
        path = pick_image_file(parent_window, "Choose banner")
        if not path:
            return
        def done(data_url, err):
            if err or not data_url:
                set_note(err or "Could not read image.", False)
                return
            def ok(res):
                user = (res or {}).get("user")
                if user:
                    main.me = user
                    main.user_cache[user.get("id")] = user
                    main.app.update_account(user)
                refresh_banner()
                set_note("Banner updated.")
                main.refresh_all_ui()
                if on_saved:
                    on_saved()
            run_bg(lambda: main.api.upload_banner(data_url), ok, lambda e: set_note(e, False))
        CropDialog(parent_window, path, 960, 320, "jpeg", done, "Crop banner")
    bb1 = Gtk.Button(label="Change banner")
    bb1.get_style_context().add_class("ghost")
    bb1.connect("clicked", change_banner)
    ban_btns.pack_start(bb1, False, False, 0)
    bb2 = Gtk.Button(label="Remove banner")
    bb2.get_style_context().add_class("ghost")
    def remove_banner(*_):
        run_bg(lambda: main.api.upload_banner(None), lambda res: (setattr(main, "me", (res or {}).get("user") or main.me), refresh_banner(), main.refresh_all_ui(), set_note("Banner removed.")), lambda e: set_note(e, False))
    bb2.connect("clicked", remove_banner)
    ban_btns.pack_start(bb2, False, False, 0)
    ban_row.pack_start(ban_btns, True, True, 0)
    box.pack_start(ban_row, False, False, 0)

    fields = {}
    def add_field(label, key, value, placeholder=""):
        box.pack_start(text_label(label.upper(), "section-label", wrap=False, xalign=0), False, False, 0)
        entry = Gtk.Entry()
        entry.set_text(str(value or ""))
        entry.set_placeholder_text(placeholder)
        fields[key] = entry
        box.pack_start(entry, False, False, 0)

    add_field("Display name", "displayName", me.get("displayName"))
    add_field("Username", "username", me.get("username"))
    add_field("Bio", "bio", me.get("bio"))
    add_field("Custom status", "customStatus", me.get("customStatus"), "What are you doing?")

    box.pack_start(text_label("STATUS", "section-label", wrap=False), False, False, 0)
    status_combo = Gtk.ComboBoxText()
    for s in STATUSES:
        status_combo.append(s, s.capitalize())
    cur_status = me.get("status") if me.get("status") in STATUSES else "online"
    status_combo.set_active_id(cur_status)
    box.pack_start(status_combo, False, False, 0)

    box.pack_start(text_label("BANNER COLOR (HEX)", "section-label", wrap=False), False, False, 0)
    color_row = Gtk.Box(spacing=6)
    color_entry = Gtk.Entry()
    color_entry.set_placeholder_text("#7c5cff")
    color_entry.set_text(str(me.get("banner") or ""))
    color_row.pack_start(color_entry, True, True, 0)
    for _name, hexv in PRESETS:
        sw = Gtk.Button(label="")
        sw.set_size_request(24, 24)
        sw.set_tooltip_text(hexv)
        sw.connect("clicked", lambda _b, h=hexv: color_entry.set_text(h))
        color_row.pack_start(sw, False, False, 0)
    box.pack_start(color_row, False, False, 0)

    box.pack_start(text_label("AVATAR RING", "section-label", wrap=False), False, False, 0)
    ring_combo = Gtk.ComboBoxText()
    for r in RING_STYLES:
        ring_combo.append(r, r)
    if me.get("avatarOutline") in RING_STYLES:
        ring_combo.set_active_id(me.get("avatarOutline"))
    else:
        ring_combo.set_active_id("none")
    box.pack_start(ring_combo, False, False, 0)

    box.pack_start(note, False, False, 0)

    save_btn = Gtk.Button(label="Save changes")
    save_btn.get_style_context().add_class("primary")
    def save(*_):
        body = {
            "displayName": fields["displayName"].get_text().strip(),
            "username": fields["username"].get_text().strip(),
            "bio": fields["bio"].get_text().strip(),
            "customStatus": fields["customStatus"].get_text().strip(),
            "status": status_combo.get_active_id() or "online",
            "avatarOutline": ring_combo.get_active_id() or "none",
        }
        hexv = color_entry.get_text().strip()
        body["banner"] = hexv if hexv else None
        save_btn.set_sensitive(False)
        def ok(res):
            save_btn.set_sensitive(True)
            user = (res or {}).get("user")
            if user:
                main.me = user
                main.user_cache[user.get("id")] = user
                main.app.update_account(user)
                main.refresh_all_ui()
                refresh_av()
                refresh_banner()
                set_note("Profile saved.")
                if on_saved:
                    on_saved()
        def fail(e):
            save_btn.set_sensitive(True)
            set_note(e, False)
        run_bg(lambda: main.api.update_profile(body), ok, fail)
    save_btn.connect("clicked", save)
    box.pack_start(save_btn, False, False, 4)

    tip = text_label("Avatar and banner pictures save right away. Other fields save when you press Save changes.", "tiny")
    box.pack_start(tip, False, False, 0)
    return box


# =====================================================================
# Settings window
# =====================================================================
class SettingsWindow(Gtk.Window):
    def __init__(self, main, page="account"):
        super().__init__(title="Settings", transient_for=main)
        self.main = main
        self.set_default_size(860, 620)
        self.set_position(Gtk.WindowPosition.CENTER_ON_PARENT)
        self.get_style_context().add_class("win")
        add_titlebar(self, "Settings")
        root = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=0)
        self.add(root)

        side = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=4)
        side.set_size_request(200, -1)
        side.get_style_context().add_class("settings-side")
        side.set_margin_top(14)
        side.set_margin_bottom(14)
        side.set_margin_start(12)
        side.set_margin_end(10)
        root.pack_start(side, False, False, 0)

        self.stack = Gtk.Stack()
        self.stack.set_transition_type(Gtk.StackTransitionType.CROSSFADE)
        self.stack.set_transition_duration(160)
        root.pack_start(self.stack, True, True, 0)

        self.nav = {}
        pages = [
            ("account", "My Account"), ("profile", "Edit Profile"),
            ("appearance", "Appearance"), ("notifications", "Notifications"),
            ("bots", "Bots & Brand"), ("about", "About"),
        ]
        for key, label in pages:
            btn = Gtk.Button(label=label)
            btn.get_style_context().add_class("settings-nav")
            btn.connect("clicked", lambda _b, k=key: self.show_page(k))
            side.pack_start(btn, False, False, 0)
            self.nav[key] = btn

        self.side = side
        self.account_page = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6)
        self.account_page.set_margin_top(18)
        self.account_page.set_margin_start(22)
        self.account_page.set_margin_end(22)
        self.stack.add_named(self._scroll(self.account_page), "account")

        self.profile_page = Gtk.Box(orientation=Gtk.Orientation.VERTICAL)
        self.stack.add_named(self._scroll(self.profile_page), "profile")

        self.appearance_page = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=10)
        self.appearance_page.set_margin_top(18)
        self.appearance_page.set_margin_start(22)
        self.appearance_page.set_margin_end(22)
        self.stack.add_named(self._scroll(self.appearance_page), "appearance")

        self.notif_page = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6)
        self.notif_page.set_margin_top(18)
        self.notif_page.set_margin_start(22)
        self.notif_page.set_margin_end(22)
        self.stack.add_named(self._scroll(self.notif_page), "notifications")

        self.bots_page = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=8)
        self.bots_page.set_margin_top(18)
        self.bots_page.set_margin_start(22)
        self.bots_page.set_margin_end(22)
        self.stack.add_named(self._scroll(self.bots_page), "bots")

        self.about_page = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=8)
        self.about_page.set_margin_top(18)
        self.about_page.set_margin_start(22)
        self.about_page.set_margin_end(22)
        self.stack.add_named(self._scroll(self.about_page), "about")

        self.build_account()
        self.build_profile()
        self.build_appearance()
        self.build_notifications()
        self.build_bots()
        self.build_about()
        self.show_page(page)
        self.show_all()

    def _scroll(self, child):
        sw = Gtk.ScrolledWindow()
        sw.set_policy(Gtk.PolicyType.NEVER, Gtk.PolicyType.AUTOMATIC)
        sw.add(child)
        return sw

    def show_page(self, key):
        if key not in self.nav:
            key = "account"
        for k, btn in self.nav.items():
            ctx = btn.get_style_context()
            if k == key:
                ctx.add_class("active")
            else:
                ctx.remove_class("active")
        if key == "profile":
            clear_box(self.profile_page)
            self.profile_page.pack_start(build_profile_editor(self.main, self), False, False, 0)
            self.profile_page.show_all()
        if key == "notifications":
            self.build_notifications()
        self.stack.set_visible_child_name(key)

    def build_account(self):
        clear_box(self.account_page)
        me = self.main.me or {}
        self.account_page.pack_start(text_label("My Account", "h3", wrap=False), False, False, 0)
        card = Gtk.Box(spacing=12)
        card.get_style_context().add_class("chip")
        card.set_margin_top(8)
        card.pack_start(avatar_widget(me, 58), False, False, 0)
        names = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=2)
        names.pack_start(text_label(display_name(me), "profile-name", wrap=False), False, False, 0)
        names.pack_start(text_label(handle_of(me), "profile-handle", wrap=False), False, False, 0)
        names.pack_start(text_label("Member since " + fmt_date(me.get("createdAt")), "tiny"), False, False, 0)
        card.pack_start(names, True, True, 0)
        self.account_page.pack_start(card, False, False, 0)

        edit = Gtk.Button(label="Edit profile")
        edit.get_style_context().add_class("primary")
        edit.connect("clicked", lambda *_: self.show_page("profile"))
        self.account_page.pack_start(edit, False, False, 4)

        self.account_page.pack_start(section_label("SWITCH ACCOUNT"), False, False, 0)
        self.accounts_box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=4)
        self.account_page.pack_start(self.accounts_box, False, False, 0)
        self.refresh_accounts()

        add = Gtk.Button(label="Add another account")
        add.get_style_context().add_class("ghost")
        def add_account(*_):
            self.main.app.add_account()
        add.connect("clicked", add_account)
        self.account_page.pack_start(add, False, False, 4)

        logout = Gtk.Button(label="Log out")
        logout.get_style_context().add_class("ghost")
        def do_logout(*_):
            self.destroy()
            self.main.on_logout()
        logout.connect("clicked", do_logout)
        self.account_page.pack_start(logout, False, False, 4)

    def refresh_accounts(self):
        clear_box(self.accounts_box)
        accounts = load_config().get("accounts") or []
        current_token = (load_config().get("token") or "")
        for acc in accounts:
            row = Gtk.Box(spacing=10)
            row.get_style_context().add_class("list-row")
            row.pack_start(avatar_widget({"username": acc.get("username"), "avatar": acc.get("avatar")}, 34), False, False, 0)
            names = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=0)
            names.pack_start(text_label(acc.get("displayName") or acc.get("username") or "Account", css=None, wrap=False), False, False, 0)
            names.pack_start(text_label("@" + str(acc.get("username") or ""), "tiny", wrap=False), False, False, 0)
            row.pack_start(names, True, True, 0)
            if acc.get("token") == current_token:
                row.pack_start(Gtk.Label(label="Current"), False, False, 0)
            else:
                sw = Gtk.Button(label="Switch")
                sw.get_style_context().add_class("ghost")
                tok = acc.get("token")
                sw.connect("clicked", lambda _b, t=tok: (self.destroy(), self.main.app.switch_account(t)))
                row.pack_start(sw, False, False, 0)
            self.accounts_box.pack_start(row, False, False, 0)
        self.accounts_box.show_all()

    def build_profile(self):
        pass

    def build_appearance(self):
        clear_box(self.appearance_page)
        page = self.appearance_page
        page.pack_start(text_label("Appearance", "h3", wrap=False), False, False, 0)
        prefs = self.main.prefs
        page.pack_start(section_label("ACCENT COLOR"), False, False, 0)
        swatches = Gtk.Box(spacing=8)
        for name, hexv in PRESETS:
            btn = Gtk.Button(label="")
            btn.set_size_request(34, 34)
            btn.set_tooltip_text(name)
            try:
                css_provider = Gtk.CssProvider()
                css_provider.load_from_data(("button { background-image: none; background-color: %s; border-radius: 17px; border: 2px solid %s; }" % (hexv, "#ffffff" if prefs.get("accentHex") == hexv else hexv)).encode())
                btn.get_style_context().add_provider(css_provider, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION)
            except Exception:
                pass
            btn.connect("clicked", lambda _b, h=hexv: self.set_accent(h))
            swatches.pack_start(btn, False, False, 0)
        page.pack_start(swatches, False, False, 0)
        custom_row = Gtk.Box(spacing=8)
        self.custom_accent = Gtk.Entry()
        self.custom_accent.set_placeholder_text("#7c5cff")
        self.custom_accent.set_width_chars(12)
        custom_row.pack_start(text_label("Custom accent hex", "dim", wrap=False), False, False, 0)
        custom_row.pack_start(self.custom_accent, False, False, 0)
        apply_btn = Gtk.Button(label="Apply")
        apply_btn.get_style_context().add_class("ghost")
        apply_btn.connect("clicked", lambda *_: self.set_accent(self.custom_accent.get_text().strip()))
        custom_row.pack_start(apply_btn, False, False, 0)
        page.pack_start(custom_row, False, False, 0)

        page.pack_start(section_label("BEHAVIOR"), False, False, 0)
        def toggle_row(label, key):
            row = Gtk.Box(spacing=10)
            row.pack_start(text_label(label, wrap=False), True, True, 0)
            sw = Gtk.Switch()
            sw.set_active(bool(self.main.prefs.get(key, True)))
            def changed(switch, _state, k=key):
                self.main.set_pref(k, bool(switch.get_active()))
            sw.connect("notify::active", changed)
            row.pack_start(sw, False, False, 0)
            page.pack_start(row, False, False, 0)
        toggle_row("Animations", "anim")
        toggle_row("Compact chat spacing", "compact")
        toggle_row("Hide member list", "hideMembers")

    def set_accent(self, hexv):
        if not hexv or len(hexv) != 7 or not hexv.startswith("#"):
            self.main.toast("Use a hex color like #7c5cff.", True)
            return
        self.main.set_pref("accentHex", hexv)
        apply_accent_css(hexv)
        self.build_appearance()
        self.appearance_page.show_all()

    def build_notifications(self):
        clear_box(self.notif_page)
        page = self.notif_page
        head = Gtk.Box(spacing=8)
        head.pack_start(text_label("Notifications", "h3", wrap=False), True, True, 0)
        read_all = Gtk.Button(label="Mark all read")
        read_all.get_style_context().add_class("ghost")
        def do_read(*_):
            def ok(_res):
                for n in self.main.notifications:
                    n["read"] = True
                self.main.refresh_header()
                self.build_notifications()
                self.notif_page.show_all()
            run_bg(lambda: self.main.api.read_all_notifications(), ok, lambda e: self.main.toast(e, True))
        read_all.connect("clicked", do_read)
        head.pack_start(read_all, False, False, 0)
        clear = Gtk.Button(label="Clear all")
        clear.get_style_context().add_class("ghost")
        def do_clear(*_):
            def ok(_res):
                self.main.notifications = []
                self.main.refresh_header()
                self.build_notifications()
                self.notif_page.show_all()
            run_bg(lambda: self.main.api.clear_notifications(), ok, lambda e: self.main.toast(e, True))
        clear.connect("clicked", do_clear)
        head.pack_start(clear, False, False, 0)
        page.pack_start(head, False, False, 0)
        items = self.main.notifications or []
        if not items:
            page.pack_start(text_label("No notifications yet.", "dim"), False, False, 10)
        for n in items:
            row = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=1)
            row.get_style_context().add_class("chip")
            title = str(n.get("title") or n.get("type") or "Notification")
            if not n.get("read"):
                title = "● " + title
            row.pack_start(text_label(title, css=None, wrap=False), False, False, 0)
            if n.get("body"):
                row.pack_start(text_label(str(n.get("body")), "dim"), False, False, 0)
            row.pack_start(text_label(fmt_time(n.get("ts") or n.get("createdAt")), "tiny"), False, False, 0)
            page.pack_start(row, False, False, 0)

    def build_bots(self):
        clear_box(self.bots_page)
        page = self.bots_page
        page.pack_start(text_label("Bots & Brand accounts", "h3", wrap=False), False, False, 0)
        page.pack_start(text_label("Bots and brand accounts are linked to your account. Switch to them from here.", "dim"), False, False, 0)
        self.bots_list = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=4)
        page.pack_start(self.bots_list, False, False, 0)
        page.pack_start(section_label("CREATE"), False, False, 0)
        form = Gtk.Box(spacing=6)
        kind = Gtk.ComboBoxText()
        kind.append("bot", "Bot")
        kind.append("brand", "Brand account")
        kind.set_active_id("bot")
        form.pack_start(kind, False, False, 0)
        self.bot_tag = Gtk.Entry()
        self.bot_tag.set_placeholder_text("tag")
        form.pack_start(self.bot_tag, True, True, 0)
        self.bot_name = Gtk.Entry()
        self.bot_name.set_placeholder_text("Display name")
        form.pack_start(self.bot_name, True, True, 0)
        create = Gtk.Button(label="Create")
        create.get_style_context().add_class("primary")
        def do_create(*_):
            tag = self.bot_tag.get_text().strip()
            name = self.bot_name.get_text().strip() or tag
            is_bot = (kind.get_active_id() or "bot") == "bot"
            if not tag:
                self.main.toast("Type a tag.", True)
                return
            def ok(res):
                self.bot_tag.set_text("")
                self.bot_name.set_text("")
                self.main.toast("Created " + str((res.get("bot") or {}).get("tag") or tag))
                self.load_bots()
            run_bg(lambda: self.main.api.create_bot(tag, name, is_bot), ok, lambda e: self.main.toast(e, True))
        create.connect("clicked", do_create)
        form.pack_start(create, False, False, 0)
        page.pack_start(form, False, False, 0)
        self.load_bots()

    def load_bots(self):
        def ok(res):
            clear_box(self.bots_list)
            for b in (res or {}).get("bots") or []:
                row = Gtk.Box(spacing=8)
                row.get_style_context().add_class("list-row")
                row.pack_start(avatar_widget({"username": b.get("tag"), "avatar": b.get("avatar")}, 34), False, False, 0)
                names = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=0)
                lbl = str(b.get("name") or b.get("tag") or "Bot")
                if b.get("isBot"):
                    lbl += "  · BOT"
                else:
                    lbl += "  · BRAND"
                names.pack_start(text_label(lbl, wrap=False), False, False, 0)
                names.pack_start(text_label("@" + str(b.get("tag") or ""), "tiny", wrap=False), False, False, 0)
                row.pack_start(names, True, True, 0)
                sw = Gtk.Button(label="Switch")
                sw.get_style_context().add_class("ghost")
                def switch(_b, bid=b.get("id")):
                    def done(res2):
                        tok = (res2 or {}).get("token")
                        if tok:
                            self.destroy()
                            self.main.app.switch_account(tok)
                    run_bg(lambda: self.main.api.bot_signin(bid), done, lambda e: self.main.toast(e, True))
                sw.connect("clicked", switch)
                row.pack_start(sw, False, False, 0)
                pic = Gtk.Button(label="Picture")
                pic.get_style_context().add_class("ghost")
                def pick_pic(_b, bid=b.get("id")):
                    path = pick_image_file(self, "Choose bot picture")
                    if not path:
                        return
                    def cropped(data_url, err):
                        if err or not data_url:
                            self.main.toast(err or "Could not read image.", True)
                            return
                        run_bg(lambda: self.main.api.bot_avatar(bid, data_url), lambda _r: (self.main.toast("Bot picture updated."), self.load_bots()), lambda e: self.main.toast(e, True))
                    CropDialog(self, path, 256, 256, "png", cropped, "Crop bot picture")
                pic.connect("clicked", pick_pic)
                row.pack_start(pic, False, False, 0)
                copy = Gtk.Button(label="Copy token")
                copy.get_style_context().add_class("ghost")
                def copy_tok(_b, b_=b):
                    cb = Gtk.Clipboard.get(Gdk.SELECTION_CLIPBOARD)
                    cb.set_text(str(b_.get("token") or ""), -1)
                    cb.store()
                    self.main.toast("Bot token copied.")
                copy.connect("clicked", copy_tok)
                row.pack_start(copy, False, False, 0)
                delete = Gtk.Button(label="Delete")
                delete.get_style_context().add_class("ghost")
                def do_del(_b, bid=b.get("id")):
                    run_bg(lambda: self.main.api.delete_bot(bid), lambda _r: (self.main.toast("Deleted."), self.load_bots()), lambda e: self.main.toast(e, True))
                delete.connect("clicked", do_del)
                row.pack_start(delete, False, False, 0)
                self.bots_list.pack_start(row, False, False, 0)
            self.bots_list.show_all()
        run_bg(lambda: self.main.api.bots(), ok, lambda e: self.main.toast(e, True))

    def build_about(self):
        clear_box(self.about_page)
        page = self.about_page
        page.pack_start(text_label("About OpenChat", "h3", wrap=False), False, False, 0)
        page.pack_start(text_label("OpenChat Desktop 2.0 (Linux native, GTK3). No browser view: this app talks only to the OpenChat HTTP API.", "dim"), False, False, 0)
        page.pack_start(text_label("API: " + API_BASE, "tiny"), False, False, 0)


# =====================================================================
# GIF picker
# =====================================================================
class GifDialog(Gtk.Window):
    def __init__(self, main):
        super().__init__(title="GIFs", transient_for=main, modal=True)
        self.main = main
        self.set_default_size(420, 480)
        self.set_position(Gtk.WindowPosition.CENTER_ON_PARENT)
        self.get_style_context().add_class("win")
        add_titlebar(self, "GIFs")
        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=8)
        box.set_margin_top(14)
        box.set_margin_bottom(14)
        box.set_margin_start(14)
        box.set_margin_end(14)
        self.add(box)
        search_row = Gtk.Box(spacing=8)
        self.search = Gtk.Entry()
        self.search.set_placeholder_text("Search Giphy GIFs")
        self.search.connect("activate", lambda *_: self.search_gifs())
        search_row.pack_start(self.search, True, True, 0)
        btn = Gtk.Button(label="Search")
        btn.get_style_context().add_class("primary")
        btn.connect("clicked", lambda *_: self.search_gifs())
        search_row.pack_start(btn, False, False, 0)
        box.pack_start(search_row, False, False, 0)
        sw = Gtk.ScrolledWindow()
        sw.set_policy(Gtk.PolicyType.NEVER, Gtk.PolicyType.AUTOMATIC)
        self.list_box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6)
        sw.add(self.list_box)
        box.pack_start(sw, True, True, 0)
        self.show_all()
        self.load_premade()

    def render_gifs(self, gifs):
        clear_box(self.list_box)
        if not gifs:
            self.list_box.pack_start(text_label("No GIFs found.", "dim"), False, False, 8)
        for g in gifs:
            b = Gtk.Button(label="%s  ·  %s" % (str(g.get("label") or "GIF"), str(g.get("id") or "")))
            b.get_style_context().add_class("ghost")
            gid = g.get("id")
            b.connect("clicked", lambda _b, gid=gid: self.send_gif(gid))
            self.list_box.pack_start(b, False, False, 0)
        self.list_box.show_all()

    def load_premade(self):
        def ok(res):
            self.render_gifs((res or {}).get("gifs") or [])
        run_bg(lambda: self.main.api.giphy_premade(), ok, lambda e: self.main.toast(e, True))

    def search_gifs(self):
        q = self.search.get_text().strip()
        if not q:
            self.load_premade()
            return
        def ok(res):
            self.render_gifs((res or {}).get("gifs") or [])
        run_bg(lambda: self.main.api.giphy_search(q, 0), ok, lambda e: self.main.toast(e, True))

    def send_gif(self, gid):
        if not gid:
            return
        def ok(res):
            att = (res or {}).get("attachment")
            if att:
                self.destroy()
                self.main.send_attachment_now(att)
        run_bg(lambda: self.main.api.giphy_send(gid), ok, lambda e: self.main.toast(e, True))


# =====================================================================
# Main window: Discord-style layout with server rail, sidebar, chat,
# profile cards, settings, friends, discover, members, notifications.
# =====================================================================
class MainWindow(Gtk.Window):
    def __init__(self, app, token, user):
        super().__init__(title="OpenChat")
        self.app = app
        self.token = token
        self.api = Api(token)
        self.me = user or {}
        self.prefs = dict(load_config().get("prefs") or {})
        self.prefs.setdefault("accentHex", "#7c5cff")
        self.prefs.setdefault("anim", True)
        self.prefs.setdefault("compact", False)
        self.prefs.setdefault("hideMembers", False)
        self.view = "server"
        self.active_server = None
        self.server_cfg = {}
        self.channels = []
        self.servers = []
        self.friends_data = {"friends": [], "incoming": [], "outgoing": []}
        self.dm_requests = []
        self.notifications = []
        self.members = []
        self.discover_data = {}
        self.user_cache = {}
        self.messages = []
        self.current = None
        self.reply_to = None
        self.pending_attachment = None
        self.search_query = ""
        self._msg_signature = None
        self._msg_loading = False
        self._prev_ids = set()
        self._last_poll = 0
        self._toast_source = None

        self.set_default_size(1240, 780)
        self.set_position(Gtk.WindowPosition.CENTER)
        add_titlebar(self, "OpenChat")
        self.connect("delete-event", lambda *_: (Gtk.main_quit(), False)[1])

        root = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=10)
        root.set_margin_top(10)
        root.set_margin_bottom(10)
        root.set_margin_start(10)
        root.set_margin_end(10)
        self.add(root)

        # rail
        self.rail = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=8)
        self.rail.set_size_request(72, -1)
        self.rail.get_style_context().add_class("rail")
        root.pack_start(self.rail, False, False, 0)

        # sidebar
        self.sidebar = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=0)
        self.sidebar.set_size_request(270, -1)
        self.sidebar.get_style_context().add_class("sidebar")
        root.pack_start(self.sidebar, False, False, 0)
        self.side_head = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=2)
        self.side_head.set_margin_top(12)
        self.side_head.set_margin_bottom(10)
        self.side_head.set_margin_start(12)
        self.side_head.set_margin_end(12)
        self.sidebar.pack_start(self.side_head, False, False, 0)
        side_sw = Gtk.ScrolledWindow()
        side_sw.set_policy(Gtk.PolicyType.NEVER, Gtk.PolicyType.AUTOMATIC)
        self.side_body = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=2)
        self.side_body.set_margin_start(8)
        self.side_body.set_margin_end(8)
        self.side_body.set_margin_bottom(8)
        side_sw.add(self.side_body)
        self.sidebar.pack_start(side_sw, True, True, 0)
        self.user_card = Gtk.Button()
        self.user_card.set_relief(Gtk.ReliefStyle.NONE)
        self.sidebar.pack_start(self.user_card, False, False, 4)
        self.user_card.connect("clicked", lambda *_: self.open_settings("account"))

        # main panel
        self.main_panel = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=0)
        self.main_panel.get_style_context().add_class("panel-card")
        root.pack_start(self.main_panel, True, True, 0)

        header = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=8)
        header.get_style_context().add_class("chat-header")
        head_left = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=0)
        self.header_title = Gtk.Label(label="OpenChat")
        self.header_title.set_xalign(0)
        self.header_title.get_style_context().add_class("chat-title")
        self.header_sub = Gtk.Label(label="")
        self.header_sub.set_xalign(0)
        self.header_sub.get_style_context().add_class("chat-sub")
        head_left.pack_start(self.header_title, False, False, 0)
        head_left.pack_start(self.header_sub, False, False, 0)
        header.pack_start(head_left, True, True, 0)
        self.search_entry = Gtk.Entry()
        self.search_entry.set_placeholder_text("Search messages")
        self.search_entry.set_width_chars(16)
        self.search_entry.connect("changed", self.on_search_changed)
        header.pack_start(self.search_entry, False, False, 0)
        self.bell_btn = Gtk.Button(label="🔔")
        self.bell_btn.get_style_context().add_class("msg-action")
        self.bell_btn.connect("clicked", self.open_notifications_popover)
        header.pack_start(self.bell_btn, False, False, 0)
        self.members_btn = Gtk.Button(label="Members")
        self.members_btn.get_style_context().add_class("chip-btn")
        self.members_btn.connect("clicked", lambda *_: self.toggle_members())
        header.pack_start(self.members_btn, False, False, 0)
        self.main_panel.pack_start(header, False, False, 0)

        self.stack = Gtk.Stack()
        self.stack.set_transition_type(Gtk.StackTransitionType.CROSSFADE)
        self.stack.set_transition_duration(140 if self.prefs.get("anim", True) else 0)
        self.main_panel.pack_start(self.stack, True, True, 0)

        # chat page
        chat_page = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=0)
        self.msg_scroll = Gtk.ScrolledWindow()
        self.msg_scroll.set_policy(Gtk.PolicyType.NEVER, Gtk.PolicyType.AUTOMATIC)
        self.msg_box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=1)
        self.msg_box.set_margin_top(10)
        self.msg_box.set_margin_bottom(10)
        self.msg_box.set_margin_start(12)
        self.msg_box.set_margin_end(12)
        self.msg_scroll.add(self.msg_box)
        chat_page.pack_start(self.msg_scroll, True, True, 0)

        self.reply_bar = Gtk.Box(spacing=8)
        self.reply_bar.set_margin_start(14)
        self.reply_bar.set_margin_end(14)
        self.reply_label = text_label("", "reply-preview", wrap=False)
        self.reply_bar.pack_start(self.reply_label, True, True, 0)
        cancel_reply = Gtk.Button(label="×")
        cancel_reply.get_style_context().add_class("msg-action")
        cancel_reply.connect("clicked", lambda *_: self.clear_reply())
        self.reply_bar.pack_start(cancel_reply, False, False, 0)
        chat_page.pack_start(self.reply_bar, False, False, 0)

        composer = Gtk.Box(spacing=8)
        composer.get_style_context().add_class("composer")
        self.attach_btn = Gtk.Button(label="📎")
        self.attach_btn.get_style_context().add_class("chip-btn")
        self.attach_btn.set_tooltip_text("Attach a file")
        self.attach_btn.connect("clicked", self.on_attach_clicked)
        composer.pack_start(self.attach_btn, False, False, 0)
        self.gif_btn = Gtk.Button(label="GIF")
        self.gif_btn.get_style_context().add_class("chip-btn")
        self.gif_btn.connect("clicked", lambda *_: GifDialog(self))
        composer.pack_start(self.gif_btn, False, False, 0)
        self.entry = Gtk.Entry()
        self.entry.set_placeholder_text("Message…")
        self.entry.connect("activate", lambda *_: self.send())
        composer.pack_start(self.entry, True, True, 0)
        send_btn = Gtk.Button(label="Send")
        send_btn.get_style_context().add_class("primary")
        send_btn.connect("clicked", lambda *_: self.send())
        composer.pack_start(send_btn, False, False, 0)
        chat_page.pack_start(composer, False, False, 0)
        self.stack.add_named(chat_page, "chat")

        # friends page
        self.friends_box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6)
        self.friends_box.set_margin_top(14)
        self.friends_box.set_margin_bottom(14)
        self.friends_box.set_margin_start(16)
        self.friends_box.set_margin_end(16)
        fsw = Gtk.ScrolledWindow()
        fsw.set_policy(Gtk.PolicyType.NEVER, Gtk.PolicyType.AUTOMATIC)
        fsw.add(self.friends_box)
        self.stack.add_named(fsw, "friends")

        # discover page
        self.discover_box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6)
        self.discover_box.set_margin_top(14)
        self.discover_box.set_margin_bottom(14)
        self.discover_box.set_margin_start(16)
        self.discover_box.set_margin_end(16)
        dsw = Gtk.ScrolledWindow()
        dsw.set_policy(Gtk.PolicyType.NEVER, Gtk.PolicyType.AUTOMATIC)
        dsw.add(self.discover_box)
        self.stack.add_named(dsw, "discover")

        # members panel
        self.members_panel = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=0)
        self.members_panel.set_size_request(220, -1)
        self.members_panel.get_style_context().add_class("panel-card")
        mt = text_label("MEMBERS", "section-label", wrap=False)
        mt.set_margin_top(14)
        mt.set_margin_start(14)
        self.members_panel.pack_start(mt, False, False, 0)
        msw = Gtk.ScrolledWindow()
        msw.set_policy(Gtk.PolicyType.NEVER, Gtk.PolicyType.AUTOMATIC)
        self.members_box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=2)
        self.members_box.set_margin_top(8)
        self.members_box.set_margin_start(8)
        self.members_box.set_margin_end(8)
        self.members_box.set_margin_bottom(8)
        msw.add(self.members_box)
        self.members_panel.pack_start(msw, True, True, 0)
        root.pack_start(self.members_panel, False, False, 0)

        self.status = Gtk.Label(label="")
        self.status.set_xalign(0)
        self.status.get_style_context().add_class("tiny")
        self.status.set_margin_start(14)
        self.status.set_margin_bottom(6)
        self.main_panel.pack_start(self.status, False, False, 0)

        self.show_all()
        self.reply_bar.hide()
        self.refresh_rail()
        self.refresh_sidebar()
        self.refresh_user_card()
        self.refresh_header()
        self.apply_prefs()
        self.load_initial()
        GLib.timeout_add(1600, self.poll_messages)
        GLib.timeout_add(4000, self.poll_slow)

    # ---------- small UI helpers ----------
    def toast(self, message, error=False):
        if self._toast_source is not None:
            try:
                GLib.source_remove(self._toast_source)
            except Exception:
                pass
        try:
            self.status.set_markup("<span foreground='%s'>%s</span>" % ("#ff5d73" if error else "#8d95a9", esc(message)))
        except Exception:
            return
        def clear():
            self._toast_source = None
            try:
                self.status.set_text("")
            except Exception:
                pass
            return False
        self._toast_source = GLib.timeout_add(4500, clear)

    def set_pref(self, key, value):
        self.prefs[key] = value
        config = load_config()
        config["prefs"] = dict(self.prefs)
        save_config(config)
        self.apply_prefs()

    def apply_prefs(self):
        anim = bool(self.prefs.get("anim", True))
        try:
            self.stack.set_transition_duration(140 if anim else 0)
        except Exception:
            pass
        compact = bool(self.prefs.get("compact", False))
        hide = bool(self.prefs.get("hideMembers", False))
        try:
            self.members_panel.set_visible((not hide) and self.view == "server")
        except Exception:
            pass
        try:
            cssp = Gtk.CssProvider()
            pad = "2px 10px" if compact else "8px 10px"
            cssp.load_from_data((".message-row { padding: %s; }\n" % pad).encode())
            Gtk.StyleContext.add_provider_for_screen(Gdk.Screen.get_default(), cssp, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION + 2)
        except Exception:
            pass

    def remember(self, users):
        for u in users or []:
            if isinstance(u, dict) and u.get("id"):
                self.user_cache[u.get("id")] = u

    # ---------- data loading ----------
    def load_initial(self):
        def work():
            data = {}
            calls = [
                ("me", lambda: self.api.me()),
                ("config", lambda: self.api.server_config()),
                ("channels", lambda: self.api.channels()),
                ("servers", lambda: self.api.servers()),
                ("friends", lambda: self.api.friends()),
                ("notifications", lambda: self.api.notifications()),
                ("dmreq", lambda: self.api.dm_requests()),
            ]
            for key, fn in calls:
                try:
                    data[key] = fn()
                except Exception as exc:
                    data[key + "_err"] = str(exc)
            return data
        run_bg(work, self.apply_initial, lambda e: self.toast(e, True))

    def apply_initial(self, data):
        if data.get("me", {}).get("user"):
            self.me = data["me"]["user"]
            self.remember([self.me])
        if data.get("config", {}).get("server") is not None:
            self.server_cfg = data["config"].get("server") or {}
        if data.get("channels", {}).get("channels") is not None:
            self.channels = data["channels"].get("channels") or []
        if data.get("servers", {}).get("servers") is not None:
            self.servers = data["servers"].get("servers") or []
        if data.get("friends", {}).get("friends") is not None:
            self.friends_data = {
                "friends": data["friends"].get("friends") or [],
                "incoming": data["friends"].get("incoming") or [],
                "outgoing": data["friends"].get("outgoing") or [],
            }
            self.remember(self.friends_data["friends"] + self.friends_data["incoming"] + self.friends_data["outgoing"])
        if data.get("notifications", {}).get("notifications") is not None:
            self.notifications = data["notifications"].get("notifications") or []
        if data.get("dmreq"):
            self.dm_requests = data["dmreq"].get("incoming") or []
        self.refresh_rail()
        self.refresh_sidebar()
        self.refresh_user_card()
        self.refresh_header()
        if self.current is None and self.view == "server":
            chans = self.active_channels()
            if chans:
                ch = chans[0]
                self.open_channel(ch.get("id"), ch.get("name"), self.active_server_id())
        elif self.current is not None:
            self.load_messages(silent=True)

    def load_lists_silent(self):
        if self._msg_loading:
            return
        def work():
            out = {}
            for key, fn in [
                ("servers", lambda: self.api.servers()),
                ("friends", lambda: self.api.friends()),
                ("notifications", lambda: self.api.notifications()),
                ("dmreq", lambda: self.api.dm_requests()),
                ("config", lambda: self.api.server_config()),
            ]:
                try:
                    out[key] = fn()
                except Exception:
                    pass
            return out
        run_bg(work, self.apply_initial, None)

    def poll_messages(self):
        if self.current is not None and not self._msg_loading:
            self.load_messages(silent=True)
        return True

    def poll_slow(self):
        now = time.time()
        if now - self._last_poll > 3.5:
            self._last_poll = now
            self.load_lists_silent()
        return True

    def active_server_id(self):
        return (self.active_server or {}).get("id")

    def active_channels(self):
        if self.active_server is not None:
            return self.active_server.get("channels") or []
        return self.channels

    # ---------- rail ----------
    def refresh_rail(self):
        clear_box(self.rail)
        main_btn = Gtk.Button(label="OC")
        main_btn.get_style_context().add_class("rbtn")
        if self.view == "server" and self.active_server is None:
            main_btn.get_style_context().add_class("active")
        main_btn.set_tooltip_text(self.server_cfg.get("name") or "OpenChat")
        main_btn.connect("clicked", lambda *_: self.select_server(None))
        self.rail.pack_start(main_btn, False, False, 0)
        sep = Gtk.Separator(orientation=Gtk.Orientation.HORIZONTAL)
        self.rail.pack_start(sep, False, False, 0)
        for srv in self.servers:
            btn = Gtk.Button()
            btn.get_style_context().add_class("rbtn")
            if self.active_server and self.active_server.get("id") == srv.get("id") and self.view == "server":
                btn.get_style_context().add_class("active")
            btn.set_tooltip_text(str(srv.get("name") or "Server"))
            icon = srv.get("icon")
            if icon:
                img = Gtk.Image()
                img.set_size_request(34, 34)
                set_image(img, icon, 34, 34, circle=False)
                btn.add(img)
            else:
                btn.set_label(initial_of(srv.get("name")))
            sid = srv.get("id")
            btn.connect("clicked", lambda _b, sid=sid: self.select_server(sid))
            self.rail.pack_start(btn, False, False, 0)
        add_btn = Gtk.Button(label="+")
        add_btn.get_style_context().add_class("rbtn")
        add_btn.set_tooltip_text("Create or join a server")
        add_btn.connect("clicked", lambda *_: self.open_create_join())
        self.rail.pack_start(add_btn, False, False, 0)
        sep2 = Gtk.Separator(orientation=Gtk.Orientation.HORIZONTAL)
        self.rail.pack_start(sep2, False, False, 0)
        friends = Gtk.Button(label="👥")
        friends.get_style_context().add_class("rbtn")
        if self.view == "friends":
            friends.get_style_context().add_class("active")
        friends.set_tooltip_text("Friends")
        friends.connect("clicked", lambda *_: self.select_view("friends"))
        self.rail.pack_start(friends, False, False, 0)
        discover = Gtk.Button(label="🧭")
        discover.get_style_context().add_class("rbtn")
        if self.view == "discover":
            discover.get_style_context().add_class("active")
        discover.set_tooltip_text("Discover")
        discover.connect("clicked", lambda *_: self.select_view("discover"))
        self.rail.pack_start(discover, False, False, 0)
        self.rail.show_all()

    # ---------- sidebar ----------
    def refresh_sidebar(self):
        clear_box(self.side_head)
        if self.view == "server":
            srv = self.active_server
            name = (srv or {}).get("name") or self.server_cfg.get("name") or "OpenChat"
            desc = (srv or {}).get("description") or self.server_cfg.get("description") or "OpenChat server"
            icon = (srv or {}).get("icon") or self.server_cfg.get("icon")
            top = Gtk.Box(spacing=10)
            if icon:
                img = Gtk.Image()
                img.set_size_request(34, 34)
                set_image(img, icon, 34, 34)
                top.pack_start(img, False, False, 0)
            names = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=0)
            names.pack_start(text_label(name, "side-title", wrap=False), False, False, 0)
            names.pack_start(text_label(desc, "side-sub", wrap=False), False, False, 0)
            top.pack_start(names, True, True, 0)
            if srv is None and (self.me or {}).get("isOwner"):
                gear = Gtk.Button(label="⚙")
                gear.get_style_context().add_class("msg-action")
                gear.set_tooltip_text("Server settings")
                gear.connect("clicked", lambda *_: self.open_main_server_settings())
                top.pack_start(gear, False, False, 0)
            elif srv is not None:
                gear = Gtk.Button(label="⚙")
                gear.get_style_context().add_class("msg-action")
                gear.set_tooltip_text("Server settings")
                gear.connect("clicked", lambda _b, s=srv: self.open_server_settings(s))
                top.pack_start(gear, False, False, 0)
            self.side_head.pack_start(top, False, False, 0)
        else:
            self.side_head.pack_start(text_label("Home", "side-title", wrap=False), False, False, 0)
            self.side_head.pack_start(text_label("Friends and direct messages", "side-sub", wrap=False), False, False, 0)
        self.refresh_sidebar_body()

    def refresh_sidebar_body(self):
        clear_box(self.side_body)
        if self.view == "server":
            chans = self.active_channels()
            cats = []
            groups = {}
            for c in chans:
                cat = c.get("cat") or "Text Channels"
                if cat not in groups:
                    groups[cat] = []
                    cats.append(cat)
                groups[cat].append(c)
            for cat in cats:
                self.side_body.pack_start(section_label(cat.upper(), 12), False, False, 0)
                for c in groups[cat]:
                    active = bool(self.current and self.current.get("kind") == "channel" and self.current.get("id") == c.get("id"))
                    btn = Gtk.Button(label="#  " + str(c.get("name") or c.get("id")))
                    btn.get_style_context().add_class("channel-btn")
                    if active:
                        btn.get_style_context().add_class("active")
                    cid, cname = c.get("id"), c.get("name")
                    btn.connect("clicked", lambda _b, cid=cid, cname=cname: self.open_channel(cid, cname, self.active_server_id()))
                    self.side_body.pack_start(btn, False, False, 0)
        else:
            for key, label in [("friends", "Friends"), ("discover", "Discover")]:
                btn = Gtk.Button(label=("👥  " if key == "friends" else "🧭  ") + label)
                btn.get_style_context().add_class("channel-btn")
                if self.view == key:
                    btn.get_style_context().add_class("active")
                btn.connect("clicked", lambda _b, k=key: self.select_view(k))
                self.side_body.pack_start(btn, False, False, 0)

        self.side_body.pack_start(section_label("DIRECT MESSAGES", 14), False, False, 0)
        friends = self.friends_data.get("friends") or []
        if not friends:
            self.side_body.pack_start(text_label("Add a friend to start a DM.", "tiny"), False, False, 4)
        for f in friends:
            active = bool(self.current and self.current.get("kind") == "dm" and self.current.get("id") == f.get("id"))
            btn = Gtk.Button()
            btn.set_relief(Gtk.ReliefStyle.NONE)
            btn.get_style_context().add_class("channel-btn")
            if active:
                btn.get_style_context().add_class("active")
            row = Gtk.Box(spacing=8)
            row.pack_start(avatar_widget(f, 26), False, False, 0)
            row.pack_start(text_label(display_name(f), "channel-label", wrap=False), True, True, 0)
            dot = Gtk.Label()
            dot.set_markup("<span foreground='%s'>●</span>" % status_color(f.get("status")))
            row.pack_start(dot, False, False, 0)
            btn.add(row)
            btn.connect("clicked", lambda _b, u=f: self.open_dm(u))
            self.side_body.pack_start(btn, False, False, 0)
        self.side_body.show_all()

    def refresh_user_card(self):
        clear_box(self.user_card)
        box = Gtk.Box(spacing=8)
        box.set_margin_top(8)
        box.set_margin_bottom(8)
        box.set_margin_start(8)
        box.set_margin_end(8)
        box.pack_start(avatar_widget(self.me, 36), False, False, 0)
        names = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=0)
        names.pack_start(text_label(display_name(self.me), "user-name", wrap=False), False, False, 0)
        handle_row = Gtk.Box(spacing=5)
        handle_row.pack_start(Gtk.Label(label="●"), False, False, 0)
        dot = Gtk.Label()
        dot.set_markup("<span foreground='%s'>●</span>" % status_color(self.me.get("status")))
        handle_row.pack_start(dot, False, False, 0)
        handle_row.pack_start(text_label(handle_of(self.me), "user-tag", wrap=False), False, False, 0)
        names.pack_start(handle_row, False, False, 0)
        box.pack_start(names, True, True, 0)
        box.pack_start(Gtk.Label(label="⚙"), False, False, 0)
        self.user_card.add(box)
        self.user_card.show_all()

    def refresh_header(self):
        if self.view == "friends":
            self.header_title.set_text("Friends")
            self.header_sub.set_text("%d friend(s) · %d pending" % (len(self.friends_data.get("friends") or []), len(self.friends_data.get("incoming") or []) + len(self.friends_data.get("outgoing") or [])))
        elif self.view == "discover":
            self.header_title.set_text("Discover")
            self.header_sub.set_text("Find servers and people on OpenChat")
        elif self.current:
            kind = self.current.get("kind")
            name = self.current.get("name") or ""
            if kind == "channel":
                self.header_title.set_text("# " + name)
                self.header_sub.set_text((self.active_server or {}).get("name") or self.server_cfg.get("name") or "OpenChat")
            else:
                self.header_title.set_text(display_name(self.current.get("user") or {}))
                self.header_sub.set_text("Direct message · " + handle_of(self.current.get("user") or {}))
        else:
            self.header_title.set_text("OpenChat")
            self.header_sub.set_text("Pick a channel or friend")
        unread = sum(1 for n in self.notifications if not n.get("read"))
        self.bell_btn.set_label(("🔔 %d" % unread) if unread else "🔔")
        try:
            self.members_panel.set_visible((not self.prefs.get("hideMembers", False)) and self.view == "server")
            self.members_btn.set_visible(self.view == "server")
        except Exception:
            pass

    # ---------- navigation ----------
    def select_view(self, view):
        self.view = view
        self.reply_to = None
        self.clear_reply()
        self.refresh_rail()
        self.refresh_sidebar()
        self.refresh_header()
        self.apply_prefs()
        if view == "friends":
            self.stack.set_visible_child_name("friends")
            self.refresh_friends_view()
        elif view == "discover":
            self.stack.set_visible_child_name("discover")
            self.load_discover()
        else:
            self.stack.set_visible_child_name("chat")

    def select_server(self, sid):
        if sid is None:
            self.active_server = None
        else:
            self.active_server = next((s for s in self.servers if s.get("id") == sid), None)
        self.view = "server"
        self.current = None
        self._msg_signature = None
        self.messages = []
        clear_box(self.msg_box)
        self.refresh_rail()
        self.refresh_sidebar()
        self.apply_prefs()
        chans = self.active_channels()
        if chans:
            ch = chans[0]
            self.open_channel(ch.get("id"), ch.get("name"), self.active_server_id())
        else:
            self.refresh_header()

    def open_channel(self, cid, name=None, server_id=None):
        if not cid:
            return
        if name is None:
            c = next((c for c in self.active_channels() if c.get("id") == cid), None)
            name = (c or {}).get("name") or cid
        self.view = "server"
        self.current = {"kind": "channel", "id": cid, "name": name, "server_id": server_id}
        self.reply_to = None
        self.clear_reply()
        self.messages = []
        self._msg_signature = None
        self._prev_ids = set()
        clear_box(self.msg_box)
        self.msg_box.pack_start(text_label("Loading messages…", "dim"), False, False, 10)
        self.msg_box.show_all()
        self.refresh_rail()
        self.refresh_sidebar_body()
        self.refresh_header()
        self.stack.set_visible_child_name("chat")
        self.apply_prefs()
        self.load_messages()
        self.load_members(server_id)

    def open_dm(self, user):
        if not isinstance(user, dict) or not user.get("id"):
            return
        self.remember([user])
        self.current = {"kind": "dm", "id": user.get("id"), "name": display_name(user), "user": user}
        self.view = "server" if self.active_server is not None and False else self.view
        self.reply_to = None
        self.clear_reply()
        self.messages = []
        self._msg_signature = None
        self._prev_ids = set()
        clear_box(self.msg_box)
        self.msg_box.pack_start(text_label("Loading messages…", "dim"), False, False, 10)
        self.msg_box.show_all()
        self.refresh_sidebar_body()
        self.refresh_header()
        self.stack.set_visible_child_name("chat")
        self.load_messages()

    def clear_reply(self):
        self.reply_to = None
        try:
            self.reply_bar.hide()
        except Exception:
            pass

    def load_members(self, server_id):
        def ok(res):
            members = (res or {}).get("members") or []
            self.members = members
            self.remember(members)
            clear_box(self.members_box)
            for m in members:
                row = Gtk.Box(spacing=7)
                row.get_style_context().add_class("list-row")
                row.pack_start(avatar_widget(m, 26), False, False, 0)
                names = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=0)
                name_lbl = Gtk.Label()
                name_lbl.set_xalign(0)
                color = "#ffffff" if m.get("isOwner") or m.get("isAdmin") else "#c8cde0"
                name_lbl.set_markup("<span foreground='%s'>%s</span>" % (color, esc(display_name(m))))
                names.pack_start(name_lbl, False, False, 0)
                sub = " · ".join([x for x in [handle_of(m)] if x])
                names.pack_start(text_label(sub, "tiny", wrap=False), False, False, 0)
                row.pack_start(names, True, True, 0)
                ev = Gtk.EventBox()
                ev.add(row)
                ev.connect("button-press-event", lambda _w, e, u=m: (self.open_profile(u), True)[1])
                self.members_box.pack_start(ev, False, False, 0)
            self.members_box.show_all()
            # also update user cache for message authors
            if self.current:
                self.render_messages(force=True)
        run_bg(lambda: self.api.members(server_id), ok, None)

    def on_search_changed(self, entry):
        self.search_query = entry.get_text().strip().lower()
        self.render_messages(force=True)

    # ---------- messages ----------
    def load_messages(self, silent=False):
        if not self.current or self._msg_loading:
            return
        self._msg_loading = True
        cur = dict(self.current)
        def work():
            if cur["kind"] == "channel":
                return self.api.messages(cur["id"])
            return self.api.dm_messages(cur["id"])
        def ok(res):
            self._msg_loading = False
            if not self.current or self.current.get("id") != cur.get("id") or self.current.get("kind") != cur.get("kind"):
                return
            msgs = (res or {}).get("messages") or []
            self.messages = msgs
            for m in msgs:
                a = m.get("author")
                if isinstance(a, dict) and a.get("id"):
                    self.user_cache[a.get("id")] = a
            self.render_messages()
        def fail(err):
            self._msg_loading = False
            if silent:
                return
            clear_box(self.msg_box)
            self.msg_box.pack_start(text_label(str(err), "error"), False, False, 14)
            self.msg_box.show_all()
        run_bg(work, ok, fail)

    def render_messages(self, force=False):
        msgs = self.messages
        q = self.search_query
        if q:
            msgs = [m for m in msgs if q in str(m.get("content") or "").lower()]
        sig = tuple(
            (
                str(m.get("id")), str(m.get("content") or ""), m.get("editedAt"),
                bool(m.get("pinned")),
                tuple(sorted((k, len(v) if isinstance(v, list) else 0) for k, v in (m.get("reactions") or {}).items())),
            )
            for m in msgs
        )
        if not force and sig == self._msg_signature:
            return
        self._msg_signature = sig
        adj = self.msg_scroll.get_vadjustment()
        at_bottom = True
        if adj is not None:
            at_bottom = (adj.get_value() + adj.get_page_size()) >= (adj.get_upper() - 70)
        clear_box(self.msg_box)
        if not msgs:
            self.msg_box.pack_start(text_label("No messages here yet. Say hello!", "dim"), False, False, 14)
        for m in msgs:
            animate = str(m.get("id")) not in self._prev_ids and bool(self._prev_ids) and self.prefs.get("anim", True)
            row = self.message_widget(m)
            self.msg_box.pack_start(row, False, False, 0)
            if animate:
                self.fade_in(row)
        self._prev_ids = set(str(m.get("id")) for m in msgs)
        self.msg_box.show_all()
        if at_bottom:
            GLib.idle_add(self.scroll_bottom)

    def fade_in(self, widget):
        if not self.prefs.get("anim", True):
            return
        steps = [0.3, 0.6, 0.85, 1.0]
        try:
            widget.set_opacity(0.0)
        except Exception:
            return
        def step(i=0):
            try:
                widget.set_opacity(steps[i])
                if i + 1 < len(steps):
                    GLib.timeout_add(35, step, i + 1)
            except Exception:
                pass
            return False
        GLib.timeout_add(35, step, 0)

    def scroll_bottom(self):
        adj = self.msg_scroll.get_vadjustment()
        if adj is not None:
            adj.set_value(adj.get_upper() - adj.get_page_size())
        return False

    def message_widget(self, m):
        outer = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=1)
        outer.get_style_context().add_class("message-row")
        author = m.get("author") or {}
        if not isinstance(author, dict):
            author = {"username": str(author)}
        uid = author.get("id")
        cached = self.user_cache.get(uid) or {}
        merged = dict(cached)
        merged.update(author)
        if m.get("replyTo"):
            r = m.get("replyTo") or {}
            rl = Gtk.Label()
            rl.set_xalign(0)
            rl.set_markup("<span foreground='#8d95a9'>↪ %s: %s</span>" % (esc(r.get("username") or "Unknown"), esc(str(r.get("content") or "")[:150])))
            rl.set_ellipsize(Pango.EllipsizeMode.END)
            rl.set_max_width_chars(70)
            outer.pack_start(rl, False, False, 0)

        row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=10)
        row.pack_start(avatar_widget(merged, 36, clickable=lambda u=merged: self.open_profile(u), tooltip="View profile"), False, False, 0)
        body = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=1)
        head = Gtk.Box(spacing=6)
        name_lbl = Gtk.Label()
        name_lbl.set_markup("<span foreground='#ffffff' weight='bold'>%s</span>" % esc(display_name(merged)))
        head.pack_start(name_lbl, False, False, 0)
        for badge in badge_widgets(merged):
            head.pack_start(badge, False, False, 0)
        t = fmt_time(m.get("ts"))
        if t:
            head.pack_start(text_label(t, "msg-time", wrap=False), False, False, 0)
        if m.get("editedAt"):
            head.pack_start(text_label("(edited)", "msg-time", wrap=False), False, False, 0)
        if m.get("pinned"):
            head.pack_start(text_label("📌", "msg-time", wrap=False), False, False, 0)
        head.pack_start(Gtk.Box(), True, True, 0)
        reply_btn = Gtk.Button(label="↩")
        reply_btn.get_style_context().add_class("msg-action")
        reply_btn.set_tooltip_text("Reply")
        reply_btn.connect("clicked", lambda *_: self.set_reply(m))
        head.pack_start(reply_btn, False, False, 0)
        more = Gtk.Button(label="⋯")
        more.get_style_context().add_class("msg-action")
        more.set_tooltip_text("More")
        more.connect("clicked", lambda b, m=m: self.show_message_menu(b, m))
        head.pack_start(more, False, False, 0)
        body.pack_start(head, False, False, 0)

        content = str(m.get("content") or "")
        if content:
            lbl = Gtk.Label()
            lbl.set_xalign(0)
            lbl.set_line_wrap(True)
            lbl.set_line_wrap_mode(Pango.WrapMode.WORD_CHAR)
            lbl.set_max_width_chars(78)
            lbl.set_selectable(True)
            lbl.get_style_context().add_class("msg-body")
            try:
                lbl.set_markup(format_markup(content))
            except Exception:
                lbl.set_text(content)
            lbl.connect("activate-link", self.on_link)
            body.pack_start(lbl, False, False, 0)

        att = m.get("attachment")
        if isinstance(att, dict) and att:
            self.add_attachment_widget(body, att)

        reactions = m.get("reactions") or {}
        if reactions:
            rrow = Gtk.Box(spacing=6)
            for emoji, users in reactions.items():
                count = len(users) if isinstance(users, list) else int(users or 0)
                mine = isinstance(users, list) and (self.me or {}).get("id") in users
                rb = Gtk.Button(label="%s %d" % (emoji, count))
                rb.get_style_context().add_class("chip-btn" if not mine else "primary")
                rb.connect("clicked", lambda _b, e=emoji, mm=m: self.react_to(mm, e))
                rrow.pack_start(rb, False, False, 0)
            body.pack_start(rrow, False, False, 2)
        row.pack_start(body, True, True, 0)
        outer.pack_start(row, False, False, 0)
        return outer

    def on_link(self, widget, uri):
        try:
            Gtk.show_uri_on_window(self, uri, Gdk.CURRENT_TIME)
        except Exception:
            pass
        return True

    def add_attachment_widget(self, parent_box, att):
        url = abs_url(att.get("url") or "")
        mime = str(att.get("type") or "")
        name = str(att.get("name") or "attachment")
        if mime.startswith("image/"):
            img = Gtk.Image()
            img.set_size_request(260, 180)
            set_image(img, url, 260, 180)
            parent_box.pack_start(img, False, False, 4)
            parent_box.pack_start(text_label(name, "tiny", wrap=False), False, False, 0)
        else:
            link = Gtk.Label()
            link.set_xalign(0)
            link.set_markup("<a href='%s'>📎 %s</a> (%s)" % (esc(url), esc(name), esc(fmt_bytes(att.get("size")))))
            link.connect("activate-link", self.on_link)
            parent_box.pack_start(link, False, False, 2)

    # ---------- message actions ----------
    def set_reply(self, m):
        author = m.get("author") or {}
        self.reply_to = {"id": m.get("id"), "username": display_name(author), "content": str(m.get("content") or "")[:150]}
        self.reply_label.set_markup("<span foreground='#8d95a9'>Replying to <b>%s</b>: %s</span>" % (esc(display_name(author)), esc(self.reply_to["content"])))
        self.reply_bar.show_all()
        self.entry.grab_focus()

    def show_message_menu(self, button, m):
        menu = Gtk.Menu()
        mine = ((m.get("author") or {}).get("id") == (self.me or {}).get("id"))
        is_owner = bool((self.me or {}).get("isOwner"))
        make_menu_item(menu, "↩  Reply", lambda: self.set_reply(m))
        for emoji in REACTIONS[:3]:
            make_menu_item(menu, "%s  React" % emoji, lambda e=emoji: self.react_to(m, e))
        make_menu_item(menu, "🔖  Save message", lambda: self.save_msg(m))
        make_menu_item(menu, "📋  Copy text", lambda: self.copy_text(str(m.get("content") or "")))
        if mine:
            make_menu_item(menu, "✏️  Edit message", lambda: self.edit_msg(m))
            make_menu_item(menu, "📌  Unpin message" if m.get("pinned") else "📌  Pin message", lambda: self.pin_msg(m))
            make_menu_item(menu, "🗑  Delete message", lambda: self.delete_msg(m), danger=True)
        elif is_owner:
            make_menu_item(menu, "📌  Pin message", lambda: self.pin_msg(m))
        make_menu_item(menu, "🚩  Report message", lambda: self.report_msg(m))
        make_menu_item(menu, "👤  View profile", lambda: self.open_profile(m.get("author") or {}))
        menu.show_all()
        try:
            menu.popup_at_widget(button, Gdk.Gravity.SOUTH_WEST, Gdk.Gravity.NORTH_WEST, None)
        except Exception:
            menu.popup(None, None, None, None, 0, Gtk.get_current_event_time())

    def copy_text(self, text):
        try:
            cb = Gtk.Clipboard.get(Gdk.SELECTION_CLIPBOARD)
            cb.set_text(text or "", -1)
            cb.store()
            self.toast("Copied.")
        except Exception:
            pass

    def message_api_call(self, work, done=None):
        cur = dict(self.current or {})
        def runner():
            try:
                res = work(cur)
            except Exception as exc:
                ui(self.toast, str(exc), True)
                return
            if done:
                ui(done, res)
            ui(self.load_messages, True)
        threading.Thread(target=runner, daemon=True).start()

    def apply_message_update(self, res):
        msg = (res or {}).get("message")
        if msg and isinstance(msg, dict):
            for i, old in enumerate(self.messages):
                if old.get("id") == msg.get("id"):
                    self.messages[i] = msg
                    break
            self.render_messages(force=True)

    def react_to(self, m, emoji):
        def work(cur):
            if cur.get("kind") == "channel":
                return self.api.patch_message(m.get("id"), cur.get("id"), {"reaction": emoji})
            return self.api.patch_dm(m.get("id"), cur.get("id"), {"reaction": emoji})
        self.message_api_call(work, lambda res: (self.apply_message_update(res), self.load_messages(silent=True)))

    def save_msg(self, m):
        def work(cur):
            if cur.get("kind") == "channel":
                return self.api.save_message("channel", m.get("id"), channel=cur.get("id"))
            return self.api.save_message("dm", m.get("id"), with_id=cur.get("id"))
        def done(res):
            self.toast("Saved to your saved messages." if (res or {}).get("saved", True) else "Removed from saved messages.")
        self.message_api_call(work, done)

    def report_msg(self, m):
        def work(cur):
            if cur.get("kind") == "channel":
                return self.api.report_message("channel", m.get("id"), channel=cur.get("id"), reason="Other")
            return self.api.report_message("dm", m.get("id"), with_id=cur.get("id"), reason="Other")
        self.message_api_call(work, lambda _r: self.toast("Report sent to the OpenChat team."))

    def pin_msg(self, m):
        def work(cur):
            body = {"pinned": not bool(m.get("pinned"))}
            if cur.get("kind") == "channel":
                return self.api.patch_message(m.get("id"), cur.get("id"), body)
            return self.api.patch_dm(m.get("id"), cur.get("id"), body)
        self.message_api_call(work, self.apply_message_update)

    def delete_msg(self, m):
        cur = self.current or {}
        def do():
            def work(_cur):
                if cur.get("kind") == "channel":
                    return self.api.delete_message(m.get("id"), cur.get("id"))
                return self.api.delete_dm(m.get("id"), cur.get("id"))
            self.message_api_call(work, lambda _r: None)
        self.confirm("Delete message?", "This message will be removed for everyone.", do)

    def edit_msg(self, m):
        win = Gtk.Window(title="Edit message", transient_for=self, modal=True)
        win.set_default_size(430, 150)
        win.set_position(Gtk.WindowPosition.CENTER_ON_PARENT)
        win.get_style_context().add_class("win")
        add_titlebar(win, "Edit message")
        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=10)
        box.set_margin_top(14)
        box.set_margin_bottom(14)
        box.set_margin_start(16)
        box.set_margin_end(16)
        win.add(box)
        entry = Gtk.Entry()
        entry.set_text(str(m.get("content") or ""))
        box.pack_start(entry, False, False, 0)
        row = Gtk.Box(spacing=8)
        cancel = Gtk.Button(label="Cancel")
        cancel.get_style_context().add_class("ghost")
        cancel.connect("clicked", lambda *_: win.destroy())
        row.pack_start(cancel, False, False, 0)
        row.pack_start(Gtk.Box(), True, True, 0)
        save = Gtk.Button(label="Save")
        save.get_style_context().add_class("primary")
        def do_save(*_):
            text = entry.get_text().strip()
            if not text:
                return
            win.destroy()
            cur = self.current or {}
            def work(_cur):
                if cur.get("kind") == "channel":
                    return self.api.patch_message(m.get("id"), cur.get("id"), {"content": text})
                return self.api.patch_dm(m.get("id"), cur.get("id"), {"content": text})
            self.message_api_call(work, self.apply_message_update)
        save.connect("clicked", do_save)
        entry.connect("activate", do_save)
        row.pack_start(save, False, False, 0)
        box.pack_start(row, False, False, 0)
        win.show_all()

    def confirm(self, title, body, on_yes):
        dlg = Gtk.MessageDialog(transient_for=self, modal=True, message_type=Gtk.MessageType.QUESTION, buttons=Gtk.ButtonsType.NONE, text=title)
        dlg.format_secondary_text(body)
        dlg.add_button("Cancel", Gtk.ResponseType.CANCEL)
        dlg.add_button("Yes", Gtk.ResponseType.OK)
        if dlg.run() == Gtk.ResponseType.OK:
            dlg.destroy()
            on_yes()
        else:
            dlg.destroy()

    # ---------- composer ----------
    def on_attach_clicked(self, *_):
        dialog = Gtk.FileChooserDialog(title="Attach a file", transient_for=self, action=Gtk.FileChooserAction.OPEN)
        dialog.add_buttons("Cancel", Gtk.ResponseType.CANCEL, "Upload", Gtk.ResponseType.OK)
        if dialog.run() != Gtk.ResponseType.OK:
            dialog.destroy()
            return
        path = dialog.get_filename()
        dialog.destroy()
        if not path:
            return
        try:
            with open(path, "rb") as f:
                data = f.read()
        except Exception as exc:
            self.toast("Could not read file: %s" % exc, True)
            return
        import mimetypes
        name = os.path.basename(path)
        mime = mimetypes.guess_type(name)[0] or "application/octet-stream"
        if len(data) > 25 * 1024 * 1024:
            self.toast("File is too big (max 25 MB).", True)
            return
        self.toast("Uploading %s…" % name)
        def ok(res):
            att = (res or {}).get("attachment")
            if att:
                self.pending_attachment = att
                self.attach_btn.set_label("📎 " + name[:14])
                self.toast("Attached %s. Press Send." % name)
            else:
                self.toast("Upload failed.", True)
        run_bg(lambda: self.api.upload_attachment(name, mime, data), ok, lambda e: self.toast(e, True))

    def send_attachment_now(self, att):
        if not self.current:
            self.toast("Pick a conversation first.", True)
            return
        cur = dict(self.current)
        def work():
            if cur["kind"] == "channel":
                return self.api.send_channel_with(cur["id"], "", att, None)
            return self.api.send_dm_with(cur["id"], "", att, None)
        def done(res):
            msg = (res or {}).get("message")
            if msg:
                self.messages.append(msg)
                self.render_messages(force=False)
            self.load_messages(silent=True)
        run_bg(work, done, lambda e: self.toast(e, True))

    def send(self):
        text = self.entry.get_text().strip()
        att = self.pending_attachment
        if not text and not att:
            return
        if not self.current:
            self.toast("Pick a channel or friend first.", True)
            return
        reply = self.reply_to.get("id") if self.reply_to else None
        cur = dict(self.current)
        self.entry.set_text("")
        self.pending_attachment = None
        self.attach_btn.set_label("📎")
        self.clear_reply()
        def work():
            if cur["kind"] == "channel":
                return self.api.send_channel_with(cur["id"], text, att, reply)
            return self.api.send_dm_with(cur["id"], text, att, reply)
        def done(res):
            msg = (res or {}).get("message")
            if msg:
                a = msg.get("author")
                if isinstance(a, dict) and a.get("id"):
                    self.user_cache[a.get("id")] = a
                self.messages.append(msg)
                self.render_messages(force=False)
            self.load_messages(silent=True)
        run_bg(work, done, lambda e: self.toast(e, True))

    # ---------- profile ----------
    def open_profile(self, user):
        if not isinstance(user, dict) or not user.get("id"):
            return
        fresh = self.user_cache.get(user.get("id")) or user
        merged = dict(fresh)
        merged.update({k: v for k, v in user.items() if v is not None})
        ProfileDialog(self, merged)

    # ---------- friends ----------
    def friend_action(self, kind, user):
        uid = user.get("id")
        if kind == "add":
            run_bg(lambda: self.api.add_friend(user.get("username") or ""), lambda r: (self.toast((r or {}).get("message") or "Friend request sent."), self.load_lists_silent()), lambda e: self.toast(e, True))
        elif kind == "accept":
            run_bg(lambda: self.api.accept_friend(uid), lambda _r: (self.toast("Friend request accepted."), self.load_lists_silent()), lambda e: self.toast(e, True))
        elif kind == "remove":
            run_bg(lambda: self.api.remove_friend(uid), lambda _r: (self.toast("Friend removed."), self.load_lists_silent()), lambda e: self.toast(e, True))

    def refresh_friends_view(self):
        clear_box(self.friends_box)
        page = self.friends_box
        page.pack_start(text_label("Friends", "h3", wrap=False), False, False, 0)
        add_row = Gtk.Box(spacing=8)
        self.friend_entry = Gtk.Entry()
        self.friend_entry.set_placeholder_text("Add friend by username (name or name#1234)")
        add_row.pack_start(self.friend_entry, True, True, 0)
        add_btn = Gtk.Button(label="Send request")
        add_btn.get_style_context().add_class("primary")
        def do_add(*_):
            uname = self.friend_entry.get_text().strip()
            if not uname:
                return
            def ok(res):
                self.friend_entry.set_text("")
                self.toast((res or {}).get("message") or "Friend request sent.")
                self.load_lists_silent()
            run_bg(lambda: self.api.add_friend(uname), ok, lambda e: self.toast(e, True))
        add_btn.connect("clicked", do_add)
        self.friend_entry.connect("activate", do_add)
        add_row.pack_start(add_btn, False, False, 0)
        page.pack_start(add_row, False, False, 6)

        def user_row(u, buttons):
            row = Gtk.Box(spacing=10)
            row.get_style_context().add_class("list-row")
            row.pack_start(avatar_widget(u, 36), False, False, 0)
            names = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=0)
            name_row = Gtk.Box(spacing=5)
            name_row.pack_start(text_label(display_name(u), wrap=False), False, False, 0)
            for badge in badge_widgets(u):
                name_row.pack_start(badge, False, False, 0)
            names.pack_start(name_row, False, False, 0)
            sub = handle_of(u) + " · " + str(u.get("status") or "offline")
            names.pack_start(text_label(sub, "tiny", wrap=False), False, False, 0)
            row.pack_start(names, True, True, 0)
            for label, cb, primary in buttons:
                b = Gtk.Button(label=label)
                b.get_style_context().add_class("primary" if primary else "ghost")
                b.connect("clicked", lambda _b, cb=cb: cb())
                row.pack_start(b, False, False, 0)
            ev = Gtk.EventBox()
            ev.add(row)
            ev.connect("button-press-event", lambda _w, e, u=u: (self.open_profile(u), True)[1])
            return ev

        incoming = self.friends_data.get("incoming") or []
        outgoing = self.friends_data.get("outgoing") or []
        friends = self.friends_data.get("friends") or []
        if incoming:
            page.pack_start(section_label("INCOMING REQUESTS", 10), False, False, 0)
            for u in incoming:
                page.pack_start(user_row(u, [
                    ("Accept", lambda u=u: self.friend_action("accept", u), True),
                    ("Ignore", lambda u=u: self.friend_action("remove", u), False),
                ]), False, False, 0)
        if outgoing:
            page.pack_start(section_label("OUTGOING REQUESTS", 10), False, False, 0)
            for u in outgoing:
                page.pack_start(user_row(u, [("Cancel", lambda u=u: self.friend_action("remove", u), False)]), False, False, 0)
        page.pack_start(section_label("FRIENDS — %d" % len(friends), 10), False, False, 0)
        if not friends:
            page.pack_start(text_label("No friends yet. Add someone by username above.", "dim"), False, False, 4)
        for u in friends:
            page.pack_start(user_row(u, [
                ("Message", lambda u=u: self.open_dm(u), True),
                ("Remove", lambda u=u: self.friend_action("remove", u), False),
            ]), False, False, 0)
        page.show_all()

    # ---------- discover ----------
    def load_discover(self):
        clear_box(self.discover_box)
        self.discover_box.pack_start(text_label("Loading…", "dim"), False, False, 8)
        self.discover_box.show_all()
        def ok(res):
            self.discover_data = res or {}
            self.render_discover()
        run_bg(lambda: self.api.discover(), ok, lambda e: (clear_box(self.discover_box), self.discover_box.pack_start(text_label(str(e), "error"), False, False, 8), self.discover_box.show_all()))

    def render_discover(self):
        clear_box(self.discover_box)
        page = self.discover_box
        page.pack_start(text_label("Discover OpenChat", "h3", wrap=False), False, False, 0)
        srv_list = self.discover_data.get("servers") or []
        member_ids = set(s.get("id") for s in self.servers)
        page.pack_start(section_label("SERVERS", 12), False, False, 0)
        for s in srv_list:
            if s.get("id") == "main":
                continue
            row = Gtk.Box(spacing=10)
            row.get_style_context().add_class("list-row")
            if s.get("icon"):
                img = Gtk.Image()
                img.set_size_request(36, 36)
                set_image(img, s.get("icon"), 36, 36)
                row.pack_start(img, False, False, 0)
            else:
                row.pack_start(text_label(initial_of(s.get("name")), "avatar", wrap=False, xalign=0.5), False, False, 0)
            names = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=0)
            names.pack_start(text_label(str(s.get("name") or "Server"), wrap=False), False, False, 0)
            sub_text = "%s · %d members · by %s" % (s.get("description") or "No description", int(s.get("memberCount") or 0), s.get("ownerName") or "?")
            names.pack_start(text_label(sub_text, "tiny", wrap=False), False, False, 0)
            row.pack_start(names, True, True, 0)
            if s.get("id") in member_ids:
                b = Gtk.Button(label="Open")
                b.get_style_context().add_class("ghost")
                b.connect("clicked", lambda _b, sid=s.get("id"): self.select_server(sid))
            else:
                b = Gtk.Button(label="Join")
                b.get_style_context().add_class("primary")
                def join(_b, sid=s.get("id")):
                    run_bg(lambda: self.api.join_server(sid), lambda _r: (self.toast("Joined server."), self.load_lists_silent(), self.load_discover()), lambda e: self.toast(e, True))
                b.connect("clicked", join)
            row.pack_start(b, False, False, 0)
            page.pack_start(row, False, False, 0)
        page.pack_start(section_label("PEOPLE", 12), False, False, 0)
        for p in (self.discover_data.get("people") or [])[:80]:
            if p.get("id") == (self.me or {}).get("id"):
                continue
            row = Gtk.Box(spacing=10)
            row.get_style_context().add_class("list-row")
            row.pack_start(avatar_widget(p, 34), False, False, 0)
            names = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=0)
            names.pack_start(text_label(display_name(p), wrap=False), False, False, 0)
            names.pack_start(text_label(handle_of(p) + " · " + str(p.get("friendState") or ""), "tiny", wrap=False), False, False, 0)
            row.pack_start(names, True, True, 0)
            state = p.get("friendState")
            if state == "friend":
                b = Gtk.Button(label="Message")
                b.get_style_context().add_class("ghost")
                b.connect("clicked", lambda _b, p=p: self.open_dm(p))
            elif state in ("incoming", "outgoing"):
                b = Gtk.Label(label="Request " + state)
                b.get_style_context().add_class("tiny")
            else:
                b = Gtk.Button(label="Add friend")
                b.get_style_context().add_class("primary")
                b.connect("clicked", lambda _b, p=p: self.friend_action("add", p))
            row.pack_start(b, False, False, 0)
            ev = Gtk.EventBox()
            ev.add(row)
            ev.connect("button-press-event", lambda _w, e, p=p: (self.open_profile(p), True)[1])
            page.pack_start(ev, False, False, 0)
        page.show_all()

    # ---------- notifications ----------
    def open_notifications_popover(self, button):
        pop = Gtk.Popover.new(button)
        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6)
        box.set_margin_top(10)
        box.set_margin_bottom(10)
        box.set_margin_start(10)
        box.set_margin_end(10)
        box.set_size_request(320, -1)
        head = Gtk.Box(spacing=8)
        head.pack_start(text_label("Notifications", "h3", wrap=False), True, True, 0)
        mark = Gtk.Button(label="Mark all read")
        mark.get_style_context().add_class("ghost")
        def do_mark(*_):
            pop.popdown()
            run_bg(lambda: self.api.read_all_notifications(), lambda _r: (([n.__setitem__("read", True) for n in self.notifications]), self.refresh_header(), self.toast("All notifications marked read."), self.load_lists_silent()), lambda e: self.toast(e, True))
        mark.connect("clicked", do_mark)
        head.pack_start(mark, False, False, 0)
        box.pack_start(head, False, False, 0)
        items = self.notifications or []
        if not items:
            box.pack_start(text_label("You are all caught up.", "dim"), False, False, 4)
        for n in items[:30]:
            row = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=0)
            row.get_style_context().add_class("list-row")
            title = ("● " if not n.get("read") else "") + str(n.get("title") or n.get("type") or "Notification")
            row.pack_start(text_label(title, wrap=False), False, False, 0)
            if n.get("body"):
                lbl = text_label(str(n.get("body"))[:140], "dim")
                row.pack_start(lbl, False, False, 0)
            box.pack_start(row, False, False, 0)
        box.show_all()
        pop.add(box)
        pop.show_all()

    # ---------- server create / join / settings ----------
    def open_create_join(self):
        win = Gtk.Window(title="Add a server", transient_for=self, modal=True)
        win.set_default_size(420, 360)
        win.set_position(Gtk.WindowPosition.CENTER_ON_PARENT)
        win.get_style_context().add_class("win")
        add_titlebar(win, "Add a server")
        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=8)
        box.set_margin_top(16)
        box.set_margin_bottom(16)
        box.set_margin_start(18)
        box.set_margin_end(18)
        win.add(box)
        box.pack_start(text_label("Create a server", "h3", wrap=False), False, False, 0)
        name = Gtk.Entry()
        name.set_placeholder_text("Server name")
        box.pack_start(name, False, False, 0)
        desc = Gtk.Entry()
        desc.set_placeholder_text("Description (optional)")
        box.pack_start(desc, False, False, 0)
        create = Gtk.Button(label="Create server")
        create.get_style_context().add_class("primary")
        def do_create(*_):
            n = name.get_text().strip()
            if not n:
                self.toast("Type a server name.", True)
                return
            def ok(res):
                win.destroy()
                self.toast("Server created.")
                self.load_lists_silent()
                sid = (res or {}).get("server", {}).get("id") or (res or {}).get("id")
                if sid:
                    run_bg(lambda: self.api.servers(), lambda r: (setattr(self, "servers", (r or {}).get("servers") or self.servers), self.select_server(sid)), None)
            run_bg(lambda: self.api.create_server(n, desc.get_text().strip()), ok, lambda e: self.toast(e, True))
        create.connect("clicked", do_create)
        box.pack_start(create, False, False, 4)
        box.pack_start(Gtk.Separator(), False, False, 6)
        box.pack_start(text_label("Join with an invite code", "h3", wrap=False), False, False, 0)
        code = Gtk.Entry()
        code.set_placeholder_text("Invite code")
        box.pack_start(code, False, False, 0)
        join = Gtk.Button(label="Join server")
        join.get_style_context().add_class("ghost")
        def do_join(*_):
            c = code.get_text().strip()
            if not c:
                return
            def ok(res):
                win.destroy()
                self.toast("Joined server.")
                self.load_lists_silent()
            run_bg(lambda: self.api.join_invite(c), ok, lambda e: self.toast(e, True))
        join.connect("clicked", do_join)
        box.pack_start(join, False, False, 0)
        win.show_all()

    def open_server_settings(self, srv):
        win = Gtk.Window(title="Server settings", transient_for=self, modal=True)
        win.set_default_size(440, 520)
        win.set_position(Gtk.WindowPosition.CENTER_ON_PARENT)
        win.get_style_context().add_class("win")
        add_titlebar(win, "Server settings")
        outer = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=10)
        outer.set_margin_top(16)
        outer.set_margin_bottom(16)
        outer.set_margin_start(18)
        outer.set_margin_end(18)
        win.add(outer)
        outer.pack_start(text_label("Server settings", "h3", wrap=False), False, False, 0)

        head = Gtk.Box(spacing=10)
        icon_holder = Gtk.Box()
        def refresh_icon():
            clear_box(icon_holder)
            if srv.get("icon"):
                img = Gtk.Image()
                img.set_size_request(56, 56)
                set_image(img, srv.get("icon"), 56, 56)
                icon_holder.pack_start(img, False, False, 0)
            else:
                lbl = Gtk.Label(label=initial_of(srv.get("name")))
                lbl.set_size_request(56, 56)
                lbl.get_style_context().add_class("avatar")
                icon_holder.pack_start(lbl, False, False, 0)
            icon_holder.show_all()
        refresh_icon()
        head.pack_start(icon_holder, False, False, 0)
        pic_btns = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6)
        def pick_icon(*_):
            path = pick_image_file(win, "Choose server picture")
            if not path:
                return
            def done(data_url, err):
                if err or not data_url:
                    self.toast(err or "Could not read image.", True)
                    return
                def ok(res):
                    new_srv = (res or {}).get("server") or {}
                    srv.update(new_srv)
                    refresh_icon()
                    self.load_lists_silent()
                    self.toast("Server picture updated.")
                run_bg(lambda: self.api.update_server(srv.get("id"), {"icon": data_url}), ok, lambda e: self.toast(e, True))
            CropDialog(win, path, 256, 256, "png", done, "Crop server picture")
        pb = Gtk.Button(label="Change server picture")
        pb.get_style_context().add_class("ghost")
        pb.connect("clicked", pick_icon)
        pic_btns.pack_start(pb, False, False, 0)
        rb = Gtk.Button(label="Remove picture")
        rb.get_style_context().add_class("ghost")
        def remove_icon(*_):
            def ok(res):
                srv.update((res or {}).get("server") or {})
                refresh_icon()
                self.load_lists_silent()
                self.toast("Server picture removed.")
            run_bg(lambda: self.api.update_server(srv.get("id"), {"icon": None}), ok, lambda e: self.toast(e, True))
        rb.connect("clicked", remove_icon)
        pic_btns.pack_start(rb, False, False, 0)
        head.pack_start(pic_btns, True, True, 0)
        outer.pack_start(head, False, False, 0)

        outer.pack_start(text_label("SERVER NAME", "section-label", wrap=False), False, False, 0)
        name_e = Gtk.Entry()
        name_e.set_text(str(srv.get("name") or ""))
        outer.pack_start(name_e, False, False, 0)
        outer.pack_start(text_label("DESCRIPTION", "section-label", wrap=False), False, False, 0)
        desc_e = Gtk.Entry()
        desc_e.set_text(str(srv.get("description") or ""))
        outer.pack_start(desc_e, False, False, 0)
        save = Gtk.Button(label="Save server")
        save.get_style_context().add_class("primary")
        def do_save(*_):
            body = {"name": name_e.get_text().strip(), "description": desc_e.get_text().strip()}
            if not body["name"]:
                self.toast("Server name cannot be empty.", True)
                return
            def ok(res):
                srv.update((res or {}).get("server") or {})
                self.load_lists_silent()
                win.destroy()
                self.toast("Server saved.")
            run_bg(lambda: self.api.update_server(srv.get("id"), body), ok, lambda e: self.toast(e, True))
        save.connect("clicked", do_save)
        outer.pack_start(save, False, False, 0)

        outer.pack_start(section_label("INVITE", 8), False, False, 0)
        invite_row = Gtk.Box(spacing=6)
        inv_entry = Gtk.Entry()
        inv_entry.set_editable(False)
        inv_entry.set_placeholder_text("Create an invite code")
        invite_row.pack_start(inv_entry, True, True, 0)
        def make_invite(*_):
            def ok(res):
                invite = (res or {}).get("invite") or {}
                code = invite.get("code") or (res or {}).get("code") or ""
                inv_entry.set_text(code)
                self.copy_text(code)
                self.toast("Invite code %s copied." % code)
            run_bg(lambda: self.api.create_invite(srv.get("id")), ok, lambda e: self.toast(e, True))
        ib = Gtk.Button(label="Create invite")
        ib.get_style_context().add_class("ghost")
        ib.connect("clicked", make_invite)
        invite_row.pack_start(ib, False, False, 0)
        outer.pack_start(invite_row, False, False, 0)

        if srv.get("isOwner"):
            outer.pack_start(section_label("DANGER ZONE", 8), False, False, 0)
            dele = Gtk.Button(label="Delete server")
            dele.get_style_context().add_class("ghost")
            def do_delete(*_):
                win.destroy()
                self.confirm("Delete server?", "This removes the server for all members.", lambda: run_bg(lambda: self.api.delete_server(srv.get("id")), lambda _r: (setattr(self, "active_server", None), self.toast("Server deleted."), self.load_lists_silent(), self.select_server(None)), lambda e: self.toast(e, True)))
            dele.connect("clicked", do_delete)
            outer.pack_start(dele, False, False, 0)
        else:
            leave = Gtk.Button(label="Leave server")
            leave.get_style_context().add_class("ghost")
            def do_leave(*_):
                win.destroy()
                run_bg(lambda: self.api.leave_server(srv.get("id")), lambda _r: (setattr(self, "active_server", None), self.toast("Left server."), self.load_lists_silent(), self.select_server(None)), lambda e: self.toast(e, True))
            leave.connect("clicked", do_leave)
            outer.pack_start(leave, False, False, 0)
        win.show_all()

    def open_main_server_settings(self):
        win = Gtk.Window(title="OpenChat server settings", transient_for=self, modal=True)
        win.set_default_size(420, 360)
        win.set_position(Gtk.WindowPosition.CENTER_ON_PARENT)
        win.get_style_context().add_class("win")
        add_titlebar(win, "OpenChat server settings")
        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=8)
        box.set_margin_top(16)
        box.set_margin_bottom(16)
        box.set_margin_start(18)
        box.set_margin_end(18)
        win.add(box)
        box.pack_start(text_label("Main server", "h3", wrap=False), False, False, 0)
        box.pack_start(text_label("SERVER NAME", "section-label", wrap=False), False, False, 0)
        name_e = Gtk.Entry()
        name_e.set_text(str(self.server_cfg.get("name") or ""))
        box.pack_start(name_e, False, False, 0)
        box.pack_start(text_label("DESCRIPTION", "section-label", wrap=False), False, False, 0)
        desc_e = Gtk.Entry()
        desc_e.set_text(str(self.server_cfg.get("description") or ""))
        box.pack_start(desc_e, False, False, 0)
        box.pack_start(text_label("WELCOME MESSAGE", "section-label", wrap=False), False, False, 0)
        wel_e = Gtk.Entry()
        wel_e.set_text(str(self.server_cfg.get("welcomeMessage") or ""))
        box.pack_start(wel_e, False, False, 0)
        save = Gtk.Button(label="Save server")
        save.get_style_context().add_class("primary")
        def do_save(*_):
            body = {
                "name": name_e.get_text().strip(),
                "description": desc_e.get_text().strip(),
                "welcomeMessage": wel_e.get_text().strip(),
            }
            def ok(res):
                self.server_cfg = (res or {}).get("server") or self.server_cfg
                self.refresh_sidebar()
                self.toast("Server saved.")
                win.destroy()
            run_bg(lambda: self.api.update_server_config(body), ok, lambda e: self.toast(e, True))
        save.connect("clicked", do_save)
        box.pack_start(save, False, False, 0)
        win.show_all()

    # ---------- settings / account ----------
    def open_settings(self, page="account"):
        SettingsWindow(self, page)

    def refresh_all_ui(self):
        self.refresh_rail()
        self.refresh_sidebar()
        self.refresh_user_card()
        self.refresh_header()
        self.render_messages(force=True)

    def toggle_members(self):
        if self.view != "server":
            return
        self.set_pref("hideMembers", not bool(self.prefs.get("hideMembers", False)))

    def on_logout(self):
        config = load_config()
        config["token"] = ""
        save_config(config)
        self.destroy()
        self.app.show_login()


class RestoringWindow(Gtk.Window):
    def __init__(self, app):
        super().__init__(title="OpenChat")
        self.app = app
        self.set_default_size(400, 190)
        self.set_resizable(False)
        self.set_position(Gtk.WindowPosition.CENTER)
        add_titlebar(self, "OpenChat")
        self.connect("delete-event", self.on_close)

        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=10)
        box.set_margin_top(26)
        box.set_margin_bottom(24)
        box.set_margin_start(28)
        box.set_margin_end(28)
        self.add(box)

        spinner = Gtk.Spinner()
        spinner.set_size_request(30, 30)
        spinner.start()
        box.pack_start(spinner, False, False, 0)

        title = Gtk.Label(label="Restoring your saved session")
        title.get_style_context().add_class("header-title")
        box.pack_start(title, False, False, 0)

        sub = Gtk.Label(label="Connecting to " + API_BASE)
        sub.set_line_wrap(True)
        sub.get_style_context().add_class("dim")
        box.pack_start(sub, False, False, 0)

        self.show_all()

    def on_close(self, *_args):
        Gtk.main_quit()
        return False


class OpenChatApp:
    def __init__(self):
        apply_css()
        self.window = None
        token = (load_config().get("token") or "").strip()
        if token:
            self._start_restore(token)
        else:
            self.show_login()

    def _start_restore(self, token):
        old = self.window
        self.window = RestoringWindow(self)
        if old is not None and old is not self.window:
            try:
                old.destroy()
            except Exception:
                pass
        threading.Thread(target=self._restore_worker, args=(token,), daemon=True).start()

    def _restore_worker(self, token):
        user = None
        last_error = ""
        auth_failed = False
        for attempt in range(3):
            try:
                me = Api(token).session()
                user = (me or {}).get("user") or {}
                if user:
                    break
                auth_failed = True
                break
            except Exception as exc:
                last_error = str(exc)
                low = last_error.lower()
                if ("not signed in" in low or "session expired" in low
                        or "unauthorized" in low or "invalid token" in low):
                    auth_failed = True
                    break
                if attempt < 2:
                    time.sleep(2 + attempt * 2)
        if user:
            ui(self._restored, token, user)
        else:
            if auth_failed:
                config = load_config()
                config["token"] = ""
                save_config(config)
                ui(self._restore_failed, "")
            else:
                ui(self._restore_failed, last_error)

    def _restored(self, token, user):
        self.open_main(token, user)
        return False

    def add_account(self):
        self.show_login()

    def update_account(self, user):
        if not isinstance(user, dict):
            return
        config = load_config()
        accounts = [a for a in (config.get("accounts") or []) if isinstance(a, dict)]
        changed = False
        for a in accounts:
            if a.get("id") == user.get("id") or (a.get("token") and a.get("token") == config.get("token")):
                a["username"] = user.get("username", a.get("username", ""))
                a["displayName"] = user.get("displayName", a.get("displayName", ""))
                a["avatar"] = user.get("avatar") or a.get("avatar", "")
                changed = True
        if changed:
            config["accounts"] = accounts
            save_config(config)

    def switch_account(self, token):
        if self.window is not None:
            try:
                self.window.destroy()
            except Exception:
                pass
        self.window = RestoringWindow(self)
        def work():
            try:
                res = Api(token).me()
                user = (res or {}).get("user") or {}
                if user:
                    ui(self.open_main, token, user)
                else:
                    ui(self.show_login, "Could not switch account.")
            except Exception as exc:
                ui(self.show_login, str(exc))
        threading.Thread(target=work, daemon=True).start()

    def _restore_failed(self, message):
        note = "Could not restore the saved session."
        if message:
            note += " " + message
        self.show_login(note)
        return False

    def restore_saved(self):
        token = (load_config().get("token") or "").strip()
        if token:
            self._start_restore(token)

    def show_login(self, message=""):
        old = self.window
        self.window = LoginWindow(self)
        if message:
            self.window.set_status(message, False)
        if old is not None and old is not self.window:
            try:
                old.destroy()
            except Exception:
                pass

    def open_main(self, token, user):
        config = load_config()
        config["token"] = token or ""
        config["username"] = (user or {}).get("username", "")
        accounts = [a for a in (config.get("accounts") or []) if isinstance(a, dict)]
        accounts = [a for a in accounts if a.get("token") != token and a.get("id") != (user or {}).get("id")]
        accounts.insert(0, {
            "token": token or "",
            "id": (user or {}).get("id", ""),
            "username": (user or {}).get("username", ""),
            "displayName": (user or {}).get("displayName", ""),
            "avatar": (user or {}).get("avatar") or "",
        })
        config["accounts"] = accounts[:10]
        save_config(config)
        old = self.window
        self.window = MainWindow(self, token, user)
        if old is not None and old is not self.window:
            try:
                old.destroy()
            except Exception:
                pass


def main():
    global API_BASE
    API_BASE = "https://openchat-pjym.onrender.com"
    OpenChatApp()
    Gtk.main()


if __name__ == "__main__":
    main()
