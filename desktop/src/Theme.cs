using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.Windows.Forms;

namespace OpenChat
{
    static class Theme
    {
        public static Color Bg = Hex("#0b0d12");
        public static Color Panel = Hex("#13161d");
        public static Color Panel2 = Hex("#1a1e28");
        public static Color Panel3 = Hex("#222735");
        public static Color Line = Color.FromArgb(18, 255, 255, 255);
        public static Color Text = Hex("#e9ebf2");
        public static Color Muted = Hex("#8d95a9");
        public static Color Green = Hex("#3ddc97");
        public static Color Red = Hex("#ff5d73");
        public static Color Amber = Hex("#f5b84b");
        public static Color Accent = Hex("#7c5cff");
        public static Color Accent2 = Hex("#4f8cff");

        public static bool Anim = true;
        public static bool Compact = false;
        public static string AccentName = "violet";

        public static readonly string[][] Presets = new string[][]
        {
            new string[] { "violet", "#7c5cff", "#4f8cff" },
            new string[] { "ocean",  "#2f8cff", "#22d3ee" },
            new string[] { "mint",   "#2fd19a", "#4f8cff" },
            new string[] { "rose",   "#ff5d8f", "#ff8a5d" },
            new string[] { "amber",  "#ffb020", "#ff6b4a" }
        };

        public static Color Hex(string hex)
        {
            return ColorTranslator.FromHtml(hex);
        }

        public static Color A(Color c, int alpha)
        {
            return Color.FromArgb(alpha, c.R, c.G, c.B);
        }

        public static void SetAccent(string name)
        {
            for (int i = 0; i < Presets.Length; i++)
            {
                if (string.Equals(Presets[i][0], name, StringComparison.OrdinalIgnoreCase))
                {
                    AccentName = Presets[i][0];
                    Accent = Hex(Presets[i][1]);
                    Accent2 = Hex(Presets[i][2]);
                    return;
                }
            }
            AccentName = "violet";
            Accent = Hex("#7c5cff");
            Accent2 = Hex("#4f8cff");
        }

        public static string NextAccent()
        {
            for (int i = 0; i < Presets.Length; i++)
                if (Presets[i][0] == AccentName) return Presets[(i + 1) % Presets.Length][0];
            return Presets[0][0];
        }

        private static readonly Dictionary<string, Font> _fonts = new Dictionary<string, Font>();
        public static Font F(float size)
        {
            return F(size, FontStyle.Regular);
        }
        public static Font F(float size, FontStyle style)
        {
            string key = size.ToString("0.###") + "|" + ((int)style);
            Font f;
            if (_fonts.TryGetValue(key, out f)) return f;
            f = new Font("Segoe UI", size, style, GraphicsUnit.Point);
            _fonts[key] = f;
            return f;
        }

        public static readonly Font IconFont = new Font("Segoe MDL2 Assets", 11f, FontStyle.Regular, GraphicsUnit.Point);
        public static Font Icon(float size)
        {
            string key = "icon" + size.ToString("0.##");
            Font f;
            if (_fonts.TryGetValue(key, out f)) return f;
            f = new Font("Segoe MDL2 Assets", size, FontStyle.Regular, GraphicsUnit.Point);
            _fonts[key] = f;
            return f;
        }

        public static GraphicsPath Round(Rectangle r, int radius)
        {
            GraphicsPath p = new GraphicsPath();
            if (r.Width <= 0 || r.Height <= 0) { p.AddRectangle(r); return p; }
            int d = Math.Max(1, Math.Min(radius * 2, Math.Min(r.Width, r.Height)));
            p.AddArc(r.X, r.Y, d, d, 180, 90);
            p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
            p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
            p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
            p.CloseFigure();
            return p;
        }

        public static GraphicsPath RoundTop(Rectangle r, int radius)
        {
            GraphicsPath p = new GraphicsPath();
            int d = Math.Max(1, Math.Min(radius * 2, Math.Min(r.Width, r.Height)));
            p.AddArc(r.X, r.Y, d, d, 180, 90);
            p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
            p.AddLine(r.Right, r.Bottom, r.X, r.Bottom);
            p.CloseFigure();
            return p;
        }

