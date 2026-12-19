#!/usr/bin/env python3
"""OpenChat native desktop client for macOS (Tk).
No browser, no webview, no embedded webpage: talks to the OpenChat HTTP API only.
"""
import json
import os
import queue
import socket
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import tkinter as tk
from tkinter import ttk

API_BASE = "https://openchat-pjym.onrender.com"
if sys.platform == "darwin":
    CONFIG_DIR = Path.home() / "Library" / "Application Support" / "OpenChat"
else:
    CONFIG_DIR = Path(os.environ.get("XDG_CONFIG_HOME", Path.home() / ".config")) / "openchat"
CONFIG_FILE = CONFIG_DIR / "desktop.json"

BG = "#0b0d12"
PANEL = "#0f131b"
SIDEBAR = "#13161d"
CARD = "#161a24"
BORDER = "#262c3b"
TEXT = "#e9ebf2"
DIM = "#8d95a9"
ACCENT = "#7c5cff"
GREEN = "#3ddc97"
RED = "#ff5d73"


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
    RETRY_STATUS = (408, 502, 503, 504)

    def __init__(self, token=""):
        self.base = API_BASE.rstrip("/")
        self.token = token or ""

    @staticmethod
    def _network_message(exc):
        text = str(exc) or exc.__class__.__name__
        low = text.lower()
        if isinstance(exc, (socket.timeout, TimeoutError)) or "timed out" in low or "timeout" in low:
            return "The OpenChat server did not answer in time. Check your connection and try again."
        if "connection refused" in low or "connection reset" in low or "broken pipe" in low:
            return "The connection to the OpenChat server was interrupted. Please try again."
        return "Could not reach the OpenChat server: " + text

    def _request(self, method, path, body=None, auth=True, timeout=30, attempts=1):
        url = self.base + (path if path.startswith("/") else "/" + path)
        headers = {
            "Accept": "application/json",
            "Connection": "close",
            "User-Agent": "OpenChatDesktop/2.0 (macOS; native)",
            "X-OpenChat-Desktop": "1",
        }
        if auth and self.token:
            headers["Authorization"] = "Bearer " + self.token
        data = None
        if body is not None:
            data = json.dumps(body).encode("utf-8")
            headers["Content-Type"] = "application/json; charset=utf-8"
        attempts = max(1, int(attempts))
        if method == "GET":
            attempts = max(attempts, 4)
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
                    time.sleep(0.8 * (attempt + 1))
                    continue
                try:
                    parsed = json.loads(raw)
                    message = parsed.get("message") or "Request failed (%d)" % exc.code
                except Exception:
                    message = "Request failed (%d)" % exc.code
                raise RuntimeError(message)
            except Exception as exc:
                last_error = exc
                if attempt + 1 < attempts:
                    time.sleep(1.2 * (attempt + 1))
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
        return self._request("POST", "/api/auth/verify-code", {"challengeId": challenge_id, "code": code}, False, timeout=30, attempts=3)

    def resend_code(self, challenge_id):
        return self._request("POST", "/api/auth/resend-code", {"challengeId": challenge_id}, False, timeout=90)

    def me(self):
        return self._request("GET", "/api/auth/me", timeout=25, attempts=2)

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

    # ---------- full client API ----------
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

    def read_all_notifications(self):
        return self.post("/api/notifications/read-all")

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

    def join_invite(self, code):
        return self.post("/api/invites/" + urllib.parse.quote(code) + "/join")

    def update_profile(self, body):
        return self.patch("/api/account/profile", body)

    def upload_avatar(self, data_url):
        return self.post("/api/account/avatar", {"data": data_url}, timeout=60)

    def upload_banner(self, data_url):
        return self.post("/api/account/banner", {"data": data_url}, timeout=60)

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

    def bots(self):
        return self.get("/api/account/bots")

    def create_bot(self, tag, name, is_bot=True):
        return self.post("/api/account/bots", {"tag": tag, "name": name, "isBot": bool(is_bot)})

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
            "User-Agent": "OpenChatDesktop/2.0 (macOS; native)",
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


def initial_of(name):
    name = (name or "?").strip()
    return name[:1].upper() if name else "?"


def short_time(ts):
    try:
        value = float(ts)
        if value > 1e11:
            value = value / 1000.0
        return time.strftime("%H:%M", time.localtime(value))
    except Exception:
        return ""


class App:
    def __init__(self):
        self.root = tk.Tk()
        self.root.title("OpenChat")
        self.root.configure(bg=BG)
        self.root.geometry("1040x700")
        self.root.minsize(820, 560)
        self.queue = queue.Queue()
        self.window = None
        self._poll_queue()
        self.show_login()
        token = (load_config().get("token") or "").strip()
        if token:
            threading.Thread(target=self._restore, args=(token,), daemon=True).start()

    # UI thread dispatch
    def run_on_ui(self, fn, *args):
        self.queue.put((fn, args))

    def _poll_queue(self):
        try:
            while True:
                fn, args = self.queue.get_nowait()
                try:
                    fn(*args)
                except Exception:
                    pass
        except queue.Empty:
            pass
        self.root.after(50, self._poll_queue)

    def show_login(self, message=""):
        old = self.window
        self.window = LoginView(self)
        if message:
            self.window.set_status(message, False)
        if old is not None:
            try:
                old.frame.destroy()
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
        self.window = MainView(self, token, user)
        if old is not None:
            try:
                old.frame.destroy()
            except Exception:
                pass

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
        old = self.window
        def work():
            try:
                res = Api(token).me()
                user = (res or {}).get("user") or {}
                if user:
                    self.run_on_ui(self.open_main, token, user)
                else:
                    self.run_on_ui(self.show_login, "Could not switch account.")
            except Exception as exc:
                self.run_on_ui(self.show_login, str(exc))
        threading.Thread(target=work, daemon=True).start()

    def _restore(self, token):
        try:
            result = Api(token).session() if hasattr(Api(token), "session") else Api(token).me()
            user = result.get("user") or {}
            if result.get("success") and user:
                self.run_on_ui(self.open_main, token, user)
        except Exception:
            pass

    def run(self):
        self.root.mainloop()


class LoginView:
    def __init__(self, app):
        self.app = app
        self.signup = False
        self.api = Api()
        self.challenge_id = None
        self.root = app.root
        self.frame = tk.Frame(self.root, bg=BG)
        self.frame.pack(fill="both", expand=True)

        left = tk.Frame(self.frame, bg=ACCENT, width=360)
        left.pack(side="left", fill="y")
        left.pack_propagate(False)
        tk.Label(left, text="OC", bg="white", fg=ACCENT, font=("Helvetica", 22, "bold"), width=3, height=1).pack(anchor="w", padx=36, pady=(48, 12))
        tk.Label(left, text="OpenChat", bg=ACCENT, fg="white", font=("Helvetica", 28, "bold")).pack(anchor="w", padx=36)
        tk.Label(left, text="Friends, servers and messages \u2014 without a browser.", bg=ACCENT, fg="#f0ecff", wraplength=280, justify="left", font=("Helvetica", 12)).pack(anchor="w", padx=36, pady=(6, 26))
        for text in ("Direct messages", "Servers and channels", "Notifications and saved messages", "Private, on-device settings"):
            tk.Label(left, text="\u25CF  " + text, bg=ACCENT, fg="#f0ecff", font=("Helvetica", 11)).pack(anchor="w", padx=36, pady=3)
        self.health_label = tk.Label(left, text="Checking API\u2026", bg=ACCENT, fg="#e6e0ff", font=("Helvetica", 11, "bold"))
        self.health_label.pack(side="bottom", anchor="w", padx=36, pady=(0, 6))
        tk.Label(left, text="macOS desktop \u00b7 OpenChat 2", bg=ACCENT, fg="#d8d0ff", font=("Helvetica", 10)).pack(side="bottom", anchor="w", padx=36, pady=(0, 36))

        right = tk.Frame(self.frame, bg=BG)
        right.pack(side="left", fill="both", expand=True)
        form = tk.Frame(right, bg=BG)
        form.pack(fill="x", padx=52, pady=44)

        self.title = tk.Label(form, text="Welcome back", bg=BG, fg=TEXT, font=("Helvetica", 22, "bold"))
        self.title.pack(anchor="w")
        self.subtitle = tk.Label(form, text="Sign in with your username, email and password.", bg=BG, fg=DIM, font=("Helvetica", 11))
        self.subtitle.pack(anchor="w", pady=(2, 10))
        self.status = tk.Label(form, text="", bg=BG, fg=DIM, font=("Helvetica", 11), wraplength=460, justify="left")
        self.status.pack(anchor="w", pady=(0, 8))

        self.user_entry = self.field(form, "USERNAME", "username")
        self.email_entry = self.field(form, "EMAIL", "you@example.com")
        self.pass_entry = self.field(form, "PASSWORD", "Your password", password=True)

        self.primary = tk.Button(form, text="Sign in", command=self.submit, bg=ACCENT, fg="white", activebackground="#8b70ff", activeforeground="white", relief="flat", font=("Helvetica", 12, "bold"), padx=18, pady=9, cursor="hand2")
        self.primary.pack(anchor="w", pady=(12, 8))
        self.switch = tk.Button(form, text="New to OpenChat?  Create an account", command=self.toggle_mode, bg=BG, fg="#a99bff", activebackground=BG, activeforeground="#c4b8ff", relief="flat", font=("Helvetica", 11, "bold"), cursor="hand2")
        self.switch.pack(anchor="w")

        if (load_config().get("token") or "").strip():
            tk.Button(form, text="Continue saved session", command=lambda: self.app._restore((load_config().get("token") or "").strip()), bg=CARD, fg=TEXT, activebackground="#1c2130", activeforeground=TEXT, relief="flat", font=("Helvetica", 11), padx=14, pady=7, cursor="hand2").pack(anchor="w", pady=(10, 0))

        tk.Label(form, text="API SERVER  \u00b7  " + API_BASE, bg=BG, fg="#6f7891", font=("Helvetica", 10)).pack(anchor="w", pady=(22, 2))
        self.health_row = tk.Label(form, text="", bg=BG, fg=DIM, font=("Helvetica", 10))
        self.health_row.pack(anchor="w")

        self.pass_entry.bind("<Return>", lambda *_: self.submit())
        self.email_entry.bind("<Return>", lambda *_: self.submit())
        self.check_health()

    def field(self, form, label, placeholder, password=False):
        tk.Label(form, text=label, bg=BG, fg=DIM, font=("Helvetica", 10, "bold")).pack(anchor="w", pady=(8, 3))
        entry = tk.Entry(form, bg=CARD, fg=TEXT, insertbackground=ACCENT, relief="flat", highlightthickness=1, highlightbackground=BORDER, highlightcolor=ACCENT, font=("Helvetica", 12))
        entry.pack(fill="x", ipady=7)
        entry.insert(0, placeholder)
        entry.configure(fg=DIM)
        def on_focus_in(_e, e=entry, p=placeholder):
            if e.get() == p:
                e.delete(0, "end"); e.configure(fg=TEXT)
        def on_focus_out(_e, e=entry, p=placeholder):
            if not e.get():
                e.insert(0, p); e.configure(fg=DIM)
        entry.bind("<FocusIn>", on_focus_in)
        entry.bind("<FocusOut>", on_focus_out)
        if password:
            entry.configure(show="")
        return _EntryProxy(entry, placeholder)

    def toggle_mode(self):
        self.signup = not self.signup
        self.title.configure(text="Create your account" if self.signup else "Welcome back")
        self.subtitle.configure(text="Set up an account on this OpenChat server." if self.signup else "Sign in with your username, email and password.")
        self.primary.configure(text="Create account" if self.signup else "Sign in")
        self.switch.configure(text="Already have an account?  Sign in" if self.signup else "New to OpenChat?  Create an account")
        self.status.configure(text="", fg=DIM)

    def set_status(self, text, error=False):
        self.status.configure(text=text or "", fg=RED if error else DIM)

    def check_health(self):
        def work():
            try:
                start = time.time()
                self.api.health()
                ms = int((time.time() - start) * 1000)
                self.app.run_on_ui(self.set_health_ok, ms)
            except Exception as exc:
                self.app.run_on_ui(self.set_health_fail, str(exc))
        threading.Thread(target=work, daemon=True).start()

    def set_health_ok(self, ms):
        self.health_label.configure(text="Connected \u00b7 %d ms" % ms)
        self.health_row.configure(text="OpenChat API reachable", fg=GREEN)

    def set_health_fail(self, message):
        self.health_label.configure(text="API unreachable")
        self.health_row.configure(text=message, fg=RED)

    def submit(self):
        username = self.user_entry.get().strip()
        email = self.email_entry.get().strip()
        password = self.pass_entry.get()
        if not username or not email or not password:
            self.set_status("Username, email, and password are required.", True)
            return
        self.primary.configure(state="disabled")
        self.set_status("Working...")
        signup = self.signup
        def work():
            try:
                api = Api()
                result = api.register(username, email, password) if signup else api.login(username, email, password)
                self.app.run_on_ui(self.auth_result, result)
            except Exception as exc:
                self.app.run_on_ui(self.auth_failed, str(exc))
        threading.Thread(target=work, daemon=True).start()

    def auth_failed(self, message):
        self.primary.configure(state="normal")
        self.set_status(message, True)

    def auth_result(self, result):
        self.primary.configure(state="normal")
        if not result.get("success"):
            self.set_status(result.get("message", "Sign in failed."), True)
            return
        if result.get("verificationRequired"):
            self.challenge_id = result.get("challengeId")
            masked = result.get("maskedEmail") or result.get("email") or "your email"
            if not self.challenge_id:
                self.set_status("The server did not return a verification challenge.", True)
                return
            VerifyDialog(self, self.challenge_id, masked)
            return
        token = result.get("token")
        user = result.get("user") or {}
        if not token:
            self.set_status("Sign in succeeded but no session token was returned.", True)
            return
        self.app.open_main(token, user)


class _EntryProxy:
    def __init__(self, entry, placeholder):
        self.entry = entry
        self.placeholder = placeholder
    def get(self):
        value = self.entry.get()
        return "" if value == self.placeholder else value


