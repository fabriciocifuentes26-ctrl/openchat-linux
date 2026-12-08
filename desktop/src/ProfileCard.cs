using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;

namespace OpenChat
{
    class ProfileCard : Control
    {
        public User U;
        public string Relationship = "";
        public bool IsFriend = false;
        public bool IsSelf = false;
        public bool InServer = false;
        public event Action<string> ActionClicked;
        public event Action<string> NoteChanged;

        private OcTextBox _note;
        private Rectangle _hoverRect = Rectangle.Empty;
        private readonly List<KeyValuePair<Rectangle, string>> _hot = new List<KeyValuePair<Rectangle, string>>();

        public ProfileCard(User u, string relationship, bool isFriend, bool isSelf, bool inServer, string note)
        {
            U = u;
            Relationship = relationship ?? "";
            IsFriend = isFriend;
            IsSelf = isSelf;
            InServer = inServer;
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            BackColor = Theme.Panel;
            Width = 448;
            Height = 648;

            _note = new OcTextBox();
            _note.FillColor = Theme.Bg;
            _note.Placeholder = "Only you can see this note";
            _note.SetBounds(32, 506, 384, 58);
            _note.Box.Multiline = true;
            _note.Box.AcceptsReturn = true;
            _note.Box.ScrollBars = ScrollBars.Vertical;
            _note.Value = note ?? "";
            _note.Box.TextChanged += delegate { if (NoteChanged != null) NoteChanged(_note.Value); };
            Controls.Add(_note);

            if (U != null && !string.IsNullOrEmpty(U.avatar))
                ImageCache.GetAsync(U.avatar, delegate (string url) { try { BeginInvoke(new Action(Invalidate)); } catch { } });
        }

        private void AddHot(Rectangle r, string id)
        {
            _hot.Add(new KeyValuePair<Rectangle, string>(r, id));
        }

