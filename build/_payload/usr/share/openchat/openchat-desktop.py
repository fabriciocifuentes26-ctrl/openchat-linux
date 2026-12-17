#!/usr/bin/env python3
"""OpenChat native desktop client (Linux).
Connects ONLY to the OpenChat API at https://openchat-pjym.onrender.com.
No browser, no webview, no embedded webpage.
"""
import json
import os
import threading
import urllib.request
import urllib.error
from pathlib import Path

import gi
gi.require_version('Gtk', '3.0')
from gi.repository import Gtk, GLib, Gdk, Pango

API_BASE = "https://openchat-pjym.onrender.com"
APP_NAME = "OpenChat"
CONFIG_DIR = Path(os.environ.get("XDG_CONFIG_HOME", Path.home() / ".config")) / "openchat"
CONFIG_FILE = CONFIG_DIR / "desktop.json"


def _conf_load():
    try:
        return json.loads(CONFIG_FILE.read_text())
    except Exception:
        return {}


def _conf_save(data):
    CONFIG_DIR.mkdir(parents=True, exist_ok=True)
    CONFIG_FILE.write_text(json.dumps(data, indent=2))


class Api:
    def __init__(self, token=""):
        self.base = API_BASE.rstrip("/")
        self.token = token or ""

    def _req(self, method, path, body=None, auth=True):
        url = self.base + (path if path.startswith("/") else "/" + path)
        data = None
        headers = {"Accept": "application/json", "User-Agent": "OpenChatDesktop/2.0 (Linux; native)", "X-OpenChat-Desktop": "1"}
        if auth and self.token:
            headers["Authorization"] = "Bearer " + self.token
        if body is not None:
            data = json.dumps(body).encode("utf-8")
            headers["Content-Type"] = "application/json; charset=utf-8"
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=25) as resp:
                raw = resp.read().decode("utf-8", "replace")
        except urllib.error.HTTPError as e:
            raw = e.read().decode("utf-8", "replace")
            msg = None
            try:
                o = json.loads(raw)
                msg = o.get("message")
            except Exception:
                pass
            raise RuntimeError(msg or f"Request failed ({e.code})")
        except Exception as e:
            raise RuntimeError(f"Could not reach OpenChat server: {e}")
        try:
            return json.loads(raw)
        except Exception:
            raise RuntimeError("Server returned an invalid response.")

    def health(self):
        return self._req("GET", "/api/health", None, False)

    def login(self, username, email, password):
        return self._req("POST", "/api/auth/login", {"username": username, "email": email, "password": password}, False)

    def register(self, username, email, password):
        return self._req("POST", "/api/auth/register", {"username": username, "email": email, "password": password}, False)

    def verify_code(self, challenge_id, code):
        return self._req("POST", "/api/auth/verify-code", {"challengeId": challenge_id, "code": code}, False)

    def resend_code(self, challenge_id):
        return self._req("POST", "/api/auth/resend-code", {"challengeId": challenge_id}, False)

    def me(self):
        return self._req("GET", "/api/auth/me")

    def channels(self):
        return self._req("GET", "/api/chat/channels")

    def messages(self, channel):
        return self._req("GET", "/api/chat/messages?channel=" + urllib.request.quote(channel or ""))

    def send_message(self, channel, content):
        return self._req("POST", "/api/chat/messages", {"channel": channel, "content": content})

    def friends(self):
        return self._req("GET", "/api/friends")

    def dms(self):
        return self._req("GET", "/api/dm/threads")

    def dm_messages(self, thread_id):
        return self._req("GET", "/api/dm/messages?thread=" + urllib.request.quote(thread_id or ""))

    def send_dm(self, thread_id, content):
        return self._req("POST", "/api/dm/messages", {"threadId": thread_id, "content": content})


def ui(fn, *a, **k):
    GLib.idle_add(fn, *a, **k)


