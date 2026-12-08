using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Threading;
using System.Windows.Forms;

namespace OpenChat
{
    class LoginForm : Form
    {
        private StoredConfig _cfg;
        public Api Api;
        public User SignedInUser;

        private Panel _brand;
        private Panel _right;
        private Panel _form;
        private OcTextBox _url;
        private Label _health;
        private Label _note;
        private string _challengeId;
        private string _maskedEmail;
        private bool _signup = false;
        private bool _codeStep = false;
        private bool _busy = false;
        private System.Windows.Forms.Timer _fade;
        private double _opacity = 0;
        private int _mouseDown = 0;

        public LoginForm(StoredConfig cfg)
        {
            _cfg = cfg;
            Api = new Api(cfg.baseUrl, "");
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(980, 620);
            BackColor = Theme.Bg;
            DoubleBuffered = true;
            KeyPreview = true;
            Region = new Region(Theme.Round(new Rectangle(0, 0, Width, Height), 22));
            SetStyle(ControlStyles.OptimizedDoubleBuffer | ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint, true);
            try { Native.SetProcessDPIAware(); } catch { }

            _brand = new Panel();
            _brand.SetBounds(0, 0, 380, 620);
            _brand.Paint += PaintBrand;
            _brand.MouseDown += DragStart;
            _brand.MouseMove += DragMove;
            Controls.Add(_brand);

            _right = new Panel();
            _right.SetBounds(380, 0, 600, 620);
            _right.BackColor = Theme.Bg;
            _right.Paint += delegate (object s, PaintEventArgs e)
            {
                Graphics g = e.Graphics;
                using (SolidBrush b = new SolidBrush(Theme.Bg)) g.FillRectangle(b, _right.ClientRectangle);
            };
            Controls.Add(_right);

            RoundButton close = new RoundButton();
            close.Style = RoundButton.Kind.Link;
            close.Glyph = "\uE711";
            close.SetBounds(550, 14, 34, 34);
            close.Click += delegate { DialogResult = DialogResult.Cancel; Close(); };
            _right.Controls.Add(close);

            _form = new Panel();
            _form.SetBounds(36, 20, 500, 596);
            _form.BackColor = Theme.Bg;
            _right.Controls.Add(_form);

            Paint += delegate (object s, PaintEventArgs e)
            {
                using (Pen p = new Pen(Theme.Line, 1f))
                    e.Graphics.DrawRectangle(p, 0, 0, Width - 1, Height - 1);
            };
            MouseDown += DragStart;
            MouseMove += DragMove;
            KeyDown += delegate (object s, KeyEventArgs e) { if (e.KeyCode == Keys.Escape && !_busy) { DialogResult = DialogResult.Cancel; Close(); } };
            Shown += delegate
            {
                Render();
                CheckHealth();
                _fade = new System.Windows.Forms.Timer();
                _fade.Interval = 16;
                _fade.Tick += delegate
                {
                    _opacity += 0.08;
                    if (_opacity >= 1) { _opacity = 1; _fade.Stop(); }
                    Opacity = _opacity;
                };
                Opacity = 0;
                _fade.Start();
            };
        }

        private void DragStart(object sender, MouseEventArgs e)
        {
            if (e.Button == MouseButtons.Left) DragMove(sender, e);
        }
        private void DragMove(object sender, MouseEventArgs e)
        {
            if (e.Button == MouseButtons.Left)
            {
                Native.ReleaseCapture();
                Native.SendMessage(Handle, 0xA1, (IntPtr)2, IntPtr.Zero);
            }
        }

