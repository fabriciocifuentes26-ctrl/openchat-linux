using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace OpenChat
{
    class Native
    {
        [DllImport("user32.dll")]
        public static extern IntPtr WindowFromPoint(Point p);
        [DllImport("user32.dll")]
        public static extern bool ReleaseCapture();
        [DllImport("user32.dll")]
        public static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);
        [DllImport("dwmapi.dll")]
        public static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);
        [DllImport("user32.dll")]
        public static extern bool SetProcessDPIAware();
    }

    class WheelRouter : IMessageFilter
    {
        private const int WM_MOUSEWHEEL = 0x020A;
        public bool PreFilterMessage(ref System.Windows.Forms.Message m)
        {
            if (m.Msg != WM_MOUSEWHEEL) return false;
            Point pos = Cursor.Position;
            Control c = Control.FromHandle(Native.WindowFromPoint(pos));
            while (c != null)
            {
                SmoothScroll ss = c as SmoothScroll;
                if (ss != null)
                {
                    int delta = (short)((long)m.WParam >> 16);
                    ss.ScrollBy(-delta);
                    return true;
                }
                c = c.Parent;
            }
            return false;
        }
    }

    class Card : Panel
    {
        public int Radius = 20;
        public Color Fill = Theme.Panel;
        public bool Border = true;
        public Card()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw | ControlStyles.SupportsTransparentBackColor, true);
            BackColor = Color.Transparent;
        }
        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            Rectangle r = new Rectangle(0, 0, Width, Height);
            Theme.FillRound(g, r, Radius, Fill);
            if (Border) Theme.StrokeRound(g, r, Radius, Theme.Line, 1f);
            base.OnPaint(e);
        }
    }

    class Tile : Control
    {
        public string Glyph = "";
        public int Badge = 0;
        public bool Selected = false;
        public User User = null;
        public bool ShowDot = false;
        private bool _hover = false;
        private float _hoverAmount = 0f;
        private MotionValue _hoverMotion = new MotionValue();
        private ToolTip _tip;

        public Tile()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw | ControlStyles.SupportsTransparentBackColor, true);
            BackColor = Color.Transparent;
            Size = new Size(48, 48);
            Cursor = Cursors.Hand;
            _tip = new ToolTip();
            _tip.InitialDelay = 350;
        }
        public string Tip { set { _tip.SetToolTip(this, value); } }
        protected override void OnMouseEnter(EventArgs e) { _hover = true; _hoverMotion.To(this, 1f, 160, delegate (float v) { _hoverAmount = v; Invalidate(); }); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { _hover = false; _hoverMotion.To(this, 0f, 180, delegate (float v) { _hoverAmount = v; Invalidate(); }); base.OnMouseLeave(e); }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            Rectangle r = new Rectangle(0, (Height - 48) / 2, 48, 48);
            if (User != null)
            {
                Rectangle av = new Rectangle(r.X + 2, r.Y + 2, 44, 44);
                Theme.DrawAvatar(g, av, User, 15, ShowDot, Theme.Panel, this);
                if (Selected)
                {
                    using (Pen p = new Pen(Theme.Accent, 2f))
                        g.DrawPath(p, Theme.Round(new Rectangle(av.X - 3, av.Y - 3, av.Width + 6, av.Height + 6), 18));
                }
            }
            else
            {
                int rad = Selected ? 15 : (int)(17 - 2 * _hoverAmount);
                if (Selected)
                {
                    Theme.FillGradientRound(g, r, rad, Theme.Accent, Theme.Accent2, 45f);
                    using (SolidBrush sh = new SolidBrush(Color.FromArgb(80, Theme.Accent)))
                    {
                        Rectangle sr = new Rectangle(r.X, r.Y + 3, r.Width, r.Height);
                        using (GraphicsPath p = Theme.Round(sr, rad)) g.FillPath(sh, p);
                    }
                }
                else
                {
                    Theme.FillRound(g, r, rad, Theme.Mix(Theme.Panel2, Theme.Panel3, _hoverAmount));
                }
                Color ink = Selected ? Color.White : Theme.Mix(Theme.Muted, Theme.Text, _hoverAmount);
                TextRenderer.DrawText(g, Glyph, Theme.Icon(15f), r, ink,
                    TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
            }
            if (Badge > 0)
            {
                int bw = Math.Max(19, 12 + Badge.ToString().Length * 6);
                Rectangle b = new Rectangle(r.Right - bw + 2, r.Y - 4, bw, 19);
                Theme.FillRound(g, b, 10, Theme.Red);
                TextRenderer.DrawText(g, Badge > 99 ? "99+" : Badge.ToString(), Theme.F(7.5f, FontStyle.Bold), b, Color.White,
                    TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
            }
        }
    }

    class RoundButton : Control
    {
        public enum Kind { Primary, Ghost, Danger, Soft, Link }
        public Kind Style = Kind.Primary;
        public string Glyph = "";
        private bool _hover = false;
        private bool _down = false;
        private float _hoverAmount = 0f;
        private float _pressAmount = 0f;
        private MotionValue _hoverMotion = new MotionValue();
        private MotionValue _pressMotion = new MotionValue();
        public int Radius = 14;

        public RoundButton()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw | ControlStyles.SupportsTransparentBackColor, true);
            BackColor = Color.Transparent;
            Height = 42;
            Cursor = Cursors.Hand;
            Font = Theme.F(9.75f, FontStyle.Bold);
        }

        protected override void OnMouseEnter(EventArgs e) { _hover = true; _hoverMotion.To(this, 1f, 150, delegate (float v) { _hoverAmount = v; Invalidate(); }); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { _hover = false; _down = false; _hoverMotion.To(this, 0f, 180, delegate (float v) { _hoverAmount = v; Invalidate(); }); _pressMotion.To(this, 0f, 100, delegate (float v) { _pressAmount = v; Invalidate(); }); base.OnMouseLeave(e); }
        protected override void OnMouseDown(MouseEventArgs e) { _down = true; _pressMotion.To(this, 1f, 80, delegate (float v) { _pressAmount = v; Invalidate(); }); base.OnMouseDown(e); }
        protected override void OnMouseUp(MouseEventArgs e) { _down = false; _pressMotion.To(this, 0f, 130, delegate (float v) { _pressAmount = v; Invalidate(); }); base.OnMouseUp(e); }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            int inset = (int)Math.Round(_pressAmount * 2f);
            Rectangle r = new Rectangle(inset, inset, Math.Max(1, Width - inset * 2), Math.Max(1, Height - inset * 2));
            bool on = Enabled;
            Color ink = Theme.Text;
            if (Style == Kind.Primary)
            {
                Color c1 = on ? Theme.Accent : Color.FromArgb(80, Theme.Accent);
                Color c2 = on ? Theme.Accent2 : Color.FromArgb(80, Theme.Accent2);
                Theme.FillGradientRound(g, r, Radius, c1, c2, 45f);
                ink = Color.White;
                if (_hoverAmount > 0.01f && on)
                {
                    int alpha = (int)(28 * _hoverAmount);
                    using (SolidBrush b = new SolidBrush(Color.FromArgb(alpha, 255, 255, 255)))
                        Theme.FillRound(g, r, Radius, Color.FromArgb(alpha, 255, 255, 255));
                }
            }
            else if (Style == Kind.Ghost)
            {
                Theme.FillRound(g, r, Radius, Theme.Mix(Theme.Panel2, Theme.Panel3, _hoverAmount));
                Theme.StrokeRound(g, r, Radius, Theme.Line, 1f);
                ink = on ? Theme.Mix(Theme.Muted, Theme.Text, _hoverAmount) : Theme.Muted;
            }
            else if (Style == Kind.Danger)
            {
                Theme.FillRound(g, r, Radius, Color.FromArgb((int)(38 + 17 * _hoverAmount), Theme.Red));
                ink = Theme.Red;
            }
            else if (Style == Kind.Soft)
            {
                Theme.FillRound(g, r, Radius, Color.FromArgb((int)(26 + 16 * _hoverAmount), Theme.Accent));
                ink = Theme.Mix(Theme.Accent, Color.White, _hoverAmount);
            }
            else
            {
                ink = Theme.Mix(Theme.Muted, Theme.Text, _hoverAmount);
            }
            string label = Text ?? "";
            int glyphW = string.IsNullOrEmpty(Glyph) ? 0 : 22;
            Size ts = TextRenderer.MeasureText(g, label, Font, new Size(1000, Height), TextFormatFlags.NoPadding);
            int total = ts.Width + glyphW;
            int x = r.X + (r.Width - total) / 2;
            if (glyphW > 0)
            {
                Rectangle gr = new Rectangle(x, r.Y, 22, r.Height);
                TextRenderer.DrawText(g, Glyph, Theme.Icon(10.5f), gr, ink, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
                x += glyphW;
            }
            Rectangle tr = new Rectangle(x, r.Y, ts.Width + 2, r.Height);
            TextRenderer.DrawText(g, label, Font, tr, ink, TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
            if (_down && on) { }
        }
    }

    class OcTextBox : Panel
    {
        public TextBox Box;
        private string _placeholder = "";
        public string Placeholder
        {
            get { return _placeholder; }
            set
            {
                _placeholder = value ?? "";
                if (_hint != null) { _hint.Text = _placeholder; UpdateHint(); }
            }
        }
        public Color FillColor = Theme.Bg;
        public bool ShowBorder = true;
        public int Radius = 14;
        private bool _focus = false;
        private Label _hint;
        public int InnerPad = 14;

        public OcTextBox()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            BackColor = Theme.Panel;
            Box = new TextBox();
            Box.BorderStyle = BorderStyle.None;
            Box.BackColor = FillColor;
            Box.ForeColor = Theme.Text;
            Box.Font = Theme.F(9.75f);
            Box.GotFocus += delegate { _focus = true; UpdateHint(); Invalidate(); };
            Box.LostFocus += delegate { _focus = false; UpdateHint(); Invalidate(); };
            Box.TextChanged += delegate { UpdateHint(); Invalidate(); };
            Controls.Add(Box);

            _hint = new Label();
            _hint.AutoSize = false;
            _hint.BackColor = FillColor;
            _hint.ForeColor = Theme.Muted;
            _hint.Font = Theme.F(9.75f);
            _hint.TextAlign = ContentAlignment.MiddleLeft;
            _hint.Cursor = Cursors.IBeam;
            _hint.Click += delegate { Box.Focus(); };
            _hint.MouseDown += delegate { Box.Focus(); };
            Controls.Add(_hint);
            _hint.BringToFront();
            Height = 46;
        }

        private void UpdateHint()
        {
            if (_hint == null || Box == null) return;
            _hint.Text = _placeholder;
            _hint.Visible = string.IsNullOrEmpty(Box.Text) && !string.IsNullOrEmpty(_placeholder) && !_focus;
            _hint.BackColor = FillColor;
            _hint.Font = Box.Font;
            _hint.TextAlign = Box.Multiline ? ContentAlignment.TopLeft : ContentAlignment.MiddleLeft;
        }

        public string Value
        {
            get { return Box.Text; }
            set { Box.Text = value ?? ""; }
        }

        protected override void OnResize(EventArgs e)
        {
            base.OnResize(e);
            if (Box == null) return;
            Box.BackColor = FillColor;
            if (Box.Multiline)
                Box.SetBounds(InnerPad, 10, Math.Max(10, Width - InnerPad * 2), Math.Max(10, Height - 20));
            else
                Box.SetBounds(InnerPad, Math.Max(6, (Height - Box.PreferredHeight) / 2), Math.Max(10, Width - InnerPad * 2), Box.PreferredHeight);
            if (_hint != null)
            {
                _hint.SetBounds(Box.Left + 1, Box.Top, Math.Max(10, Box.Width - 2), Box.Height);
                UpdateHint();
            }
            Invalidate();
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            Rectangle r = new Rectangle(0, 0, Width, Height);
            Theme.FillRound(g, r, Radius, FillColor);
            if (ShowBorder) Theme.StrokeRound(g, r, Radius, _focus ? Theme.Accent : Theme.Line, 1f);
            base.OnPaint(e);
        }
    }

    interface IMeasureRow { int MeasureWidth(int width); }

    class VStack : Panel
    {
        public int Pad = 10;
        public int Gap = 2;
        private bool _layout = false;

        public VStack()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            BackColor = Theme.Panel;
        }

        public void ClearItems()
        {
            while (Controls.Count > 0)
            {
                Control c = Controls[0];
                Controls.RemoveAt(0);
                c.Dispose();
            }
        }

        public void Relayout()
        {
            if (_layout) return;
            _layout = true;
            try
            {
                int w = Width - Pad * 2;
                if (w < 1) w = 1;
                int y = Pad;
                for (int i = 0; i < Controls.Count; i++)
                {
                    Control c = Controls[i];
                    if (!c.Visible) continue;
                    c.Width = w;
                    int h = c.Height;
                    IMeasureRow m = c as IMeasureRow;
                    if (m != null) h = m.MeasureWidth(w);
                    c.SetBounds(Pad, y, w, h);
                    y += h + Gap;
                }
                int desired = y + Pad;
                if (Height != desired) Height = desired;
            }
            finally { _layout = false; }
        }

        protected override void OnResize(EventArgs e) { base.OnResize(e); Relayout(); }

        protected override void OnPaint(PaintEventArgs e)
        {
            using (SolidBrush b = new SolidBrush(BackColor)) e.Graphics.FillRectangle(b, ClientRectangle);
        }
    }

    class SmoothScroll : Panel
    {
        public VStack Stack;
        public bool StickBottom = true;
        private int _offset = 0;
        private int _target = 0;
        private Timer _anim;
        private bool _drag = false;
        private int _dragY = 0;
        private int _dragStart = 0;
        private int _lastContentH = 0;

        public SmoothScroll()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            BackColor = Theme.Panel;
            Stack = new VStack();
            Controls.Add(Stack);
            _anim = new Timer();
            _anim.Interval = 16;
            _anim.Tick += delegate { Animate(); };
            Stack.SizeChanged += delegate
            {
                if (Stack.Height != _lastContentH)
                {
                    _lastContentH = Stack.Height;
                    if (StickBottom) ScrollToBottom(false);
                    Clamp();
                    Invalidate();
                }
            };
            Width = 300;
            Height = 300;
        }

        public int ContentHeight { get { return Stack.Height; } }
        public int MaxScroll { get { return Math.Max(0, Stack.Height - ClientSize.Height); } }
        public bool AtBottom { get { return _offset >= MaxScroll - 4; } }

        public void ScrollBy(int delta)
        {
            _target = _offset + delta;
            Clamp();
            if (_target < MaxScroll - 8) StickBottom = false;
            else if (_target >= MaxScroll - 4) StickBottom = true;
            _anim.Start();
        }

        public void ScrollToBottom(bool animate)
        {
            StickBottom = true;
            _target = MaxScroll;
            if (animate && Theme.Anim) _anim.Start();
            else { _offset = _target; Position(); }
        }

        public void ScrollToTop()
        {
            StickBottom = false;
            _target = 0;
            _anim.Start();
        }

        public void ScrollToControl(Control c)
        {
            if (c == null) return;
            StickBottom = false;
            _target = c.Top - Math.Max(10, (ClientSize.Height - c.Height) / 2);
            if (_target < 0) _target = 0;
            Clamp();
            _offset = _target;
            Position();
            Invalidate();
        }

        private void Clamp()
        {
            int max = MaxScroll;
            if (_target < 0) _target = 0;
            if (_target > max) _target = max;
            if (_offset > max) _offset = max;
            if (_offset < 0) _offset = 0;
        }

        public void RefreshLayout(bool keepBottom)
        {
            Stack.Width = Math.Max(10, ClientSize.Width - 9);
            Stack.Relayout();
            if (keepBottom && StickBottom) { _target = MaxScroll; _offset = _target; }
            Clamp();
            Position();
            Invalidate();
        }

        private void Animate()
        {
            int delta = _target - _offset;
            if (Math.Abs(delta) <= 1) { _offset = _target; _anim.Stop(); }
            else _offset += (int)(delta * 0.38);
            Position();
            Invalidate();
        }

        private void Position()
        {
            Stack.Left = 0;
            Stack.Top = -_offset;
        }

        protected override void OnResize(EventArgs e)
        {
            base.OnResize(e);
            Stack.Width = Math.Max(10, ClientSize.Width - 9);
            Stack.Relayout();
            Clamp();
            if (StickBottom) _target = _offset = MaxScroll;
            Position();
            Invalidate();
        }

        private Rectangle Thumb()
        {
            int content = Stack.Height;
            int view = ClientSize.Height;
            if (content <= view || view <= 0) return Rectangle.Empty;
            int h = Math.Max(26, (int)((double)view * view / content));
            int max = content - view;
            int y = (int)((double)_offset / max * (view - h));
            return new Rectangle(ClientSize.Width - 8, y, 6, h);
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            Rectangle t = Thumb();
            if (t.IsEmpty) return;
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            Theme.FillRound(g, t, 3, Color.FromArgb(45, 255, 255, 255));
        }

        protected override void OnMouseDown(MouseEventArgs e)
        {
            base.OnMouseDown(e);
            Rectangle t = Thumb();
            if (!t.IsEmpty && e.X >= ClientSize.Width - 12)
            {
                _drag = true;
                _dragY = e.Y;
                _dragStart = _offset;
                Cursor = Cursors.SizeNS;
            }
        }

        protected override void OnMouseMove(MouseEventArgs e)
        {
            base.OnMouseMove(e);
            if (_drag)
            {
                int content = Stack.Height;
                int view = ClientSize.Height;
                int max = Math.Max(1, content - view);
                int range = Math.Max(1, view - Thumb().Height);
                _offset = _dragStart + (int)((double)(e.Y - _dragY) / range * max);
                Clamp();
                _target = _offset;
                StickBottom = _offset >= max - 4;
                Position();
                Invalidate();
            }
        }

        protected override void OnMouseUp(MouseEventArgs e)
        {
            base.OnMouseUp(e);
            _drag = false;
            Cursor = Cursors.Default;
        }
    }

    class InputDialog : Form
    {
        private OcTextBox _input;
        public string ResultText = null;

        private InputDialog(string title, string label, string value, bool multiline)
        {
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.CenterParent;
            BackColor = Theme.Panel;
            ShowInTaskbar = false;
            Width = 430;
            Height = multiline ? 300 : 210;
            DoubleBuffered = true;
            try { Native.DwmSetWindowAttribute(Handle, 20, ref _one, 4); } catch { }
            Label h = new Label();
            h.Text = title;
            h.Font = Theme.F(13f, FontStyle.Bold);
            h.ForeColor = Theme.Text;
            h.SetBounds(24, 20, 380, 26);
            Controls.Add(h);
            Label l = new Label();
            l.Text = label;
            l.Font = Theme.F(9.5f);
            l.ForeColor = Theme.Muted;
            l.SetBounds(24, 50, 380, 22);
            Controls.Add(l);
            _input = new OcTextBox();
            _input.SetBounds(24, 78, 382, 46);
            _input.Value = value;
            if (multiline)
            {
                _input.Height = 120;
                _input.Box.Multiline = true;
                _input.Box.AcceptsReturn = true;
                _input.Box.ScrollBars = ScrollBars.Vertical;
                _input.SetBounds(24, 78, 382, 120);
            }
            Controls.Add(_input);
            int by = multiline ? 214 : 140;
            RoundButton cancel = new RoundButton();
            cancel.Style = RoundButton.Kind.Ghost;
            cancel.Text = "Cancel";
            cancel.SetBounds(214, by, 90, 40);
            cancel.Click += delegate { DialogResult = DialogResult.Cancel; Close(); };
            Controls.Add(cancel);
            RoundButton ok = new RoundButton();
            ok.Text = "Save";
            ok.SetBounds(314, by, 92, 40);
            ok.Click += delegate { ResultText = _input.Value.Trim(); DialogResult = DialogResult.OK; Close(); };
            Controls.Add(ok);
            _input.Box.KeyDown += delegate (object s, KeyEventArgs e)
            {
                if (e.KeyCode == Keys.Enter && !multiline)
                {
                    e.SuppressKeyPress = true;
                    ResultText = _input.Value.Trim();
                    DialogResult = DialogResult.OK;
                    Close();
                }
                if (e.KeyCode == Keys.Escape) { DialogResult = DialogResult.Cancel; Close(); }
            };
            KeyPreview = true;
            KeyDown += delegate (object s, KeyEventArgs e) { if (e.KeyCode == Keys.Escape) { DialogResult = DialogResult.Cancel; Close(); } };
            Paint += delegate (object s, PaintEventArgs e)
            {
                Theme.StrokeRound(e.Graphics, new Rectangle(0, 0, Width - 1, Height - 1), 16, Theme.Line, 1f);
            };
            MouseDown += delegate (object s, MouseEventArgs e)
            {
                if (e.Button == MouseButtons.Left) { Native.ReleaseCapture(); Native.SendMessage(Handle, 0xA1, (IntPtr)2, IntPtr.Zero); }
            };
            Region = new Region(Theme.Round(new Rectangle(0, 0, Width, Height), 16));
        }
        private int _one = 1;

        public static string Ask(IWin32Window owner, string title, string label, string value, bool multiline)
        {
            InputDialog d = new InputDialog(title, label, value ?? "", multiline);
            if (d.ShowDialog(owner) == DialogResult.OK) return d.ResultText;
            return null;
        }
    }
}


