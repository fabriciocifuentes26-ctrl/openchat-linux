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
        save_config(config)
        old = self.window
        self.window = MainView(self, token, user)
        if old is not None:
            try:
                old.frame.destroy()
            except Exception:
                pass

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


class MainView:
    def __init__(self, app, token, user):
        self.app = app
        self.root = app.root
        self.api = Api(token)
        self.user = user or {}
        self.mode = "channel"
        self.current_channel = None
        self.current_channel_name = ""
        self.current_friend = None
        self.current_friend_name = ""
        self.last_signature = None
        self.busy = False

        self.frame = tk.Frame(self.root, bg=BG)
        self.frame.pack(fill="both", expand=True)

        sidebar = tk.Frame(self.frame, bg=SIDEBAR, width=260)
        sidebar.pack(side="left", fill="y")
        sidebar.pack_propagate(False)

        card = tk.Frame(sidebar, bg=CARD, highlightbackground=BORDER, highlightthickness=1)
        card.pack(fill="x", padx=12, pady=12)
        tk.Label(card, text=initial_of(self.user.get("username")), bg=ACCENT, fg="white", font=("Helvetica", 14, "bold"), width=3, height=1).pack(side="left", padx=8, pady=8)
        names = tk.Frame(card, bg=CARD)
        names.pack(side="left", anchor="w")
        tk.Label(names, text=self.user.get("username", "User"), bg=CARD, fg=TEXT, font=("Helvetica", 12, "bold")).pack(anchor="w")
        tk.Label(names, text="#" + str(self.user.get("discriminator", "0000")), bg=CARD, fg=DIM, font=("Helvetica", 9)).pack(anchor="w")

        tk.Label(sidebar, text="CHANNELS", bg=SIDEBAR, fg=DIM, font=("Helvetica", 9, "bold")).pack(anchor="w", padx=14, pady=(6, 2))
        self.chan_list = tk.Listbox(sidebar, bg=SIDEBAR, fg=TEXT, selectbackground="#1f2434", selectforeground=TEXT, relief="flat", highlightthickness=0, activestyle="none", height=8, font=("Helvetica", 11))
        self.chan_list.pack(fill="x", padx=8)
        self.chan_list.bind("<<ListboxSelect>>", self.on_channel_selected)

        tk.Label(sidebar, text="DIRECT MESSAGES", bg=SIDEBAR, fg=DIM, font=("Helvetica", 9, "bold")).pack(anchor="w", padx=14, pady=(12, 2))
        self.dm_list = tk.Listbox(sidebar, bg=SIDEBAR, fg=TEXT, selectbackground="#1f2434", selectforeground=TEXT, relief="flat", highlightthickness=0, activestyle="none", height=10, font=("Helvetica", 11))
        self.dm_list.pack(fill="both", expand=True, padx=8)
        self.dm_list.bind("<<ListboxSelect>>", self.on_dm_selected)

        footer = tk.Frame(sidebar, bg=SIDEBAR)
        footer.pack(fill="x", padx=10, pady=10)
        tk.Button(footer, text="Refresh", command=self.refresh_lists, bg=CARD, fg=TEXT, relief="flat", font=("Helvetica", 10, "bold"), padx=8, pady=5).pack(side="left", expand=True, fill="x", padx=(0, 4))
        tk.Button(footer, text="Log out", command=self.logout, bg=CARD, fg=TEXT, relief="flat", font=("Helvetica", 10, "bold"), padx=8, pady=5).pack(side="left", expand=True, fill="x", padx=(4, 0))

        main = tk.Frame(self.frame, bg=BG)
        main.pack(side="left", fill="both", expand=True)
        header = tk.Frame(main, bg=PANEL, highlightbackground=BORDER, highlightthickness=1)
        header.pack(fill="x")
        self.header_title = tk.Label(header, text="Select a channel", bg=PANEL, fg=TEXT, font=("Helvetica", 14, "bold"))
        self.header_title.pack(anchor="w", padx=16, pady=(10, 0))
        self.header_sub = tk.Label(header, text="Connected to " + API_BASE, bg=PANEL, fg=DIM, font=("Helvetica", 9))
        self.header_sub.pack(anchor="w", padx=16, pady=(0, 10))

        self.msg_frame = tk.Frame(main, bg=BG)
        self.msg_frame.pack(fill="both", expand=True, padx=0, pady=0)
        self.msg_text = tk.Text(self.msg_frame, bg=BG, fg=TEXT, relief="flat", wrap="word", state="disabled", font=("Helvetica", 12), padx=14, pady=10, insertbackground=BG)
        self.msg_text.pack(fill="both", expand=True)
        self.msg_text.tag_configure("author", foreground="#a99bff", font=("Helvetica", 12, "bold"))
        self.msg_text.tag_configure("time", foreground=DIM, font=("Helvetica", 9))
        self.msg_text.tag_configure("body", foreground="#dfe3ee", font=("Helvetica", 12))
        self.msg_text.tag_configure("dim", foreground=DIM, font=("Helvetica", 11))

        composer = tk.Frame(main, bg=PANEL, highlightbackground=BORDER, highlightthickness=1)
        composer.pack(fill="x")
        self.entry = tk.Entry(composer, bg=CARD, fg=TEXT, insertbackground=ACCENT, relief="flat", highlightthickness=1, highlightbackground=BORDER, highlightcolor=ACCENT, font=("Helvetica", 12))
        self.entry.pack(side="left", fill="x", expand=True, padx=12, pady=10, ipady=6)
        self.entry.bind("<Return>", lambda *_: self.send())
        tk.Button(composer, text="Send", command=self.send, bg=ACCENT, fg="white", activebackground="#8b70ff", activeforeground="white", relief="flat", font=("Helvetica", 11, "bold"), padx=18, pady=7).pack(side="left", padx=(0, 12), pady=10)

        self.status = tk.Label(main, text="", bg=BG, fg=DIM, anchor="w", font=("Helvetica", 9))
        self.status.pack(fill="x", padx=16, pady=(0, 6))

        self.refresh_lists()
        self.root.after(4000, self._poll)

    def set_status(self, text):
        self.status.configure(text=text or "")

    def _poll(self):
        try:
            if self.root.winfo_exists():
                self.load_messages()
                self.root.after(4000, self._poll)
        except Exception:
            pass

    def refresh_lists(self):
        def work():
            try:
                channels = self.api.channels()
                friends = self.api.friends()
                self.root.after(0, self.apply_lists, channels, friends)
            except Exception as exc:
                self.root.after(0, self.set_status, str(exc))
        threading.Thread(target=work, daemon=True).start()

    def apply_lists(self, channels_result, friends_result):
        self.channels = (channels_result or {}).get("channels") or []
        self.chan_list.delete(0, "end")
        for channel in self.channels:
            self.chan_list.insert("end", "#  " + str(channel.get("name") or channel.get("id")))
        self.friends = (friends_result or {}).get("friends") or []
        self.dm_list.delete(0, "end")
        for friend in self.friends:
            self.dm_list.insert("end", "  " + str(friend.get("username") or "Friend"))
        self.set_status("Connected to " + API_BASE)

    def on_channel_selected(self, _event=None):
        sel = self.chan_list.curselection()
        if not sel:
            return
        channel = self.channels[sel[0]]
        self.mode = "channel"
        self.current_channel = channel.get("id")
        self.current_channel_name = channel.get("name") or channel.get("id")
        self.current_friend = None
        self.last_signature = None
        self.dm_list.selection_clear(0, "end")
        self.header_title.configure(text="#  " + str(self.current_channel_name))
        self.header_sub.configure(text="Channel \u00b7 " + API_BASE)
        self.load_messages()

    def on_dm_selected(self, _event=None):
        sel = self.dm_list.curselection()
        if not sel:
            return
        friend = self.friends[sel[0]]
        self.mode = "dm"
        self.current_friend = friend.get("id")
        self.current_friend_name = friend.get("username") or "Friend"
        self.current_channel = None
        self.last_signature = None
        self.chan_list.selection_clear(0, "end")
        self.header_title.configure(text=self.current_friend_name)
        self.header_sub.configure(text="Direct message \u00b7 " + API_BASE)
        self.load_messages()

    def load_messages(self):
        if self.busy:
            return
        mode, channel, friend = self.mode, self.current_channel, self.current_friend
        if mode == "channel" and not channel:
            return
        if mode == "dm" and not friend:
            return
        self.busy = True
        def work():
            try:
                result = self.api.messages(channel) if mode == "channel" else self.api.dm_messages(friend)
                self.root.after(0, self.render_messages, result, mode, channel, friend)
            except Exception as exc:
                self.root.after(0, self.set_status, str(exc))
            finally:
                self.root.after(0, self._worker_done)
        threading.Thread(target=work, daemon=True).start()

    def _worker_done(self):
        self.busy = False

    def render_messages(self, result, mode, channel, friend):
        if mode != self.mode:
            return
        if mode == "channel" and channel != self.current_channel:
            return
        if mode == "dm" and friend != self.current_friend:
            return
        messages = (result or {}).get("messages") or []
        signature = (len(messages), messages[-1].get("id") if messages else None)
        if signature == self.last_signature:
            return
        self.last_signature = signature
        self.msg_text.configure(state="normal")
        self.msg_text.delete("1.0", "end")
        if not messages:
            self.msg_text.insert("end", "No messages yet. Say hello!", "dim")
        for message in messages:
            author = message.get("author") or {}
            username = str(author.get("username") or "user")
            self.msg_text.insert("end", username + " ", "author")
            self.msg_text.insert("end", short_time(message.get("ts")) + "\n", "time")
            self.msg_text.insert("end", str(message.get("content") or "") + "\n\n", "body")
        self.msg_text.configure(state="disabled")
        self.msg_text.see("end")

    def send(self):
        content = self.entry.get().strip()
        if not content:
            return
        if self.mode == "channel" and not self.current_channel:
            self.set_status("Pick a channel first.")
            return
        if self.mode == "dm" and not self.current_friend:
            self.set_status("Pick a friend first.")
            return
        mode, channel, friend = self.mode, self.current_channel, self.current_friend
        self.entry.delete(0, "end")
        def work():
            try:
                if mode == "channel":
                    self.api.send_message(channel, content)
                else:
                    self.api.send_dm(friend, content)
                self.root.after(0, self.load_messages)
            except Exception as exc:
                self.root.after(0, self.set_status, str(exc))
        threading.Thread(target=work, daemon=True).start()

    def logout(self):
        config = load_config()
        config["token"] = ""
        save_config(config)
        self.app.show_login()


def main():
    App().run()


if __name__ == "__main__":
    main()
