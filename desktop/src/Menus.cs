using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Threading;
using System.Windows.Forms;

namespace OpenChat
{
    class MenuItem
    {
        public string Label;
        public string Glyph;
        public bool Separator = false;
        public bool Enabled = true;
        public bool Danger = false;
        public bool Checked = false;
        public Action OnActivate;

        public static MenuItem Sep()
        {
            MenuItem m = new MenuItem();
            m.Separator = true;
            return m;
        }
    }

    class MenuForm : Form
    {
        private List<MenuItem> _items = new List<MenuItem>();
        private int _hover = -1;
        private const int RowH = 34;
        private const int SepH = 9;
        private const int Pad = 7;

        protected override bool ShowWithoutActivation { get { return false; } }

        public MenuForm()
        {
            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.Manual;
            DoubleBuffered = true;
            BackColor = Theme.Panel2;
            KeyPreview = true;
            TopMost = true;
        }

        public static void ShowMenu(Control owner, Point screenPos, List<MenuItem> items)
        {
            MenuForm f = new MenuForm();
            f.SetItems(items);
            Rectangle wa = Screen.FromControl(owner).WorkingArea;
            int x = screenPos.X;
            int y = screenPos.Y;
            if (x + f.Width > wa.Right) x = wa.Right - f.Width - 6;
            if (y + f.Height > wa.Bottom) y = wa.Bottom - f.Height - 6;
            if (x < wa.Left) x = wa.Left + 6;
            if (y < wa.Top) y = wa.Top + 6;
            f.Location = new Point(x, y);
            f.Show();
            f.Activate();
        }

        private void SetItems(List<MenuItem> items)
        {
            _items = items;
            int width = 210;
            using (Graphics g = CreateGraphics())
            {
                for (int i = 0; i < items.Count; i++)
                {
                    if (items[i].Separator) continue;
                    Size s = TextRenderer.MeasureText(g, items[i].Label, Theme.F(9f), new Size(600, 30), TextFormatFlags.NoPadding);
                    width = Math.Max(width, s.Width + 76);
                }
            }
            Width = Math.Min(340, width);
            int h = Pad * 2;
            for (int i = 0; i < items.Count; i++) h += items[i].Separator ? SepH : RowH;
            Height = h;
            Region = new Region(Theme.Round(new Rectangle(0, 0, Width, Height), 12));
            MouseMove += OnMoved;
            MouseClick += OnClicked;
            Deactivate += delegate { Close(); };
            KeyDown += delegate (object s, KeyEventArgs e) { if (e.KeyCode == Keys.Escape) Close(); };
        }

        private int IndexAt(int y)
        {
            int cy = Pad;
            for (int i = 0; i < _items.Count; i++)
            {
                int h = _items[i].Separator ? SepH : RowH;
                if (y >= cy && y < cy + h) return _items[i].Separator ? -1 : i;
                cy += h;
            }
            return -1;
        }

        private void OnMoved(object sender, MouseEventArgs e)
        {
            int idx = IndexAt(e.Y);
            if (idx >= 0 && !_items[idx].Enabled) idx = -1;
            if (idx != _hover) { _hover = idx; Invalidate(); }
        }