class LoginWindow(Gtk.Window):
    def __init__(self, app):
        super().__init__(title="OpenChat - Sign in")
        self.app = app
        self.api = Api()
        self.challenge_id = None
        self.set_default_size(480, 560)
        self.set_position(Gtk.WindowPosition.CENTER)
        self.set_border_width(0)

        outer = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=0)
        self.add(outer)

        header = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6)
        header.set_margin_top(28)
        header.set_margin_bottom(18)
        header.set_margin_start(28)
        header.set_margin_end(28)
        outer.pack_start(header, False, False, 0)

        title = Gtk.Label()
        title.set_markup("<span size='xx-large' weight='bold'>OpenChat</span>")
        title.set_xalign(0)
        header.pack_start(title, False, False, 0)
        sub = Gtk.Label(label="Native desktop client. Connects to openchat.loca.lt.")
        sub.set_xalign(0)
        sub.get_style_context().add_class("dim-label")
        header.pack_start(sub, False, False, 0)

        self.stack = Gtk.Stack()
        self.stack.set_transition_type(Gtk.StackTransitionType.SLIDE_LEFT_RIGHT)
        outer.pack_start(self.stack, True, True, 0)

        self._build_login()
        self._build_code()
        self.status = Gtk.Label(label="")
        self.status.set_xalign(0)
        self.status.set_margin_start(28)
        self.status.set_margin_end(28)
        self.status.set_margin_bottom(18)
        self.status.set_line_wrap(True)
        outer.pack_start(self.status, False, False, 0)

        self.show_all()
        self.code_box.hide()

    def _build_login(self):
        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=10)
        box.set_margin_start(28)
        box.set_margin_end(28)
        box.set_margin_top(6)
        self.stack.add_named(box, "login")

        self.user_entry = Gtk.Entry()
        self.user_entry.set_placeholder_text("Username")
        box.pack_start(self._labeled("Username", self.user_entry), False, False, 0)

        self.email_entry = Gtk.Entry()
        self.email_entry.set_placeholder_text("Email")
        box.pack_start(self._labeled("Email", self.email_entry), False, False, 0)

        self.pass_entry = Gtk.Entry()
        self.pass_entry.set_placeholder_text("Password")
        self.pass_entry.set_visibility(False)
        self.pass_entry.set_input_purpose(Gtk.InputPurpose.PASSWORD)
        box.pack_start(self._labeled("Password", self.pass_entry), False, False, 0)

        btn_row = Gtk.Box(spacing=10)
        box.pack_start(btn_row, False, False, 8)
        login_btn = Gtk.Button(label="Sign in")
        login_btn.get_style_context().add_class("suggested-action")
        login_btn.connect("clicked", self.on_login)
        btn_row.pack_start(login_btn, True, True, 0)
        reg_btn = Gtk.Button(label="Create account")
        reg_btn.connect("clicked", self.on_register)
        btn_row.pack_start(reg_btn, True, True, 0)

        info = Gtk.Label(label=f"Server: {API_BASE}")
        info.set_xalign(0)
        info.get_style_context().add_class("dim-label")
        box.pack_start(info, False, False, 6)

    def _build_code(self):
        self.code_box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=10)
        self.code_box.set_margin_start(28)
        self.code_box.set_margin_end(28)
        self.code_box.set_margin_top(6)
        self.stack.add_named(self.code_box, "code")

        self.code_info = Gtk.Label(label="Enter the verification code sent to your email.")
        self.code_info.set_xalign(0)
        self.code_info.set_line_wrap(True)
        self.code_box.pack_start(self.code_info, False, False, 0)

        self.code_entry = Gtk.Entry()
        self.code_entry.set_placeholder_text("6-digit code")
        self.code_box.pack_start(self._labeled("Verification code", self.code_entry), False, False, 0)

        row = Gtk.Box(spacing=10)
        self.code_box.pack_start(row, False, False, 8)
        verify = Gtk.Button(label="Verify")
        verify.get_style_context().add_class("suggested-action")
        verify.connect("clicked", self.on_verify)
        row.pack_start(verify, True, True, 0)
        resend = Gtk.Button(label="Resend code")
        resend.connect("clicked", self.on_resend)
        row.pack_start(resend, True, True, 0)
        back = Gtk.Button(label="Back")
        back.connect("clicked", lambda *_: self.stack.set_visible_child_name("login"))
        row.pack_start(back, False, False, 0)

    def _labeled(self, label, widget):
        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=4)
        l = Gtk.Label(label=label)
        l.set_xalign(0)
        box.pack_start(l, False, False, 0)
        box.pack_start(widget, False, False, 0)
        return box

    def set_status(self, msg, error=False):
        self.status.set_markup(f"<span foreground='{'#d35f5f' if error else '#8a8fa3'}'>{GLib.markup_escape_text(msg)}</span>")

    def _auth_submit(self, mode):
        username = self.user_entry.get_text().strip()
        email = self.email_entry.get_text().strip()
        password = self.pass_entry.get_text()
        if not username or not email or not password:
            self.set_status("Username, email, and password are required.", True)
            return
        self.set_status("Working...")
        def work():
            try:
                fn = self.api.register if mode == "register" else self.api.login
                res = fn(username, email, password)
                ui(self._handle_auth_result, res)
            except Exception as e:
                ui(self.set_status, str(e), True)
        threading.Thread(target=work, daemon=True).start()

    def _handle_auth_result(self, res):
        if not res.get("success"):
            self.set_status(res.get("message", "Sign in failed."), True)
            return
        if res.get("verificationRequired"):
            self.challenge_id = res.get("challengeId")
            masked = res.get("maskedEmail") or res.get("email") or "your email"
            self.code_info.set_text(f"Enter the 6-digit code sent to {masked}.")
            self.stack.set_visible_child_name("code")
            self.code_box.show_all()
            self.set_status("Verification code sent.")
            return
        self._finish_auth(res)

    def _finish_auth(self, res):
        token = res.get("token")
        user = res.get("user") or {}
        if not token:
            self.set_status("Login succeeded but no session token was returned.", True)
            return
        conf = _conf_load()
        conf["token"] = token
        conf["username"] = user.get("username", "")
        _conf_save(conf)
        self.set_status("Signed in. Loading...")
        self.app.open_main(token, user)

    def on_login(self, *_):
        self._auth_submit("login")

    def on_register(self, *_):
        self._auth_submit("register")

    def on_verify(self, *_):
        code = self.code_entry.get_text().strip()
        if not self.challenge_id or not code:
            self.set_status("Enter the verification code.", True)
            return
        self.set_status("Verifying...")
        def work():
            try:
                res = self.api.verify_code(self.challenge_id, code)
                ui(self._finish_auth, res)
            except Exception as e:
                ui(self.set_status, str(e), True)
        threading.Thread(target=work, daemon=True).start()

    def on_resend(self, *_):
        if not self.challenge_id:
            return
        self.set_status("Resending code...")
        def work():
            try:
                res = self.api.resend_code(self.challenge_id)
                ui(self.set_status, res.get("message", "Code resent."))
            except Exception as e:
                ui(self.set_status, str(e), True)
        threading.Thread(target=work, daemon=True).start()

