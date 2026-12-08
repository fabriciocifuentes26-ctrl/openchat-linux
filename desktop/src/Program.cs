using System;
using System.Drawing;
using System.Windows.Forms;

namespace OpenChat
{
    static class Program
    {
        [STAThread]
        static void Main()
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            try { Native.SetProcessDPIAware(); } catch { }

            StoredConfig cfg = ConfigStore.Load();
            Theme.SetAccent(cfg.accent);
            Theme.Anim = cfg.anim;
            Theme.Compact = cfg.compactChat;
            Prefs.Accent = cfg.accent;
            Prefs.Anim = cfg.anim;
            Prefs.Compact = cfg.compactChat;
            Prefs.HideMembers = cfg.hideMembers;

            while (true)
            {
                User user = null;
                if (!string.IsNullOrEmpty(cfg.token))
                {
                    try
                    {
                        Api probe = new Api(cfg.baseUrl, cfg.token);
                        MeResponse me = probe.Me();
                        if (me != null && me.user != null) user = me.user;
                    }
                    catch { }
                }

                if (user == null)
                {
                    using (LoginForm login = new LoginForm(cfg))
                    {
                        if (login.ShowDialog() != DialogResult.OK) break;
                        user = login.SignedInUser;
                    }
                }

                using (MainForm main = new MainForm(cfg, user))
                {
                    try { main.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); }
                    catch { }
                    main.ShowDialog();
                    if (!main.SignedOut) break;
                }
            }
        }
    }
}