class VerifyDialog:
    def __init__(self, login_view, challenge_id, masked_email):
        self.login = login_view
        self.challenge_id = challenge_id
        self.api = Api()
        top = tk.Toplevel(login_view.root)
        top.title("Verify your email")
        top.configure(bg=SIDEBAR)
        top.geometry("420x250")
        top.transient(login_view.root)
        top.grab_set()
        self.top = top
        tk.Label(top, text="Enter verification code", bg=SIDEBAR, fg=TEXT, font=("Helvetica", 15, "bold")).pack(anchor="w", padx=24, pady=(20, 4))
        tk.Label(top, text="We sent a 6-digit code to %s. It expires in 10 minutes." % masked_email, bg=SIDEBAR, fg=DIM, wraplength=360, justify="left", font=("Helvetica", 11)).pack(anchor="w", padx=24)
        self.entry = tk.Entry(top, bg=CARD, fg=TEXT, insertbackground=ACCENT, relief="flat", highlightthickness=1, highlightbackground=BORDER, highlightcolor=ACCENT, font=("Helvetica", 20, "bold"), justify="center")
        self.entry.pack(fill="x", padx=24, pady=14, ipady=6)
        self.status = tk.Label(top, text="", bg=SIDEBAR, fg=DIM, wraplength=360, justify="left", font=("Helvetica", 10))
        self.status.pack(anchor="w", padx=24)
        row = tk.Frame(top, bg=SIDEBAR)
        row.pack(fill="x", padx=24, pady=12)
        tk.Button(row, text="Verify", command=self.verify, bg=ACCENT, fg="white", relief="flat", font=("Helvetica", 11, "bold"), padx=16, pady=6).pack(side="right", padx=(8, 0))
        tk.Button(row, text="Resend code", command=self.resend, bg=CARD, fg=TEXT, relief="flat", font=("Helvetica", 11), padx=12, pady=6).pack(side="right", padx=(8, 0))
        tk.Button(row, text="Cancel", command=top.destroy, bg=CARD, fg=TEXT, relief="flat", font=("Helvetica", 11), padx=12, pady=6).pack(side="right")
        self.entry.focus_set()
        self.entry.bind("<Return>", lambda *_: self.verify())

    def set_status(self, text, error=False):
        self.status.configure(text=text, fg=RED if error else DIM)

    def verify(self):
        code = self.entry.get().strip()
        if len(code) != 6 or not code.isdigit():
            self.set_status("Enter the 6-digit code from your email.", True)
            return
        self.set_status("Verifying...")
        def work():
            try:
                result = self.api.verify_code(self.challenge_id, code)
                self.top.after(0, self.done, result)
            except Exception as exc:
                self.top.after(0, self.fail, str(exc))
        threading.Thread(target=work, daemon=True).start()

    def fail(self, message):
        self.set_status(message, True)

    def resend(self):
        self.set_status("Sending a new code...")
        def work():
            try:
                self.api.resend_code(self.challenge_id)
                self.top.after(0, self.set_status, "A new code was sent.")
            except Exception as exc:
                self.top.after(0, self.set_status, str(exc), True)
        threading.Thread(target=work, daemon=True).start()

    def done(self, result):
        token = result.get("token")
        user = result.get("user") or {}
        self.top.destroy()
        if token:
            self.login.app.open_main(token, user)
        else:
            self.login.set_status("Verification failed. Please try again.", True)


# =====================================================================
# macOS Tk client: full feature set matching the web UI
# =====================================================================
import base64
import mimetypes
import subprocess
import tempfile
from tkinter import filedialog, messagebox

PRESETS = [
    ("Violet", "#7c5cff"), ("Blue", "#4f8cff"), ("Green", "#3ddc97"),
    ("Rose", "#ff5d73"), ("Orange", "#ff9f43"), ("Pink", "#eb459e"),
    ("Gold", "#f0b232"),
]
RING_STYLES = ["none", "rainbow", "gold", "rose", "ocean", "neon-pink", "neon-green", "aurora", "fire", "ice", "galaxy", "pulse", "dashed"]
STATUSES = ["online", "idle", "dnd", "invisible"]
REACTIONS = ["👍", "❤️", "😂", "🎉", "👀", "🔥"]
STATUS_COLORS = {"online": "#3ddc97", "idle": "#f0b232", "dnd": "#ff5d73", "invisible": "#747f8d", "offline": "#747f8d"}

_PHOTO_CACHE = {}


def _abs_url(path):
    if not path or not isinstance(path, str):
        return ""
    if path.startswith("http://") or path.startswith("https://") or path.startswith("data:"):
        return path
    if path.startswith("/"):
        return API_BASE.rstrip("/") + path
    return ""


def _has_sips():
    return sys.platform == "darwin" and bool(Path("/usr/bin/sips").exists())


def _http_bytes(url, timeout=25):
    req = urllib.request.Request(url, headers={
        "User-Agent": "OpenChatDesktop/2.0 (macOS; native)",
        "bypass-tunnel-reminder": "1",
    })
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def _run_sips(args):
    try:
        subprocess.run(["/usr/bin/sips"] + [str(a) for a in args], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=20)
        return True
    except Exception:
        return False


def _make_photo_bytes(data, w, h, cover=False):
    """Turn image bytes into a tk.PhotoImage sized roughly to w x h."""
    tmpdir = tempfile.mkdtemp(prefix="ocimg")
    src = os.path.join(tmpdir, "img.bin")
    png = os.path.join(tmpdir, "img.png")
    with open(src, "wb") as f:
        f.write(data)
    if _has_sips():
        if cover:
            # crop to the target aspect ratio, then scale
            ok = _run_sips(["--resampleHeightWidthMax", max(w, h), "-s", "format", "png", src, "--out", png])
        else:
            ok = _run_sips(["--resampleHeightWidthMax", max(w, h), "-s", "format", "png", src, "--out", png])
        if ok and os.path.exists(png):
            try:
                return tk.PhotoImage(file=png)
            except Exception:
                pass
    try:
        return tk.PhotoImage(data=base64.b64encode(data).decode("ascii"))
    except Exception:
        return None


def _load_photo(widget, url, w, h, cover=False):
    """Return a tk.PhotoImage if cached; otherwise fetch in the background and call widget later."""
    url = _abs_url(url)
    if not url:
        return None
    key = (url, w, h, cover)
    if key in _PHOTO_CACHE:
        photo = _PHOTO_CACHE[key]
        return photo
    if key in _PHOTO_CACHE and _PHOTO_CACHE[key] is None:
        return None

    def work():
        try:
            if url.startswith("data:"):
                raw = base64.b64decode(url.split(",", 1)[1])
            else:
                raw = _http_bytes(url)
            photo = _make_photo_bytes(raw, w, h, cover)
            _PHOTO_CACHE[key] = photo
            if photo is not None and widget is not None:
                def apply():
                    try:
                        if widget.winfo_exists():
                            widget.configure(image=photo)
                            widget.image = photo
                    except Exception:
                        pass
                try:
                    widget.after(0, apply)
                except Exception:
                    pass
        except Exception:
            _PHOTO_CACHE[key] = None

    threading.Thread(target=work, daemon=True).start()
    return None


def _display_name(u):
    if not isinstance(u, dict):
        return "User"
    return u.get("displayName") or u.get("name") or u.get("username") or "User"


def _handle(u):
    if not isinstance(u, dict):
        return ""
    name = u.get("username") or u.get("tag") or ""
    return ("@" + name) if name else ""


def _fmt_date(ts):
    try:
        v = float(ts)
        if v > 1e11:
            v /= 1000.0
        return time.strftime("%B %d, %Y", time.localtime(v))
    except Exception:
        return ""


def _fmt_time(ts):
    try:
        v = float(ts)
        if v > 1e11:
            v /= 1000.0
        return time.strftime("%I:%M %p", time.localtime(v)).lstrip("0")
    except Exception:
        return ""


def _fmt_bytes(n):
    try:
        n = float(n)
    except Exception:
        return ""
    for unit in ("B", "KB", "MB", "GB"):
        if n < 1024 or unit == "GB":
            return ("%d %s" % (n, unit)) if unit == "B" else ("%.1f %s" % (n, unit))
        n /= 1024.0
    return ""


def _badges_for(u):
    out = []
    if not isinstance(u, dict):
        return out
    if u.get("isOwner"):
        out.append("OWNER")
    elif u.get("isAdmin"):
        out.append("ADMIN")
    if u.get("bugHunter"):
        out.append("BUG HUNTER")
    if u.get("isBot"):
        out.append("BOT")
    elif u.get("brand"):
        out.append("BRAND")
    if u.get("local"):
        out.append("LOCAL")
    return out


def _parse_hex(hexv, fallback="#7c5cff"):
    try:
        h = (hexv or fallback).lstrip("#")
        if len(h) == 3:
            h = "".join(c * 2 for c in h)
        return "#" + h[:6]
    except Exception:
        return fallback


def _blend(c1, c2, t):
    try:
        a = [int(c1[i:i + 2], 16) for i in (1, 3, 5)]
        b = [int(c2[i:i + 2], 16) for i in (1, 3, 5)]
        c = [max(0, min(255, int(a[i] + (b[i] - a[i]) * t))) for i in range(3)]
        return "#%02x%02x%02x" % tuple(c)
    except Exception:
        return c1


class ScrollFrame(tk.Frame):
    def __init__(self, parent, bg=BG):
        super().__init__(parent, bg=bg)
        self.canvas = tk.Canvas(self, bg=bg, highlightthickness=0, bd=0)
        self.sb = tk.Scrollbar(self, orient="vertical", command=self.canvas.yview)
        self.canvas.configure(yscrollcommand=self.sb.set)
        self.canvas.pack(side="left", fill="both", expand=True)
        self.sb.pack(side="right", fill="y")
        self.inner = tk.Frame(self.canvas, bg=bg)
        self.win = self.canvas.create_window((0, 0), window=self.inner, anchor="nw")
        self.inner.bind("<Configure>", self._on_inner)
        self.canvas.bind("<Configure>", self._on_canvas)
        self.canvas.bind("<Enter>", lambda *_: self.canvas.bind_all("<MouseWheel>", self._wheel))
        self.canvas.bind("<Leave>", lambda *_: self.canvas.unbind_all("<MouseWheel>"))

    def _on_inner(self, _e=None):
        try:
            self.canvas.configure(scrollregion=self.canvas.bbox("all"))
        except Exception:
            pass

    def _on_canvas(self, e):
        try:
            self.canvas.itemconfigure(self.win, width=e.width)
        except Exception:
            pass

    def _wheel(self, e):
        try:
            self.canvas.yview_scroll(int(-1 * (e.delta / 40)) if abs(e.delta) > 5 else (-1 if e.delta > 0 else 1), "units")
        except Exception:
            pass

    def clear(self):
        for c in self.inner.winfo_children():
            c.destroy()
        self._on_inner()

    def bottom(self):
        try:
            self.update_idletasks()
            self.canvas.configure(scrollregion=self.canvas.bbox("all"))
            self.canvas.yview_moveto(1.0)
        except Exception:
            pass


class CropWindow(tk.Toplevel):
    """Drag + zoom crop window. Uses macOS sips to render the final picture."""

    def __init__(self, parent, path, out_w, out_h, fmt, on_done, title="Crop picture"):
        super().__init__(parent)
        self.title(title)
        self.configure(bg=BG)
        self.resizable(False, False)
        self.transient(parent)
        self.grab_set()
        self.out_w, self.out_h, self.fmt, self.on_done = out_w, out_h, fmt, on_done
        self.path = path
        self.err = None
        self.photo = None
        self.iw = self.ih = 0
        try:
            img = tk.PhotoImage(file=path)
            # convert to PNG if sips can, so JPEG/WebP files work too
            if _has_sips():
                tmp = tempfile.mkdtemp(prefix="occrop")
                png = os.path.join(tmp, "src.png")
                if _run_sips(["-s", "format", "png", path, "--out", png]):
                    img = tk.PhotoImage(file=png)
            self.photo = img
            self.iw, self.ih = img.width(), img.height()
        except Exception as exc:
            self.err = str(exc)
        ratio = out_w / float(out_h)
        if ratio > 1.5:
            self.fw, self.fh = 500, int(500 / ratio)
        else:
            self.fw, self.fh = 340, int(340 / ratio)
        self.fw, self.fh = max(180, self.fw), max(160, self.fh)
        self.zoom = 1.0
        self.ox = 0.0
        self.oy = 0.0
        self._drag = None
        tk.Label(self, text="Drag the picture to move it. Use the slider to zoom.", bg=BG, fg=DIM, font=("Helvetica", 10)).pack(anchor="w", padx=14, pady=(12, 4))
        self.canvas = tk.Canvas(self, width=self.fw, height=self.fh, bg="#0b0d12", highlightthickness=2, highlightbackground=ACCENT)
        self.canvas.pack(padx=14)
        self.canvas.bind("<ButtonPress-1>", self._press)
        self.canvas.bind("<B1-Motion>", self._move)
        self.scale = tk.Scale(self, from_=1.0, to=3.0, resolution=0.02, orient="horizontal", bg=BG, fg=TEXT, highlightthickness=0, troughcolor=CARD, activebackground=ACCENT, command=self._zoom)
        self.scale.pack(fill="x", padx=14, pady=(8, 2))
        row = tk.Frame(self, bg=BG)
        row.pack(fill="x", padx=14, pady=10)
        tk.Button(row, text="Reset", command=self._reset, bg=CARD, fg=TEXT, relief="flat", padx=10, pady=5).pack(side="left")
        tk.Button(row, text="Use picture", command=self._confirm, bg=ACCENT, fg="white", relief="flat", padx=12, pady=5).pack(side="right")
        tk.Button(row, text="Cancel", command=self.destroy, bg=CARD, fg=TEXT, relief="flat", padx=10, pady=5).pack(side="right", padx=6)
        if self.err:
            tk.Label(self, text="Could not open that image: " + self.err, bg=BG, fg=RED, wraplength=460, justify="left").pack(padx=14, pady=6)

    def _maximize(self):
        return self.canvas.winfo_width() > 1 and self.canvas.winfo_height() > 1

    def _base(self):
        w = self.canvas.winfo_width() if self.canvas.winfo_width() > 1 else self.fw
        h = self.canvas.winfo_height() if self.canvas.winfo_height() > 1 else self.fh
        return max(w / float(max(1, self.iw)), h / float(max(1, self.ih)))

    def _s(self):
        return self._base() * self.zoom

    def _clamp(self):
        w = self.canvas.winfo_width() if self.canvas.winfo_width() > 1 else self.fw
        h = self.canvas.winfo_height() if self.canvas.winfo_height() > 1 else self.fh
        s = self._s()
        dw, dh = self.iw * s, self.ih * s
        self.ox = (w - dw) / 2.0 if dw <= w else min(0.0, max(w - dw, self.ox))
        self.oy = (h - dh) / 2.0 if dh <= h else min(0.0, max(h - dh, self.oy))

    def _redraw(self):
        self.canvas.delete("all")
        if self.photo is None:
            return
        if not hasattr(self, "_first"):
            self._first = True
            self._reset()
            return
        s = self._s()
        if s == 0:
            return
        try:
            if abs(s - 1.0) < 0.02:
                img = self.photo
            else:
                if s > 1.0:
                    img = self.photo.zoom(int(round(s)), int(round(s)))
                else:
                    f = int(round(1.0 / s))
                    img = self.photo.subsample(max(1, f), max(1, f))
            self._shown = img
            self.canvas.create_image(self.ox, self.oy, anchor="nw", image=img)
        except Exception:
            pass

    def _reset(self):
        w = self.canvas.winfo_width() if self.canvas.winfo_width() > 1 else self.fw
        h = self.canvas.winfo_height() if self.canvas.winfo_height() > 1 else self.fh
        self.zoom = 1.0
        self.ox = (w - self.iw * self._base()) / 2.0
        self.oy = (h - self.ih * self._base()) / 2.0
        self._clamp()
        try:
            self.scale.set(1.0)
        except Exception:
            pass
        self._redraw()

    def _zoom(self, val):
        try:
            new = float(val)
        except Exception:
            return
        old = self.zoom or 1.0
        cx = (self.canvas.winfo_width() if self.canvas.winfo_width() > 1 else self.fw) / 2.0
        cy = (self.canvas.winfo_height() if self.canvas.winfo_height() > 1 else self.fh) / 2.0
        ix = (cx - self.ox) / old
        iy = (cy - self.oy) / old
        self.zoom = new
        self.ox = cx - ix * new
        self.oy = cy - iy * new
        self._clamp()
        self._redraw()

    def _press(self, e):
        self._drag = (e.x, e.y)

    def _move(self, e):
        if not self._drag:
            return
        dx, dy = e.x - self._drag[0], e.y - self._drag[1]
        self._drag = (e.x, e.y)
        self.ox += dx
        self.oy += dy
        self._clamp()
        self._redraw()

    def _confirm(self):
        if self.photo is None:
            self.on_done(None, "Could not read the image.")
            self.destroy()
            return
        if not _has_sips():
            self.on_done(None, "Picture cropping needs macOS sips on this build.")
            self.destroy()
            return
        w = self.canvas.winfo_width() if self.canvas.winfo_width() > 1 else self.fw
        h = self.canvas.winfo_height() if self.canvas.winfo_height() > 1 else self.fh
        s = self._s()
        sx = int(round(-self.ox / s))
        sy = int(round(-self.oy / s))
        sw = int(round(w / s))
        sh = int(round(h / s))
        sx = max(0, min(sx, self.iw - 1))
        sy = max(0, min(sy, self.ih - 1))
        sw = max(1, min(sw, self.iw - sx))
        sh = max(1, min(sh, self.ih - sy))
        tmp = tempfile.mkdtemp(prefix="occrop")
        tmp1 = os.path.join(tmp, "crop.png")
        tmp2 = os.path.join(tmp, "out.bin")
        ok = _run_sips(["-s", "format", "png", self.path, "--out", os.path.join(tmp, "src.png")])
        srcpng = os.path.join(tmp, "src.png") if ok else self.path
        ok1 = _run_sips(["-c", sh, sw, "--cropOffset", sy, sx, srcpng, "--out", tmp1])
        ok2 = ok1 and _run_sips(["-z", self.out_h, self.out_w, tmp1, "--out", tmp2])
        if self.fmt == "jpeg":
            ok3 = ok2 and _run_sips(["-s", "format", "jpeg", "-s", "formatOptions", 86, tmp2, "--out", os.path.join(tmp, "out.jpg")])
            outfile = os.path.join(tmp, "out.jpg")
            mime = "jpeg"
        else:
            ok3 = ok2 and _run_sips(["-s", "format", "png", tmp2, "--out", os.path.join(tmp, "out.png")])
            outfile = os.path.join(tmp, "out.png")
            mime = "png"
        if not ok3 or not os.path.exists(outfile):
            self.on_done(None, "Could not crop the image.")
            self.destroy()
            return
        try:
            with open(outfile, "rb") as f:
                data = f.read()
            url = "data:image/%s;base64,%s" % (mime, base64.b64encode(data).decode("ascii"))
        except Exception as exc:
            self.on_done(None, str(exc))
        else:
            self.on_done(url, None)
        self.destroy()