class MainWindow(Gtk.Window):
    def __init__(self, app, token, user):
        super().__init__(title="OpenChat")
        self.app = app
        self.api = Api(token)
        self.user = user or {}
        self.current_channel = None
        self.current_thread = None
        self.mode = "channel"
        self.set_default_size(1000, 680)
        self.set_position(Gtk.WindowPosition.CENTER)

        root = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL)
        self.add(root)

        sidebar = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6)
        sidebar.set_size_request(260, -1)
        sidebar.set_margin_top(10)
        sidebar.set_margin_bottom(10)
        sidebar.set_margin_start(10)
        sidebar.set_margin_end(6)
        root.pack_start(sidebar, False, False, 0)

        me = Gtk.Label()
        me.set_markup(f"<b>{GLib.markup_escape_text(self.user.get('username','User'))}</b>\n<span size='small' foreground='#8a8fa3'>{GLib.markup_escape_text(API_BASE)}</span>")
        me.set_xalign(0)
        sidebar.pack_start(me, False, False, 4)

        nb = Gtk.Notebook()
        sidebar.pack_start(nb, True, True, 0)

        self.chan_store = Gtk.ListStore(str, str) # id, name
        self.chan_view = Gtk.TreeView(model=self.chan_store)
        r = Gtk.CellRendererText()
        col = Gtk.TreeViewColumn("Channels", r, text=1)
        self.chan_view.append_column(col)
        self.chan_view.connect("row-activated", self.on_channel_activate)
        sw1 = Gtk.ScrolledWindow(); sw1.add(self.chan_view)
        nb.append_page(sw1, Gtk.Label(label="Channels"))

        self.dm_store = Gtk.ListStore(str, str)
        self.dm_view = Gtk.TreeView(model=self.dm_store)
        r2 = Gtk.CellRendererText()
        col2 = Gtk.TreeViewColumn("DMs", r2, text=1)
        self.dm_view.append_column(col2)
        self.dm_view.connect("row-activated", self.on_dm_activate)
        sw2 = Gtk.ScrolledWindow(); sw2.add(self.dm_view)
        nb.append_page(sw2, Gtk.Label(label="DMs"))

        btn_box = Gtk.Box(spacing=6)
        sidebar.pack_start(btn_box, False, False, 0)
        refresh = Gtk.Button(label="Refresh")
        refresh.connect("clicked", lambda *_: self.refresh_all())
        btn_box.pack_start(refresh, True, True, 0)
        logout = Gtk.Button(label="Log out")
        logout.connect("clicked", self.on_logout)
        btn_box.pack_start(logout, True, True, 0)

        main = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6)
        main.set_margin_top(10)
        main.set_margin_bottom(10)
        main.set_margin_start(6)
        main.set_margin_end(10)
        root.pack_start(main, True, True, 0)

        self.header = Gtk.Label(label="Select a channel")
        self.header.set_xalign(0)
        self.header.set_markup("<b>Select a channel</b>")
        main.pack_start(self.header, False, False, 4)

        self.msg_store = Gtk.ListStore(str, str, str) # author, content, time
        self.msg_view = Gtk.TreeView(model=self.msg_store)
        self.msg_view.set_headers_visible(False)
        for i, title in enumerate(["User", "Message"]):
            renderer = Gtk.CellRendererText()
            if i == 1:
                renderer.set_property("wrap-mode", Pango.WrapMode.WORD_CHAR)
                renderer.set_property("wrap-width", 600)
            c = Gtk.TreeViewColumn(title, renderer, text=i)
            c.set_expand(i == 1)
            self.msg_view.append_column(c)
        swm = Gtk.ScrolledWindow()
        swm.set_vexpand(True)
        swm.add(self.msg_view)
        main.pack_start(swm, True, True, 0)

        bottom = Gtk.Box(spacing=6)
        main.pack_start(bottom, False, False, 0)
        self.entry = Gtk.Entry()
        self.entry.set_placeholder_text("Type a message...")
        self.entry.connect("activate", self.on_send)
        bottom.pack_start(self.entry, True, True, 0)
        send = Gtk.Button(label="Send")
        send.get_style_context().add_class("suggested-action")
        send.connect("clicked", self.on_send)
        bottom.pack_start(send, False, False, 0)

        self.status = Gtk.Label(label="")
        self.status.set_xalign(0)
        self.status.get_style_context().add_class("dim-label")
        main.pack_start(self.status, False, False, 0)

        self.show_all()
        self.refresh_all()
        GLib.timeout_add_seconds(5, self._tick)

    def set_status(self, msg):
        self.status.set_text(msg or "")

    def refresh_all(self):
        self.set_status("Refreshing...")
        def work():
            try:
                ch = self.api.channels()
                dm = self.api.dms()
                ui(self._load_lists, ch, dm)
            except Exception as e:
                ui(self.set_status, str(e))
        threading.Thread(target=work, daemon=True).start()

    def _load_lists(self, ch, dm):
        self.chan_store.clear()
        channels = (ch or {}).get("channels") or []
        for c in channels:
            self.chan_store.append([c.get("id",""), "#" + (c.get("name") or c.get("id",""))])
        self.dm_store.clear()
        threads = (dm or {}).get("threads") or (dm or {}).get("dms") or []
        for t in threads:
            name = t.get("username") or t.get("name") or t.get("id","")
            self.dm_store.append([t.get("id",""), name])
        self.set_status(f"Connected to {API_BASE}")
        if self.current_channel:
            self.load_messages()

    def on_channel_activate(self, view, path, col):
        it = self.chan_store.get_iter(path)
        self.current_channel = self.chan_store.get_value(it, 0)
        name = self.chan_store.get_value(it, 1)
        self.current_thread = None
        self.mode = "channel"
        self.header.set_markup(f"<b>{GLib.markup_escape_text(name)}</b>")
        self.load_messages()

    def on_dm_activate(self, view, path, col):
        it = self.dm_store.get_iter(path)
        self.current_thread = self.dm_store.get_value(it, 0)
        name = self.dm_store.get_value(it, 1)
        self.current_channel = None
        self.mode = "dm"
        self.header.set_markup(f"<b>DM: {GLib.markup_escape_text(name)}</b>")
        self.load_messages()

    def load_messages(self):
        def work():
            try:
                if self.mode == "dm" and self.current_thread:
                    res = self.api.dm_messages(self.current_thread)
                    msgs = (res or {}).get("messages") or []
                elif self.current_channel:
                    res = self.api.messages(self.current_channel)
                    msgs = (res or {}).get("messages") or []
                else:
                    msgs = []
                ui(self._render_messages, msgs)
            except Exception as e:
                ui(self.set_status, str(e))
        threading.Thread(target=work, daemon=True).start()

    def _render_messages(self, msgs):
        self.msg_store.clear()
        for m in msgs[-200:]:
            author = m.get("username") or (m.get("author") or {}).get("username") or "user"
            content = m.get("content") or m.get("text") or ""
            ts = m.get("createdAt") or m.get("timestamp") or ""
            self.msg_store.append([author, content, ts])
        # scroll to bottom
        n = len(self.msg_store)
        if n > 0:
            self.msg_view.scroll_to_cell(Gtk.TreePath(n-1), None, False, 0, 0)

    def on_send(self, *_):
        text = self.entry.get_text().strip()
        if not text:
            return
        self.entry.set_text("")
        def work():
            try:
                if self.mode == "dm" and self.current_thread:
                    self.api.send_dm(self.current_thread, text)
                elif self.current_channel:
                    self.api.send_message(self.current_channel, text)
                else:
                    ui(self.set_status, "Select a channel or DM first.")
                    return
                ui(self.load_messages)
            except Exception as e:
                ui(self.set_status, str(e))
        threading.Thread(target=work, daemon=True).start()

    def _tick(self):
        if self.current_channel or self.current_thread:
            self.load_messages()
        return True

    def on_logout(self, *_):
        conf = _conf_load()
        conf["token"] = ""
        _conf_save(conf)
        self.destroy()
        self.app.show_login()


class OpenChatApp:
    def __init__(self):
        self.win = None
        conf = _conf_load()
        token = conf.get("token")
        if token:
            # verify token
            try:
                api = Api(token)
                me = api.me()
                user = (me or {}).get("user") or {}
                if user:
                    self.open_main(token, user)
                    return
            except Exception:
                pass
        self.show_login()

    def show_login(self):
        self.win = LoginWindow(self)
        self.win.connect("destroy", Gtk.main_quit)

    def open_main(self, token, user):
        if self.win:
            try:
                self.win.destroy()
            except Exception:
                pass
        self.win = MainWindow(self, token, user)
        self.win.connect("destroy", Gtk.main_quit)


def main():
    # Hard lock to the requested API endpoint.
    global API_BASE
    API_BASE = "https://openchat-pjym.onrender.com"
    OpenChatApp()
    Gtk.main()


if __name__ == "__main__":
    main()