        public static void FillRound(Graphics g, Rectangle r, int radius, Color color)
        {
            using (GraphicsPath p = Round(r, radius))
            using (SolidBrush b = new SolidBrush(color))
                g.FillPath(b, p);
        }

        public static void StrokeRound(Graphics g, Rectangle r, int radius, Color color, float width)
        {
            Rectangle rr = new Rectangle(r.X, r.Y, Math.Max(1, r.Width - 1), Math.Max(1, r.Height - 1));
            using (GraphicsPath p = Round(rr, radius))
            using (Pen pen = new Pen(color, width))
                g.DrawPath(pen, p);
        }

        public static void FillGradientRound(Graphics g, Rectangle r, int radius, Color c1, Color c2, float angle)
        {
            using (GraphicsPath p = Round(r, radius))
            using (LinearGradientBrush b = new LinearGradientBrush(new Rectangle(r.X - 1, r.Y - 1, r.Width + 2, r.Height + 2), c1, c2, angle))
                g.FillPath(b, p);
        }

        public static void FillGradient(Graphics g, GraphicsPath p, Rectangle r, Color c1, Color c2, float angle)
        {
            using (LinearGradientBrush b = new LinearGradientBrush(new Rectangle(r.X - 1, r.Y - 1, r.Width + 2, r.Height + 2), c1, c2, angle))
                g.FillPath(b, p);
        }

        public static string Initials(string name)
        {
            if (string.IsNullOrEmpty(name)) return "?";
            string[] parts = name.Trim().Split(new char[] { ' ', '_', '-', '.' }, StringSplitOptions.RemoveEmptyEntries);
            if (parts.Length == 0) return name.Substring(0, 1).ToUpperInvariant();
            if (parts.Length == 1) return parts[0].Substring(0, 1).ToUpperInvariant();
            return (parts[0].Substring(0, 1) + parts[1].Substring(0, 1)).ToUpperInvariant();
        }

        private static readonly Color[] AvPalette = new Color[]
        {
            Hex("#7c5cff"), Hex("#4f8cff"), Hex("#22b8cf"), Hex("#2fd19a"),
            Hex("#ff8a5d"), Hex("#ff5d8f"), Hex("#b07cff"), Hex("#3ddc97"),
            Hex("#5b8cff"), Hex("#ffb020"), Hex("#e05dff"), Hex("#22d3ee")
        };

        public static int Seed(string s)
        {
            unchecked
            {
                int h = 216613626;
                string v = s ?? "";
                for (int i = 0; i < v.Length; i++) { h ^= v[i]; h *= 16777619; }
                return Math.Abs(h);
            }
        }

        public static Color AvatarColor(string seed)
        {
            return AvPalette[Seed(seed) % AvPalette.Length];
        }

        public static Color AvatarColor2(string seed)
        {
            return AvPalette[(Seed(seed) / 7 + 4) % AvPalette.Length];
        }

        public static Color Mix(Color a, Color b, float amount)
        {
            if (amount < 0f) amount = 0f;
            if (amount > 1f) amount = 1f;
            return Color.FromArgb((int)(a.A + (b.A - a.A) * amount),
                (int)(a.R + (b.R - a.R) * amount),
                (int)(a.G + (b.G - a.G) * amount),
                (int)(a.B + (b.B - a.B) * amount));
        }

        private static readonly Color[] NamePalette = new Color[]
        {
            Hex("#f0b6ff"), Hex("#ffd59e"), Hex("#a7f3d0"), Hex("#a5c8ff"),
            Hex("#ffb3c1"), Hex("#c4b5fd"), Hex("#fde68a"), Hex("#7dd3fc")
        };
        public static Color NameColor(string seed)
        {
            return NamePalette[Seed(seed) % NamePalette.Length];
        }