class ProfileWindow(tk.Toplevel):
    def __init__(self, main, user):
        super().__init__(main.frame)
        self.main = main
        self.user = user or {}
        self.title(_display_name(self.user))
        self.configure(bg=BG)
        self.geometry("420x560")
        self.transient(main.frame.winfo_toplevel())
        outer = ScrollFrame(self, bg=BG)
        outer.pack(fill="both", expand=True)
        box = outer.inner
        banner = tk.Canvas(box, height=110, bg=ACCENT, highlightthickness=0)
        banner.pack(fill="x")
        banner_url = _abs_url(self.user.get("bannerImage"))
        if banner_url:
            ph = _load_photo(banner, banner_url, 420, 110, cover=True)
            if ph is not None:
                banner.create_image(0, 0, anchor="nw", image=ph)
                banner.image = ph
            def draw_banner(_e=None, b=banner, u=banner_url):
                ph2 = _load_photo(b, u, max(1, b.winfo_width()), 110, cover=True)
                if ph2 is not None:
                    b.delete("all")
                    b.create_image(0, 0, anchor="nw", image=ph2)
                    b.image = ph2
            banner.bind("<Configure>", draw_banner)
        else:
            c1 = _parse_hex(self.user.get("banner"), main.prefs.get("accentHex", ACCENT))
            c2 = _parse_hex(main.prefs.get("accentHex", ACCENT), "#4f8cff")
            def draw_grad():
                try:
                    w = banner.winfo_width() or 420
                    banner.delete("all")
                    for x in range(0, w, 4):
                        banner.create_rectangle(x, 0, x + 4, 110, fill=_blend(c1, c2, x / float(w)), outline="")
                except Exception:
                    pass
            banner.bind("<Configure>", lambda *_: draw_grad())
            banner.after(60, draw_grad)

        body = tk.Frame(box, bg=BG)
        body.pack(fill="x", padx=16, pady=12)
        head = tk.Frame(body, bg=BG)
        head.pack(fill="x")
        av = tk.Label(head, text=initial_of(self.user.get("username")), bg=ACCENT, fg="white", font=("Helvetica", 24, "bold"), width=3, height=1)
        av.pack(side="left")
        av_url = _abs_url(self.user.get("avatar"))
        if av_url:
            ph = _load_photo(av, av_url, 70, 70)
            if ph is not None:
                av.configure(image=ph, text="")
                av.image = ph
        names = tk.Frame(head, bg=BG)
        names.pack(side="left", padx=12, anchor="w")
        row = tk.Frame(names, bg=BG)
        row.pack(anchor="w")
        tk.Label(row, text=_display_name(self.user), bg=BG, fg=TEXT, font=("Helvetica", 17, "bold")).pack(side="left")
        for badge in _badges_for(self.user):
            tk.Label(row, text=badge, bg=ACCENT, fg="white", font=("Helvetica", 8, "bold"), padx=4, pady=1).pack(side="left", padx=3)
        tk.Label(names, text=_handle(self.user), bg=BG, fg=DIM, font=("Helvetica", 10)).pack(anchor="w")
        status = self.user.get("status") or "online"
        st_text = "● " + status.capitalize()
        if self.user.get("customStatus"):
            st_text += "  · " + str(self.user.get("customStatus"))
        tk.Label(names, text=st_text, bg=BG, fg=STATUS_COLORS.get(status, GREEN), font=("Helvetica", 10)).pack(anchor="w")
        if self.user.get("playingGame"):
            tk.Label(body, text="🎮 Playing " + str(self.user.get("playingGame")), bg=CARD, fg=TEXT, anchor="w", padx=10, pady=6, font=("Helvetica", 10)).pack(fill="x", pady=(10, 0))
        if self.user.get("bio"):
            tk.Label(body, text="ABOUT ME", bg=BG, fg=DIM, font=("Helvetica", 8, "bold")).pack(anchor="w", pady=(12, 0))
            tk.Label(body, text=str(self.user.get("bio")), bg=BG, fg=TEXT, justify="left", wraplength=370, anchor="w", font=("Helvetica", 11)).pack(anchor="w", pady=(2, 0))
        tk.Label(body, text="MEMBER SINCE", bg=BG, fg=DIM, font=("Helvetica", 8, "bold")).pack(anchor="w", pady=(12, 0))
        tk.Label(body, text=_fmt_date(self.user.get("createdAt")), bg=BG, fg=DIM, font=("Helvetica", 10)).pack(anchor="w")

        actions = tk.Frame(body, bg=BG)
        actions.pack(fill="x", pady=(14, 0))
        is_self = (main.user or {}).get("id") == self.user.get("id")
        fdata = main.friends or {}
        is_friend = any(u.get("id") == self.user.get("id") for u in fdata.get("friends") or [])
        is_incoming = any(u.get("id") == self.user.get("id") for u in fdata.get("incoming") or [])
        is_outgoing = any(u.get("id") == self.user.get("id") for u in fdata.get("outgoing") or [])
        if is_self:
            tk.Button(actions, text="Edit profile", command=lambda: (self.destroy(), main.open_settings("profile")), bg=ACCENT, fg="white", relief="flat", padx=12, pady=6).pack(side="left", expand=True, fill="x")
        else:
            tk.Button(actions, text="Message", command=lambda: (self.destroy(), main.open_dm(self.user)), bg=ACCENT, fg="white", relief="flat", padx=12, pady=6).pack(side="left", expand=True, fill="x", padx=(0, 4))
            if is_friend:
                tk.Button(actions, text="Remove friend", command=lambda: (self.destroy(), main.friend_action("remove", self.user)), bg=CARD, fg=TEXT, relief="flat", padx=12, pady=6).pack(side="left", expand=True, fill="x", padx=(4, 0))
            elif is_incoming:
                tk.Button(actions, text="Accept request", command=lambda: (self.destroy(), main.friend_action("accept", self.user)), bg=ACCENT, fg="white", relief="flat", padx=12, pady=6).pack(side="left", expand=True, fill="x", padx=(4, 0))
            elif is_outgoing:
                tk.Button(actions, text="Request sent", state="disabled", bg=CARD, fg=DIM, relief="flat", padx=12, pady=6).pack(side="left", expand=True, fill="x", padx=(4, 0))
            else:
                tk.Button(actions, text="Add friend", command=lambda: (self.destroy(), main.friend_action("add", self.user)), bg=CARD, fg=TEXT, relief="flat", padx=12, pady=6).pack(side="left", expand=True, fill="x", padx=(4, 0))


def _profile_editor_panel(main, parent, on_saved=None):
    outer = ScrollFrame(parent, bg=BG)
    box = outer.inner
    box.configure(padx=18, pady=14)
    me = main.user or {}
    note = tk.Label(box, text="", bg=BG, fg=DIM, anchor="w", wraplength=480, justify="left")
    def set_note(text, ok=True):
        try:
            note.configure(text=text, fg=GREEN if ok else RED)
        except Exception:
            pass
    tk.Label(box, text="Profile", bg=BG, fg=TEXT, font=("Helvetica", 15, "bold")).pack(anchor="w")

    # avatar + banner previews
    prev = tk.Frame(box, bg=BG)
    prev.pack(fill="x", pady=8)
    av_holder = tk.Frame(prev, bg=BG)
    av_holder.pack(side="left", padx=(0, 12))
    ban_holder = tk.Frame(prev, bg=BG)
    ban_holder.pack(side="left", fill="x", expand=True)

    def refresh_prev():
        for c in av_holder.winfo_children():
            c.destroy()
        av = tk.Label(av_holder, text=initial_of(main.user.get("username")), bg=ACCENT, fg="white", font=("Helvetica", 20, "bold"), width=3, height=1)
        av.pack()
        u = _abs_url(main.user.get("avatar"))
        if u:
            ph = _load_photo(av, u, 64, 64)
            if ph is not None:
                av.configure(image=ph, text="")
                av.image = ph
        for c in ban_holder.winfo_children():
            c.destroy()
        b = tk.Canvas(ban_holder, height=84, bg=CARD, highlightthickness=1, highlightbackground=BORDER)
        b.pack(fill="x")
        bu = _abs_url(main.user.get("bannerImage"))
        if bu:
            ph = _load_photo(b, bu, 300, 84, cover=True)
            if ph is not None:
                b.create_image(0, 0, anchor="nw", image=ph)
                b.image = ph
        else:
            c1 = _parse_hex(main.user.get("banner"), main.prefs.get("accentHex", ACCENT))
            c2 = _parse_hex(main.prefs.get("accentHex", ACCENT), "#4f8cff")
            def draw(_e=None):
                w = b.winfo_width() or 300
                b.delete("all")
                for x in range(0, w, 4):
                    b.create_rectangle(x, 0, x + 4, 84, fill=_blend(c1, c2, x / float(w)), outline="")
            b.bind("<Configure", draw)
            b.after(50, draw)
    refresh_prev()

    def do_upload(kind, data_url, err):
        if err or not data_url:
            set_note(err or "Could not read image.", False)
            return
        def work():
            try:
                res = main.api.upload_avatar(data_url) if kind == "avatar" else main.api.upload_banner(data_url)
                main.run_async(lambda: on_upload_ok(kind, res))
            except Exception as exc:
                main.root.after(0, lambda: set_note(str(exc), False))
        threading.Thread(target=work, daemon=True).start()

    def on_upload_ok(kind, res):
        user = (res or {}).get("user")
        if user:
            main.user = user
            main.app.update_account(user)
            main.remember([user])
        refresh_prev()
        set_note("Profile picture updated." if kind == "avatar" else "Banner updated.")
        main.refresh_all_ui()
        if on_saved:
            on_saved()

    def pick_avatar():
        path = filedialog.askopenfilename(parent=parent, title="Choose profile picture", filetypes=[("Images", "*.png *.jpg *.jpeg *.webp *.gif")])
        if path:
            CropWindow(parent, path, 256, 256, "png", lambda d, e: do_upload("avatar", d, e), "Crop profile picture")

    def pick_banner():
        path = filedialog.askopenfilename(parent=parent, title="Choose banner", filetypes=[("Images", "*.png *.jpg *.jpeg *.webp *.gif")])
        if path:
            CropWindow(parent, path, 960, 320, "jpeg", lambda d, e: do_upload("banner", d, e), "Crop banner")

    def remove_pic(kind):
        def work():
            try:
                res = main.api.upload_avatar(None) if kind == "avatar" else main.api.upload_banner(None)
                main.root.after(0, lambda: on_upload_ok(kind, res))
            except Exception as exc:
                main.root.after(0, lambda: set_note(str(exc), False))
        threading.Thread(target=work, daemon=True).start()

    btns = tk.Frame(box, bg=BG)
    btns.pack(fill="x", pady=(0, 8))
    for label, cb in [("Change picture", pick_avatar), ("Remove picture", lambda: remove_pic("avatar")), ("Change banner", pick_banner), ("Remove banner", lambda: remove_pic("banner"))]:
        tk.Button(btns, text=label, command=cb, bg=CARD, fg=TEXT, relief="flat", padx=8, pady=5, font=("Helvetica", 9, "bold")).pack(side="left", padx=(0, 6))

    fields = {}
    def add_field(label, key, value, placeholder=""):
        tk.Label(box, text=label.upper(), bg=BG, fg=DIM, font=("Helvetica", 8, "bold")).pack(anchor="w", pady=(6, 1))
        e = tk.Entry(box, bg=CARD, fg=TEXT, insertbackground=ACCENT, relief="flat", highlightthickness=1, highlightbackground=BORDER, highlightcolor=ACCENT)
        e.insert(0, str(value or ""))
        e.pack(fill="x", ipady=5)
        fields[key] = e
    add_field("Display name", "displayName", me.get("displayName"))
    add_field("Username", "username", me.get("username"))
    add_field("Bio", "bio", me.get("bio"))
    add_field("Custom status", "customStatus", me.get("customStatus"))

    tk.Label(box, text="STATUS", bg=BG, fg=DIM, font=("Helvetica", 8, "bold")).pack(anchor="w", pady=(8, 1))
    status_var = tk.StringVar(value=me.get("status") if me.get("status") in STATUSES else "online")
    ttk.Combobox(box, textvariable=status_var, values=STATUSES, state="readonly", width=16).pack(anchor="w")

    tk.Label(box, text="BANNER COLOR (HEX)", bg=BG, fg=DIM, font=("Helvetica", 8, "bold")).pack(anchor="w", pady=(8, 1))
    color_row = tk.Frame(box, bg=BG)
    color_row.pack(fill="x")
    color_entry = tk.Entry(color_row, bg=CARD, fg=TEXT, insertbackground=ACCENT, relief="flat", highlightthickness=1, highlightbackground=BORDER)
    color_entry.insert(0, str(me.get("banner") or ""))
    color_entry.pack(side="left", fill="x", expand=True, ipady=5)
    for _n, hx in PRESETS:
        tk.Button(color_row, text="", command=lambda h=hx: (color_entry.delete(0, "end"), color_entry.insert(0, h)), bg=hx, width=2, relief="flat").pack(side="left", padx=2)

    tk.Label(box, text="AVATAR RING", bg=BG, fg=DIM, font=("Helvetica", 8, "bold")).pack(anchor="w", pady=(8, 1))
    ring_var = tk.StringVar(value=me.get("avatarOutline") if me.get("avatarOutline") in RING_STYLES else "none")
    ttk.Combobox(box, textvariable=ring_var, values=RING_STYLES, state="readonly", width=16).pack(anchor="w")

    note.pack(anchor="w", pady=(8, 2))

    def save():
        body = {
            "displayName": fields["displayName"].get().strip(),
            "username": fields["username"].get().strip(),
            "bio": fields["bio"].get().strip(),
            "customStatus": fields["customStatus"].get().strip(),
            "status": status_var.get() or "online",
            "avatarOutline": ring_var.get() or "none",
        }
        hv = color_entry.get().strip()
        body["banner"] = hv if hv else None
        def work():
            try:
                res = main.api.update_profile(body)
                user = (res or {}).get("user")
                if user:
                    main.user = user
                    main.app.update_account(user)
                    main.remember([user])
                main.run_async(lambda: (set_note("Profile saved."), refresh_prev(), main.refresh_all_ui(), on_saved() if on_saved else None))
            except Exception as exc:
                main.root.after(0, lambda: set_note(str(exc), False))
        threading.Thread(target=work, daemon=True).start()

    tk.Button(box, text="Save changes", command=save, bg=ACCENT, fg="white", relief="flat", padx=14, pady=7, font=("Helvetica", 10, "bold")).pack(anchor="w", pady=(4, 6))
    tk.Label(box, text="Avatar and banner pictures save right away. Other fields save when you press Save changes.", bg=BG, fg=DIM, wraplength=420, justify="left", font=("Helvetica", 8)).pack(anchor="w")
    return outer