        private void PaintBrand(object sender, PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            Rectangle r = _brand.ClientRectangle;
            using (GraphicsPath p = Theme.RoundTop(new Rectangle(-30, -30, 440, 680), 30))
            using (LinearGradientBrush b = new LinearGradientBrush(r, Theme.Accent, Theme.Accent2, 55f))
                g.FillPath(b, p);
            using (SolidBrush glow = new SolidBrush(Color.FromArgb(36, 255, 255, 255)))
            {
                g.FillEllipse(glow, -120, -140, 460, 360);
                g.FillEllipse(glow, 180, 380, 320, 320);
            }

            Rectangle logo = new Rectangle(48, 60, 64, 64);
            Theme.FillRound(g, logo, 20, Color.FromArgb(38, 255, 255, 255));
            TextRenderer.DrawText(g, "\uE8BD", Theme.Icon(24f), logo, Color.White,
                TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
            TextRenderer.DrawText(g, "OpenChat", Theme.F(24f, FontStyle.Bold), new Rectangle(126, 66, 240, 40), Color.White,
                TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
            TextRenderer.DrawText(g, "Native desktop", Theme.F(9f), new Rectangle(128, 102, 220, 20), Color.FromArgb(210, 255, 255, 255),
                TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);

            TextRenderer.DrawText(g, "Friends, servers and\nmessages — without a browser.", Theme.F(15f, FontStyle.Bold),
                new Rectangle(48, 186, 300, 74), Color.White, TextFormatFlags.Left | TextFormatFlags.Top | TextFormatFlags.WordBreak);
            TextRenderer.DrawText(g, "A real Windows application connected directly to the\nOpenChat API.",
                Theme.F(9.25f), new Rectangle(48, 268, 290, 60), Color.FromArgb(215, 255, 255, 255),
                TextFormatFlags.Left | TextFormatFlags.Top | TextFormatFlags.WordBreak);

            string[] feats = new string[] { "\uE8BD   Direct messages", "\uE716   Servers and channels", "\uEA8F   Notifications and saved messages", "\uE72E   Private, on-device settings" };
            int fy = 356;
            for (int i = 0; i < feats.Length; i++)
            {
                TextRenderer.DrawText(g, feats[i], Theme.F(9f), new Rectangle(48, fy, 300, 22), Color.FromArgb(235, 255, 255, 255),
                    TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
                fy += 30;
            }

            Rectangle chip = new Rectangle(48, 530, 284, 40);
            Theme.FillRound(g, chip, 12, Color.FromArgb(50, 0, 0, 0));
            using (SolidBrush b = new SolidBrush(Theme.Green))
                g.FillEllipse(b, chip.X + 14, chip.Y + 16, 8, 8);
            TextRenderer.DrawText(g, _health != null ? _health.Text : "Checking API…", Theme.F(8.5f, FontStyle.Bold),
                new Rectangle(chip.X + 30, chip.Y, chip.Width - 40, chip.Height), Color.White,
                TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
            TextRenderer.DrawText(g, "Windows desktop · OpenChat 2", Theme.F(8f), new Rectangle(48, 580, 300, 18), Color.FromArgb(180, 255, 255, 255),
                TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
        }

        private OcTextBox Field(int x, int y, int w, string placeholder, bool password)
        {
            OcTextBox t = new OcTextBox();
            t.Placeholder = placeholder;
            t.SetBounds(x, y, w, 48);
            if (password) t.Box.UseSystemPasswordChar = true;
            _form.Controls.Add(t);
            return t;
        }

        private RoundButton Btn(int x, int y, int w, int h, string text, bool primary)
        {
            RoundButton b = new RoundButton();
            b.Text = text;
            b.Style = primary ? RoundButton.Kind.Primary : RoundButton.Kind.Ghost;
            b.SetBounds(x, y, w, h);
            _form.Controls.Add(b);
            return b;
        }

        private Label Label(string text, int x, int y, int w, int h, float size, bool bold, Color color)
        {
            Label l = new Label();
            l.Text = text;
            l.Font = Theme.F(size, bold ? FontStyle.Bold : FontStyle.Regular);
            l.ForeColor = color;
            l.BackColor = Color.Transparent;
            l.SetBounds(x, y, w, h);
            _form.Controls.Add(l);
            return l;
        }

        private void ClearForm()
        {
            while (_form.Controls.Count > 0)
            {
                Control c = _form.Controls[0];
                _form.Controls.RemoveAt(0);
                c.Dispose();
            }
        }

        private void Render()
        {
            ClearForm();
            _note = null;
            if (_codeStep) RenderCode();
            else RenderCredentials();
            _url = new OcTextBox();
            _url.Placeholder = "Server URL";
            _url.SetBounds(36, 526, 340, 42);
            _url.Value = _cfg.baseUrl;
            _form.Controls.Add(_url);
            Label serverLabel = Label("API SERVER", 36, 506, 200, 16, 7.75f, true, Theme.Muted);
            RoundButton test = new RoundButton();
            test.Style = RoundButton.Kind.Ghost;
            test.Text = "Test";
            test.SetBounds(384, 526, 80, 42);
            test.Click += delegate { CheckHealth(); };
            _form.Controls.Add(test);
            _health = Label("Checking API…", 36, 574, 440, 18, 8.25f, false, Theme.Muted);
            _note = Label("", 36, _codeStep ? 242 : 478, 440, 24, 8.5f, false, Theme.Muted);
        }

        private void RenderCredentials()
        {
            Label("OpenChat", 36, 0, 300, 20, 8f, true, Theme.Accent);
            Label(_signup ? "Create your account" : "Welcome back", 36, 20, 440, 42, 22f, true, Theme.Text);
            Label(_signup ? "Set up an account on this OpenChat server." : "Sign in with your username, email and password.",
                36, 64, 460, 24, 9.5f, false, Theme.Muted);

            Label("Username", 36, 108, 200, 16, 8f, true, Theme.Muted);
            OcTextBox user = Field(36, 128, 440, "username", false);
            Label("Email", 36, 186, 200, 16, 8f, true, Theme.Muted);
            OcTextBox email = Field(36, 206, 440, "you@example.com", false);
            Label("Password", 36, 264, 200, 16, 8f, true, Theme.Muted);
            OcTextBox pass = Field(36, 284, 440, _signup ? "12+ characters" : "Your password", true);

            if (_signup) pass.Box.TextChanged += delegate { };

            RoundButton go = Btn(36, 352, 440, 46, _signup ? "Create account" : "Sign in", true);
            go.Click += delegate { SubmitCredentials(user.Value, email.Value, pass.Value); };

            RoundButton google = Btn(36, 408, 440, 42, "Open sign-in page in browser", false);
            google.Glyph = "\uE774";
            google.Font = Theme.F(9f, FontStyle.Bold);
            google.Click += delegate
            {
                try { System.Diagnostics.Process.Start(Api.Url("/")); }
                catch (Exception ex) { SetNote("Could not open the browser: " + ex.Message, true); }
            };

            Label switchLabel = Label(_signup ? "Already have an account?  Sign in" : "New to OpenChat?  Create an account",
                36, 456, 440, 22, 9f, true, Theme.Accent2);
            switchLabel.Cursor = Cursors.Hand;
            switchLabel.Click += delegate { _signup = !_signup; Render(); };


            pass.Box.KeyDown += delegate (object s, KeyEventArgs e)
            {
                if (e.KeyCode == Keys.Enter) { e.SuppressKeyPress = true; SubmitCredentials(user.Value, email.Value, pass.Value); }
            };
            _form.Tag = user;
            user.Box.Focus();
        }

        private void RenderCode()
        {
            Label("VERIFY YOUR EMAIL", 36, 0, 300, 18, 8f, true, Theme.Accent);
            Label("Check your inbox", 36, 20, 440, 42, 22f, true, Theme.Text);
            Label("We sent a 6-digit code" + (string.IsNullOrEmpty(_maskedEmail) ? "." : " to " + _maskedEmail + "."),
                36, 66, 460, 24, 9.5f, false, Theme.Muted);
            OcTextBox code = Field(36, 116, 300, "000000", false);
            code.Box.Font = Theme.F(16f, FontStyle.Bold);
            code.Box.MaxLength = 6;
            code.Box.TextAlign = HorizontalAlignment.Center;
            code.SetBounds(36, 116, 300, 58);
            RoundButton verify = Btn(348, 116, 128, 58, "Verify", true);
            verify.Click += delegate { SubmitCode(code.Value); };
            code.Box.KeyDown += delegate (object s, KeyEventArgs e)
            {
                if (e.KeyCode == Keys.Enter) { e.SuppressKeyPress = true; SubmitCode(code.Value); }
            };
            RoundButton resend = Btn(36, 194, 200, 40, "Resend code", false);
            resend.Click += delegate { Resend(); };
            RoundButton back = Btn(246, 194, 230, 40, "Use a different account", false);
            back.Click += delegate { _codeStep = false; Render(); };
            code.Box.Focus();
        }

        private void SetNote(string text, bool error)
        {
            if (_note == null) return;
            _note.Text = text ?? "";
            _note.ForeColor = error ? Theme.Red : Theme.Green;
        }

        private void SetBusy(bool busy)
        {
            _busy = busy;
            Cursor = busy ? Cursors.WaitCursor : Cursors.Default;
        }

        private void SubmitCredentials(string username, string email, string password)
        {
            if (_busy) return;
            username = (username ?? "").Trim();
            email = (email ?? "").Trim();
            if (username.Length < 2) { SetNote("Enter your username.", true); return; }
            if (email.IndexOf('@') < 1 || email.IndexOf('.') < 0) { SetNote("Enter a valid email address.", true); return; }
            if ((password ?? "").Length < 1) { SetNote("Enter your password.", true); return; }
            if (_signup && password.Length < 12) { SetNote("Password must be 12–128 characters.", true); return; }
            _cfg.baseUrl = _url.Value.Trim();
            Api = new Api(_cfg.baseUrl, "");
            SetBusy(true);
            SetNote(_signup ? "Creating your account…" : "Signing in…", false);
            bool signup = _signup;
            ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    AuthChallenge ch = signup ? Api.Register(username, email, password) : Api.Login(username, email, password);
                    BeginInvoke(new Action(delegate
                    {
                        _challengeId = ch.challengeId;
                        _maskedEmail = ch.maskedEmail;
                        _codeStep = true;
                        SetBusy(false);
                        Render();
                        SetNote("Code sent. It expires in a few minutes.", false);
                    }));
                }
                catch (Exception ex)
                {
                    try { BeginInvoke(new Action(delegate { SetBusy(false); SetNote(ex.Message, true); })); } catch { }
                }
            });
        }

        private void SubmitCode(string code)
        {
            if (_busy) return;
            code = (code ?? "").Trim();
            if (code.Length != 6) { SetNote("Enter the 6-digit code.", true); return; }
            SetBusy(true);
            SetNote("Verifying…", false);
            ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    AuthResponse r = Api.VerifyCode(_challengeId, code);
                    BeginInvoke(new Action(delegate
                    {
                        Api.Token = r.token;
                        SignedInUser = r.user;
                        _cfg.baseUrl = _url.Value.Trim();
                        _cfg.token = r.token;
                        _cfg.username = r.user != null ? r.user.username : "";
                        ConfigStore.Save(_cfg);
                        SetBusy(false);
                        DialogResult = DialogResult.OK;
                        Close();
                    }));
                }
                catch (Exception ex)
                {
                    try { BeginInvoke(new Action(delegate { SetBusy(false); SetNote(ex.Message, true); })); } catch { }
                }
            });
        }

