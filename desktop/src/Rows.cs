using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;

namespace OpenChat
{
    class RowAction
    {
        public string Id;
        public string Glyph;
        public Color Color;
        public string Tip;
        public Rectangle Rect;
    }

    class ListRow : Control
    {
        public string Kind = "channel";
        public User User;
        public Channel Channel;
        public Group Group;
        public Notification Notif;
        public SavedItem Saved;
        public bool Selected = false;
        public bool AlwaysShowActions = false;
        public int Unread = 0;
        public List<RowAction> Actions = new List<RowAction>();
        public event Action<ListRow, string> Activated;

        private bool _hover = false;
        private float _hoverAmount = 0f;
        private MotionValue _hoverMotion = new MotionValue();
        private int _hoverAction = -1;
        private int _hoverId = -1;

        public ListRow()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            BackColor = Theme.Panel;
            Cursor = Cursors.Hand;
            Height = 40;
        }

        protected override void OnMouseEnter(EventArgs e) { _hover = true; _hoverMotion.To(this, 1f, 150, delegate (float v) { _hoverAmount = v; Invalidate(); }); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { _hover = false; _hoverAction = -1; _hoverId = -1; _hoverMotion.To(this, 0f, 180, delegate (float v) { _hoverAmount = v; Invalidate(); }); base.OnMouseLeave(e); }

        private void LayoutActions()
        {
            if (Actions.Count == 0) return;
            int x = Width - 10 - Actions.Count * 30 - (Actions.Count - 1) * 6;
            for (int i = 0; i < Actions.Count; i++)
            {
                Actions[i].Rect = new Rectangle(x, (Height - 30) / 2, 30, 30);
                x += 36;
            }
        }

        protected override void OnMouseMove(MouseEventArgs e)
        {
            base.OnMouseMove(e);
            LayoutActions();
            int found = -1;
            for (int i = 0; i < Actions.Count; i++) if (Actions[i].Rect.Contains(e.Location)) { found = i; break; }
            if (found != _hoverAction) { _hoverAction = found; Invalidate(); }
            Cursor = found >= 0 ? Cursors.Hand : Cursors.Hand;
        }

        protected override void OnMouseClick(MouseEventArgs e)
        {
            base.OnMouseClick(e);
            if (e.Button != MouseButtons.Left) return;
            LayoutActions();
            for (int i = 0; i < Actions.Count; i++)
            {
                if (Actions[i].Rect.Contains(e.Location))
                {
                    if (Activated != null) Activated(this, Actions[i].Id);
                    return;
                }
            }
            if (Activated != null) Activated(this, "open");
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            Rectangle r = new Rectangle(1, 1, Width - 2, Height - 2);
            if (Selected) Theme.FillRound(g, r, 13, Theme.Panel3);
            else if (_hoverAmount > 0.01f) Theme.FillRound(g, r, 13, Theme.Mix(Theme.Panel, Theme.Panel2, _hoverAmount));

            int x = 10;
            int textX = 52;

            if (Kind == "channel")
            {
                TextRenderer.DrawText(g, "\uE8AC", Theme.Icon(11f), new Rectangle(x + 2, 0, 22, Height), Selected ? Theme.Text : Theme.Muted,
                    TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
                string name = Channel != null ? Channel.name : "";
                TextRenderer.DrawText(g, name, Theme.F(9.75f, Selected ? FontStyle.Bold : FontStyle.Regular),
                    new Rectangle(textX - 6, 0, Width - textX - 12, Height), Selected ? Theme.Text : Theme.Muted,
                    TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPadding);
                return;
            }
            if (Kind == "group")
            {
                Rectangle av = new Rectangle(x + 2, (Height - 30) / 2, 30, 30);
                Theme.FillGradientRound(g, av, 11, Theme.AvatarColor(Group != null ? Group.name : "g"), Theme.AvatarColor2(Group != null ? Group.name : "g"), 45f);
                TextRenderer.DrawText(g, Theme.Initials(Group != null ? Group.name : "G"), Theme.F(8.5f, FontStyle.Bold), av, Color.White,
                    TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
                DrawTitleSub(g, textX, Group != null ? Group.name : "", Group != null ? (Group.mine ? "Your group" : "Group · " + (Group.ownerName ?? "")) : "", r);
                DrawRight(g, r);
                return;
            }
            if (Kind == "saved")
            {
                DrawIconCircle(g, x + 2, "\uE74E", Theme.Amber);
                string content = Saved != null && Saved.message != null ? (Saved.message.content ?? "") : "";
                if (string.IsNullOrEmpty(content) && Saved != null && Saved.message != null && Saved.message.attachment != null) content = Saved.message.attachment.name;
                string sub = Saved != null ? ((Saved.scope == "dm" ? "Direct message" : "#" + Saved.conversation) + " · " + Theme.RelativeTime(Saved.savedAt)) : "";
                DrawTitleSub(g, textX, content, sub, r);
                DrawRight(g, r);
                return;
            }
            if (Kind == "notif")
            {
                if (Notif != null && Notif.actor != null)
                    Theme.DrawAvatar(g, new Rectangle(x + 2, (Height - 32) / 2, 32, 32), Notif.actor, 11, false, Theme.Panel, this);
                else
                    DrawIconCircle(g, x + 2, "\uEA8F", Theme.Accent);
                string title = Notif != null ? Notif.title : "";
                string body = Notif != null ? Notif.body : "";
                int tw = Width - textX - 20 - (Notif != null && !Notif.read ? 8 : 0);
                TextRenderer.DrawText(g, title, Theme.F(9.5f, Notif != null && !Notif.read ? FontStyle.Bold : FontStyle.Regular),
                    new Rectangle(textX, 8, tw, 19), Theme.Text, TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPadding);
                TextRenderer.DrawText(g, body, Theme.F(8.75f), new Rectangle(textX, 25, tw, 17), Theme.Muted,
                    TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPadding);
                if (Notif != null && !Notif.read)
                {
                    using (SolidBrush b = new SolidBrush(Theme.Accent))
                        g.FillEllipse(b, Width - 16, Height / 2 - 3, 6, 6);
                }
                DrawActions(g);
                return;
            }

            // dm / member / friend
            if (User != null)
            {
                int size = Kind == "friend" ? 40 : 32;
                Theme.DrawAvatar(g, new Rectangle(x + 2, (Height - size) / 2, size, size), User, Kind == "friend" ? 14 : 11, Kind != "friend", Theme.Panel, this);
            }
            string label = User != null ? User.username : "";
            string subline = "";
            if (User != null)
            {
                if (Kind == "friend") subline = "#" + User.discriminator + " · " + Theme.StatusLabel(User.status) + (string.IsNullOrEmpty(User.customStatus) ? "" : " · " + User.customStatus);
                else if (Kind == "dm") subline = string.IsNullOrEmpty(User.customStatus) ? Theme.StatusLabel(User.status) : User.customStatus;
                else subline = User.customStatus ?? "";
            }
            DrawTitleSub(g, textX, label, subline, r);
            DrawRight(g, r);
        }

        private void DrawIconCircle(Graphics g, int x, string glyph, Color color)
        {
            Rectangle c = new Rectangle(x, (Height - 32) / 2, 32, 32);
            Theme.FillRound(g, c, 11, Color.FromArgb(30, color));
            TextRenderer.DrawText(g, glyph, Theme.Icon(11f), c, color, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
        }

        private void DrawTitleSub(Graphics g, int textX, string title, string sub, Rectangle r)
        {
            int reserve = (AlwaysShowActions || _hover || Kind == "friend") && Actions.Count > 0 ? Actions.Count * 36 + 12 : 16;
            int tw = Width - textX - reserve;
            if (User != null && User.isOwner) tw -= 48;
            bool tight = Height < 50;
            if (string.IsNullOrEmpty(sub))
            {
                TextRenderer.DrawText(g, title, Theme.F(9.75f, FontStyle.Regular), new Rectangle(textX, 0, Math.Max(10, tw), Height), Theme.Text,
                    TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPadding);
                int used = TextRenderer.MeasureText(g, title, Theme.F(9.75f), new Size(1000, 20), TextFormatFlags.NoPadding).Width;
                if (User != null && User.isOwner) DrawOwnerChip(g, textX + used + 6, Height / 2 - 8);
            }
            else if (tight)
            {
                TextRenderer.DrawText(g, title, Theme.F(9.25f, FontStyle.Regular), new Rectangle(textX, 3, Math.Max(10, tw), 17), Theme.Text,
                    TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPadding);
                int used = TextRenderer.MeasureText(g, title, Theme.F(9.25f), new Size(1000, 20), TextFormatFlags.NoPadding).Width;
                if (User != null && User.isOwner) DrawOwnerChip(g, textX + used + 6, 4);
                TextRenderer.DrawText(g, sub ?? "", Theme.F(7.75f), new Rectangle(textX, 21, Math.Max(10, tw), 15), Theme.Muted,
                    TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPadding);
            }
            else
            {
                TextRenderer.DrawText(g, title, Theme.F(9.5f, FontStyle.Regular), new Rectangle(textX, 6, Math.Max(10, tw), 19), Theme.Text,
                    TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPadding);
                int used = TextRenderer.MeasureText(g, title, Theme.F(9.5f), new Size(1000, 20), TextFormatFlags.NoPadding).Width;
                if (User != null && User.isOwner) DrawOwnerChip(g, textX + used + 6, 8);
                TextRenderer.DrawText(g, sub ?? "", Theme.F(8.5f), new Rectangle(textX, Height - 25, Math.Max(10, tw), 18), Theme.Muted,
                    TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPadding);
            }
            DrawActions(g);
        }

        private void DrawOwnerChip(Graphics g, int x, int y)
        {
            Rectangle chip = new Rectangle(x, y, 44, 16);
            Theme.FillRound(g, chip, 5, Theme.Hex("#1685e8"));
            TextRenderer.DrawText(g, "OWNER", Theme.F(6.75f, FontStyle.Bold), chip, Color.White,
                TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
        }

        private void DrawRight(Graphics g, Rectangle r)
        {
            if (Unread > 0)
            {
                Rectangle b = new Rectangle(Width - 34, Height / 2 - 9, 22, 18);
                Theme.FillRound(g, b, 9, Theme.Red);
                TextRenderer.DrawText(g, Unread > 99 ? "99+" : Unread.ToString(), Theme.F(7.5f, FontStyle.Bold), b, Color.White,
                    TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
            }
            DrawActions(g);
        }

        private void DrawActions(Graphics g)
        {
            if (Actions.Count == 0) return;
            if (!(AlwaysShowActions || _hover || Kind == "friend")) return;
            LayoutActions();
            for (int i = 0; i < Actions.Count; i++)
            {
                RowAction a = Actions[i];
                Color bg = i == _hoverAction ? Theme.Panel3 : Theme.Panel2;
                Theme.FillRound(g, a.Rect, 10, bg);
                TextRenderer.DrawText(g, a.Glyph, Theme.Icon(9f), a.Rect, a.Color,
                    TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
            }
        }
    }

    class MessageRow : Control, IMeasureRow
    {
        public Message Msg;
        public User Me;
        public bool ShowHeader = true;
        public bool Mine = false;
        public string BaseUrl = "";
        public bool PinnedNote = false;
        public event Action<Message> ProfileRequested;
        public event Action<Message> MenuRequested;
        public event Action<Message, string> ReactionRequested;
        public event Action<Message> LikeRequested;
        public event Action LayoutChanged;

        private bool _hover = false;
        private float _hoverAmount = 0f;
        private MotionValue _hoverMotion = new MotionValue();
        private float _entryProgress = 1f;
        private MotionValue _entryMotion = new MotionValue();
        private float _reactionPulseProgress = 1f;
        private MotionValue _reactionMotion = new MotionValue();
        private float _avatarBounceProgress = 1f;
        private MotionValue _avatarMotion = new MotionValue();
        private string _pulseReaction = "";
        private bool _bounceAvatar = false;
        private int _measuredWidth = -1;
        private int _measuredHeight = 0;
        private Bitmap _img = null;
        private bool _imgTried = false;
        private readonly List<KeyValuePair<Rectangle, string>> _reactionRects = new List<KeyValuePair<Rectangle, string>>();
        private Rectangle _menuRect = Rectangle.Empty;
        private Rectangle _avatarRect = Rectangle.Empty;
        private Rectangle _nameRect = Rectangle.Empty;
        private bool _dbl = false;

        public bool AnimateEntrance
        {
            set
            {
                _entryProgress = value ? 0f : 1f;
                if (value) _entryMotion.To(this, 1f, 300, delegate (float v) { _entryProgress = v; Invalidate(); });
            }
        }

        public string PulseReaction
        {
            get { return _pulseReaction; }
            set
            {
                _pulseReaction = value ?? "";
                _reactionPulseProgress = 0f;
                if (!string.IsNullOrEmpty(_pulseReaction)) _reactionMotion.To(this, 1f, 340, delegate (float v) { _reactionPulseProgress = v; Invalidate(); });
            }
        }

        public bool BounceAvatar
        {
            set
            {
                _bounceAvatar = value;
                _avatarBounceProgress = 0f;
                if (value) _avatarMotion.To(this, 1f, 450, delegate (float v) { _avatarBounceProgress = v; Invalidate(); });
            }
        }

        public MessageRow()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            BackColor = Theme.Panel;
        }

        public int MeasureWidth(int width)
        {
            if (width == _measuredWidth) return _measuredHeight;
            _measuredWidth = width;
            _measuredHeight = CalcHeight(width);
            return _measuredHeight;
        }

        private int ContentX { get { return 58; } }
        private int ContentW(int width) { return Math.Max(60, width - ContentX - 14); }

        private int TextHeight(string text, int width)
        {
            if (string.IsNullOrEmpty(text)) return 0;
            Size s = TextRenderer.MeasureText(text, Theme.F(9.75f), new Size(width, 4000),
                TextFormatFlags.WordBreak | TextFormatFlags.NoPadding | TextFormatFlags.TextBoxControl);
            return Math.Max(16, s.Height);
        }

        private int CalcHeight(int width)
        {
            int w = ContentW(width);
            int h = 4;
            if (ShowHeader) h += 22;
            if (PinnedNote) h += 18;
            if (Msg != null && Msg.replyTo != null) h += 34;
            h += TextHeight(Msg != null ? Msg.content : "", w);
            Attachment a = Msg != null ? Msg.attachment : null;
            if (a != null)
            {
                h += 6;
                if (a.isImage) h += ImageHeight(w);
                else h += 52;
            }
            if (Msg != null && Msg.reactions != null && Msg.reactions.Count > 0) h += 32;
            h += 8;
            return h;
        }

        private int ImageHeight(int width)
        {
            Bitmap bmp = _img;
            if (bmp == null && Msg != null && Msg.attachment != null && !string.IsNullOrEmpty(Msg.attachment.url))
                bmp = ImageCache.Get(Msg.attachment.url);
            if (bmp == null) return 140;
            double maxW = Math.Min(320, width);
            double scale = Math.Min(1.0, maxW / bmp.Width);
            double hh = bmp.Height * scale;
            if (hh > 230) { hh = 230; }
            return Math.Max(60, (int)hh);
        }

        private void EnsureImage()
        {
            if (_imgTried || Msg == null || Msg.attachment == null || !Msg.attachment.isImage) return;
            _imgTried = true;
            string u = Msg.attachment.url;
            if (string.IsNullOrEmpty(u)) return;
            Bitmap cached = ImageCache.Get(u);
            if (cached != null) { _img = cached; return; }
            ImageCache.GetAsync(u, delegate (string url)
            {
                try
                {
                    BeginInvoke(new Action(delegate
                    {
                        _img = ImageCache.Get(url);
                        _measuredWidth = -1;
                        VStack vs = Parent as VStack;
                        if (vs != null)
                        {
                            vs.Relayout();
                            SmoothScroll ss = vs.Parent as SmoothScroll;
                            if (ss != null) ss.RefreshLayout(true);
                        }
                        Invalidate();
                    }));
                }
                catch { }
            });
        }

        protected override void OnMouseEnter(EventArgs e) { _hover = true; _hoverMotion.To(this, 1f, 150, delegate (float v) { _hoverAmount = v; Invalidate(); }); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { _hover = false; _hoverMotion.To(this, 0f, 180, delegate (float v) { _hoverAmount = v; Invalidate(); }); base.OnMouseLeave(e); }

        protected override void OnMouseMove(MouseEventArgs e)
        {
            base.OnMouseMove(e);
            bool hand = false;
            for (int i = 0; i < _reactionRects.Count; i++) if (_reactionRects[i].Key.Contains(e.Location)) { hand = true; break; }
            if (_menuRect.Contains(e.Location) || _avatarRect.Contains(e.Location) || _nameRect.Contains(e.Location)) hand = true;
            Cursor = hand ? Cursors.Hand : Cursors.Default;
        }

        protected override void OnMouseClick(MouseEventArgs e)
        {
            base.OnMouseClick(e);
            if (Msg == null) return;
            if (e.Button == MouseButtons.Right)
            {
                if (MenuRequested != null) MenuRequested(Msg);
                return;
            }
            if (e.Button != MouseButtons.Left) return;
            if (_menuRect.Contains(e.Location)) { if (MenuRequested != null) MenuRequested(Msg); return; }
            for (int i = 0; i < _reactionRects.Count; i++)
            {
                if (_reactionRects[i].Key.Contains(e.Location))
                {
                    if (ReactionRequested != null) ReactionRequested(Msg, _reactionRects[i].Value);
                    return;
                }
            }
            if (_avatarRect.Contains(e.Location) || _nameRect.Contains(e.Location))
            {
                if (ProfileRequested != null && Msg.author != null) ProfileRequested(Msg);
            }
        }

        protected override void OnMouseDoubleClick(MouseEventArgs e)
        {
            base.OnMouseDoubleClick(e);
            if (Msg == null) return;
            if (_menuRect.Contains(e.Location)) return;
            for (int i = 0; i < _reactionRects.Count; i++) if (_reactionRects[i].Key.Contains(e.Location)) return;
            if (LikeRequested != null) LikeRequested(Msg);
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            Rectangle full = new Rectangle(0, 0, Width, Height);
            using (SolidBrush b = new SolidBrush(Theme.Panel)) g.FillRectangle(b, full);
            if (_hoverAmount > 0.01f)
            {
                int alpha = (int)(9 + 10 * _hoverAmount);
                Theme.FillRound(g, new Rectangle(4, 1, Width - 8, Height - 2), 12, Color.FromArgb(alpha, 255, 255, 255));
            }
            if (_entryProgress < 0.999f)
            {
                int alpha = (int)(25 * (1f - _entryProgress));
                Theme.FillRound(g, new Rectangle(4, 1, Width - 8, Height - 2), 12, Color.FromArgb(alpha, Theme.Accent));
                int barHeight = Math.Max(2, (int)(Height * _entryProgress));
                using (SolidBrush accent = new SolidBrush(Color.FromArgb(alpha + 24, Theme.Accent))) g.FillRectangle(accent, 4, 4, 3, barHeight);
            }
            if (Msg == null) return;
            EnsureImage();
            _reactionRects.Clear();
            int x = ContentX;
            int w = ContentW(Width);
            int y = 4;
            int avatarSize = 36;
            _avatarRect = new Rectangle(10, y + (ShowHeader ? 0 : 0), avatarSize, avatarSize);
            if (ShowHeader)
            {
                Theme.DrawAvatar(g, _avatarRect, Msg.author, 14, false, Theme.Panel, this);
                if (_bounceAvatar && _avatarBounceProgress < 1f)
                {
                    float pulse = (float)Math.Sin(Math.PI * _avatarBounceProgress);
                    int pad = 2 + (int)(4 * pulse);
                    Rectangle ring = new Rectangle(_avatarRect.X - pad, _avatarRect.Y - pad, _avatarRect.Width + pad * 2, _avatarRect.Height + pad * 2);
                    using (Pen halo = new Pen(Color.FromArgb((int)(100 * pulse), Theme.Accent2), 1.5f)) g.DrawEllipse(halo, ring);
                }
            }
            else if (_hover)
            {
                TextRenderer.DrawText(g, Theme.ShortTime(Msg.ts), Theme.F(7.25f), new Rectangle(10, y, 38, 16), Theme.Muted,
                    TextFormatFlags.HorizontalCenter | TextFormatFlags.Top | TextFormatFlags.NoPadding);
            }

            if (PinnedNote)
            {
                TextRenderer.DrawText(g, "Pinned message", Theme.F(8f, FontStyle.Bold), new Rectangle(x, y, w, 18), Theme.Accent,
                    TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
                y += 18;
            }

            if (ShowHeader)
            {
                string name = Msg.author != null ? Msg.author.username : "Unknown";
                Font nf = Theme.F(9.75f, FontStyle.Bold);
                Size ns = TextRenderer.MeasureText(g, name, nf, new Size(1000, 20), TextFormatFlags.NoPadding);
                Rectangle nr = new Rectangle(x, y, ns.Width + 4, 20);
                _nameRect = nr;
                TextRenderer.DrawText(g, name, nf, nr, Theme.NameColor(name),
                    TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
                int tx = nr.Right + 4;
                if (Msg.author != null && Msg.author.isOwner)
                {
                    Rectangle chip = new Rectangle(tx, y + 3, 44, 15);
                    Theme.FillRound(g, chip, 5, Theme.Hex("#1685e8"));
                    TextRenderer.DrawText(g, "OWNER", Theme.F(6.5f, FontStyle.Bold), chip, Color.White,
                        TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
                    tx += 50;
                }
                string time = Theme.ShortTime(Msg.ts) + (Msg.editedAt.HasValue ? " (edited)" : "");
                TextRenderer.DrawText(g, time, Theme.F(7.5f), new Rectangle(tx, y + 1, Math.Max(40, Width - tx - 40), 18), Theme.Muted,
                    TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
                y += 22;
            }

            if (Msg.replyTo != null)
            {
                Rectangle rr = new Rectangle(x, y, w, 30);
                Theme.FillRound(g, rr, 8, Theme.Panel2);
                using (SolidBrush b = new SolidBrush(Theme.Accent2)) g.FillRectangle(b, x + 1, y + 5, 3, 20);
                string who = Msg.replyTo.username ?? "Unknown";
                string preview = Msg.replyTo.content ?? "";
                TextRenderer.DrawText(g, who, Theme.F(8.25f, FontStyle.Bold), new Rectangle(x + 10, y + 1, w - 20, 14), Theme.Accent2,
                    TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
                TextRenderer.DrawText(g, preview, Theme.F(8f), new Rectangle(x + 10, y + 14, w - 20, 15), Theme.Muted,
                    TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPadding);
                y += 34;
            }

            if (!string.IsNullOrEmpty(Msg.content))
            {
                int th = TextHeight(Msg.content, w);
                TextRenderer.DrawText(g, Msg.content, Theme.F(9.75f), new Rectangle(x, y, w, th), Theme.Text,
                    TextFormatFlags.WordBreak | TextFormatFlags.NoPadding | TextFormatFlags.TextBoxControl);
                y += th;
            }

            Attachment a = Msg.attachment;
            if (a != null)
            {
                y += 6;
                if (a.isImage)
                {
                    int ih = ImageHeight(w);
                    int iw = Math.Min(320, w);
                    Rectangle ir = new Rectangle(x, y, iw, ih);
                    Theme.FillRound(g, ir, 12, Theme.Panel2);
                    if (_img != null)
                    {
                        Region old = g.Clip;
                        g.SetClip(Theme.Round(ir, 12));
                        double scale = Math.Min((double)iw / _img.Width, (double)ih / _img.Height);
                        int dw = (int)(_img.Width * scale);
                        int dh = (int)(_img.Height * scale);
                        g.DrawImage(_img, new Rectangle(x + (iw - dw) / 2, y + (ih - dh) / 2, dw, dh));
                        g.Clip = old;
                    }
                    else
                    {
                        TextRenderer.DrawText(g, "Loading image…", Theme.F(8.5f), ir, Theme.Muted,
                            TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
                    }
                    y += ih + 4;
                }
                else
                {
                    Rectangle fr = new Rectangle(x, y, Math.Min(w, 360), 46);
                    Theme.FillRound(g, fr, 10, Theme.Panel2);
                    TextRenderer.DrawText(g, "\uE8A5", Theme.Icon(12f), new Rectangle(x + 8, y, 28, 46), Theme.Accent,
                        TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
                    TextRenderer.DrawText(g, a.name ?? "attachment", Theme.F(8.75f, FontStyle.Bold), new Rectangle(x + 40, y + 5, fr.Width - 50, 18), Theme.Text,
                        TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPadding);
                    TextRenderer.DrawText(g, Theme.SizeText(a.size), Theme.F(8f), new Rectangle(x + 40, y + 23, fr.Width - 50, 16), Theme.Muted,
                        TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
                    y += 52;
                }
            }

            if (Msg.reactions != null && Msg.reactions.Count > 0)
            {
                y += 4;
                int cx = x;
                foreach (KeyValuePair<string, List<string>> kv in Msg.reactions)
                {
                    string emoji = kv.Key;
                    int count = kv.Value != null ? kv.Value.Count : 0;
                    bool mine = Me != null && kv.Value != null && kv.Value.Contains(Me.id);
                    float pulse = emoji == _pulseReaction && _reactionPulseProgress < 1f ? (float)Math.Sin(Math.PI * _reactionPulseProgress) : 0f;
                    Font ef = Theme.F(9.5f * (1f + 0.24f * pulse));
                    Size es = TextRenderer.MeasureText(g, emoji, ef, new Size(100, 24), TextFormatFlags.NoPadding);
                    int cw = Math.Max(46, es.Width + 30);
                    Rectangle cr = new Rectangle(cx, y, cw, 24);
                    Theme.FillRound(g, cr, 8, mine ? Color.FromArgb(50, Theme.Accent) : Theme.Panel2);
                    if (mine) Theme.StrokeRound(g, cr, 8, Color.FromArgb(120, Theme.Accent), 1f);
                    if (pulse > 0f) Theme.StrokeRound(g, new Rectangle(cr.X - 2, cr.Y - 2, cr.Width + 4, cr.Height + 4), 9, Color.FromArgb((int)(100 * pulse), Theme.Accent2), 1.5f);
                    TextRenderer.DrawText(g, emoji, ef, new Rectangle(cx + 7, y, es.Width + 4, 24), Theme.Text,
                        TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
                    TextRenderer.DrawText(g, count.ToString(), Theme.F(8f, FontStyle.Bold), new Rectangle(cx + cw - 21, y, 16, 24), mine ? Theme.Text : Theme.Muted,
                        TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
                    _reactionRects.Add(new KeyValuePair<Rectangle, string>(cr, emoji));
                    cx += cw + 5;
                    if (cx > Width - 60) break;
                }
            }

            if (_hover)
            {
                _menuRect = new Rectangle(Width - 40, 6, 28, 24);
                Theme.FillRound(g, _menuRect, 8, Theme.Panel3);
                TextRenderer.DrawText(g, "\uE712", Theme.Icon(9f), _menuRect, Theme.Muted,
                    TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
                if (Mine)
                {
                    Rectangle pin = new Rectangle(Width - 74, 6, 28, 24);
                    if (Msg.pinned) Theme.FillRound(g, pin, 8, Color.FromArgb(40, Theme.Accent));
                }
            }
            else _menuRect = Rectangle.Empty;
        }
    }

    class FxWindow : Form
    {
        private class Heart
        {
            public float X, Y, VX, VY, Life, Max;
            public float Size;
        }

        private Form _owner;
        private List<Heart> _hearts = new List<Heart>();
        private Timer _timer;
        private string _toast = null;
        private Color _toastColor = Theme.Green;
        private long _toastUntil = 0;
        private long _toastStarted = 0;
        private static readonly Color KeyColor = Color.FromArgb(255, 1, 2, 3);

        protected override bool ShowWithoutActivation { get { return true; } }
        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams cp = base.CreateParams;
                cp.ExStyle |= 0x20 | 0x08000000 | 0x80;
                return cp;
            }
        }

        public FxWindow(Form owner)
        {
            _owner = owner;
            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.Manual;
            BackColor = KeyColor;
            TransparencyKey = KeyColor;
            DoubleBuffered = true;
            TopMost = true;
            _timer = new Timer();
            _timer.Interval = 30;
            _timer.Tick += delegate { Step(); };
        }

        public void Reposition()
        {
            if (_owner == null) return;
            Point p = _owner.PointToScreen(Point.Empty);
            Bounds = new Rectangle(p.X, p.Y, _owner.ClientSize.Width, _owner.ClientSize.Height);
        }

        public void Toast(string text, bool error)
        {
            _toast = text;
            _toastColor = error ? Theme.Red : Theme.Green;
            _toastStarted = DateTime.UtcNow.Ticks;
            _toastUntil = _toastStarted + TimeSpan.TicksPerSecond * 3;
            Reposition();
            if (!Visible) Show(_owner);
            BringToFront();
            _timer.Start();
            Invalidate();
        }

        public void Burst(Point clientPoint)
        {
            Random random = new Random();
            for (int i = 0; i < 5; i++)
            {
                Heart h = new Heart();
                h.X = clientPoint.X + (float)(random.NextDouble() * 28 - 14);
                h.Y = clientPoint.Y;
                h.VX = (float)(random.NextDouble() * 40 - 20);
                h.VY = -60 - (float)(random.NextDouble() * 40);
                h.Life = 0.9f + (float)random.NextDouble() * 0.3f;
                h.Max = h.Life;
                h.Size = 18 + (float)random.NextDouble() * 12;
                _hearts.Add(h);
            }
            Reposition();
            if (!Visible) Show(_owner);
            BringToFront();
            _timer.Start();
        }

        private void Step()
        {
            bool any = false;
            for (int i = _hearts.Count - 1; i >= 0; i--)
            {
                Heart h = _hearts[i];
                h.Life -= 0.03f;
                h.X += h.VX * 0.03f;
                h.Y += h.VY * 0.03f;
                h.VY += 30f * 0.03f;
                if (h.Life <= 0) _hearts.RemoveAt(i);
                else any = true;
            }
            bool toast = _toast != null && DateTime.UtcNow.Ticks < _toastUntil;
            if (!toast && _toast != null) _toast = null;
            if (!any && !toast) { _timer.Stop(); Invalidate(); Hide(); }
            Invalidate();
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            for (int i = 0; i < _hearts.Count; i++)
            {
                Heart h = _hearts[i];
                float scale = 1f + (1f - h.Life / h.Max) * 0.6f;
                float size = h.Size * scale;
                int alpha = (int)(255 * Math.Min(1f, h.Life / Math.Max(0.01f, h.Max) * 3f));
                using (Font f = new Font("Segoe UI Emoji", size, FontStyle.Regular, GraphicsUnit.Pixel))
                {
                    using (SolidBrush b = new SolidBrush(Color.FromArgb(alpha, 255, 74, 128)))
                        g.DrawString("\u2764", f, b, h.X, h.Y);
                }
            }
            if (_toast != null)
            {
                Size ts = TextRenderer.MeasureText(g, _toast, Theme.F(9f, FontStyle.Bold), new Size(Width - 80, 100), TextFormatFlags.WordBreak);
                int tw = Math.Min(Width - 40, ts.Width + 44);
                int th = Math.Max(38, ts.Height + 20);
                long now = DateTime.UtcNow.Ticks;
                float age = (float)(now - _toastStarted) / TimeSpan.TicksPerMillisecond;
                float remaining = (float)(_toastUntil - now) / TimeSpan.TicksPerMillisecond;
                float alpha = Math.Max(0f, Math.Min(1f, Math.Min(age / 160f, remaining / 220f)));
                Rectangle tr = new Rectangle((Width - tw) / 2, Height - th - 24 + (int)Math.Round((1f - alpha) * 9f), tw, th);
                Color panel = Theme.Mix(KeyColor, Theme.Panel2, alpha);
                Color accent = Theme.Mix(KeyColor, _toastColor, alpha);
                Color ink = Theme.Mix(KeyColor, Theme.Text, alpha);
                Theme.FillRound(g, tr, 13, panel);
                Theme.StrokeRound(g, tr, 13, Color.FromArgb((int)(90 * alpha), _toastColor), 1f);
                using (SolidBrush b = new SolidBrush(accent))
                    g.FillEllipse(b, tr.X + 14, tr.Y + th / 2 - 4, 8, 8);
                TextRenderer.DrawText(g, _toast, Theme.F(9f, FontStyle.Bold), new Rectangle(tr.X + 30, tr.Y + 4, tr.Width - 42, tr.Height - 8), ink,
                    TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.WordBreak);
            }
        }
    }
}

