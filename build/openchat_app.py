# OpenChat native Linux desktop client (GTK3).
# No browser, no webview, no embedded webpage: talks to the OpenChat HTTP API only.
import json
import os
import socket
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import gi
gi.require_version("Gtk", "3.0")
gi.require_version("Gdk", "3.0")
from gi.repository import Gdk, GLib, Gtk, Pango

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


def apply_css():
    screen = Gdk.Screen.get_default()
    if screen is None:
        return
    provider = Gtk.CssProvider()
    provider.load_from_data(CSS)
    Gtk.StyleContext.add_provider_for_screen(
        screen, provider, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION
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


class MainWindow(Gtk.Window):
    def __init__(self, app, token, user):
        super().__init__(title="OpenChat")
        self.app = app
        self.api = Api(token)
        self.user = user or {}
        self.mode = "channel"
        self.current_channel = None
        self.current_channel_name = ""
        self.current_friend = None
        self.current_friend_name = ""
        self.last_signature = None
        self.busy = False
        self._retry_source = None

        self.set_default_size(1100, 740)
        self.set_position(Gtk.WindowPosition.CENTER)
        add_titlebar(self, "OpenChat")
        self.connect("delete-event", self.on_user_close)

        root = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=0)
        self.add(root)

        sidebar = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=8)
        sidebar.set_size_request(280, -1)
        sidebar.get_style_context().add_class("sidebar")
        sidebar.set_margin_top(14)
        sidebar.set_margin_bottom(14)
        sidebar.set_margin_start(12)
        sidebar.set_margin_end(10)
        root.pack_start(sidebar, False, False, 0)

        card = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=10)
        card.get_style_context().add_class("chip")
        avatar = Gtk.Label(label=initial_of(self.user.get("username")))
        avatar.get_style_context().add_class("avatar")
        avatar.set_size_request(40, 40)
        avatar.set_xalign(0.5)
        avatar.set_yalign(0.5)
        card.pack_start(avatar, False, False, 0)
        names = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=1)
        name = Gtk.Label(label=self.user.get("username", "User"))
        name.set_xalign(0)
        name.get_style_context().add_class("user-name")
        names.pack_start(name, False, False, 0)
        tag = Gtk.Label(label="#" + str(self.user.get("discriminator", "0000")))
        tag.set_xalign(0)
        tag.get_style_context().add_class("user-tag")
        names.pack_start(tag, False, False, 0)
        card.pack_start(names, True, True, 0)
        online = Gtk.Label()
        online.get_style_context().add_class("dot-green")
        online.set_size_request(9, 9)
        card.pack_start(online, False, False, 0)
        sidebar.pack_start(card, False, False, 0)

        chan_title = Gtk.Label(label="CHANNELS")
        chan_title.set_xalign(0)
        chan_title.get_style_context().add_class("sidebar-title")
        chan_title.set_margin_top(6)
        sidebar.pack_start(chan_title, False, False, 0)

        chan_scroll = Gtk.ScrolledWindow()
        chan_scroll.set_policy(Gtk.PolicyType.NEVER, Gtk.PolicyType.AUTOMATIC)
        chan_scroll.set_min_content_height(140)
        chan_scroll.set_max_content_height(230)
        self.chan_list = Gtk.ListBox()
        self.chan_list.set_selection_mode(Gtk.SelectionMode.SINGLE)
        self.chan_list.connect("row-selected", self.on_channel_selected)
        chan_scroll.add(self.chan_list)
        sidebar.pack_start(chan_scroll, False, False, 0)

        dm_title = Gtk.Label(label="DIRECT MESSAGES")
        dm_title.set_xalign(0)
        dm_title.get_style_context().add_class("sidebar-title")
        sidebar.pack_start(dm_title, False, False, 0)

        dm_scroll = Gtk.ScrolledWindow()
        dm_scroll.set_policy(Gtk.PolicyType.NEVER, Gtk.PolicyType.AUTOMATIC)
        dm_scroll.set_min_content_height(120)
        self.dm_list = Gtk.ListBox()
        self.dm_list.set_selection_mode(Gtk.SelectionMode.SINGLE)
        self.dm_list.connect("row-selected", self.on_dm_selected)
        dm_scroll.add(self.dm_list)
        sidebar.pack_start(dm_scroll, True, True, 0)

        footer = Gtk.Box(spacing=8)
        refresh = Gtk.Button(label="Refresh")
        refresh.get_style_context().add_class("ghost")
        refresh.connect("clicked", lambda *_: self.refresh_lists())
        footer.pack_start(refresh, True, True, 0)
        logout = Gtk.Button(label="Log out")
        logout.get_style_context().add_class("ghost")
        logout.connect("clicked", self.on_logout)
        footer.pack_start(logout, True, True, 0)
        sidebar.pack_start(footer, False, False, 0)

        main = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=0)
        root.pack_start(main, True, True, 0)

        header = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=1)
        header.get_style_context().add_class("header")
        self.header_title = Gtk.Label(label="Select a channel")
        self.header_title.set_xalign(0)
        self.header_title.get_style_context().add_class("header-title")
        header.pack_start(self.header_title, False, False, 0)
        self.header_sub = Gtk.Label(label="Connected to " + API_BASE)
        self.header_sub.set_xalign(0)
        self.header_sub.get_style_context().add_class("header-sub")
        header.pack_start(self.header_sub, False, False, 0)
        main.pack_start(header, False, False, 0)

        self.msg_scroll = Gtk.ScrolledWindow()
        self.msg_scroll.set_policy(Gtk.PolicyType.NEVER, Gtk.PolicyType.AUTOMATIC)
        self.msg_scroll.get_style_context().add_class("chat-area")
        self.msg_box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=0)
        self.msg_box.set_margin_top(10)
        self.msg_box.set_margin_bottom(10)
        self.msg_box.set_margin_start(14)
        self.msg_box.set_margin_end(14)
        self.msg_scroll.add(self.msg_box)
        main.pack_start(self.msg_scroll, True, True, 0)

        self.empty = Gtk.Label(label="Pick a channel or a friend to start chatting.")
        self.empty.get_style_context().add_class("dim")
        self.empty.set_margin_top(18)
        self.msg_box.pack_start(self.empty, False, False, 0)

        composer = Gtk.Box(spacing=10)
        composer.get_style_context().add_class("composer")
        self.entry = Gtk.Entry()
        self.entry.set_placeholder_text("Message...")
        self.entry.connect("activate", lambda *_: self.send())
        composer.pack_start(self.entry, True, True, 0)
        send = Gtk.Button(label="Send")
        send.get_style_context().add_class("primary")
        send.connect("clicked", lambda *_: self.send())
        composer.pack_start(send, False, False, 0)
        main.pack_start(composer, False, False, 0)

        self.status = Gtk.Label(label="")
        self.status.set_xalign(0)
        self.status.get_style_context().add_class("tiny")
        self.status.set_margin_start(18)
        self.status.set_margin_bottom(8)
        main.pack_start(self.status, False, False, 0)

        self.show_all()
        self.refresh_lists()
        GLib.timeout_add_seconds(4, self.poll_messages)

    def on_user_close(self, *_args):
        Gtk.main_quit()
        return False

    def set_status(self, text):
        self.status.set_text(text or "")

    def refresh_lists(self):
        def work():
            try:
                channels = self.api.channels()
                friends = self.api.friends()
                ui(self.apply_lists, channels, friends)
            except Exception as exc:
                message = str(exc)
                low = message.lower()
                if "tunnel is reconnecting" in low or "did not answer" in low or "interrupted" in low:
                    ui(self.set_status, "Connection lost \u2014 reconnecting\u2026")
                else:
                    ui(self.set_status, message)

        threading.Thread(target=work, daemon=True).start()

    def apply_lists(self, channels_result, friends_result):
        for child in self.chan_list.get_children():
            self.chan_list.remove(child)
        channels = (channels_result or {}).get("channels") or []
        for channel in channels:
            row = Gtk.ListBoxRow()
            label = Gtk.Label(label="#  " + str(channel.get("name") or channel.get("id")))
            label.set_xalign(0)
            label.get_style_context().add_class("channel-label")
            row.add(label)
            row.channel_id = channel.get("id")
            row.channel_name = channel.get("name") or channel.get("id")
            self.chan_list.add(row)
        self.chan_list.show_all()

        for child in self.dm_list.get_children():
            self.dm_list.remove(child)
        friends = (friends_result or {}).get("friends") or []
        for friend in friends:
            row = Gtk.ListBoxRow()
            line = Gtk.Box(spacing=8)
            avatar = Gtk.Label(label=initial_of(friend.get("username")))
            avatar.get_style_context().add_class("avatar-sm")
            avatar.set_size_request(26, 26)
            avatar.set_xalign(0.5)
            avatar.set_yalign(0.5)
            line.pack_start(avatar, False, False, 0)
            name = Gtk.Label(label=str(friend.get("username") or "Friend"))
            name.set_xalign(0)
            name.get_style_context().add_class("channel-label")
            line.pack_start(name, True, True, 0)
            row.add(line)
            row.friend_id = friend.get("id")
            row.friend_name = friend.get("username") or "Friend"
            self.dm_list.add(row)
        self.dm_list.show_all()
        self.set_status("Connected to " + API_BASE)

    def on_channel_selected(self, _listbox, row):
        if row is None or not getattr(row, "channel_id", None):
            return
        self.mode = "channel"
        self.current_channel = row.channel_id
        self.current_channel_name = row.channel_name
        self.current_friend = None
        self.last_signature = None
        self.dm_list.unselect_all()
        self.header_title.set_text("#  " + self.current_channel_name)
        self.header_sub.set_text("Channel \u00b7 " + API_BASE)
        self.clear_messages()
        self.load_messages()

    def on_dm_selected(self, _listbox, row):
        if row is None or not getattr(row, "friend_id", None):
            return
        self.mode = "dm"
        self.current_friend = row.friend_id
        self.current_friend_name = row.friend_name
        self.current_channel = None
        self.last_signature = None
        self.chan_list.unselect_all()
        self.header_title.set_text(self.current_friend_name)
        self.header_sub.set_text("Direct message \u00b7 " + API_BASE)
        self.clear_messages()
        self.load_messages()

    def clear_messages(self):
        for child in self.msg_box.get_children():
            self.msg_box.remove(child)

    def load_messages(self):
        if self.busy:
            return
        mode = self.mode
        channel = self.current_channel
        friend = self.current_friend
        if mode == "channel" and not channel:
            return
        if mode == "dm" and not friend:
            return
        self.busy = True

        def work():
            try:
                if mode == "channel":
                    result = self.api.messages(channel)
                else:
                    result = self.api.dm_messages(friend)
                ui(self.render_messages, result, mode, channel, friend)
            except Exception as exc:
                ui(self.messages_failed, str(exc))
            finally:
                ui(self.worker_done)

        threading.Thread(target=work, daemon=True).start()

    def worker_done(self):
        self.busy = False

    def messages_failed(self, message):
        low = (message or "").lower()
        if "tunnel is reconnecting" in low or "did not answer" in low or "interrupted" in low:
            self.set_status("Connection lost \u2014 reconnecting\u2026")
            self._schedule_retry()
            return
        self.set_status(message)

    def _schedule_retry(self):
        if self._retry_source is not None:
            return
        self._retry_source = GLib.timeout_add(1500, self._retry_load)

    def _retry_load(self):
        self._retry_source = None
        if self.current_channel or self.current_friend:
            self.load_messages()
        return False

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
        self.clear_messages()
        if not messages:
            empty = Gtk.Label(label="No messages yet. Say hello!")
            empty.get_style_context().add_class("dim")
            empty.set_margin_top(16)
            self.msg_box.pack_start(empty, False, False, 0)
        else:
            for message in messages:
                self.msg_box.pack_start(self.message_widget(message), False, False, 0)
        self.msg_box.show_all()
        GLib.idle_add(self.scroll_bottom)

    def message_widget(self, message):
        row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=10)
        row.get_style_context().add_class("message-row")
        author = message.get("author") or {}
        username = str(author.get("username") or "user")
        avatar = Gtk.Label(label=initial_of(username))
        avatar.get_style_context().add_class("avatar-sm")
        avatar.set_size_request(32, 32)
        avatar.set_xalign(0.5)
        avatar.set_yalign(0.0)
        row.pack_start(avatar, False, False, 0)

        body = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=1)
        head = Gtk.Box(spacing=8)
        name = Gtk.Label(label=username)
        name.get_style_context().add_class("author")
        head.pack_start(name, False, False, 0)
        ts = Gtk.Label(label=short_time(message.get("ts")))
        ts.get_style_context().add_class("msg-time")
        head.pack_start(ts, False, False, 0)
        body.pack_start(head, False, False, 0)

        content = Gtk.Label(label=str(message.get("content") or ""))
        content.set_xalign(0)
        content.set_line_wrap(True)
        content.set_line_wrap_mode(Pango.WrapMode.WORD_CHAR)
        content.set_selectable(True)
        content.set_max_width_chars(95)
        content.get_style_context().add_class("msg-body")
        body.pack_start(content, False, False, 0)
        row.pack_start(body, True, True, 0)
        return row

    def scroll_bottom(self):
        adjustment = self.msg_scroll.get_vadjustment()
        if adjustment is not None:
            adjustment.set_value(adjustment.get_upper() - adjustment.get_page_size())
        return False

    def poll_messages(self):
        if self.current_channel or self.current_friend:
            self.load_messages()
        return True

    def send(self):
        text = self.entry.get_text().strip()
        if not text:
            return
        if not self.current_channel and not self.current_friend:
            self.set_status("Select a channel or a friend first.")
            return
        mode = self.mode
        channel = self.current_channel
        friend = self.current_friend
        self.entry.set_text("")
        self.set_status("Sending...")

        def work():
            try:
                if mode == "channel":
                    self.api.send_message(channel, text)
                else:
                    self.api.send_dm(friend, text)
                ui(self.set_status, "")
                ui(self.load_messages)
            except Exception as exc:
                ui(self.set_status, str(exc))

        threading.Thread(target=work, daemon=True).start()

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