        private void Resend()
        {
            if (_busy) return;
            SetBusy(true);
            SetNote("Sending a new code…", false);
            ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    AuthChallenge ch = Api.ResendCode(_challengeId);
                    BeginInvoke(new Action(delegate
                    {
                        _challengeId = ch.challengeId;
                        _maskedEmail = ch.maskedEmail;
                        SetBusy(false);
                        Render();
                        SetNote("A new code is on its way.", false);
                    }));
                }
                catch (Exception ex)
                {
                    try { BeginInvoke(new Action(delegate { SetBusy(false); SetNote(ex.Message, true); })); } catch { }
                }
            });
        }

        private void CheckHealth()
        {
            if (_health != null) { _health.Text = "Checking API…"; _health.ForeColor = Theme.Muted; }
            string baseUrl = _url != null ? _url.Value.Trim() : _cfg.baseUrl;
            if (_health != null && _brand != null) _brand.Invalidate();
            ThreadPool.QueueUserWorkItem(delegate
            {
                string text;
                bool ok = false;
                int ms = 0;
                try
                {
                    Api probe = new Api(baseUrl, "");
                    HealthResponse h = probe.Health();
                    ok = h.ok;
                    ms = h.ms;
                    text = ok ? "API connected · " + ms + " ms" : "API reachable, unusual response";
                }
                catch (Exception ex)
                {
                    text = "API offline — " + ex.Message;
                }
                try
                {
                    BeginInvoke(new Action(delegate
                    {
                        if (_health != null)
                        {
                            _health.Text = text;
                            _health.ForeColor = ok ? Theme.Green : Theme.Red;
                        }
                        if (_brand != null) _brand.Invalidate();
                    }));
                }
                catch { }
            });
        }
    }
}