        private void OnClicked(object sender, MouseEventArgs e)
        {
            int idx = IndexAt(e.Y);
            if (idx < 0 || !_items[idx].Enabled) return;
            MenuItem m = _items[idx];
            Close();
            try { if (m.OnActivate != null) m.OnActivate(); } catch { }
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            using (SolidBrush b = new SolidBrush(Theme.Panel2)) g.FillRectangle(b, ClientRectangle);
            Theme.StrokeRound(g, new Rectangle(0, 0, Width - 1, Height - 1), 12, Theme.Line, 1f);
            int y = Pad;
            for (int i = 0; i < _items.Count; i++)
            {
                MenuItem m = _items[i];
                if (m.Separator)
                {
                    using (Pen p = new Pen(Theme.Line, 1f))
                        g.DrawLine(p, 12, y + SepH / 2, Width - 12, y + SepH / 2);
                    y += SepH;
                    continue;
                }
                Rectangle r = new Rectangle(5, y, Width - 10, RowH);
                if (i == _hover && m.Enabled) Theme.FillRound(g, r, 8, Theme.Panel3);
                Color ink = !m.Enabled ? Color.FromArgb(90, Theme.Muted) : (m.Danger ? Theme.Red : Theme.Text);
                if (!string.IsNullOrEmpty(m.Glyph))
                {
                    TextRenderer.DrawText(g, m.Glyph, Theme.Icon(9.5f), new Rectangle(r.X + 8, r.Y, 22, RowH), m.Danger ? Theme.Red : Theme.Muted,
                        TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
                }
                TextRenderer.DrawText(g, m.Label, Theme.F(9f), new Rectangle(r.X + 36, r.Y, r.Width - 56, RowH), ink,
                    TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
                if (m.Checked)
                {
                    TextRenderer.DrawText(g, "\uE73E", Theme.Icon(9f), new Rectangle(r.Right - 26, r.Y, 22, RowH), Theme.Accent,
                        TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
                }
                y += RowH;
            }
        }
    }

    class EmojiEntry
    {
        public string Char;
        public string Name;
        public string Category;
    }

    class EmojiPicker : Form
    {
        private class Category
        {
            public string Name;
            public List<EmojiEntry> Items = new List<EmojiEntry>();
        }

        private Api _api;
        private Action<string> _picked;
        private OcTextBox _search;
        private FlowLayoutPanel _grid;
        private FlowLayoutPanel _cats;
        private List<Category> _categories = new List<Category>();
        private string _active = "";
        private Label _status;

        protected override bool ShowWithoutActivation { get { return false; } }

        public EmojiPicker(Api api, Action<string> picked)
        {
            _api = api;
            _picked = picked;
            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.Manual;
            DoubleBuffered = true;
            BackColor = Theme.Panel;
            Width = 386;
            Height = 468;
            TopMost = true;
            Region = new Region(Theme.Round(new Rectangle(0, 0, Width, Height), 14));

            Label title = new Label();
            title.Text = "Emoji";
            title.Font = Theme.F(12f, FontStyle.Bold);
            title.ForeColor = Theme.Text;
            title.SetBounds(18, 14, 200, 24);
            Controls.Add(title);

            RoundButton close = new RoundButton();
            close.Style = RoundButton.Kind.Link;
            close.Glyph = "\uE711";
            close.Text = "";
            close.SetBounds(342, 12, 28, 28);
            close.Click += delegate { Close(); };
            Controls.Add(close);

            _search = new OcTextBox();
            _search.Placeholder = "Search emoji";
            _search.SetBounds(16, 44, 354, 40);
            _search.Box.TextChanged += delegate { Rebuild(); };
            Controls.Add(_search);

            _cats = new FlowLayoutPanel();
            _cats.SetBounds(12, 90, 362, 62);
            _cats.BackColor = Theme.Panel;
            _cats.WrapContents = true;
            _cats.AutoScroll = false;
            Controls.Add(_cats);

            _grid = new FlowLayoutPanel();
            _grid.SetBounds(12, 158, 362, 296);
            _grid.BackColor = Theme.Panel;
            _grid.AutoScroll = true;
            _grid.WrapContents = true;
            Controls.Add(_grid);

            _status = new Label();
            _status.Text = "Loading emoji…";
            _status.ForeColor = Theme.Muted;
            _status.Font = Theme.F(9f);
            _status.SetBounds(18, 200, 340, 24);
            Controls.Add(_status);

            Deactivate += delegate { Close(); };
            KeyPreview = true;
            KeyDown += delegate (object s, KeyEventArgs e) { if (e.KeyCode == Keys.Escape) Close(); };
            Load += delegate { LoadData(); };
        }

        public static void Open(Control anchor, Api api, Action<string> picked)
        {
            EmojiPicker p = new EmojiPicker(api, picked);
            Form owner = anchor.FindForm();
            Point pnt = anchor.PointToScreen(new Point(0, -p.Height - 6));
            Rectangle wa = Screen.FromControl(anchor).WorkingArea;
            if (pnt.Y < wa.Top) pnt = anchor.PointToScreen(new Point(0, anchor.Height + 6));
            if (pnt.X + p.Width > wa.Right) pnt.X = wa.Right - p.Width - 6;
            p.Location = pnt;
            p.Show(owner);
            p.Activate();
            p._search.Box.Focus();
        }

        private void LoadData()
        {
            ThreadPool.QueueUserWorkItem(delegate
            {
                string raw = null;
                string error = null;
                try { raw = _api.EmojiDataRaw(); }
                catch (Exception ex) { error = ex.Message; }
                try
                {
                    BeginInvoke(new Action(delegate
                    {
                        if (error != null) { _status.Text = "Could not load emoji: " + error; return; }
                        Parse(raw);
                        _status.Visible = false;
                        BuildCategories();
                        if (_categories.Count > 0) { _active = _categories[0].Name; Rebuild(); }
                    }));
                }
                catch { }
            });
        }

        private void Parse(string raw)
        {
            object[] root = Api.Serializer.Deserialize<object[]>(raw);
            if (root == null) return;
            for (int i = 0; i < root.Length; i++)
            {
                object[] pair = root[i] as object[];
                if (pair == null || pair.Length < 2) continue;
                Category cat = new Category();
                cat.Name = pair[0] as string ?? "Emoji";
                object[] list = pair[1] as object[];
                if (list == null) continue;
                for (int j = 0; j < list.Length && j < 900; j++)
                {
                    object[] item = list[j] as object[];
                    if (item == null || item.Length == 0) continue;
                    EmojiEntry e = new EmojiEntry();
                    e.Char = item[0] as string;
                    e.Name = item.Length > 1 ? (item[1] as string ?? "") : "";
                    e.Category = cat.Name;
                    if (!string.IsNullOrEmpty(e.Char)) cat.Items.Add(e);
                }
                if (cat.Items.Count > 0) _categories.Add(cat);
            }
        }

        private void BuildCategories()
        {
            _cats.Controls.Clear();
            for (int i = 0; i < _categories.Count; i++)
            {
                Category c = _categories[i];
                RoundButton b = new RoundButton();
                b.Style = RoundButton.Kind.Ghost;
                b.Text = Pretty(c.Name);
                b.Font = Theme.F(7.75f, FontStyle.Bold);
                b.Radius = 9;
                b.SetBounds(0, 0, 110, 28);
                string name = c.Name;
                b.Click += delegate { _active = name; _search.Value = ""; Rebuild(); SetCatStyles(); };
                b.Tag = c.Name;
                _cats.Controls.Add(b);
            }
            SetCatStyles();
        }

        private void SetCatStyles()
        {
            for (int i = 0; i < _cats.Controls.Count; i++)
            {
                RoundButton b = _cats.Controls[i] as RoundButton;
                if (b == null) continue;
                b.Style = (string)b.Tag == _active ? RoundButton.Kind.Soft : RoundButton.Kind.Ghost;
                b.Invalidate();
            }
        }

        private static string Pretty(string s)
        {
            if (string.IsNullOrEmpty(s)) return "Emoji";
            string t = s.Trim();
            if (t.Length > 12) t = t.Substring(0, 12).TrimEnd();
            return char.ToUpperInvariant(t[0]) + t.Substring(1);
        }

        private void Rebuild()
        {
            if (_grid == null) return;
            _grid.SuspendLayout();
            _grid.Controls.Clear();
            string q = _search.Value.Trim().ToLowerInvariant();
            int shown = 0;
            for (int c = 0; c < _categories.Count; c++)
            {
                Category cat = _categories[c];
                if (string.IsNullOrEmpty(q) && cat.Name != _active) continue;
                for (int i = 0; i < cat.Items.Count && shown < 320; i++)
                {
                    EmojiEntry e = cat.Items[i];
                    if (!string.IsNullOrEmpty(q) && (e.Name ?? "").ToLowerInvariant().IndexOf(q) < 0) continue;
                    Button b = new Button();
                    b.Text = e.Char;
                    b.Font = new Font("Segoe UI Emoji", 13f, FontStyle.Regular, GraphicsUnit.Point);
                    b.FlatStyle = FlatStyle.Flat;
                    b.FlatAppearance.BorderSize = 0;
                    b.BackColor = Theme.Panel;
                    b.ForeColor = Theme.Text;
                    b.Size = new Size(32, 32);
                    b.Margin = new Padding(1);
                    b.Cursor = Cursors.Hand;
                    b.TabStop = false;
                    string ch = e.Char;
                    b.Click += delegate { Close(); if (_picked != null) _picked(ch); };
                    try { b.MouseEnter += delegate (object s, EventArgs ev) { ((Button)s).BackColor = Theme.Panel3; }; } catch { }
                    try { b.MouseLeave += delegate (object s, EventArgs ev) { ((Button)s).BackColor = Theme.Panel; }; } catch { }
                    _grid.Controls.Add(b);
                    shown++;
                }
            }
            _grid.ResumeLayout();
            if (shown == 0 && !string.IsNullOrEmpty(q)) _status.Text = "No emoji found.";
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            Theme.StrokeRound(e.Graphics, new Rectangle(0, 0, Width - 1, Height - 1), 14, Theme.Line, 1f);
        }
    }
}