        private void Button(Graphics g, Rectangle r, string label, string glyph, bool primary, string id)
        {
            bool hover = _hoverRect.Equals(r);
            if (primary)
            {
                Theme.FillGradientRound(g, r, 12, Theme.Accent, Theme.Accent2, 45f);
                if (hover)
                {
                    using (SolidBrush b = new SolidBrush(Color.FromArgb(30, 255, 255, 255)))
                        Theme.FillRound(g, r, 12, Color.FromArgb(30, 255, 255, 255));
                }
            }
            else
            {
                Theme.FillRound(g, r, 12, hover ? Theme.Panel3 : Theme.Panel2);
                Theme.StrokeRound(g, r, 12, Theme.Line, 1f);
            }
            Color ink = primary ? Color.White : Theme.Text;
            string text = label;
            Font f = Theme.F(9f, FontStyle.Bold);
            Size ts = TextRenderer.MeasureText(g, text, f, new Size(1000, 30), TextFormatFlags.NoPadding);
            int total = ts.Width + (string.IsNullOrEmpty(glyph) ? 0 : 20);
            int x = r.X + (r.Width - total) / 2;
            if (!string.IsNullOrEmpty(glyph))
            {
                TextRenderer.DrawText(g, glyph, Theme.Icon(9.5f), new Rectangle(x, r.Y, 20, r.Height), ink,
                    TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
                x += 20;
            }
            TextRenderer.DrawText(g, text, f, new Rectangle(x, r.Y, ts.Width + 4, r.Height), ink,
                TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
            AddHot(r, id);
        }

        protected override void OnMouseMove(MouseEventArgs e)
        {
            base.OnMouseMove(e);
            Rectangle found = Rectangle.Empty;
            for (int i = 0; i < _hot.Count; i++) if (_hot[i].Key.Contains(e.Location)) { found = _hot[i].Key; break; }
            if (!found.Equals(_hoverRect)) { _hoverRect = found; Invalidate(); }
            Cursor = !found.IsEmpty ? Cursors.Hand : Cursors.Default;
        }

        protected override void OnMouseLeave(EventArgs e)
        {
            _hoverRect = Rectangle.Empty;
            Invalidate();
            base.OnMouseLeave(e);
        }

        protected override void OnMouseClick(MouseEventArgs e)
        {
            base.OnMouseClick(e);
            if (e.Button != MouseButtons.Left) return;
            for (int i = 0; i < _hot.Count; i++)
            {
                if (_hot[i].Key.Contains(e.Location))
                {
                    if (ActionClicked != null) ActionClicked(_hot[i].Value);
                    return;
                }
            }
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            _hot.Clear();
            using (SolidBrush b = new SolidBrush(Theme.Panel)) g.FillRectangle(b, ClientRectangle);

            string seed = U != null ? U.username : "?";
            Color c1 = Theme.Accent;
            if (U != null && !string.IsNullOrEmpty(U.banner) && U.banner.StartsWith("#"))
            {
                try { c1 = Theme.Hex(U.banner); } catch { }
            }
            Color c2 = Theme.Accent2;
            Rectangle banner = new Rectangle(0, 0, Width, 118);
            using (GraphicsPath bp = Theme.RoundTop(banner, 20))
            {
                Theme.FillGradient(g, bp, banner, c1, c2, 20f);
                using (SolidBrush sheen = new SolidBrush(Color.FromArgb(26, 255, 255, 255)))
                {
                    g.FillEllipse(sheen, -60, -120, 400, 300);
                    g.FillEllipse(sheen, 260, -60, 260, 200);
                }
            }
            TextRenderer.DrawText(g, "OpenChat profile", Theme.F(8f, FontStyle.Bold), new Rectangle(24, 14, 240, 18), Color.FromArgb(220, 255, 255, 255),
                TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);

            Rectangle av = new Rectangle(30, 78, 88, 88);
            using (SolidBrush back = new SolidBrush(Theme.Panel))
                g.FillEllipse(back, av.X - 5, av.Y - 5, av.Width + 10, av.Height + 10);
            Theme.DrawAvatar(g, av, U, 30, true, Theme.Panel, this);

            int y = 176;
            Font nf = Theme.F(16.5f, FontStyle.Bold);
            string name = U != null ? U.username : "Unknown";
            Size ns = TextRenderer.MeasureText(g, name, nf, new Size(360, 30), TextFormatFlags.NoPadding);
            TextRenderer.DrawText(g, name, nf, new Rectangle(32, y, Math.Min(300, ns.Width + 6), 28), Theme.Text,
                TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
            if (U != null && U.isOwner)
            {
                Rectangle chip = new Rectangle(32 + ns.Width + 8, y + 6, 48, 16);
                Theme.FillRound(g, chip, 5, Theme.Hex("#1685e8"));
                TextRenderer.DrawText(g, "OWNER", Theme.F(6.75f, FontStyle.Bold), chip, Color.White,
                    TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
            }
            TextRenderer.DrawText(g, U != null ? U.tag : "", Theme.F(9f), new Rectangle(32, y + 30, 380, 18), Theme.Muted,
                TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);

            string status = U != null ? U.status : "offline";
            Rectangle dot = new Rectangle(36, y + 58, 8, 8);
            using (SolidBrush b = new SolidBrush(Theme.StatusColor(status))) g.FillEllipse(b, dot);
            string pres = Theme.StatusLabel(status) + (U != null && U.online && status != "offline" ? "  ·  Active now" : "");
            TextRenderer.DrawText(g, pres, Theme.F(8.75f), new Rectangle(50, y + 51, 300, 20), Theme.Muted,
                TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);

            // chips
            int cx = 32;
            int cy = y + 78;
            if (U != null && U.isOwner) cx = DrawChip(g, cx, cy, "Owner", Theme.Accent, false);
            if (InServer) cx = DrawChip(g, cx, cy, "Server member", Theme.Green, true);
            if (IsSelf) cx = DrawChip(g, cx, cy, "You", Theme.Muted, false);
            else if (IsFriend) cx = DrawChip(g, cx, cy, "Friend", Theme.Muted, false);
            if (!string.IsNullOrEmpty(Relationship)) cx = DrawChip(g, cx, cy, Relationship, Theme.Muted, false);

            y = 282;
            TextRenderer.DrawText(g, "ABOUT ME", Theme.F(7.75f, FontStyle.Bold), new Rectangle(32, y, 380, 16), Theme.Muted,
                TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
            string bio = U != null && !string.IsNullOrEmpty(U.bio) ? U.bio : "Nothing here yet.";
            Color bioColor = U != null && !string.IsNullOrEmpty(U.bio) ? Theme.Text : Theme.Muted;
            TextRenderer.DrawText(g, bio, Theme.F(9f), new Rectangle(32, y + 20, 384, 52), bioColor,
                TextFormatFlags.WordBreak | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPadding);

            y = 364;
            TextRenderer.DrawText(g, "DETAILS", Theme.F(7.75f, FontStyle.Bold), new Rectangle(32, y, 380, 16), Theme.Muted,
                TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
            int by = y + 20;
            int bw = 122;
            string age = "Unknown";
            if (U != null && U.createdAt > 0)
            {
                TimeSpan t = DateTime.Now - Theme.Epoch(U.createdAt);
                if (t.TotalDays < 45) age = Math.Max(0, (int)t.TotalDays) + " days";
                else if (t.TotalDays < 730) age = Math.Max(1, (int)(t.TotalDays / 30)) + " months";
                else age = (t.TotalDays / 365.0).ToString("0.0") + " years";
            }
            Stat(g, new Rectangle(32, by, bw, 52), "MEMBER SINCE", U != null ? Theme.LongDate(U.createdAt) : "Unknown");
            Stat(g, new Rectangle(32 + bw + 8, by, bw, 52), "ON OPENCHAT", age);
            Stat(g, new Rectangle(32 + (bw + 8) * 2, by, bw, 52), "STATUS", Theme.StatusLabel(status));

            Rectangle shared = new Rectangle(32, 446, 384, 36);
            Theme.FillRound(g, shared, 11, Theme.Panel2);
            using (SolidBrush b = new SolidBrush(Theme.Green))
                g.FillEllipse(b, shared.X + 12, shared.Y + 14, 8, 8);
            TextRenderer.DrawText(g, InServer ? "You both share the OpenChat server." : "Not in your OpenChat server yet.",
                Theme.F(8.5f), new Rectangle(shared.X + 28, shared.Y, shared.Width - 38, shared.Height), Theme.Muted,
                TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);

            TextRenderer.DrawText(g, "PRIVATE NOTE", Theme.F(7.75f, FontStyle.Bold), new Rectangle(32, 492, 300, 12), Theme.Muted,
                TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);

            int ay = 590;
            Button(g, new Rectangle(32, ay, 132, 40), IsSelf ? "Edit profile" : "Message", IsSelf ? "\uE70F" : "\uE8BD", true, IsSelf ? "edit" : "message");
            string friendLabel = IsSelf ? "Copy username" : (IsFriend ? "Remove friend" : "Add friend");
            string friendGlyph = IsSelf ? "\uE8C8" : (IsFriend ? "\uE711" : "\uE710");
            Button(g, new Rectangle(170, ay, 128, 40), friendLabel, friendGlyph, false, IsSelf ? "copy-handle" : IsFriend ? "remove" : "add");
            Button(g, new Rectangle(304, ay, 36, 40), "", "\uE8C8", false, "copy");
            Button(g, new Rectangle(346, ay, 36, 40), "", "\uE711", false, "close");

            Theme.StrokeRound(g, new Rectangle(0, 0, Width - 1, Height - 1), 18, Theme.Line, 1f);
        }

        private int DrawChip(Graphics g, int x, int y, string label, Color color, bool green)
        {
            Size ts = TextRenderer.MeasureText(g, label.ToUpperInvariant(), Theme.F(6.75f, FontStyle.Bold), new Size(500, 16), TextFormatFlags.NoPadding);
            int w = ts.Width + 16;
            Rectangle r = new Rectangle(x, y, w, 18);
            Theme.FillRound(g, r, 9, Color.FromArgb(green ? 34 : 28, color));
            Theme.StrokeRound(g, r, 9, Color.FromArgb(90, color), 1f);
            TextRenderer.DrawText(g, label.ToUpperInvariant(), Theme.F(6.75f, FontStyle.Bold), r, green ? Color.FromArgb(180, 255, 255, 255) : Theme.Text,
                TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
            return x + w + 6;
        }

        private void Stat(Graphics g, Rectangle r, string label, string value)
        {
            Theme.FillRound(g, r, 11, Theme.Panel2);
            TextRenderer.DrawText(g, label, Theme.F(6.5f, FontStyle.Bold), new Rectangle(r.X + 10, r.Y + 6, r.Width - 16, 12), Theme.Muted,
                TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
            TextRenderer.DrawText(g, value, Theme.F(7.75f, FontStyle.Bold), new Rectangle(r.X + 10, r.Y + 22, r.Width - 16, 20), Theme.Text,
                TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPadding);
        }
    }

    class ProfilePopup : Form
    {
        public ProfileCard Card;
        private Form _owner;

        public ProfilePopup(Form owner, ProfileCard card)
        {
            _owner = owner;
            Card = card;
            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.Manual;
            BackColor = Theme.Panel;
            DoubleBuffered = true;
            Width = card.Width;
            Height = card.Height;
            TopMost = true;
            card.Dock = DockStyle.Fill;
            Controls.Add(card);
            Region = new Region(Theme.Round(new Rectangle(0, 0, Width, Height), 18));
            Deactivate += delegate { Close(); };
            KeyPreview = true;
            KeyDown += delegate (object s, KeyEventArgs e) { if (e.KeyCode == Keys.Escape) Close(); };
        }

        protected override void OnShown(EventArgs e)
        {
            base.OnShown(e);
            if (_owner != null)
            {
                Point center = _owner.PointToScreen(new Point(_owner.ClientSize.Width / 2, _owner.ClientSize.Height / 2));
                Location = new Point(center.X - Width / 2, Math.Max(_owner.PointToScreen(Point.Empty).Y + 8, center.Y - Height / 2));
            }
            UiMotion.PopIn(this, 190);
            Activate();
            Card.Focus();
        }
    }
}