class SettingsWindow(tk.Toplevel):
    def __init__(self, main, page="account"):
        super().__init__(main.frame)
        self.main = main
        self.title("Settings")
        self.configure(bg=BG)
        self.geometry("840x600")
        self.transient(main.frame.winfo_toplevel())
        root = tk.Frame(self, bg=BG)
        root.pack(fill="both", expand=True)
        side = tk.Frame(root, bg=PANEL, width=190)
        side.pack(side="left", fill="y")
        side.pack_propagate(False)
        self.content = tk.Frame(root, bg=BG)
        self.content.pack(side="left", fill="both", expand=True)
        self.nav = {}
        for key, label in [("account", "My Account"), ("profile", "Edit Profile"), ("appearance", "Appearance"), ("notifications", "Notifications"), ("bots", "Bots & Brand"), ("about", "About")]:
            b = tk.Button(side, text=label, anchor="w", command=lambda k=key: self.show_page(k), bg=PANEL, fg=TEXT, activebackground=CARD, activeforeground=TEXT, relief="flat", padx=16, pady=8, font=("Helvetica", 11, "bold"))
            b.pack(fill="x", padx=8, pady=2)
            self.nav[key] = b
        self.show_page(page)

    def show_page(self, key):
        if key not in self.nav:
            key = "account"
        for k, b in self.nav.items():
            b.configure(bg=CARD if k == key else PANEL)
        for c in self.content.winfo_children():
            c.destroy()
        if key == "account":
            self.page_account()
        elif key == "profile":
            _profile_editor_panel(self.main, self.content).pack(fill="both", expand=True)
        elif key == "appearance":
            self.page_appearance()
        elif key == "notifications":
            self.page_notifications()
        elif key == "bots":
            self.page_bots()
        elif key == "about":
            self.page_about()

    def page_account(self):
        c = self.content
        wrap = ScrollFrame(c, bg=BG)
        wrap.pack(fill="both", expand=True)
        box = wrap.inner
        box.configure(padx=18, pady=14)
        me = self.main.user or {}
        tk.Label(box, text="My Account", bg=BG, fg=TEXT, font=("Helvetica", 15, "bold")).pack(anchor="w")
        card = tk.Frame(box, bg=CARD, highlightbackground=BORDER, highlightthickness=1)
        card.pack(fill="x", pady=10)
        av = tk.Label(card, text=initial_of(me.get("username")), bg=ACCENT, fg="white", font=("Helvetica", 16, "bold"), width=3, height=1)
        av.pack(side="left", padx=10, pady=10)
        u = _abs_url(me.get("avatar"))
        if u:
            ph = _load_photo(av, u, 56, 56)
            if ph is not None:
                av.configure(image=ph, text="")
                av.image = ph
        names = tk.Frame(card, bg=CARD)
        names.pack(side="left", anchor="w")
        tk.Label(names, text=_display_name(me), bg=CARD, fg=TEXT, font=("Helvetica", 13, "bold")).pack(anchor="w")
        tk.Label(names, text=_handle(me), bg=CARD, fg=DIM, font=("Helvetica", 10)).pack(anchor="w")
        tk.Label(names, text="Member since " + _fmt_date(me.get("createdAt")), bg=CARD, fg=DIM, font=("Helvetica", 9)).pack(anchor="w")
        tk.Button(box, text="Edit profile", command=lambda: self.show_page("profile"), bg=ACCENT, fg="white", relief="flat", padx=12, pady=6).pack(anchor="w", pady=4)
        tk.Label(box, text="SWITCH ACCOUNT", bg=BG, fg=DIM, font=("Helvetica", 8, "bold")).pack(anchor="w", pady=(12, 2))
        cfg = load_config()
        for acc in cfg.get("accounts") or []:
            row = tk.Frame(box, bg=CARD)
            row.pack(fill="x", pady=2)
            tk.Label(row, text="%s  (@%s)" % (acc.get("displayName") or acc.get("username") or "Account", acc.get("username") or ""), bg=CARD, fg=TEXT, anchor="w").pack(side="left", padx=10, pady=6)
            if acc.get("token") == cfg.get("token"):
                tk.Label(row, text="Current", bg=CARD, fg=GREEN, font=("Helvetica", 9, "bold")).pack(side="right", padx=10)
            else:
                tk.Button(row, text="Switch", command=lambda t=acc.get("token"): (self.destroy(), self.main.app.switch_account(t)), bg=PANEL, fg=TEXT, relief="flat", padx=8, pady=3).pack(side="right", padx=6, pady=4)
        tk.Button(box, text="Add another account", command=lambda: (self.destroy(), self.main.app.add_account()), bg=CARD, fg=TEXT, relief="flat", padx=12, pady=6).pack(anchor="w", pady=(8, 2))
        tk.Button(box, text="Log out", command=lambda: (self.destroy(), self.main.logout()), bg=CARD, fg=RED, relief="flat", padx=12, pady=6).pack(anchor="w", pady=2)

    def page_appearance(self):
        c = self.content
        wrap = ScrollFrame(c, bg=BG)
        wrap.pack(fill="both", expand=True)
        box = wrap.inner
        box.configure(padx=18, pady=14)
        tk.Label(box, text="Appearance", bg=BG, fg=TEXT, font=("Helvetica", 15, "bold")).pack(anchor="w")
        tk.Label(box, text="ACCENT COLOR", bg=BG, fg=DIM, font=("Helvetica", 8, "bold")).pack(anchor="w", pady=(12, 4))
        row = tk.Frame(box, bg=BG)
        row.pack(anchor="w")
        for name, hx in PRESETS:
            tk.Button(row, text="", width=3, bg=hx, relief="flat", command=lambda h=hx: self.set_accent(h)).pack(side="left", padx=3)
        crow = tk.Frame(box, bg=BG)
        crow.pack(anchor="w", pady=8)
        e = tk.Entry(crow, bg=CARD, fg=TEXT, insertbackground=ACCENT, relief="flat", highlightthickness=1, highlightbackground=BORDER, width=10)
        e.pack(side="left", ipady=4)
        tk.Button(crow, text="Apply custom hex", command=lambda: self.set_accent(e.get().strip()), bg=CARD, fg=TEXT, relief="flat", padx=8, pady=4).pack(side="left", padx=8)
        tk.Label(box, text="BEHAVIOR", bg=BG, fg=DIM, font=("Helvetica", 8, "bold")).pack(anchor="w", pady=(10, 2))
        for label, key, default in [("Animations", "anim", True), ("Compact chat spacing", "compact", False), ("Hide member list", "hideMembers", False)]:
            var = tk.BooleanVar(value=bool(self.main.prefs.get(key, default)))
            def changed(k=key, v=var):
                self.main.set_pref(k, bool(v.get()))
            tk.Checkbutton(box, text=label, variable=var, command=changed, bg=BG, fg=TEXT, selectcolor=CARD, activebackground=BG, activeforeground=TEXT, highlightthickness=0).pack(anchor="w", pady=1)

    def set_accent(self, hx):
        if not hx or len(hx) != 7 or not hx.startswith("#"):
            messagebox.showerror("OpenChat", "Use a hex color like #7c5cff.", parent=self)
            return
        self.main.set_pref("accentHex", hx)
        self.main.apply_accent(hx)
        self.show_page("appearance")

    def page_notifications(self):
        c = self.content
        wrap = ScrollFrame(c, bg=BG)
        wrap.pack(fill="both", expand=True)
        box = wrap.inner
        box.configure(padx=18, pady=14)
        head = tk.Frame(box, bg=BG)
        head.pack(fill="x")
        tk.Label(head, text="Notifications", bg=BG, fg=TEXT, font=("Helvetica", 15, "bold")).pack(side="left")
        def mark_all():
            def work():
                try:
                    self.main.api.read_all_notifications()
                except Exception:
                    pass
                self.main.root.after(0, lambda: (self.main.refresh_notifications_local(), self.show_page("notifications")))
            threading.Thread(target=work, daemon=True).start()
        def clear_all():
            def work():
                try:
                    self.main.api.clear_notifications()
                except Exception:
                    pass
                self.main.root.after(0, lambda: (self.main.notifications.clear(), self.main.refresh_header(), self.show_page("notifications")))
            threading.Thread(target=work, daemon=True).start()
        tk.Button(head, text="Mark all read", command=mark_all, bg=CARD, fg=TEXT, relief="flat", padx=8, pady=4).pack(side="right", padx=4)
        tk.Button(head, text="Clear all", command=clear_all, bg=CARD, fg=TEXT, relief="flat", padx=8, pady=4).pack(side="right")
        items = self.main.notifications or []
        if not items:
            tk.Label(box, text="No notifications yet.", bg=BG, fg=DIM).pack(anchor="w", pady=10)
        for n in items:
            card = tk.Frame(box, bg=CARD)
            card.pack(fill="x", pady=2)
            title = ("● " if not n.get("read") else "") + str(n.get("title") or n.get("type") or "Notification")
            tk.Label(card, text=title, bg=CARD, fg=TEXT, anchor="w", font=("Helvetica", 10, "bold")).pack(anchor="w", padx=10, pady=(6, 0))
            if n.get("body"):
                tk.Label(card, text=str(n.get("body")), bg=CARD, fg=DIM, anchor="w", justify="left", wraplength=520, font=("Helvetica", 9)).pack(anchor="w", padx=10)
            tk.Label(card, text=_fmt_time(n.get("ts") or n.get("createdAt")), bg=CARD, fg=DIM, anchor="w", font=("Helvetica", 8)).pack(anchor="w", padx=10, pady=(0, 6))

    def page_bots(self):
        c = self.content
        wrap = ScrollFrame(c, bg=BG)
        wrap.pack(fill="both", expand=True)
        box = wrap.inner
        box.configure(padx=18, pady=14)
        tk.Label(box, text="Bots & Brand accounts", bg=BG, fg=TEXT, font=("Helvetica", 15, "bold")).pack(anchor="w")
        tk.Label(box, text="Bots and brand accounts are linked to your account. Switch to them from here.", bg=BG, fg=DIM, wraplength=520, justify="left", font=("Helvetica", 9)).pack(anchor="w", pady=(2, 8))
        list_box = tk.Frame(box, bg=BG)
        list_box.pack(fill="x")
        def load():
            def work():
                try:
                    res = self.main.api.bots()
                except Exception as exc:
                    self.main.root.after(0, lambda: self.main.toast(str(exc), True))
                    return
                self.main.root.after(0, lambda: render((res or {}).get("bots") or []))
            threading.Thread(target=work, daemon=True).start()
        def render(bots):
            for w in list_box.winfo_children():
                w.destroy()
            for b in bots:
                row = tk.Frame(list_box, bg=CARD)
                row.pack(fill="x", pady=2)
                kind = "BOT" if b.get("isBot") else "BRAND"
                tk.Label(row, text="%s  (@%s) · %s" % (b.get("name") or b.get("tag"), b.get("tag"), kind), bg=CARD, fg=TEXT, anchor="w").pack(side="left", padx=10, pady=6)
                def switch(bid=b.get("id")):
                    def w():
                        try:
                            res = self.main.api.bot_signin(bid)
                            tok = (res or {}).get("token")
                            if tok:
                                self.main.root.after(0, lambda: (self.destroy(), self.main.app.switch_account(tok)))
                        except Exception as exc:
                            self.main.root.after(0, lambda: self.main.toast(str(exc), True))
                    threading.Thread(target=w, daemon=True).start()
                tk.Button(row, text="Switch", command=switch, bg=PANEL, fg=TEXT, relief="flat", padx=8, pady=3).pack(side="right", padx=4)
                def delete(bid=b.get("id")):
                    def w():
                        try:
                            self.main.api.delete_bot(bid)
                        except Exception:
                            pass
                        self.main.root.after(0, lambda: (self.main.toast("Deleted."), load()))
                    threading.Thread(target=w, daemon=True).start()
                tk.Button(row, text="Delete", command=delete, bg=PANEL, fg=RED, relief="flat", padx=8, pady=3).pack(side="right", padx=4)
                tk.Button(row, text="Copy token", command=lambda b_=b: self.main.copy_text(str(b_.get("token") or "")), bg=PANEL, fg=TEXT, relief="flat", padx=8, pady=3).pack(side="right", padx=4)
        tk.Label(box, text="CREATE", bg=BG, fg=DIM, font=("Helvetica", 8, "bold")).pack(anchor="w", pady=(12, 2))
        form = tk.Frame(box, bg=BG)
        form.pack(fill="x")
        kind_var = tk.StringVar(value="bot")
        ttk.Combobox(form, textvariable=kind_var, values=["bot", "brand"], state="readonly", width=7).pack(side="left", padx=(0, 4))
        tag_e = tk.Entry(form, bg=CARD, fg=TEXT, insertbackground=ACCENT, relief="flat", highlightthickness=1, highlightbackground=BORDER)
        tag_e.pack(side="left", padx=4, ipady=4)
        tag_e.insert(0, "tag")
        name_e = tk.Entry(form, bg=CARD, fg=TEXT, insertbackground=ACCENT, relief="flat", highlightthickness=1, highlightbackground=BORDER)
        name_e.pack(side="left", padx=4, ipady=4, fill="x", expand=True)
        name_e.insert(0, "Display name")
        def create():
            tag = tag_e.get().strip()
            name = name_e.get().strip() or tag
            if not tag:
                return
            def w():
                try:
                    self.main.api.create_bot(tag, name, kind_var.get() == "bot")
                except Exception as exc:
                    self.main.root.after(0, lambda: self.main.toast(str(exc), True))
                    return
                self.main.root.after(0, lambda: (self.main.toast("Created."), load()))
            threading.Thread(target=w, daemon=True).start()
        tk.Button(form, text="Create", command=create, bg=ACCENT, fg="white", relief="flat", padx=10, pady=4).pack(side="left", padx=4)
        load()

    def page_about(self):
        c = self.content
        box = tk.Frame(c, bg=BG)
        box.pack(fill="both", expand=True, padx=18, pady=14)
        tk.Label(box, text="About OpenChat", bg=BG, fg=TEXT, font=("Helvetica", 15, "bold")).pack(anchor="w")
        tk.Label(box, text="OpenChat Desktop 2.0 (macOS native, Tk). No browser view: this app talks only to the OpenChat HTTP API.", bg=BG, fg=DIM, wraplength=520, justify="left").pack(anchor="w", pady=6)
        tk.Label(box, text="API: " + API_BASE, bg=BG, fg=DIM, font=("Helvetica", 9)).pack(anchor="w")