        public static void DrawAvatar(Graphics g, Rectangle r, User u, int radius, bool showDot, Color behind, Control refreshControl)
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            string seed = u != null ? (u.username ?? u.id ?? "?") : "?";
            using (GraphicsPath p = Round(r, radius))
            {
                if (u != null && !string.IsNullOrEmpty(u.avatar))
                {
                    string avatarUrl = ImageCache.ResolveUrl(u.avatar);
                    Bitmap bmp = ImageCache.Get(avatarUrl);
                    if (bmp != null)
                    {
                        Region old = g.Clip;
                        g.SetClip(p);
                        g.DrawImage(bmp, r);
                        g.Clip = old;
                    }
                    else
                    {
                        using (LinearGradientBrush b = new LinearGradientBrush(r, AvatarColor(seed), AvatarColor2(seed), 45f))
                            g.FillPath(b, p);
                        TextRenderer.DrawText(g, Initials(seed), F(Math.Max(9, r.Height * 0.34f), FontStyle.Bold), r, Color.White,
                            TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
                        ImageCache.GetAsync(avatarUrl, delegate (string url)
                        {
                            if (refreshControl == null || refreshControl.IsDisposed || !refreshControl.IsHandleCreated) return;
                            try { refreshControl.BeginInvoke(new Action(delegate { if (!refreshControl.IsDisposed) refreshControl.Invalidate(); })); }
                            catch { }
                        });
                    }
                }
                else
                {
                    using (LinearGradientBrush b = new LinearGradientBrush(r, AvatarColor(seed), AvatarColor2(seed), 45f))
                        g.FillPath(b, p);
                    TextRenderer.DrawText(g, Initials(seed), F(Math.Max(9, r.Height * 0.34f), FontStyle.Bold), r, Color.White,
                        TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
                }
            }
            if (showDot && u != null)
            {
                int d = Math.Max(9, r.Width / 4);
                Rectangle dot = new Rectangle(r.Right - d - 1, r.Bottom - d - 1, d, d);
                using (SolidBrush b = new SolidBrush(behind))
                    g.FillEllipse(b, new Rectangle(dot.X - 3, dot.Y - 3, dot.Width + 6, dot.Height + 6));
                using (SolidBrush b = new SolidBrush(StatusColor(u.status)))
                    g.FillEllipse(b, dot);
            }
        }

        public static Color StatusColor(string status)
        {
            if (status == "online") return Green;
            if (status == "idle") return Amber;
            if (status == "dnd") return Red;
            return Hex("#5b6275");
        }

        public static string StatusLabel(string status)
        {
            if (status == "online") return "Online";
            if (status == "idle") return "Idle";
            if (status == "dnd") return "Do Not Disturb";
            if (status == "invisible") return "Invisible";
            return "Offline";
        }

        public static void DrawStatusDot(Graphics g, Point center, string status, Color border, int size)
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            using (SolidBrush b = new SolidBrush(border))
                g.FillEllipse(b, center.X - size / 2 - 2, center.Y - size / 2 - 2, size + 4, size + 4);
            using (SolidBrush b = new SolidBrush(StatusColor(status)))
                g.FillEllipse(b, center.X - size / 2, center.Y - size / 2, size, size);
        }

        public static DateTime Epoch(long ms) { return new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc).AddMilliseconds(ms).ToLocalTime(); }

        public static string ShortTime(long ms)
        {
            if (ms <= 0) return "";
            DateTime dt = Epoch(ms);
            return dt.ToString("h:mm tt");
        }

        public static string LongDate(long ms)
        {
            if (ms <= 0) return "Unknown";
            DateTime dt = Epoch(ms);
            return dt.ToString("MMM d, yyyy");
        }

        public static string RelativeTime(long ms)
        {
            if (ms <= 0) return "";
            TimeSpan t = DateTime.Now - Epoch(ms);
            if (t.TotalSeconds < 60) return "just now";
            if (t.TotalMinutes < 60) return ((int)t.TotalMinutes) + "m ago";
            if (t.TotalHours < 24) return ((int)t.TotalHours) + "h ago";
            if (t.TotalDays < 7) return ((int)t.TotalDays) + "d ago";
            return LongDate(ms);
        }

        public static string SizeText(long bytes)
        {
            if (bytes < 1024) return bytes + " B";
            if (bytes < 1024 * 1024) return (bytes / 1024.0).ToString("0.#") + " KB";
            return (bytes / (1024.0 * 1024.0)).ToString("0.#") + " MB";
        }

        public static Image LoadEmbeddedIcon()
        {
            try
            {
                System.Reflection.Assembly asm = System.Reflection.Assembly.GetExecutingAssembly();
                using (System.IO.Stream s = asm.GetManifestResourceStream("OpenChatIcon.png"))
                {
                    if (s != null) return Image.FromStream(s);
                }
            }
            catch { }
            return null;
        }
    }
}