class GifWindow(tk.Toplevel):
    def __init__(self, main):
        super().__init__(main.frame)
        self.main = main
        self.title("GIFs")
        self.configure(bg=BG)
        self.geometry("400x440")
        self.transient(main.frame.winfo_toplevel())
        top = tk.Frame(self, bg=BG)
        top.pack(fill="x", padx=10, pady=8)
        self.search = tk.Entry(top, bg=CARD, fg=TEXT, insertbackground=ACCENT, relief="flat", highlightthickness=1, highlightbackground=BORDER)
        self.search.pack(side="left", fill="x", expand=True, ipady=4)
        self.search.bind("<Return>", lambda *_: self.do_search())
        tk.Button(top, text="Search", command=self.do_search, bg=ACCENT, fg="white", relief="flat", padx=10, pady=4).pack(side="left", padx=(6, 0))
        self.listbox = tk.Listbox(self, bg=BG, fg=TEXT, selectbackground=CARD, selectforeground=TEXT, relief="flat", highlightthickness=0, activestyle="none", font=("Helvetica", 11))
        self.listbox.pack(fill="both", expand=True, padx=10, pady=(0, 8))
        self.listbox.bind("<Double-Button-1>", lambda *_: self.pick())
        self.gifs = []
        self.load_premade()

    def show_gifs(self, gifs):
        self.gifs = gifs
        self.listbox.delete(0, "end")
        for g in gifs:
            self.listbox.insert("end", "%s  ·  %s" % (g.get("label") or "GIF", g.get("id") or ""))

    def load_premade(self):
        def w():
            try:
                res = self.main.api.giphy_premade()
                self.main.root.after(0, lambda: self.show_gifs((res or {}).get("gifs") or []))
            except Exception as exc:
                self.main.root.after(0, lambda: self.main.toast(str(exc), True))
        threading.Thread(target=w, daemon=True).start()

    def do_search(self):
        q = self.search.get().strip()
        if not q:
            self.load_premade()
            return
        def w():
            try:
                res = self.main.api.giphy_search(q, 0)
                self.main.root.after(0, lambda: self.show_gifs((res or {}).get("gifs") or []))
            except Exception as exc:
                self.main.root.after(0, lambda: self.main.toast(str(exc), True))
        threading.Thread(target=w, daemon=True).start()

    def pick(self):
        sel = self.listbox.curselection()
        if not sel or sel[0] >= len(self.gifs):
            return
        gid = self.gifs[sel[0]].get("id")
        def w():
            try:
                res = self.main.api.giphy_send(gid)
                att = (res or {}).get("attachment")
                if att:
                    self.main.root.after(0, lambda: (self.destroy(), self.main.send_attachment_now(att)))
            except Exception as exc:
                self.main.root.after(0, lambda: self.main.toast(str(exc), True))
        threading.Thread(target=w, daemon=True).start()


class MainView:
    def __init__(self, app, token, user):
        self.app = app
        self.root = app.root
        self.api = Api(token)
        self.user = user or {}
        cfg = load_config()
        self.prefs = dict(cfg.get("prefs") or {})
        self.prefs.setdefault("accentHex", "#7c5cff")
        self.prefs.setdefault("anim", True)
        self.prefs.setdefault("compact", False)
        self.prefs.setdefault("hideMembers", False)
        self.view = "server"
        self.active_server = None
        self.server_cfg = {}
        self.channels = []
        self.servers = []
        self.friends = {"friends": [], "incoming": [], "outgoing": []}
        self.notifications = []
        self.members = []
        self.user_cache = {}
        self.messages = []
        self.current = None
        self.reply_to = None
        self.pending_attachment = None
        self.search_query = ""
        self._signature = None
        self._prev_ids = set()
        self._busy = False
        self._last_slow = 0

        self.frame = tk.Frame(self.root, bg=BG)
        self.frame.pack(fill="both", expand=True)

        self.rail = tk.Frame(self.frame, bg=PANEL, width=64)
        self.rail.pack(side="left", fill="y")
        self.rail.pack_propagate(False)
        self.sidebar = tk.Frame(self.frame, bg=SIDEBAR, width=258)
        self.sidebar.pack(side="left", fill="y")
        self.sidebar.pack_propagate(False)
        self.side_head = tk.Frame(self.sidebar, bg=SIDEBAR)
        self.side_head.pack(fill="x", padx=10, pady=(10, 4))
        self.side_scroll = ScrollFrame(self.sidebar, bg=SIDEBAR)
        self.side_scroll.pack(fill="both", expand=True, padx=4)
        self.side_body = self.side_scroll.inner
        self.user_card = tk.Button(self.sidebar, anchor="w", command=lambda: self.open_settings("account"), bg=CARD, fg=TEXT, activebackground=CARD, activeforeground=TEXT, relief="flat", padx=10, pady=8, font=("Helvetica", 10, "bold"))
        self.user_card.pack(fill="x", padx=8, pady=8)

        self.main = tk.Frame(self.frame, bg=BG)
        self.main.pack(side="left", fill="both", expand=True)
        self.header = tk.Frame(self.main, bg=PANEL, highlightbackground=BORDER, highlightthickness=1)
        self.header.pack(fill="x")
        self.header_title = tk.Label(self.header, text="OpenChat", bg=PANEL, fg=TEXT, font=("Helvetica", 14, "bold"))
        self.header_title.pack(side="left", anchor="w", padx=14, pady=(8, 0))
        self.header_sub = tk.Label(self.header, text="", bg=PANEL, fg=DIM, font=("Helvetica", 9))
        self.header_sub.pack(side="left", anchor="s", padx=(8, 0), pady=(0, 9))
        self.bell_btn = tk.Button(self.header, text="🔔", command=self.open_notifications, bg=PANEL, fg=TEXT, relief="flat", padx=6)
        self.bell_btn.pack(side="right", padx=6)
        self.members_btn = tk.Button(self.header, text="Members", command=self.toggle_members, bg=CARD, fg=TEXT, relief="flat", padx=8, pady=3)
        self.members_btn.pack(side="right", padx=4)
        self.search_entry = tk.Entry(self.header, bg=CARD, fg=TEXT, insertbackground=ACCENT, relief="flat", highlightthickness=1, highlightbackground=BORDER, width=16)
        self.search_entry.pack(side="right", padx=4, pady=7)
        self.search_entry.bind("<KeyRelease>", self.on_search)

        self.chat_page = tk.Frame(self.main, bg=BG)
        self.msg_scroll = ScrollFrame(self.chat_page, bg=BG)
        self.msg_scroll.pack(fill="both", expand=True)
        self.msg_box = self.msg_scroll.inner
        self.reply_bar = tk.Frame(self.chat_page, bg=BG)
        self.reply_label = tk.Label(self.reply_bar, text="", bg=BG, fg=DIM, anchor="w", font=("Helvetica", 9))
        self.reply_label.pack(side="left", padx=12, pady=2)
        tk.Button(self.reply_bar, text="×", command=self.clear_reply, bg=BG, fg=DIM, relief="flat").pack(side="right", padx=8)
        composer = tk.Frame(self.chat_page, bg=PANEL, highlightbackground=BORDER, highlightthickness=1)
        composer.pack(fill="x")
        tk.Button(composer, text="📎", command=self.on_attach, bg=CARD, fg=TEXT, relief="flat", padx=8, pady=5).pack(side="left", padx=(10, 4), pady=8)
        tk.Button(composer, text="GIF", command=lambda: GifWindow(self), bg=CARD, fg=TEXT, relief="flat", padx=8, pady=5).pack(side="left", padx=4, pady=8)
        self.entry = tk.Entry(composer, bg=CARD, fg=TEXT, insertbackground=ACCENT, relief="flat", highlightthickness=1, highlightbackground=BORDER, font=("Helvetica", 12))
        self.entry.pack(side="left", fill="x", expand=True, padx=6, pady=8, ipady=6)
        self.entry.bind("<Return>", lambda *_: self.send())
        tk.Button(composer, text="Send", command=self.send, bg=ACCENT, fg="white", activebackground="#8b70ff", relief="flat", font=("Helvetica", 10, "bold"), padx=16, pady=6).pack(side="left", padx=(4, 10), pady=8)
        self.friends_page = ScrollFrame(self.main, bg=BG)
        self.discover_page = ScrollFrame(self.main, bg=BG)
        self.status = tk.Label(self.main, text="", bg=BG, fg=DIM, anchor="w", font=("Helvetica", 9))
        self.status.pack(fill="x", padx=12, pady=(0, 4))

        self.members_panel = tk.Frame(self.frame, bg=PANEL, width=200)
        self.members_panel.pack(side="left", fill="y")
        self.members_panel.pack_propagate(False)
        tk.Label(self.members_panel, text="MEMBERS", bg=PANEL, fg=DIM, font=("Helvetica", 8, "bold")).pack(anchor="w", padx=12, pady=(12, 2))
        self.members_scroll = ScrollFrame(self.members_panel, bg=PANEL)
        self.members_scroll.pack(fill="both", expand=True)
        self.members_box = self.members_scroll.inner

        self.chat_page.pack(fill="both", expand=True)
        self.reply_bar.pack_forget()
        self.refresh_rail()
        self.refresh_sidebar()
        self.refresh_user_card()
        self.refresh_header()
        self.load_initial()
        self.root.after(1600, self._poll_messages)
        self.root.after(4000, self._poll_slow)

    # ---------- helpers ----------
    def run_async(self, fn):
        try:
            self.root.after(0, fn)
        except Exception:
            pass

    def toast(self, text, error=False):
        try:
            self.status.configure(text=str(text or ""), fg=RED if error else DIM)
        except Exception:
            pass

    def remember(self, users):
        for u in users or []:
            if isinstance(u, dict) and u.get("id"):
                self.user_cache[u.get("id")] = u

    def copy_text(self, text):
        try:
            self.root.clipboard_clear()
            self.root.clipboard_append(text or "")
            self.toast("Copied.")
        except Exception:
            pass

    def set_pref(self, key, value):
        self.prefs[key] = value
        cfg = load_config()
        cfg["prefs"] = dict(self.prefs)
        save_config(cfg)
        self.apply_prefs()

    def apply_accent(self, hx):
        global ACCENT
        ACCENT = _parse_hex(hx, ACCENT)
        self.frame.configure(bg=BG)
        self.refresh_all_ui()

    def apply_prefs(self):
        try:
            self.members_panel.pack_forget()
            if self.view == "server" and not self.prefs.get("hideMembers", False):
                self.members_panel.pack(side="left", fill="y")
        except Exception:
            pass

    def active_channels(self):
        if self.active_server is not None:
            return self.active_server.get("channels") or []
        return self.channels

    # ---------- data ----------
    def load_initial(self):
        def work():
            out = {}
            for key, fn in [
                ("me", lambda: self.api.me()), ("config", lambda: self.api.server_config()),
                ("channels", lambda: self.api.channels()), ("servers", lambda: self.api.servers()),
                ("friends", lambda: self.api.friends()), ("notifications", lambda: self.api.notifications()),
            ]:
                try:
                    out[key] = fn()
                except Exception as exc:
                    out[key + "_err"] = str(exc)
            self.run_async(lambda: self.apply_initial(out))
        threading.Thread(target=work, daemon=True).start()

    def apply_initial(self, data):
        if data.get("me", {}).get("user"):
            self.user = data["me"]["user"]
            self.remember([self.user])
        if data.get("config", {}).get("server") is not None:
            self.server_cfg = data["config"].get("server") or {}
        if data.get("channels", {}).get("channels") is not None:
            self.channels = data["channels"].get("channels") or []
        if data.get("servers", {}).get("servers") is not None:
            self.servers = data["servers"].get("servers") or []
        if data.get("friends", {}).get("friends") is not None:
            self.friends = {
                "friends": data["friends"].get("friends") or [],
                "incoming": data["friends"].get("incoming") or [],
                "outgoing": data["friends"].get("outgoing") or [],
            }
            self.remember(self.friends["friends"] + self.friends["incoming"] + self.friends["outgoing"])
        if data.get("notifications", {}).get("notifications") is not None:
            self.notifications = data["notifications"].get("notifications") or []
        self.refresh_rail()
        self.refresh_sidebar()
        self.refresh_user_card()
        self.refresh_header()
        if self.current is None and self.view == "server":
            chans = self.active_channels()
            if chans:
                self.open_channel(chans[0].get("id"), chans[0].get("name"))
        elif self.current is not None:
            self.load_messages(silent=True)

    def load_lists_silent(self):
        if self._busy:
            return
        def work():
            out = {}
            for key, fn in [("servers", lambda: self.api.servers()), ("friends", lambda: self.api.friends()), ("notifications", lambda: self.api.notifications()), ("config", lambda: self.api.server_config())]:
                try:
                    out[key] = fn()
                except Exception:
                    pass
            self.run_async(lambda: self.apply_initial(out))
        threading.Thread(target=work, daemon=True).start()

    def _poll_messages(self):
        try:
            if self.current is not None and not self._busy:
                self.load_messages(silent=True)
        except Exception:
            pass
        self.root.after(1600, self._poll_messages)

    def _poll_slow(self):
        try:
            if time.time() - self._last_slow > 4:
                self._last_slow = time.time()
                self.load_lists_silent()
        except Exception:
            pass
        self.root.after(4000, self._poll_slow)

    def refresh_notifications_local(self):
        for n in self.notifications:
            n["read"] = True
        self.refresh_header()

    # ---------- rail/sidebar ----------
    def refresh_rail(self):
        for c in self.rail.winfo_children():
            c.destroy()
        def rbtn(text, cmd, active=False, tip=""):
            b = tk.Button(self.rail, text=text, command=cmd, bg=ACCENT if active else CARD, fg="white" if active else TEXT, activebackground=CARD, activeforeground=TEXT, relief="flat", font=("Helvetica", 14, "bold"), width=3, pady=8)
            b.pack(pady=3)
            return b
        rbtn("OC", lambda: self.select_server(None), active=(self.view == "server" and self.active_server is None))
        for srv in self.servers:
            active = self.view == "server" and self.active_server and self.active_server.get("id") == srv.get("id")
            b = tk.Button(self.rail, text=initial_of(srv.get("name")), command=lambda sid=srv.get("id"): self.select_server(sid), bg=ACCENT if active else CARD, fg="white" if active else TEXT, relief="flat", font=("Helvetica", 14, "bold"), width=3, pady=8)
            b.pack(pady=3)
        rbtn("+", self.open_create_join)
        rbtn("👥", lambda: self.select_view("friends"), active=(self.view == "friends"))
        rbtn("🧭", lambda: self.select_view("discover"), active=(self.view == "discover"))

    def refresh_sidebar(self):
        for c in self.side_head.winfo_children():
            c.destroy()
        if self.view == "server":
            srv = self.active_server
            name = (srv or {}).get("name") or self.server_cfg.get("name") or "OpenChat"
            desc = (srv or {}).get("description") or self.server_cfg.get("description") or "OpenChat server"
            top = tk.Frame(self.side_head, bg=SIDEBAR)
            top.pack(fill="x")
            tk.Label(top, text=name, bg=SIDEBAR, fg=TEXT, font=("Helvetica", 12, "bold"), anchor="w").pack(side="left", fill="x", expand=True)
            if srv is not None or (self.user or {}).get("isOwner"):
                tk.Button(top, text="⚙", command=(lambda: self.open_server_settings(srv)) if srv is not None else self.open_main_server_settings, bg=SIDEBAR, fg=DIM, relief="flat", padx=4).pack(side="right")
            tk.Label(self.side_head, text=desc, bg=SIDEBAR, fg=DIM, anchor="w", wraplength=230, justify="left", font=("Helvetica", 9)).pack(anchor="w")
        else:
            tk.Label(self.side_head, text="Home", bg=SIDEBAR, fg=TEXT, font=("Helvetica", 12, "bold"), anchor="w").pack(anchor="w")
            tk.Label(self.side_head, text="Friends and direct messages", bg=SIDEBAR, fg=DIM, anchor="w", font=("Helvetica", 9)).pack(anchor="w")
        self.refresh_sidebar_body()

    def refresh_sidebar_body(self):
        box = self.side_body
        for c in box.winfo_children():
            c.destroy()
        box.configure(bg=SIDEBAR)
        if self.view == "server":
            chans = self.active_channels()
            cats, groups = [], {}
            for c in chans:
                cat = c.get("cat") or "Text Channels"
                if cat not in groups:
                    groups[cat] = []
                    cats.append(cat)
                groups[cat].append(c)
            for cat in cats:
                tk.Label(box, text=cat.upper(), bg=SIDEBAR, fg=DIM, font=("Helvetica", 8, "bold"), anchor="w").pack(fill="x", padx=6, pady=(8, 1))
                for c in groups[cat]:
                    active = bool(self.current and self.current.get("kind") == "channel" and self.current.get("id") == c.get("id"))
                    b = tk.Button(box, text="#  " + str(c.get("name") or c.get("id")), command=lambda cid=c.get("id"), nm=c.get("name"): self.open_channel(cid, nm), bg=ACCENT if active else SIDEBAR, fg="white" if active else TEXT, activebackground=CARD, activeforeground=TEXT, relief="flat", anchor="w", padx=10, pady=5, font=("Helvetica", 10))
                    b.pack(fill="x", padx=2, pady=1)
        else:
            for key, label in [("friends", "👥  Friends"), ("discover", "🧭  Discover")]:
                b = tk.Button(box, text=label, command=lambda k=key: self.select_view(k), bg=ACCENT if self.view == key else SIDEBAR, fg="white" if self.view == key else TEXT, activebackground=CARD, activeforeground=TEXT, relief="flat", anchor="w", padx=10, pady=5, font=("Helvetica", 10))
                b.pack(fill="x", padx=2, pady=1)
        tk.Label(box, text="DIRECT MESSAGES", bg=SIDEBAR, fg=DIM, font=("Helvetica", 8, "bold"), anchor="w").pack(fill="x", padx=6, pady=(12, 2))
        friends = self.friends.get("friends") or []
        if not friends:
            tk.Label(box, text="Add a friend to start a DM.", bg=SIDEBAR, fg=DIM, anchor="w", font=("Helvetica", 9)).pack(fill="x", padx=6, pady=2)
        for f in friends:
            active = bool(self.current and self.current.get("kind") == "dm" and self.current.get("id") == f.get("id"))
            b = tk.Button(box, text="●  " + _display_name(f) + "   " + _handle(f), command=lambda u=f: self.open_dm(u), bg=ACCENT if active else SIDEBAR, fg="white" if active else TEXT, activebackground=CARD, activeforeground=TEXT, relief="flat", anchor="w", padx=10, pady=5, font=("Helvetica", 10))
            b.pack(fill="x", padx=2, pady=1)

    def refresh_user_card(self):
        try:
            dot = "● " if (self.user.get("status") or "online") == "online" else "○ "
            self.user_card.configure(text=dot + _display_name(self.user) + "\n" + _handle(self.user) + "   ⚙", justify="left")
        except Exception:
            pass

    def refresh_header(self):
        if self.view == "friends":
            self.header_title.configure(text="Friends")
            self.header_sub.configure(text="%d friend(s) · %d pending" % (len(self.friends.get("friends") or []), len(self.friends.get("incoming") or []) + len(self.friends.get("outgoing") or [])))
        elif self.view == "discover":
            self.header_title.configure(text="Discover")
            self.header_sub.configure(text="Find servers and people on OpenChat")
        elif self.current:
            if self.current.get("kind") == "channel":
                self.header_title.configure(text="# " + str(self.current.get("name") or ""))
                self.header_sub.configure(text=(self.active_server or {}).get("name") or self.server_cfg.get("name") or "OpenChat")
            else:
                self.header_title.configure(text=_display_name(self.current.get("user") or {}))
                self.header_sub.configure(text="Direct message · " + _handle(self.current.get("user") or {}))
        else:
            self.header_title.configure(text="OpenChat")
            self.header_sub.configure(text="Pick a channel or friend")
        unread = sum(1 for n in self.notifications if not n.get("read"))
        try:
            self.bell_btn.configure(text=("🔔 %d" % unread) if unread else "🔔")
        except Exception:
            pass

    # ---------- navigation ----------
    def show_page(self, name):
        for p in (self.chat_page, self.friends_page, self.discover_page):
            try:
                p.pack_forget()
            except Exception:
                pass
        if name == "chat":
            self.chat_page.pack(fill="both", expand=True)
        elif name == "friends":
            self.friends_page.pack(fill="both", expand=True)
        else:
            self.discover_page.pack(fill="both", expand=True)

    def select_view(self, view):
        self.view = view
        self.clear_reply()
        self.refresh_rail()
        self.refresh_sidebar()
        self.refresh_header()
        self.apply_prefs()
        if view == "friends":
            self.show_page("friends")
            self.render_friends()
        elif view == "discover":
            self.show_page("discover")
            self.load_discover()
        else:
            self.show_page("chat")

    def select_server(self, sid):
        self.active_server = None if sid is None else next((s for s in self.servers if s.get("id") == sid), None)
        self.view = "server"
        self.current = None
        self._signature = None
        self.messages = []
        self.refresh_rail()
        self.refresh_sidebar()
        self.apply_prefs()
        chans = self.active_channels()
        if chans:
            self.open_channel(chans[0].get("id"), chans[0].get("name"))
        else:
            self.refresh_header()

    def open_channel(self, cid, name=None):
        if not cid:
            return
        if name is None:
            c = next((c for c in self.active_channels() if c.get("id") == cid), None)
            name = (c or {}).get("name") or cid
        self.view = "server"
        self.current = {"kind": "channel", "id": cid, "name": name}
        self.messages = []
        self._signature = None
        self._prev_ids = set()
        self.clear_reply()
        self.refresh_sidebar_body()
        self.refresh_header()
        self.show_page("chat")
        self.apply_prefs()
        self.load_messages()
        sid = (self.active_server or {}).get("id")
        self.load_members(sid)

    def open_dm(self, user):
        if not isinstance(user, dict) or not user.get("id"):
            return
        self.remember([user])
        self.current = {"kind": "dm", "id": user.get("id"), "name": _display_name(user), "user": user}
        self.messages = []
        self._signature = None
        self._prev_ids = set()
        self.clear_reply()
        self.refresh_sidebar_body()
        self.refresh_header()
        self.show_page("chat")
        self.load_messages()

    def clear_reply(self):
        self.reply_to = None
        try:
            self.reply_bar.pack_forget()
        except Exception:
            pass

    def load_members(self, sid):
        def work():
            try:
                res = self.api.members(sid)
            except Exception:
                return
            self.run_async(lambda: self.render_members((res or {}).get("members") or []))
        threading.Thread(target=work, daemon=True).start()

    def render_members(self, members):
        self.members = members
        self.remember(members)
        box = self.members_box
        for c in box.winfo_children():
            c.destroy()
        for m in members:
            b = tk.Button(box, text=("★ " if m.get("isOwner") else "") + _display_name(m) + "\n" + _handle(m), command=lambda u=m: ProfileWindow(self, u), bg=PANEL, fg=TEXT, activebackground=CARD, activeforeground=TEXT, relief="flat", anchor="w", justify="left", padx=8, pady=4, font=("Helvetica", 9))
            b.pack(fill="x", padx=2, pady=1)
        self.render_messages(force=True)

    def on_search(self, _e=None):
        self.search_query = self.search_entry.get().strip().lower()
        self.render_messages(force=True)

    # ---------- messages ----------
    def load_messages(self, silent=False):
        if not self.current or self._busy:
            return
        self._busy = True
        cur = dict(self.current)
        def work():
            try:
                res = self.api.messages(cur["id"]) if cur["kind"] == "channel" else self.api.dm_messages(cur["id"])
                self.run_async(lambda: self.on_messages(cur, res, silent))
            except Exception as exc:
                if not silent:
                    self.run_async(lambda: self.toast(str(exc), True))
            finally:
                self._busy = False
        threading.Thread(target=work, daemon=True).start()

    def on_messages(self, cur, res, silent):
        if not self.current or self.current.get("id") != cur.get("id") or self.current.get("kind") != cur.get("kind"):
            return
        msgs = (res or {}).get("messages") or []
        self.messages = msgs
        for m in msgs:
            a = m.get("author")
            if isinstance(a, dict) and a.get("id"):
                self.user_cache[a.get("id")] = a
        self.render_messages()

    def render_messages(self, force=False):
        msgs = self.messages
        q = self.search_query
        if q:
            msgs = [m for m in msgs if q in str(m.get("content") or "").lower()]
        sig = tuple((str(m.get("id")), str(m.get("content") or ""), m.get("editedAt"), bool(m.get("pinned")), tuple(sorted((k, len(v) if isinstance(v, list) else 0) for k, v in (m.get("reactions") or {}).items()))) for m in msgs)
        if not force and sig == self._signature:
            return
        self._signature = sig
        box = self.msg_box
        for c in box.winfo_children():
            c.destroy()
        if not msgs:
            tk.Label(box, text="No messages here yet. Say hello!", bg=BG, fg=DIM, font=("Helvetica", 11)).pack(anchor="w", padx=14, pady=14)
        for m in msgs:
            row = self.message_row(m)
            row.pack(fill="x", padx=10, pady=2)
            mid = str(m.get("id"))
            if mid not in self._prev_ids and self._prev_ids and self.prefs.get("anim", True):
                self.flash_in(row)
        self._prev_ids = set(str(m.get("id")) for m in msgs)
        self.root.after(30, self.msg_scroll.bottom)

    def flash_in(self, row):
        steps = [0.35, 0.25, 0.15, 0.07, 0.0]
        def step(i=0):
            try:
                if not row.winfo_exists():
                    return
                row.configure(bg=_blend(ACCENT, BG, 1.0 - steps[i]))
                if i + 1 < len(steps):
                    self.root.after(45, lambda: step(i + 1))
                else:
                    row.configure(bg=BG)
            except Exception:
                pass
        try:
            row.configure(bg=ACCENT)
            self.root.after(45, lambda: step(1))
        except Exception:
            pass

    def message_row(self, m):
        outer = tk.Frame(self.msg_box, bg=BG)
        author = m.get("author") or {}
        if not isinstance(author, dict):
            author = {"username": str(author)}
        merged = dict(self.user_cache.get(author.get("id")) or {})
        merged.update(author)
        if m.get("replyTo"):
            r = m.get("replyTo") or {}
            tk.Label(outer, text="↪ %s: %s" % (r.get("username") or "Unknown", str(r.get("content") or "")[:140]), bg=BG, fg=DIM, anchor="w", font=("Helvetica", 9)).pack(anchor="w", padx=44)
        row = tk.Frame(outer, bg=BG)
        row.pack(fill="x")
        av = tk.Label(row, text=initial_of(merged.get("username")), bg=ACCENT, fg="white", font=("Helvetica", 11, "bold"), width=3, height=1)
        av.pack(side="left", padx=(0, 8), pady=2)
        av_url = _abs_url(merged.get("avatar"))
        if av_url:
            ph = _load_photo(av, av_url, 34, 34)
            if ph is not None:
                av.configure(image=ph, text="")
                av.image = ph
        body = tk.Frame(row, bg=BG)
        body.pack(side="left", fill="x", expand=True)
        head = tk.Frame(body, bg=BG)
        head.pack(fill="x", anchor="w")
        name = tk.Label(head, text=_display_name(merged), bg=BG, fg=TEXT, font=("Helvetica", 11, "bold"))
        name.pack(side="left")
        name.bind("<Button-1>", lambda _e, u=merged: ProfileWindow(self, u))
        for badge in _badges_for(merged):
            tk.Label(head, text=badge, bg=ACCENT, fg="white", font=("Helvetica", 7, "bold"), padx=3, pady=1).pack(side="left", padx=2)
        tk.Label(head, text=_fmt_time(m.get("ts")) + (" (edited)" if m.get("editedAt") else "") + (" 📌" if m.get("pinned") else ""), bg=BG, fg=DIM, font=("Helvetica", 8)).pack(side="left", padx=6)
        for label, cb in [("↩", lambda: self.set_reply(m)), ("⋯", lambda: self.show_msg_menu(m, self.msg_row_widget(outer, body)))]:
            tk.Button(head, text=label, command=cb, bg=BG, fg=DIM, relief="flat", padx=4).pack(side="right")
        content = str(m.get("content") or "")
        if content:
            tk.Label(body, text=content, bg=BG, fg="#dfe3ee", anchor="w", justify="left", wraplength=560, font=("Helvetica", 11)).pack(anchor="w")
        att = m.get("attachment")
        if isinstance(att, dict) and att:
            url = _abs_url(att.get("url") or "")
            mime = str(att.get("type") or "")
            if mime.startswith("image/") and url:
                img = tk.Label(body, bg=BG)
                img.pack(anchor="w", pady=2)
                ph = _load_photo(img, url, 260, 180)
                if ph is not None:
                    img.configure(image=ph)
                    img.image = ph
            else:
                tk.Button(body, text="📎 %s (%s)" % (att.get("name") or "attachment", _fmt_bytes(att.get("size"))), command=lambda u=url: self.copy_text(u), bg=CARD, fg=TEXT, relief="flat", font=("Helvetica", 9), padx=6, pady=2).pack(anchor="w", pady=2)
        reactions = m.get("reactions") or {}
        if reactions:
            rrow = tk.Frame(body, bg=BG)
            rrow.pack(anchor="w", pady=2)
            for emoji, users in reactions.items():
                count = len(users) if isinstance(users, list) else int(users or 0)
                mine = isinstance(users, list) and (self.user or {}).get("id") in users
                tk.Button(rrow, text="%s %d" % (emoji, count), command=lambda e=emoji, mm=m: self.react_to(mm, e), bg=ACCENT if mine else CARD, fg="white" if mine else TEXT, relief="flat", padx=5, pady=1, font=("Helvetica", 9)).pack(side="left", padx=2)
        # context menu on row
        row.bind("<Button-3>", lambda e, mm=m: self.popup_menu(e, mm))
        body.bind("<Button-3>", lambda e, mm=m: self.popup_menu(e, mm))
        return outer

    def msg_row_widget(self, outer, body):
        return outer

    def popup_menu(self, event, m):
        menu = tk.Menu(self.root, tearoff=0, bg=CARD, fg=TEXT, activebackground=ACCENT, activeforeground="white")
        mine = (m.get("author") or {}).get("id") == (self.user or {}).get("id")
        owner = bool((self.user or {}).get("isOwner"))
        menu.add_command(label="↩ Reply", command=lambda: self.set_reply(m))
        for emoji in REACTIONS[:3]:
            menu.add_command(label="%s React" % emoji, command=lambda e=emoji: self.react_to(m, e))
        menu.add_command(label="🔖 Save message", command=lambda: self.save_msg(m))
        menu.add_command(label="📋 Copy text", command=lambda: self.copy_text(str(m.get("content") or "")))
        if mine:
            menu.add_command(label="✏️ Edit message", command=lambda: self.edit_msg(m))
            menu.add_command(label="📌 Unpin" if m.get("pinned") else "📌 Pin", command=lambda: self.pin_msg(m))
            menu.add_command(label="🗑 Delete message", command=lambda: self.delete_msg(m))
        elif owner:
            menu.add_command(label="📌 Pin", command=lambda: self.pin_msg(m))
        menu.add_command(label="🚩 Report message", command=lambda: self.report_msg(m))
        menu.add_command(label="👤 View profile", command=lambda: ProfileWindow(self, m.get("author") or {}))
        try:
            menu.tk_popup(event.x_root, event.y_root)
        except Exception:
            pass

    def show_msg_menu(self, m, widget):
        menu = tk.Menu(self.root, tearoff=0, bg=CARD, fg=TEXT, activebackground=ACCENT, activeforeground="white")
        mine = (m.get("author") or {}).get("id") == (self.user or {}).get("id")
        menu.add_command(label="↩ Reply", command=lambda: self.set_reply(m))
        for emoji in REACTIONS[:3]:
            menu.add_command(label="%s React" % emoji, command=lambda e=emoji: self.react_to(m, e))
        menu.add_command(label="🔖 Save message", command=lambda: self.save_msg(m))
        menu.add_command(label="📋 Copy text", command=lambda: self.copy_text(str(m.get("content") or "")))
        if mine:
            menu.add_command(label="✏️ Edit message", command=lambda: self.edit_msg(m))
            menu.add_command(label="📌 Pin/Unpin", command=lambda: self.pin_msg(m))
            menu.add_command(label="🗑 Delete message", command=lambda: self.delete_msg(m))
        menu.add_command(label="🚩 Report message", command=lambda: self.report_msg(m))
        menu.add_command(label="👤 View profile", command=lambda: ProfileWindow(self, m.get("author") or {}))
        try:
            x = widget.winfo_rootx()
            y = widget.winfo_rooty() + 20
            menu.tk_popup(x, y)
        except Exception:
            pass

    def message_call(self, work, done=None):
        cur = dict(self.current or {})
        def run():
            try:
                res = work(cur)
            except Exception as exc:
                self.run_async(lambda: self.toast(str(exc), True))
                return
            if done:
                self.run_async(lambda: done(res))
            self.run_async(lambda: self.load_messages(silent=True))
        threading.Thread(target=run, daemon=True).start()

    def set_reply(self, m):
        author = m.get("author") or {}
        self.reply_to = {"id": m.get("id"), "username": _display_name(author), "content": str(m.get("content") or "")[:140]}
        self.reply_label.configure(text="Replying to %s: %s" % (_display_name(author), self.reply_to["content"]))
        self.reply_bar.pack(fill="x", before=self.chat_page.winfo_children()[-1])
        self.entry.focus_set()

    def react_to(self, m, emoji):
        def work(cur):
            if cur.get("kind") == "channel":
                return self.api.patch_message(m.get("id"), cur.get("id"), {"reaction": emoji})
            return self.api.patch_dm(m.get("id"), cur.get("id"), {"reaction": emoji})
        self.message_call(work)

    def save_msg(self, m):
        def work(cur):
            if cur.get("kind") == "channel":
                return self.api.save_message("channel", m.get("id"), channel=cur.get("id"))
            return self.api.save_message("dm", m.get("id"), with_id=cur.get("id"))
        self.message_call(work, lambda _r: self.toast("Saved to your saved messages."))

    def report_msg(self, m):
        def work(cur):
            if cur.get("kind") == "channel":
                return self.api.report_message("channel", m.get("id"), channel=cur.get("id"))
            return self.api.report_message("dm", m.get("id"), with_id=cur.get("id"))
        self.message_call(work, lambda _r: self.toast("Report sent to the OpenChat team."))

    def pin_msg(self, m):
        def work(cur):
            body = {"pinned": not bool(m.get("pinned"))}
            if cur.get("kind") == "channel":
                return self.api.patch_message(m.get("id"), cur.get("id"), body)
            return self.api.patch_dm(m.get("id"), cur.get("id"), body)
        self.message_call(work)

    def delete_msg(self, m):
        if not messagebox.askyesno("Delete message", "Remove this message for everyone?", parent=self.root):
            return
        cur = dict(self.current or {})
        def work(_cur):
            if cur.get("kind") == "channel":
                return self.api.delete_message(m.get("id"), cur.get("id"))
            return self.api.delete_dm(m.get("id"), cur.get("id"))
        self.message_call(work)

    def edit_msg(self, m):
        top = tk.Toplevel(self.frame)
        top.title("Edit message")
        top.configure(bg=BG)
        top.geometry("420x130")
        e = tk.Entry(top, bg=CARD, fg=TEXT, insertbackground=ACCENT, relief="flat", highlightthickness=1, highlightbackground=BORDER)
        e.pack(fill="x", padx=14, pady=14, ipady=6)
        e.insert(0, str(m.get("content") or ""))
        def save():
            text = e.get().strip()
            if not text:
                return
            top.destroy()
            cur = dict(self.current or {})
            def work(_cur):
                if cur.get("kind") == "channel":
                    return self.api.patch_message(m.get("id"), cur.get("id"), {"content": text})
                return self.api.patch_dm(m.get("id"), cur.get("id"), {"content": text})
            self.message_call(work)
        row = tk.Frame(top, bg=BG)
        row.pack(fill="x", padx=14)
        tk.Button(row, text="Save", command=save, bg=ACCENT, fg="white", relief="flat", padx=12, pady=5).pack(side="right")
        tk.Button(row, text="Cancel", command=top.destroy, bg=CARD, fg=TEXT, relief="flat", padx=12, pady=5).pack(side="right", padx=6)
        e.bind("<Return>", lambda *_: save())

    # ---------- composer ----------
    def on_attach(self):
        path = filedialog.askopenfilename(parent=self.frame, title="Attach a file")
        if not path:
            return
        try:
            with open(path, "rb") as f:
                data = f.read()
        except Exception as exc:
            self.toast("Could not read file: %s" % exc, True)
            return
        if len(data) > 25 * 1024 * 1024:
            self.toast("File is too big (max 25 MB).", True)
            return
        name = os.path.basename(path)
        mime = mimetypes.guess_type(name)[0] or "application/octet-stream"
        self.toast("Uploading %s…" % name)
        def work():
            try:
                res = self.api.upload_attachment(name, mime, data)
                att = (res or {}).get("attachment")
                if att:
                    self.pending_attachment = att
                    self.run_async(lambda: self.toast("Attached %s. Press Send." % name))
                else:
                    self.run_async(lambda: self.toast("Upload failed.", True))
            except Exception as exc:
                self.run_async(lambda: self.toast(str(exc), True))
        threading.Thread(target=work, daemon=True).start()

    def send_attachment_now(self, att):
        if not self.current:
            return
        cur = dict(self.current)
        def work():
            if cur["kind"] == "channel":
                return self.api.send_channel_with(cur["id"], "", att, None)
            return self.api.send_dm_with(cur["id"], "", att, None)
        def done(_res):
            self.load_messages(silent=True)
            self.toast("Sent.")
        self.message_call(work, done)

    def send(self):
        text = self.entry.get().strip()
        att = self.pending_attachment
        if not text and not att:
            return
        if not self.current:
            self.toast("Pick a channel or friend first.", True)
            return
        reply = self.reply_to.get("id") if self.reply_to else None
        cur = dict(self.current)
        self.entry.delete(0, "end")
        self.pending_attachment = None
        self.clear_reply()
        def work():
            if cur["kind"] == "channel":
                return self.api.send_channel_with(cur["id"], text, att, reply)
            return self.api.send_dm_with(cur["id"], text, att, reply)
        def done(res):
            msg = (res or {}).get("message")
            if msg:
                self.messages.append(msg)
                self.render_messages()
        self.message_call(work, done)

    # ---------- friends ----------
    def friend_action(self, kind, user):
        uid = user.get("id")
        def work():
            if kind == "add":
                return self.api.add_friend(user.get("username") or "")
            if kind == "accept":
                return self.api.accept_friend(uid)
            return self.api.remove_friend(uid)
        def done(res):
            self.toast((res or {}).get("message") or "Done.")
            self.load_lists_silent()
        def run():
            try:
                res = work()
                self.run_async(lambda: done(res))
            except Exception as exc:
                self.run_async(lambda: self.toast(str(exc), True))
        threading.Thread(target=run, daemon=True).start()

    def render_friends(self):
        page = self.friends_page
        page.clear()
        box = page.inner
        box.configure(bg=BG, padx=16, pady=14)
        tk.Label(box, text="Friends", bg=BG, fg=TEXT, font=("Helvetica", 15, "bold")).pack(anchor="w")
        add_row = tk.Frame(box, bg=BG)
        add_row.pack(fill="x", pady=8)
        e = tk.Entry(add_row, bg=CARD, fg=TEXT, insertbackground=ACCENT, relief="flat", highlightthickness=1, highlightbackground=BORDER)
        e.pack(side="left", fill="x", expand=True, ipady=5)
        e.insert(0, "")
        def do_add():
            uname = e.get().strip()
            if not uname:
                return
            def work():
                try:
                    res = self.api.add_friend(uname)
                    self.run_async(lambda: (e.delete(0, "end"), self.toast((res or {}).get("message") or "Friend request sent."), self.load_lists_silent()))
                except Exception as exc:
                    self.run_async(lambda: self.toast(str(exc), True))
            threading.Thread(target=work, daemon=True).start()
        e.bind("<Return>", lambda *_: do_add())
        tk.Button(add_row, text="Send request", command=do_add, bg=ACCENT, fg="white", relief="flat", padx=10, pady=4).pack(side="left", padx=6)
        tk.Label(box, text="Add friend by username (name or name#1234)", bg=BG, fg=DIM, font=("Helvetica", 8)).pack(anchor="w")
        def user_row(u, buttons):
            row = tk.Frame(box, bg=CARD)
            row.pack(fill="x", pady=2)
            av = tk.Label(row, text=initial_of(u.get("username")), bg=ACCENT, fg="white", font=("Helvetica", 11, "bold"), width=3, height=1)
            av.pack(side="left", padx=8, pady=6)
            uurl = _abs_url(u.get("avatar"))
            if uurl:
                ph = _load_photo(av, uurl, 36, 36)
                if ph is not None:
                    av.configure(image=ph, text="")
                    av.image = ph
            tk.Button(row, text=_display_name(u) + "\n" + _handle(u) + " · " + str(u.get("status") or "offline"), command=lambda uu=u: ProfileWindow(self, uu), bg=CARD, fg=TEXT, relief="flat", anchor="w", justify="left", font=("Helvetica", 10), padx=4).pack(side="left", fill="x", expand=True)
            for label, cb, primary in buttons:
                tk.Button(row, text=label, command=cb, bg=ACCENT if primary else PANEL, fg="white" if primary else TEXT, relief="flat", padx=10, pady=4, font=("Helvetica", 9, "bold")).pack(side="right", padx=4, pady=6)
            return row
        inc = self.friends.get("incoming") or []
        out = self.friends.get("outgoing") or []
        fns = self.friends.get("friends") or []
        if inc:
            tk.Label(box, text="INCOMING REQUESTS", bg=BG, fg=DIM, font=("Helvetica", 8, "bold")).pack(anchor="w", pady=(10, 2))
            for u in inc:
                user_row(u, [("Accept", lambda uu=u: self.friend_action("accept", uu), True), ("Ignore", lambda uu=u: self.friend_action("remove", uu), False)])
        if out:
            tk.Label(box, text="OUTGOING REQUESTS", bg=BG, fg=DIM, font=("Helvetica", 8, "bold")).pack(anchor="w", pady=(10, 2))
            for u in out:
                user_row(u, [("Cancel", lambda uu=u: self.friend_action("remove", uu), False)])
        tk.Label(box, text="FRIENDS — %d" % len(fns), bg=BG, fg=DIM, font=("Helvetica", 8, "bold")).pack(anchor="w", pady=(10, 2))
        if not fns:
            tk.Label(box, text="No friends yet. Add someone by username above.", bg=BG, fg=DIM).pack(anchor="w")
        for u in fns:
            user_row(u, [("Message", lambda uu=u: self.open_dm(uu), True), ("Remove", lambda uu=u: self.friend_action("remove", uu), False)])

    # ---------- discover ----------
    def load_discover(self):
        page = self.discover_page
        page.clear()
        tk.Label(page.inner, text="Loading…", bg=BG, fg=DIM, font=("Helvetica", 11)).pack(anchor="w", padx=16, pady=14)
        def work():
            try:
                res = self.api.discover()
            except Exception as exc:
                self.run_async(lambda: self.toast(str(exc), True))
                return
            self.run_async(lambda: self.render_discover(res or {}))
        threading.Thread(target=work, daemon=True).start()

    def render_discover(self, data):
        page = self.discover_page
        page.clear()
        box = page.inner
        box.configure(bg=BG, padx=16, pady=14)
        tk.Label(box, text="Discover OpenChat", bg=BG, fg=TEXT, font=("Helvetica", 15, "bold")).pack(anchor="w")
        member_ids = set(s.get("id") for s in self.servers)
        tk.Label(box, text="SERVERS", bg=BG, fg=DIM, font=("Helvetica", 8, "bold")).pack(anchor="w", pady=(10, 2))
        for s in data.get("servers") or []:
            if s.get("id") == "main":
                continue
            row = tk.Frame(box, bg=CARD)
            row.pack(fill="x", pady=2)
            tk.Label(row, text="%s\n%s · %d members · by %s" % (s.get("name") or "Server", s.get("description") or "No description", int(s.get("memberCount") or 0), s.get("ownerName") or "?"), bg=CARD, fg=TEXT, anchor="w", justify="left", font=("Helvetica", 10)).pack(side="left", padx=8, pady=6, fill="x", expand=True)
            if s.get("id") in member_ids:
                tk.Button(row, text="Open", command=lambda sid=s.get("id"): (self.refresh_sidebar(), self.select_server(sid)), bg=PANEL, fg=TEXT, relief="flat", padx=10, pady=4).pack(side="right", padx=8)
            else:
                def join(sid=s.get("id")):
                    def work():
                        try:
                            self.api.join_server(sid)
                            self.run_async(lambda: (self.toast("Joined server."), self.load_lists_silent(), self.load_discover()))
                        except Exception as exc:
                            self.run_async(lambda: self.toast(str(exc), True))
                    threading.Thread(target=work, daemon=True).start()
                tk.Button(row, text="Join", command=join, bg=ACCENT, fg="white", relief="flat", padx=10, pady=4).pack(side="right", padx=8)
        tk.Label(box, text="PEOPLE", bg=BG, fg=DIM, font=("Helvetica", 8, "bold")).pack(anchor="w", pady=(12, 2))
        for p in (data.get("people") or [])[:80]:
            if p.get("id") == (self.user or {}).get("id"):
                continue
            row = tk.Frame(box, bg=CARD)
            row.pack(fill="x", pady=2)
            tk.Button(row, text=_display_name(p) + "  " + _handle(p) + " · " + str(p.get("friendState") or ""), command=lambda pp=p: ProfileWindow(self, pp), bg=CARD, fg=TEXT, relief="flat", anchor="w", font=("Helvetica", 10), padx=6).pack(side="left", fill="x", expand=True, pady=6)
            state = p.get("friendState")
            if state == "friend":
                tk.Button(row, text="Message", command=lambda pp=p: self.open_dm(pp), bg=PANEL, fg=TEXT, relief="flat", padx=10, pady=4).pack(side="right", padx=8)
            elif state not in ("incoming", "outgoing"):
                tk.Button(row, text="Add friend", command=lambda pp=p: self.friend_action("add", pp), bg=ACCENT, fg="white", relief="flat", padx=10, pady=4).pack(side="right", padx=8)

    # ---------- notifications ----------
    def open_notifications(self):
        top = tk.Toplevel(self.frame)
        top.title("Notifications")
        top.configure(bg=BG)
        top.geometry("360x480")
        top.transient(self.frame.winfo_toplevel())
        head = tk.Frame(top, bg=BG)
        head.pack(fill="x", padx=12, pady=10)
        tk.Label(head, text="Notifications", bg=BG, fg=TEXT, font=("Helvetica", 13, "bold")).pack(side="left")
        def mark_all():
            def work():
                try:
                    self.api.read_all_notifications()
                except Exception:
                    pass
                self.run_async(lambda: (self.refresh_notifications_local(), top.destroy()))
            threading.Thread(target=work, daemon=True).start()
        tk.Button(head, text="Mark all read", command=mark_all, bg=CARD, fg=TEXT, relief="flat", padx=8, pady=3).pack(side="right")
        sw = ScrollFrame(top, bg=BG)
        sw.pack(fill="both", expand=True, padx=8, pady=(0, 8))
        items = self.notifications or []
        if not items:
            tk.Label(sw.inner, text="You are all caught up.", bg=BG, fg=DIM, font=("Helvetica", 10)).pack(anchor="w", padx=6, pady=8)
        for n in items[:40]:
            card = tk.Frame(sw.inner, bg=CARD)
            card.pack(fill="x", pady=2)
            title = ("● " if not n.get("read") else "") + str(n.get("title") or n.get("type") or "Notification")
            tk.Label(card, text=title, bg=CARD, fg=TEXT, anchor="w", font=("Helvetica", 10, "bold")).pack(anchor="w", padx=8, pady=(5, 0))
            if n.get("body"):
                tk.Label(card, text=str(n.get("body"))[:140], bg=CARD, fg=DIM, anchor="w", justify="left", wraplength=310, font=("Helvetica", 9)).pack(anchor="w", padx=8, pady=(0, 5))

    # ---------- server create/join/settings ----------
    def open_create_join(self):
        top = tk.Toplevel(self.frame)
        top.title("Add a server")
        top.configure(bg=BG)
        top.geometry("400x380")
        top.transient(self.frame.winfo_toplevel())
        box = tk.Frame(top, bg=BG)
        box.pack(fill="both", expand=True, padx=16, pady=14)
        tk.Label(box, text="Create a server", bg=BG, fg=TEXT, font=("Helvetica", 13, "bold")).pack(anchor="w")
        name_e = tk.Entry(box, bg=CARD, fg=TEXT, insertbackground=ACCENT, relief="flat", highlightthickness=1, highlightbackground=BORDER)
        name_e.pack(fill="x", pady=4, ipady=5)
        desc_e = tk.Entry(box, bg=CARD, fg=TEXT, insertbackground=ACCENT, relief="flat", highlightthickness=1, highlightbackground=BORDER)
        desc_e.pack(fill="x", pady=4, ipady=5)
        def create():
            n = name_e.get().strip()
            if not n:
                return
            def work():
                try:
                    self.api.create_server(n, desc_e.get().strip())
                    self.run_async(lambda: (top.destroy(), self.toast("Server created."), self.load_lists_silent()))
                except Exception as exc:
                    self.run_async(lambda: self.toast(str(exc), True))
            threading.Thread(target=work, daemon=True).start()
        tk.Button(box, text="Create server", command=create, bg=ACCENT, fg="white", relief="flat", padx=12, pady=6).pack(anchor="w", pady=6)
        tk.Label(box, text="Join with an invite code", bg=BG, fg=TEXT, font=("Helvetica", 12, "bold")).pack(anchor="w", pady=(14, 0))
        code_e = tk.Entry(box, bg=CARD, fg=TEXT, insertbackground=ACCENT, relief="flat", highlightthickness=1, highlightbackground=BORDER)
        code_e.pack(fill="x", pady=4, ipady=5)
        def join():
            c = code_e.get().strip()
            if not c:
                return
            def work():
                try:
                    self.api.join_invite(c)
                    self.run_async(lambda: (top.destroy(), self.toast("Joined server."), self.load_lists_silent()))
                except Exception as exc:
                    self.run_async(lambda: self.toast(str(exc), True))
            threading.Thread(target=work, daemon=True).start()
        tk.Button(box, text="Join server", command=join, bg=CARD, fg=TEXT, relief="flat", padx=12, pady=6).pack(anchor="w", pady=6)

    def open_server_settings(self, srv):
        top = tk.Toplevel(self.frame)
        top.title("Server settings")
        top.configure(bg=BG)
        top.geometry("420x480")
        top.transient(self.frame.winfo_toplevel())
        box = tk.Frame(top, bg=BG)
        box.pack(fill="both", expand=True, padx=16, pady=14)
        tk.Label(box, text="Server settings", bg=BG, fg=TEXT, font=("Helvetica", 13, "bold")).pack(anchor="w")
        icon_lbl = tk.Label(box, text=initial_of(srv.get("name")), bg=ACCENT, fg="white", font=("Helvetica", 18, "bold"), width=4, height=1)
        icon_lbl.pack(anchor="w", pady=8)
        def refresh_icon():
            icon_lbl.configure(text=initial_of(srv.get("name")))
            u = srv.get("icon")
            if u:
                ph = _load_photo(icon_lbl, u, 64, 64)
                if ph is not None:
                    icon_lbl.configure(image=ph, text="")
                    icon_lbl.image = ph
        refresh_icon()
        def apply_icon(data_url, err):
            if err or not data_url:
                self.toast(err or "Could not read image.", True)
                return
            def work():
                try:
                    res = self.api.update_server(srv.get("id"), {"icon": data_url})
                    self.run_async(lambda: (srv.update((res or {}).get("server") or {}), refresh_icon(), self.load_lists_silent(), self.toast("Server picture updated.")))
                except Exception as exc:
                    self.run_async(lambda: self.toast(str(exc), True))
            threading.Thread(target=work, daemon=True).start()
        def pick_icon():
            path = filedialog.askopenfilename(parent=top, title="Choose server picture", filetypes=[("Images", "*.png *.jpg *.jpeg *.webp *.gif")])
            if path:
                CropWindow(top, path, 256, 256, "png", apply_icon, "Crop server picture")
        btn_row = tk.Frame(box, bg=BG)
        btn_row.pack(anchor="w", pady=4)
        tk.Button(btn_row, text="Change server picture", command=pick_icon, bg=CARD, fg=TEXT, relief="flat", padx=8, pady=4).pack(side="left", padx=(0, 6))
        def remove_icon():
            def work():
                try:
                    res = self.api.update_server(srv.get("id"), {"icon": None})
                    self.run_async(lambda: (srv.update((res or {}).get("server") or {}), refresh_icon(), self.load_lists_silent(), self.toast("Server picture removed.")))
                except Exception as exc:
                    self.run_async(lambda: self.toast(str(exc), True))
            threading.Thread(target=work, daemon=True).start()
        tk.Button(btn_row, text="Remove picture", command=remove_icon, bg=CARD, fg=TEXT, relief="flat", padx=8, pady=4).pack(side="left")
        tk.Label(box, text="SERVER NAME", bg=BG, fg=DIM, font=("Helvetica", 8, "bold")).pack(anchor="w", pady=(8, 1))
        name_e = tk.Entry(box, bg=CARD, fg=TEXT, insertbackground=ACCENT, relief="flat", highlightthickness=1, highlightbackground=BORDER)
        name_e.pack(fill="x", ipady=5)
        name_e.insert(0, str(srv.get("name") or ""))
        tk.Label(box, text="DESCRIPTION", bg=BG, fg=DIM, font=("Helvetica", 8, "bold")).pack(anchor="w", pady=(8, 1))
        desc_e = tk.Entry(box, bg=CARD, fg=TEXT, insertbackground=ACCENT, relief="flat", highlightthickness=1, highlightbackground=BORDER)
        desc_e.pack(fill="x", ipady=5)
        desc_e.insert(0, str(srv.get("description") or ""))
        def save():
            n = name_e.get().strip()
            if not n:
                return
            def work():
                try:
                    res = self.api.update_server(srv.get("id"), {"name": n, "description": desc_e.get().strip()})
                    self.run_async(lambda: (srv.update((res or {}).get("server") or {}), self.load_lists_silent(), top.destroy(), self.toast("Server saved.")))
                except Exception as exc:
                    self.run_async(lambda: self.toast(str(exc), True))
            threading.Thread(target=work, daemon=True).start()
        tk.Button(box, text="Save server", command=save, bg=ACCENT, fg="white", relief="flat", padx=12, pady=6).pack(anchor="w", pady=8)
        tk.Label(box, text="INVITE", bg=BG, fg=DIM, font=("Helvetica", 8, "bold")).pack(anchor="w")
        inv_row = tk.Frame(box, bg=BG)
        inv_row.pack(fill="x", pady=4)
        inv_e = tk.Entry(inv_row, bg=CARD, fg=TEXT, relief="flat", highlightthickness=1, highlightbackground=BORDER)
        inv_e.pack(side="left", fill="x", expand=True, ipady=5)
        def make_invite():
            def work():
                try:
                    res = self.api.create_invite(srv.get("id"))
                    code = ((res or {}).get("invite") or {}).get("code") or (res or {}).get("code") or ""
                    self.run_async(lambda: (inv_e.delete(0, "end"), inv_e.insert(0, code), self.copy_text(code), self.toast("Invite code %s copied." % code)))
                except Exception as exc:
                    self.run_async(lambda: self.toast(str(exc), True))
            threading.Thread(target=work, daemon=True).start()
        tk.Button(inv_row, text="Create invite", command=make_invite, bg=CARD, fg=TEXT, relief="flat", padx=8, pady=4).pack(side="left", padx=6)
        if srv.get("isOwner"):
            def delete():
                if not messagebox.askyesno("Delete server", "Delete this server for all members?", parent=top):
                    return
                def work():
                    try:
                        self.api.delete_server(srv.get("id"))
                        self.run_async(lambda: (top.destroy(), setattr(self, "active_server", None), self.toast("Server deleted."), self.load_lists_silent(), self.select_server(None)))
                    except Exception as exc:
                        self.run_async(lambda: self.toast(str(exc), True))
                threading.Thread(target=work, daemon=True).start()
            tk.Button(box, text="Delete server", command=delete, bg=CARD, fg=RED, relief="flat", padx=12, pady=6).pack(anchor="w", pady=8)
        else:
            def leave():
                def work():
                    try:
                        self.api.leave_server(srv.get("id"))
                        self.run_async(lambda: (top.destroy(), setattr(self, "active_server", None), self.toast("Left server."), self.load_lists_silent(), self.select_server(None)))
                    except Exception as exc:
                        self.run_async(lambda: self.toast(str(exc), True))
                threading.Thread(target=work, daemon=True).start()
            tk.Button(box, text="Leave server", command=leave, bg=CARD, fg=RED, relief="flat", padx=12, pady=6).pack(anchor="w", pady=8)

    def open_main_server_settings(self):
        top = tk.Toplevel(self.frame)
        top.title("OpenChat server settings")
        top.configure(bg=BG)
        top.geometry("400x360")
        top.transient(self.frame.winfo_toplevel())
        box = tk.Frame(top, bg=BG)
        box.pack(fill="both", expand=True, padx=16, pady=14)
        tk.Label(box, text="Main server", bg=BG, fg=TEXT, font=("Helvetica", 13, "bold")).pack(anchor="w")
        entries = {}
        for key, label in [("name", "SERVER NAME"), ("description", "DESCRIPTION"), ("welcomeMessage", "WELCOME MESSAGE")]:
            tk.Label(box, text=label, bg=BG, fg=DIM, font=("Helvetica", 8, "bold")).pack(anchor="w", pady=(8, 1))
            e = tk.Entry(box, bg=CARD, fg=TEXT, insertbackground=ACCENT, relief="flat", highlightthickness=1, highlightbackground=BORDER)
            e.pack(fill="x", ipady=5)
            e.insert(0, str(self.server_cfg.get(key) or ""))
            entries[key] = e
        def save():
            body = {k: e.get().strip() for k, e in entries.items()}
            def work():
                try:
                    res = self.api.update_server_config(body)
                    self.run_async(lambda: (setattr(self, "server_cfg", (res or {}).get("server") or self.server_cfg), self.refresh_sidebar(), top.destroy(), self.toast("Server saved.")))
                except Exception as exc:
                    self.run_async(lambda: self.toast(str(exc), True))
            threading.Thread(target=work, daemon=True).start()
        tk.Button(box, text="Save server", command=save, bg=ACCENT, fg="white", relief="flat", padx=12, pady=6).pack(anchor="w", pady=10)

    # ---------- settings / misc ----------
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

    def logout(self):
        cfg = load_config()
        cfg["token"] = ""
        save_config(cfg)
        self.app.show_login()


def main():
    App().run()


if __name__ == "__main__":
    main()
