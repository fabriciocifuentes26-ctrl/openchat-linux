using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Net;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace OpenChat
{
    class MainForm : Form
    {
        // ---- state ----
        private StoredConfig _cfg;
        private Api _api;
        private User _me;
        private ServerInfo _server;
        private List<Channel> _channels = new List<Channel>();
        private List<User> _friends = new List<User>();
        private List<User> _incoming = new List<User>();
        private List<User> _outgoing = new List<User>();
        private List<Group> _groups = new List<Group>();
        private List<Notification> _notifs = new List<Notification>();
        private List<SavedItem> _saved = new List<SavedItem>();
        private List<User> _members = new List<User>();
        private List<AdminUser> _adminUsers = new List<AdminUser>();
        private List<AdminAppeal> _appeals = new List<AdminAppeal>();
        private HashSet<string> _renderedMessageIds = new HashSet<string>();
        private string _reactionPulseMessageId = "";
        private string _reactionPulseEmoji = "";
        private string _avatarBounceMessageId = "";
        private long _messagePulseUntil = 0;

        private string _view = "channel";
        private string _channelId = "";
        private string _dmId = "";
        private string _dmName = "";
        private string _filter = "";
        private bool _showMembers = true;
        private bool _signedOut = false;
        private bool _loading = false;
        private bool _polling = false;
        private bool _showPinned = false;
        private string _msgFilter = "";
        private Message _reply;
        private Attachment _pendingAttachment;
        private string _lastSig = "";
        private Notification _selectedNotif;
        private SavedItem _selectedSaved;
        private AdminUser _selectedAdmin;

        // ---- ui ----
        private Panel _rail;
        private Panel _sidebar;
        private Panel _main;
        private Panel _membersPanel;
        private Label _sideTitle;
        private Label _sideSub;
        private OcTextBox _search;
        private SmoothScroll _listScroll;
        private VStack _listStack;
        private ListRow _meRow;

        private Panel _chatView;
        private Panel _header;
        private Label _chatTitle;
        private Label _chatSub;
        private RoundButton _pinBtn;
        private RoundButton _membersBtn;
        private RoundButton _searchMsgBtn;
        private RoundButton _channelMoreBtn;
        private SmoothScroll _msgScroll;
        private VStack _msgStack;
        private Panel _composer;
        private OcTextBox _input;
        private RoundButton _sendBtn;
        private RoundButton _attachBtn;
        private RoundButton _emojiBtn;
        private Panel _pendingBar;
        private Label _pendingText;
        private RoundButton _pendingClear;

        private Panel _otherView;
        private SmoothScroll _otherScroll;
        private VStack _otherStack;

        private SmoothScroll _membersScroll;
        private VStack _membersStack;

        private Tile _serverTile;
        private Tile _dmTile;
        private Tile _friendsTile;
        private Tile _notifTile;
        private Tile _savedTile;
        private Tile _settingsTile;
        private Tile _adminTile;

        private FxWindow _fx;
        private System.Windows.Forms.Timer _poll;

        public bool SignedOut { get { return _signedOut; } }

        public MainForm(StoredConfig cfg, User user)
        {
            _cfg = cfg;
            _me = user;
            _api = new Api(cfg.baseUrl, cfg.token);
            ImageCache.BaseUrl = _api.BaseUrl;
            Theme.SetAccent(cfg.accent);
            Theme.Anim = cfg.anim;
            Theme.Compact = cfg.compactChat;
            _showMembers = !cfg.hideMembers;

            Text = "OpenChat";
            BackColor = Theme.Bg;
            ClientSize = new Size(1320, 840);
            MinimumSize = new Size(1000, 640);
            StartPosition = FormStartPosition.CenterScreen;
            DoubleBuffered = true;
            KeyPreview = true;
            Font = Theme.F(9.75f);
            try { Native.SetProcessDPIAware(); } catch { }
            try
            {
                int one = 1;
                Native.DwmSetWindowAttribute(Handle, 20, ref one, 4);
                Native.DwmSetWindowAttribute(Handle, 19, ref one, 4);
            }
            catch { }

            BuildShell();
            BuildRail();
            BuildSidebar();
            BuildChat();
            BuildOther();
            BuildMembers();

            Shown += delegate
            {
                LayoutAll();
                _fx = new FxWindow(this);
                _fx.Show(this);
                _fx.Reposition();
                UiMotion.FadeIn(this, 280);
                LoadAll();
                _poll = new System.Windows.Forms.Timer();
                _poll.Interval = 5000;
                _poll.Tick += delegate { PollTick(); };
                _poll.Start();
            };
            Resize += delegate { LayoutAll(); if (_fx != null) _fx.Reposition(); };
            FormClosed += delegate
            {
                PersistLastView();
                if (_poll != null) _poll.Stop();
                if (_fx != null && !_fx.IsDisposed) _fx.Close();
            };
            KeyDown += OnKey;
        }

        // ================= shell =================

        private void BuildShell()
        {
            _rail = new Panel();
            _rail.BackColor = Theme.Bg;
            Controls.Add(_rail);

            _sidebar = new Panel();
            _sidebar.BackColor = Theme.Bg;
            Controls.Add(_sidebar);

            _main = new Panel();
            _main.BackColor = Theme.Bg;
            Controls.Add(_main);

            _membersPanel = new Panel();
            _membersPanel.BackColor = Theme.Bg;
            Controls.Add(_membersPanel);
        }

        private void LayoutAll()
        {
            int pad = 10;
            int w = ClientSize.Width;
            int h = ClientSize.Height;
            _rail.SetBounds(pad, pad, 76, h - pad * 2);
            _sidebar.SetBounds(pad + 76 + pad, pad, 268, h - pad * 2);
            int right = w - pad;
            int membersW = _showMembers && _membersPanel.Visible ? 252 : 0;
            if (membersW > 0)
            {
                _membersPanel.SetBounds(right - membersW, pad, membersW, h - pad * 2);
                right -= membersW + pad;
            }
            _main.SetBounds(pad + 76 + pad + 268 + pad, pad, Math.Max(360, right - (pad + 76 + pad + 268 + pad)), h - pad * 2);
        }

        private void BuildRail()
        {
            _serverTile = MakeTile("\uE80F", "Server", 0);
            _serverTile.Click += delegate { SetView("channel"); };
            _dmTile = MakeTile("\uE8BD", "Direct messages", 1);
            _dmTile.Click += delegate { SetView("dm"); };
            _friendsTile = MakeTile("\uE716", "Friends", 2);
            _friendsTile.Click += delegate { SetView("friends"); };
            _notifTile = MakeTile("\uEA8F", "Notifications", 3);
            _notifTile.Click += delegate { SetView("notif"); };
            _savedTile = MakeTile("\uE74E", "Saved messages", 4);
            _savedTile.Click += delegate { SetView("saved"); };
            _settingsTile = MakeTile("\uE713", "Settings", 5);
            _settingsTile.Click += delegate { SetView("settings"); };
            _adminTile = MakeTile("\uE72E", "Admin", 6);
            _adminTile.Click += delegate { SetView("admin"); };
            _adminTile.Visible = false;
            _rail.Resize += delegate { LayoutRail(); };
        }

        private Tile MakeTile(string glyph, string tip, int index)
        {
            Tile t = new Tile();
            t.Glyph = glyph;
            t.Tip = tip;
            t.SetBounds(14, 14 + index * 58, 48, 48);
            _rail.Controls.Add(t);
            return t;
        }

        private void LayoutRail()
        {
            int y = 14;
            Tile[] tiles = new Tile[] { _serverTile, _dmTile, _friendsTile, _notifTile, _savedTile, _settingsTile, _adminTile };
            for (int i = 0; i < tiles.Length; i++)
            {
                if (tiles[i] == null || !tiles[i].Visible) continue;
                tiles[i].SetBounds(14, y, 48, 48);
                y += 56;
            }
        }

        private void BuildSidebar()
        {
            _sideTitle = new Label();
            _sideTitle.Font = Theme.F(15f, FontStyle.Bold);
            _sideTitle.ForeColor = Theme.Text;
            _sideTitle.BackColor = Color.Transparent;
            _sideTitle.SetBounds(18, 16, 210, 26);
            _sidebar.Controls.Add(_sideTitle);

            _sideSub = new Label();
            _sideSub.Font = Theme.F(8.25f);
            _sideSub.ForeColor = Theme.Muted;
            _sideSub.BackColor = Color.Transparent;
            _sideSub.SetBounds(18, 42, 214, 18);
            _sidebar.Controls.Add(_sideSub);

            _search = new OcTextBox();
            _search.Placeholder = "Search";
            _search.SetBounds(14, 66, 240, 38);
            _search.Radius = 12;
            _search.Box.TextChanged += delegate
            {
                _filter = _search.Value.Trim();
                BuildSidebarList();
            };
            _sidebar.Controls.Add(_search);

            _listScroll = new SmoothScroll();
            _listScroll.SetBounds(8, 112, 252, 400);
            _listScroll.BackColor = Theme.Panel;
            _sidebar.Controls.Add(_listScroll);
            _listStack = _listScroll.Stack;
            _listStack.Pad = 6;
            _listStack.Gap = 2;

            Panel footer = new Panel();
            footer.Name = "footer";
            footer.BackColor = Theme.Panel;
            footer.SetBounds(8, 500, 252, 64);
            _sidebar.Controls.Add(footer);
            _meRow = new ListRow();
            _meRow.Kind = "dm";
            _meRow.Height = 56;
            _meRow.AlwaysShowActions = true;
            RowAction act = new RowAction();
            act.Id = "status";
            act.Glyph = "\uE70D";
            act.Color = Theme.Muted;
            _meRow.Actions.Add(act);
            _meRow.SetBounds(6, 4, 240, 56);
            _meRow.Activated += delegate (ListRow r, string id)
            {
                if (id == "status") ShowStatusMenu();
                else ShowProfile(_me, "");
            };
            footer.Controls.Add(_meRow);

            _sidebar.Resize += delegate
            {
                _listScroll.SetBounds(8, 112, _sidebar.Width - 16, Math.Max(80, _sidebar.Height - 112 - 76));
                footer.SetBounds(8, _sidebar.Height - 70, _sidebar.Width - 16, 64);
                _meRow.Width = footer.Width - 12;
            };
        }

        private void BuildChat()
        {
            _chatView = new Panel();
            _chatView.BackColor = Theme.Bg;
            _chatView.Dock = DockStyle.Fill;
            _main.Controls.Add(_chatView);

            _header = new Panel();
            _header.BackColor = Theme.Panel;
            _header.SetBounds(0, 0, 600, 64);
            _header.Paint += delegate (object s, PaintEventArgs e)
            {
                Theme.FillRound(e.Graphics, new Rectangle(0, 0, _header.Width, _header.Height), 20, Theme.Panel);
            };
            _chatView.Controls.Add(_header);

            _chatTitle = new Label();
            _chatTitle.Font = Theme.F(13f, FontStyle.Bold);
            _chatTitle.ForeColor = Theme.Text;
            _chatTitle.BackColor = Color.Transparent;
            _chatTitle.SetBounds(22, 11, 380, 24);
            _chatTitle.AutoEllipsis = true;
            _header.Controls.Add(_chatTitle);

            _chatSub = new Label();
            _chatSub.Font = Theme.F(8.5f);
            _chatSub.ForeColor = Theme.Muted;
            _chatSub.BackColor = Color.Transparent;
            _chatSub.SetBounds(22, 35, 420, 18);
            _header.Controls.Add(_chatSub);

            _searchMsgBtn = HeaderButton("\uE721", "Search messages", 0);
            _searchMsgBtn.Click += delegate { SearchMessages(); };
            _pinBtn = HeaderButton("\uE718", "Pinned messages", 1);
            _pinBtn.Click += delegate
            {
                _showPinned = !_showPinned;
                _pinBtn.Style = _showPinned ? RoundButton.Kind.Soft : RoundButton.Kind.Ghost;
                _pinBtn.Invalidate();
                RefreshMessages(true);
            };
            _membersBtn = HeaderButton("\uE716", "Toggle members", 2);
            _membersBtn.Click += delegate { ToggleMembers(); };
            _channelMoreBtn = HeaderButton("\uE712", "Channel menu", 3);
            _channelMoreBtn.Click += delegate { ShowChannelMenu(); };
            _header.Resize += delegate { LayoutHeader(); };

            Panel messages = new Panel();
            messages.BackColor = Theme.Bg;
            messages.Name = "messages";
            messages.SetBounds(0, 72, 600, 400);
            messages.Paint += delegate (object s, PaintEventArgs e)
            {
                Theme.FillRound(e.Graphics, new Rectangle(0, 0, messages.Width, messages.Height), 20, Theme.Panel);
            };
            _chatView.Controls.Add(messages);

            _msgScroll = new SmoothScroll();
            _msgScroll.SetBounds(6, 8, 588, 380);
            _msgScroll.BackColor = Theme.Panel;
            messages.Controls.Add(_msgScroll);
            _msgStack = _msgScroll.Stack;
            _msgStack.Pad = 10;
            _msgStack.Gap = 2;
            messages.Resize += delegate
            {
                _msgScroll.SetBounds(6, 8, messages.Width - 12, messages.Height - 16);
                _msgScroll.RefreshLayout(true);
            };

            _composer = new Panel();
            _composer.BackColor = Theme.Panel;
            _composer.SetBounds(0, 484, 600, 76);
            _chatView.Controls.Add(_composer);
            _composer.Paint += delegate (object s, PaintEventArgs e)
            {
                Theme.FillRound(e.Graphics, new Rectangle(0, 0, _composer.Width, _composer.Height), 20, Theme.Panel);
            };

            _pendingBar = new Panel();
            _pendingBar.BackColor = Theme.Panel2;
            _pendingBar.SetBounds(16, 8, 400, 28);
            _pendingBar.Visible = false;
            _composer.Controls.Add(_pendingBar);
            _pendingText = new Label();
            _pendingText.Font = Theme.F(8.25f);
            _pendingText.ForeColor = Theme.Muted;
            _pendingText.BackColor = Color.Transparent;
            _pendingText.SetBounds(10, 0, 330, 28);
            _pendingText.AutoEllipsis = true;
            _pendingBar.Controls.Add(_pendingText);
            _pendingClear = new RoundButton();
            _pendingClear.Style = RoundButton.Kind.Link;
            _pendingClear.Glyph = "\uE711";
            _pendingClear.SetBounds(352, 3, 24, 22);
            _pendingClear.Click += delegate { ClearPending(); };
            _pendingBar.Controls.Add(_pendingClear);

            _attachBtn = new RoundButton();
            _attachBtn.Style = RoundButton.Kind.Ghost;
            _attachBtn.Glyph = "\uE723";
            _attachBtn.Text = "";
            _attachBtn.SetBounds(14, 18, 40, 40);
            _attachBtn.Click += delegate { PickAttachment(); };
            _composer.Controls.Add(_attachBtn);

            _input = new OcTextBox();
            _input.Placeholder = "Message #general";
            _input.SetBounds(62, 14, 500, 48);
            _input.Radius = 14;
            _input.FillColor = Theme.Bg;
            _input.Box.Multiline = true;
            _input.Box.AcceptsReturn = true;
            _input.Box.ScrollBars = ScrollBars.Vertical;
            _input.Box.KeyDown += delegate (object s, KeyEventArgs e)
            {
                if (e.KeyCode == Keys.Enter && !e.Shift)
                {
                    e.SuppressKeyPress = true;
                    SendCurrent();
                }
                if (e.KeyCode == Keys.Escape) { _reply = null; UpdatePendingBar(); }
            };
            _composer.Controls.Add(_input);

            _emojiBtn = new RoundButton();
            _emojiBtn.Style = RoundButton.Kind.Ghost;
            _emojiBtn.Glyph = "\uE76E";
            _emojiBtn.Text = "";
            _emojiBtn.SetBounds(568, 18, 38, 40);
            _emojiBtn.Click += delegate
            {
                EmojiPicker.Open(_emojiBtn, _api, delegate (string emoji)
                {
                    _input.Value = _input.Value + emoji;
                    _input.Box.Focus();
                    _input.Box.SelectionStart = _input.Box.Text.Length;
                });
            };
            _composer.Controls.Add(_emojiBtn);

            _sendBtn = new RoundButton();
            _sendBtn.Style = RoundButton.Kind.Primary;
            _sendBtn.Glyph = "\uE724";
            _sendBtn.Text = "";
            _sendBtn.Radius = 13;
            _sendBtn.SetBounds(610, 18, 42, 40);
            _sendBtn.Click += delegate { SendCurrent(); };
            _composer.Controls.Add(_sendBtn);

            _composer.Resize += delegate
            {
                int w = _composer.Width;
                _sendBtn.SetBounds(w - 56, 18, 42, 40);
                _emojiBtn.SetBounds(w - 100, 18, 38, 40);
                _input.SetBounds(62, 14, Math.Max(120, w - 62 - 112), 48);
                _pendingBar.SetBounds(16, 8, Math.Max(150, w - 90), 28);
                _pendingText.Width = _pendingBar.Width - 50;
                _pendingClear.Left = _pendingBar.Width - 30;
            };

            _chatView.Resize += delegate
            {
                int w = _chatView.Width;
                int h = _chatView.Height;
                _header.SetBounds(0, 0, w, 64);
                int composerH = 84;
                _composer.SetBounds(0, h - composerH, w, composerH);
                messages.SetBounds(0, 74, w, Math.Max(80, h - 74 - composerH - 10));
            };
        }

        private RoundButton HeaderButton(string glyph, string tip, int index)
        {
            RoundButton b = new RoundButton();
            b.Style = RoundButton.Kind.Ghost;
            b.Glyph = glyph;
            b.Text = "";
            b.Radius = 11;
            b.SetBounds(420 + index * 44, 12, 36, 36);
            b.Tag = tip;
            ToolTip tt = new ToolTip();
            tt.SetToolTip(b, tip);
            _header.Controls.Add(b);
            return b;
        }

        private void LayoutHeader()
        {
            int w = _header.Width;
            _searchMsgBtn.SetBounds(w - 196, 14, 36, 36);
            _pinBtn.SetBounds(w - 154, 14, 36, 36);
            _membersBtn.SetBounds(w - 112, 14, 36, 36);
            _channelMoreBtn.SetBounds(w - 70, 14, 36, 36);
            _chatTitle.Width = Math.Max(80, w - 260);
            _chatSub.Width = Math.Max(80, w - 260);
        }

        private void BuildOther()
        {
            _otherView = new Panel();
            _otherView.BackColor = Theme.Bg;
            _otherView.Visible = false;
            _otherView.Dock = DockStyle.Fill;
            _main.Controls.Add(_otherView);

            Panel card = new Panel();
            card.BackColor = Theme.Panel;
            card.SetBounds(0, 0, 600, 400);
            card.Paint += delegate (object s, PaintEventArgs e)
            {
                Theme.FillRound(e.Graphics, new Rectangle(0, 0, card.Width, card.Height), 20, Theme.Panel);
            };
            _otherView.Controls.Add(card);

            _otherScroll = new SmoothScroll();
            _otherScroll.SetBounds(8, 8, 584, 384);
            _otherScroll.BackColor = Theme.Panel;
            card.Controls.Add(_otherScroll);
            _otherStack = _otherScroll.Stack;
            _otherStack.Pad = 20;
            _otherStack.Gap = 8;

            card.Resize += delegate
            {
                _otherScroll.SetBounds(8, 8, card.Width - 16, card.Height - 16);
                _otherScroll.RefreshLayout(false);
            };
            _otherView.Resize += delegate
            {
                card.SetBounds(0, 0, _otherView.Width, _otherView.Height);
            };
        }

        private void BuildMembers()
        {
            _membersPanel.Paint += delegate (object s, PaintEventArgs e)
            {
                Theme.FillRound(e.Graphics, new Rectangle(0, 0, _membersPanel.Width, _membersPanel.Height), 20, Theme.Panel);
            };
            Label title = new Label();
            title.Text = "Members";
            title.Font = Theme.F(11f, FontStyle.Bold);
            title.ForeColor = Theme.Text;
            title.BackColor = Color.Transparent;
            title.Name = "title";
            title.SetBounds(18, 16, 200, 22);
            _membersPanel.Controls.Add(title);

            _membersScroll = new SmoothScroll();
            _membersScroll.SetBounds(6, 48, 240, 500);
            _membersScroll.BackColor = Theme.Panel;
            _membersPanel.Controls.Add(_membersScroll);
            _membersStack = _membersScroll.Stack;
            _membersStack.Pad = 6;
            _membersStack.Gap = 2;
            _membersPanel.Resize += delegate
            {
                _membersScroll.SetBounds(6, 48, _membersPanel.Width - 12, _membersPanel.Height - 54);
                Control[] found = _membersPanel.Controls.Find("title", false);
                if (found.Length > 0) found[0].Width = _membersPanel.Width - 36;
            };
        }

        // ================= data loading =================

        private void Bg(Action<object> work, Action done, Action<Exception> fail)
        {
            ThreadPool.QueueUserWorkItem(delegate
            {
                object result = null;
                Exception error = null;
                try { work(result); }
                catch (Exception ex) { error = ex; }
                try
                {
                    BeginInvoke(new Action(delegate
                    {
                        if (error != null) { if (fail != null) fail(error); return; }
                        if (done != null) done();
                    }));
                }
                catch { }
            });
        }

        private void LoadAll()
        {
            if (_loading) return;
            _loading = true;
            SetSideSub("Loading…");
            Bg(delegate (object s)
            {
                MeResponse me = _api.Me();
                ServerConfigResponse sc = _api.ServerConfig();
                ChannelsResponse ch = _api.Channels();
                FriendsResponse fr = _api.Friends();
                GroupsResponse gr = _api.Groups();
                NotificationsResponse no = _api.Notifications();
                MembersResponse mem = _api.Members();
                SavedResponse sv = _api.Saved();
                _me = me.user;
                _server = sc.server;
                _channels = ch.channels ?? new List<Channel>();
                _friends = fr.friends ?? new List<User>();
                _incoming = fr.incoming ?? new List<User>();
                _outgoing = fr.outgoing ?? new List<User>();
                _groups = gr.groups ?? new List<Group>();
                _notifs = no.notifications ?? new List<Notification>();
                _members = mem.members ?? new List<User>();
                _saved = sv.messages ?? new List<SavedItem>();
            },
            delegate
            {
                _loading = false;
                if (!_api.Token.Equals(_cfg.token) && _me != null)
                {
                    _cfg.token = _api.Token;
                    ConfigStore.Save(_cfg);
                }
                if (_me != null && _me.isOwner)
                {
                    _adminTile.Visible = true;
                    LayoutRail();
                }
                if (_channels.Count > 0 && string.IsNullOrEmpty(_channelId)) _channelId = _channels[0].id;
                RestoreLastView();
                if (_server != null) _serverTile.Tip = _server.name;
                UpdateNotifBadge();
                SelectView(_view, true);
                BuildMembersList();
                _meRow.User = _me;
                _meRow.Invalidate();
            },
            delegate (Exception ex)
            {
                _loading = false;
                SetSideSub("Could not load");
                ApiException ae = ex as ApiException;
                if (ae != null && ae.Status == 401) { Toast("Your session expired. Please sign in again.", true); return; }
                Toast(ex.Message, true);
            });
        }

        private void PollTick()
        {
            if (_polling || _loading || _me == null) return;
            _polling = true;
            bool chatView = (_view == "channel" || _view == "dm") && !string.IsNullOrEmpty(_channelId);
            if (!chatView) _polling = false;
            if ((_view == "channel" || _view == "dm") && string.IsNullOrEmpty(_channelId)) { _polling = false; return; }

            if (chatView)
            {
                string chan = _channelId;
                string dm = _dmId;
                string view = _view;
                Bg(delegate (object s)
                {
                    MessagesResponse mr = view == "dm" ? _api.DmMessages(dm) : _api.Messages(chan);
                    List<Message> list = mr.messages ?? new List<Message>();
                    string sig = Signature(list);
                    if (sig != _lastSig)
                    {
                        BeginInvoke(new Action(delegate
                        {
                            if (_view == view && (view != "dm" || _dmId == dm) && (view != "channel" || _channelId == chan))
                                RenderMessages(list, _msgScroll.AtBottom);
                        }));
                    }
                },
                delegate { _polling = false; },
                delegate { _polling = false; });
            }

            // notifications lightly
            ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    NotificationsResponse no = _api.Notifications();
                    BeginInvoke(new Action(delegate
                    {
                        _notifs = no.notifications ?? new List<Notification>();
                        UpdateNotifBadge();
                        if (_view == "notif") BuildSidebarList();
                    }));
                }
                catch { }
                try
                {
                    FriendsResponse fr = _api.Friends();
                    BeginInvoke(new Action(delegate
                    {
                        _friends = fr.friends ?? new List<User>();
                        _incoming = fr.incoming ?? new List<User>();
                        _outgoing = fr.outgoing ?? new List<User>();
                        if (_view == "dm" || _view == "friends") BuildSidebarList();
                    }));
                }
                catch { }
            });
        }

        private static string Signature(List<Message> list)
        {
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < list.Count; i++)
            {
                Message m = list[i];
                sb.Append(m.id).Append('|').Append(m.editedAt).Append('|').Append(m.pinned ? 1 : 0).Append('|');
                if (m.reactions != null)
                {
                    foreach (KeyValuePair<string, List<string>> kv in m.reactions)
                        sb.Append(kv.Key).Append(':').Append(kv.Value == null ? 0 : kv.Value.Count).Append(',');
                }
                sb.Append(';');
            }
            return sb.ToString();
        }

        private void UpdateNotifBadge()
        {
            int unread = 0;
            for (int i = 0; i < _notifs.Count; i++) if (!_notifs[i].read) unread++;
            _notifTile.Badge = unread;
            _notifTile.Invalidate();
        }

        private void SetSideSub(string text)
        {
            if (_sideSub != null) _sideSub.Text = text ?? "";
        }

        private void Toast(string text, bool error)
        {
            if (_fx != null) _fx.Toast(text, error);
        }

        // ================= views =================

        public void SetView(string view)
        {
            if (string.IsNullOrEmpty(view)) view = "channel";
            if ((view == "admin") && (_me == null || !_me.isOwner)) return;
            _view = view;
            SelectView(view, true);
        }

        private static string Plural(int n, string word)
        {
            return n + " " + word + (n == 1 ? "" : "s");
        }

        private void SelectView(string view, bool refreshData)
        {
            _view = view;
            bool chat = view == "channel" || view == "dm";
            _chatView.Visible = chat;
            _otherView.Visible = !chat;
            _membersPanel.Visible = _showMembers && chat;
            _channelMoreBtn.Visible = view == "channel";
            _pinBtn.Visible = chat;
            _membersBtn.Visible = chat;
            _searchMsgBtn.Visible = chat;
            if (view == "channel") _dmTile.Selected = false;
            _serverTile.Selected = view == "channel";
            _dmTile.Selected = view == "dm";
            _friendsTile.Selected = view == "friends";
            _notifTile.Selected = view == "notif";
            _savedTile.Selected = view == "saved";
            _settingsTile.Selected = view == "settings";
            _adminTile.Selected = view == "admin";
            _serverTile.Invalidate();
            _dmTile.Invalidate();
            _friendsTile.Invalidate();
            _notifTile.Invalidate();
            _savedTile.Invalidate();
            _settingsTile.Invalidate();
            _adminTile.Invalidate();

            if (view == "channel")
            {
                _sideTitle.Text = _server != null ? _server.name : "Server";
                _sideSub.Text = Plural(_channels.Count, "channel");
                _search.Placeholder = "Search channels";
                if (string.IsNullOrEmpty(_channelId) && _channels.Count > 0) _channelId = _channels[0].id;
                if (refreshData) RefreshMessages(true);
                UpdateChatHeader();
                BuildMembersList();
            }
            else if (view == "dm")
            {
                _sideTitle.Text = "Direct messages";
                _sideSub.Text = Plural(_friends.Count, "friend");
                _search.Placeholder = "Search friends";
                if (string.IsNullOrEmpty(_dmId) && _friends.Count > 0) OpenDm(_friends[0], true);
                else if (!string.IsNullOrEmpty(_dmId)) RefreshMessages(true);
                _chatTitle.Text = string.IsNullOrEmpty(_dmId) ? "Direct messages" : _dmName;
                _chatSub.Text = string.IsNullOrEmpty(_dmId) ? "Pick a friend to start chatting." : "Direct message";
                _input.Placeholder = string.IsNullOrEmpty(_dmName) ? "Message" : "Message @" + _dmName;
                BuildMembersList();
            }
            else if (view == "friends")
            {
                _sideTitle.Text = "Friends";
                _sideSub.Text = _friends.Count + " friends · " + _incoming.Count + " requests";
                _search.Placeholder = "Search friends";
                if (refreshData) BuildOtherPage();
            }
            else if (view == "notif")
            {
                _sideTitle.Text = "Notifications";
                int unread = 0;
                for (int i = 0; i < _notifs.Count; i++) if (!_notifs[i].read) unread++;
                _sideSub.Text = unread + " unread · " + _notifs.Count + " total";
                _search.Placeholder = "Search notifications";
                if (refreshData) { BuildOtherPage(); LoadNotifications(); }
            }
            else if (view == "saved")
            {
                _sideTitle.Text = "Saved";
                _sideSub.Text = Plural(_saved.Count, "saved message");
                _search.Placeholder = "Search saved";
                if (refreshData) { BuildOtherPage(); LoadSaved(); }
            }
            else if (view == "settings")
            {
                _sideTitle.Text = "Settings";
                _sideSub.Text = _me != null ? "@" + _me.username : "Your account";
                _search.Placeholder = "Search settings";
                if (refreshData) BuildOtherPage();
            }
            else if (view == "admin")
            {
                _sideTitle.Text = "Admin";
                _sideSub.Text = "Server moderation";
                _search.Placeholder = "Search users";
                if (refreshData) { BuildOtherPage(); LoadAdmin(); }
            }
            BuildSidebarList();
            LayoutAll();
            PersistLastView();
        }

        private void RestoreLastView()
        {
            if (_me == null || !string.Equals(_cfg.lastViewAccountId, _me.id, StringComparison.Ordinal))
            {
                _view = "channel";
                if (_channels.Count > 0) _channelId = _channels[0].id;
                _dmId = "";
                _dmName = "";
                return;
            }

            string saved = _cfg.lastView ?? "channel";
            if (saved != "channel" && saved != "dm" && saved != "friends" && saved != "notif" && saved != "saved" && saved != "settings" && saved != "admin") saved = "channel";
            if (saved == "admin" && !_me.isOwner) saved = "channel";
            if (!string.IsNullOrEmpty(_cfg.lastChannelId) && FindChannel(_cfg.lastChannelId) != null) _channelId = _cfg.lastChannelId;
            else if (_channels.Count > 0) _channelId = _channels[0].id;
            _dmId = _cfg.lastDmId ?? "";
            _dmName = _cfg.lastDmName ?? "";
            if (saved == "dm")
            {
                User friend = null;
                for (int i = 0; i < _friends.Count; i++) if (_friends[i].id == _dmId) { friend = _friends[i]; break; }
                if (friend == null) saved = "friends";
                else _dmName = friend.username;
            }
            _view = saved;
        }

        private void PersistLastView()
        {
            if (_cfg == null || _me == null || _signedOut) return;
            _cfg.lastView = _view ?? "channel";
            _cfg.lastChannelId = _channelId ?? "";
            _cfg.lastDmId = _dmId ?? "";
            _cfg.lastDmName = _dmName ?? "";
            _cfg.lastViewAccountId = _me.id ?? "";
            ConfigStore.Save(_cfg);
        }

        private void UpdateChatHeader()
        {
            if (_view == "dm")
            {
                _chatTitle.Text = string.IsNullOrEmpty(_dmId) ? "Direct messages" : _dmName;
                _chatSub.Text = string.IsNullOrEmpty(_dmId) ? "Pick a friend to start chatting." : "Direct message";
                _input.Placeholder = string.IsNullOrEmpty(_dmName) ? "Message" : "Message @" + _dmName;
                return;
            }
            Channel c = FindChannel(_channelId);
            _chatTitle.Text = c != null ? "# " + c.name : "No channel selected";
            _chatSub.Text = c != null ? (string.IsNullOrEmpty(c.cat) ? "Text channel" : c.cat) : "";
            _input.Placeholder = c != null ? "Message #" + c.name : "Message";
        }

        private Channel FindChannel(string id)
        {
            for (int i = 0; i < _channels.Count; i++) if (_channels[i].id == id) return _channels[i];
            return null;
        }

        private User FindUser(string id)
        {
            for (int i = 0; i < _friends.Count; i++) if (_friends[i].id == id) return _friends[i];
            for (int i = 0; i < _incoming.Count; i++) if (_incoming[i].id == id) return _incoming[i];
            for (int i = 0; i < _members.Count; i++) if (_members[i].id == id) return _members[i];
            return null;
        }

        private void ToggleMembers()
        {
            _showMembers = !_showMembers;
            _cfg.hideMembers = !_showMembers;
            ConfigStore.Save(_cfg);
            LayoutAll();
            _membersPanel.Visible = _showMembers && (_view == "channel" || _view == "dm");
            _membersBtn.Style = _showMembers ? RoundButton.Kind.Soft : RoundButton.Kind.Ghost;
            _membersBtn.Invalidate();
        }

        private void OpenDm(User u, bool force)
        {
            if (u == null) return;
            if (!force && _view == "dm" && _dmId == u.id) return;
            _dmId = u.id;
            _dmName = u.username;
            _view = "dm";
            _reply = null;
            _lastSig = "";
            UpdateChatHeader();
            ClearChatRows();
            RefreshMessages(true);
            BuildMembersList();
            if (_sideTitle != null && _view == "dm") { _dmTile.Selected = true; _dmTile.Invalidate(); }
            PersistLastView();
        }

        // ================= sidebar =================

        private void BuildSidebarList()
        {
            if (_listStack == null) return;
            _listStack.ClearItems();
            string f = (_filter ?? "").ToLowerInvariant();
            if (_view == "channel")
            {
                string cat = null;
                for (int i = 0; i < _channels.Count; i++)
                {
                    Channel c = _channels[i];
                    if (!string.IsNullOrEmpty(f) && (c.name ?? "").ToLowerInvariant().IndexOf(f) < 0) continue;
                    string ccat = string.IsNullOrEmpty(c.cat) ? "Text Channels" : c.cat;
                    if (ccat != cat)
                    {
                        cat = ccat;
                        _listStack.Controls.Add(HeaderLabel(cat));
                    }
                    ListRow row = new ListRow();
                    row.Kind = "channel";
                    row.Channel = c;
                    row.Selected = c.id == _channelId;
                    row.Activated += delegate (ListRow r, string id) { OpenChannel(r.Channel); };
                    _listStack.Controls.Add(row);
                }
                if (_listStack.Controls.Count == 0) _listStack.Controls.Add(EmptyLabel("No channels found."));
            }
            else if (_view == "dm" || _view == "friends")
            {
                if (_incoming.Count > 0 && _view == "friends")
                {
                    _listStack.Controls.Add(HeaderLabel("Requests"));
                    for (int i = 0; i < _incoming.Count; i++) AddFriendRow(_incoming[i], "incoming");
                }
                _listStack.Controls.Add(HeaderLabel(_view == "dm" ? "Direct messages" : "Friends"));
                for (int i = 0; i < _friends.Count; i++)
                {
                    User u = _friends[i];
                    if (!string.IsNullOrEmpty(f) && (u.username ?? "").ToLowerInvariant().IndexOf(f) < 0) continue;
                    ListRow row = new ListRow();
                    row.Kind = "dm";
                    row.User = u;
                    row.Selected = _view == "dm" && u.id == _dmId;
                    row.Actions.Add(Action("message", "\uE8BD", Theme.Muted));
                    row.Activated += delegate (ListRow r, string id)
                    {
                        if (id == "message") OpenDm(r.User, false);
                        else OpenDm(r.User, false);
                    };
                    _listStack.Controls.Add(row);
                }
                if (_view == "dm" && _groups.Count > 0)
                {
                    _listStack.Controls.Add(HeaderLabel("Groups"));
                    for (int i = 0; i < _groups.Count; i++)
                    {
                        ListRow row = new ListRow();
                        row.Kind = "group";
                        row.Group = _groups[i];
                        row.Activated += delegate (ListRow r, string id) { ShowGroup(r.Group); };
                        _listStack.Controls.Add(row);
                    }
                }
            }
            else if (_view == "notif")
            {
                for (int i = 0; i < _notifs.Count; i++)
                {
                    Notification n = _notifs[i];
                    if (!string.IsNullOrEmpty(f) && ((n.title ?? "") + " " + (n.body ?? "")).ToLowerInvariant().IndexOf(f) < 0) continue;
                    ListRow row = new ListRow();
                    row.Kind = "notif";
                    row.Notif = n;
                    row.Selected = n == _selectedNotif;
                    row.Actions.Add(Action("read", "\uE73E", n.read ? Theme.Green : Theme.Muted));
                    row.Actions.Add(Action("trash", "\uE74D", Theme.Red));
                    row.Activated += delegate (ListRow r, string id)
                    {
                        if (id == "read") { MarkNotif(r.Notif, true); return; }
                        if (id == "trash") { DeleteNotif(r.Notif); return; }
                        OpenNotification(r.Notif);
                    };
                    _listStack.Controls.Add(row);
                }
                if (_listStack.Controls.Count == 0) _listStack.Controls.Add(EmptyLabel("You're all caught up."));
            }
            else if (_view == "saved")
            {
                for (int i = 0; i < _saved.Count; i++)
                {
                    SavedItem s = _saved[i];
                    string text = s.message != null ? (s.message.content ?? "") : "";
                    if (!string.IsNullOrEmpty(f) && text.ToLowerInvariant().IndexOf(f) < 0) continue;
                    ListRow row = new ListRow();
                    row.Kind = "saved";
                    row.Saved = s;
                    row.Selected = s == _selectedSaved;
                    row.Actions.Add(Action("trash", "\uE74D", Theme.Red));
                    row.Activated += delegate (ListRow r, string id)
                    {
                        if (id == "trash") { Unsave(r.Saved); return; }
                        OpenSaved(r.Saved);
                    };
                    _listStack.Controls.Add(row);
                }
                if (_listStack.Controls.Count == 0) _listStack.Controls.Add(EmptyLabel("No saved messages yet."));
            }
            else if (_view == "admin")
            {
                for (int i = 0; i < _adminUsers.Count; i++)
                {
                    AdminUser u = _adminUsers[i];
                    if (!string.IsNullOrEmpty(f) && (u.username ?? "").ToLowerInvariant().IndexOf(f) < 0) continue;
                    ListRow row = new ListRow();
                    row.Kind = "dm";
                    row.User = AdminUserToUser(u);
                    row.Selected = u == _selectedAdmin;
                    row.Activated += delegate (ListRow r, string id) { ShowAdminUser(r.User != null && r.User.id != null ? FindAdmin(r.User.id) : null); };
                    _listStack.Controls.Add(row);
                }
                if (_listStack.Controls.Count == 0) _listStack.Controls.Add(EmptyLabel("No users found."));
            }
            else
            {
                ListRow self = new ListRow();
                self.Kind = "dm";
                self.User = _me;
                self.Height = 56;
                self.AlwaysShowActions = false;
                self.Activated += delegate (ListRow r, string id) { ShowProfile(_me, ""); };
                _listStack.Controls.Add(self);
                _listStack.Controls.Add(HeaderLabel("Settings"));
                string[] names = new string[] { "Profile", "Appearance", "Security", "About" };
                string[] subs = new string[] { "Name, bio and avatar", "Accent and density", "Password and sessions", "Desktop build info" };
                for (int i = 0; i < names.Length; i++)
                {
                    Label l = new Label();
                    l.Text = names[i] + "\n" + subs[i];
                    l.Font = Theme.F(8.5f);
                    l.ForeColor = Theme.Text;
                    l.BackColor = Theme.Panel;
                    l.Padding = new Padding(10, 5, 0, 0);
                    l.Height = 42;
                    _listStack.Controls.Add(l);
                }
            }
            _listScroll.RefreshLayout(false);
        }

        private AdminUser FindAdmin(string id)
        {
            for (int i = 0; i < _adminUsers.Count; i++) if (_adminUsers[i].id == id) return _adminUsers[i];
            return null;
        }

        private User AdminUserToUser(AdminUser a)
        {
            if (a == null) return null;
            User u = new User();
            u.id = a.id;
            u.username = a.username;
            u.discriminator = a.discriminator;
            u.status = a.bannedAt > 0 ? "dnd" : "offline";
            u.createdAt = a.createdAt;
            return u;
        }

        private void AddFriendRow(User u, string kind)
        {
            ListRow row = new ListRow();
            row.Kind = "friend";
            row.User = u;
            RowAction a1 = Action("accept", "\uE73E", Theme.Green);
            RowAction a2 = Action("decline", "\uE711", Theme.Red);
            row.Actions.Add(a1);
            row.Actions.Add(a2);
            row.Activated += delegate (ListRow r, string id)
            {
                if (id == "accept") AcceptFriend(r.User);
                else if (id == "decline") RemoveFriend(r.User);
                else ShowProfile(r.User, "Request");
            };
            _listStack.Controls.Add(row);
        }

        private static RowAction Action(string id, string glyph, Color color)
        {
            RowAction a = new RowAction();
            a.Id = id;
            a.Glyph = glyph;
            a.Color = color;
            return a;
        }

        private Label HeaderLabel(string text)
        {
            Label l = new Label();
            l.Text = text.ToUpperInvariant();
            l.Font = Theme.F(7.25f, FontStyle.Bold);
            l.ForeColor = Theme.Muted;
            l.BackColor = Theme.Panel;
            l.Height = 26;
            l.Padding = new Padding(8, 7, 0, 0);
            return l;
        }

        private Label EmptyLabel(string text)
        {
            Label l = new Label();
            l.Text = text;
            l.Font = Theme.F(9f);
            l.ForeColor = Theme.Muted;
            l.BackColor = Theme.Panel;
            l.TextAlign = ContentAlignment.MiddleCenter;
            l.Height = 70;
            return l;
        }

        // ================= chat messages =================

        private void OpenChannel(Channel c)
        {
            if (c == null) return;
            _channelId = c.id;
            _view = "channel";
            _reply = null;
            _lastSig = "";
            UpdateChatHeader();
            ClearChatRows();
            _dmTile.Selected = false;
            _serverTile.Selected = true;
            _dmTile.Invalidate();
            _serverTile.Invalidate();
            BuildSidebarList();
            RefreshMessages(true);
            PersistLastView();
        }

        private void ClearChatRows()
        {
            if (_msgStack != null) _msgStack.ClearItems();
            _lastSig = "";
            _renderedMessageIds.Clear();
        }

        private void RefreshMessages(bool jumpBottom)
        {
            if (_view != "channel" && _view != "dm") return;
            string view = _view;
            string chan = _channelId;
            string dm = _dmId;
            if (view == "dm" && string.IsNullOrEmpty(dm)) { ClearChatRows(); return; }
            Bg(delegate (object s)
            {
                MessagesResponse mr = view == "dm" ? _api.DmMessages(dm) : _api.Messages(chan);
                List<Message> list = mr.messages ?? new List<Message>();
                BeginInvoke(new Action(delegate
                {
                    if (_view == view && (view != "dm" || _dmId == dm) && (view != "channel" || _channelId == chan))
                        RenderMessages(list, jumpBottom);
                }));
            },
            null,
            delegate (Exception ex) { if (_view == view) Toast(ex.Message, true); });
        }

        private void RenderMessages(List<Message> list, bool jumpBottom)
        {
            bool animateNew = _renderedMessageIds.Count > 0;
            _msgStack.ClearItems();
            _lastSig = Signature(list);
            string lastAuthor = null;
            long lastTs = 0;
            int shown = 0;
            for (int i = 0; i < list.Count; i++)
            {
                Message m = list[i];
                if (_showPinned && !m.pinned) continue;
                if (!string.IsNullOrEmpty(_msgFilter) && (m.content ?? "").ToLowerInvariant().IndexOf(_msgFilter) < 0) continue;
                MessageRow row = new MessageRow();
                row.Msg = m;
                row.Me = _me;
                row.BaseUrl = _api.BaseUrl;
                bool header = lastAuthor != m.username || Math.Abs(m.ts - lastTs) > 7 * 60 * 1000;
                row.ShowHeader = header;
                row.Mine = m.author != null && _me != null && m.author.id == _me.id;
                row.PinnedNote = m.pinned;
                row.AnimateEntrance = animateNew && !string.IsNullOrEmpty(m.id) && !_renderedMessageIds.Contains(m.id);
                if (m.id == _reactionPulseMessageId && DateTime.UtcNow.Ticks < _messagePulseUntil) row.PulseReaction = _reactionPulseEmoji;
                if (m.id == _avatarBounceMessageId && DateTime.UtcNow.Ticks < _messagePulseUntil) row.BounceAvatar = true;
                row.ProfileRequested += delegate (Message msg) { ShowProfile(msg.author, ""); };
                row.MenuRequested += ShowMessageMenu;
                row.ReactionRequested += ToggleReaction;
                row.LikeRequested += LikeMessage;
                _msgStack.Controls.Add(row);
                lastAuthor = m.username;
                lastTs = m.ts;
                shown++;
            }
            _renderedMessageIds.Clear();
            for (int i = 0; i < list.Count; i++) if (!string.IsNullOrEmpty(list[i].id)) _renderedMessageIds.Add(list[i].id);
            if (shown == 0)
            {
                _msgStack.Controls.Add(EmptyChatLabel(_showPinned ? "No pinned messages yet." : "No messages yet. Say hello!"));
            }
            _msgScroll.RefreshLayout(jumpBottom || _msgScroll.StickBottom);
            if (jumpBottom) _msgScroll.ScrollToBottom(false);
        }

        private Label EmptyChatLabel(string text)
        {
            Label l = new Label();
            l.Text = text;
            l.Font = Theme.F(9.5f);
            l.ForeColor = Theme.Muted;
            l.BackColor = Theme.Panel;
            l.Height = 80;
            l.TextAlign = ContentAlignment.MiddleCenter;
            return l;
        }

        private void SendCurrent()
        {
            if (_view != "channel" && _view != "dm") return;
            string content = _input.Value.Trim();
            if (string.IsNullOrEmpty(content) && _pendingAttachment == null) return;
            if (_view == "channel" && string.IsNullOrEmpty(_channelId)) return;
            if (_view == "dm" && string.IsNullOrEmpty(_dmId)) return;
            string view = _view;
            string chan = _channelId;
            string dm = _dmId;
            string replyId = _reply != null ? _reply.id : null;
            Attachment att = _pendingAttachment;
            _input.Value = "";
            _input.Box.Focus();
            _reply = null;
            _pendingAttachment = null;
            UpdatePendingBar();
            Bg(delegate (object s)
            {
                if (view == "dm") _api.SendDm(dm, content, replyId, att);
                else _api.SendMessage(chan, content, replyId, att);
                MessagesResponse mr = view == "dm" ? _api.DmMessages(dm) : _api.Messages(chan);
                List<Message> list = mr.messages ?? new List<Message>();
                BeginInvoke(new Action(delegate
                {
                    if (_view == view && (view != "dm" || _dmId == dm) && (view != "channel" || _channelId == chan))
                    {
                        RenderMessages(list, true);
                        _msgScroll.ScrollToBottom(true);
                    }
                }));
            },
            null,
            delegate (Exception ex) { Toast(ex.Message, true); _input.Value = content; });
        }

        private void LikeMessage(Message m)
        {
            _avatarBounceMessageId = m != null ? m.id : "";
            _messagePulseUntil = DateTime.UtcNow.Ticks + TimeSpan.TicksPerSecond / 2;
            if (_fx != null) _fx.Burst(new Point(Math.Max(40, _msgScroll.Width / 2), Math.Max(40, _msgScroll.Height / 2)));
            ToggleReaction(m, "\u2764\uFE0F");
        }

        private void ToggleReaction(Message m, string emoji)
        {
            if (m == null) return;
            _reactionPulseMessageId = m.id;
            _reactionPulseEmoji = emoji;
            _messagePulseUntil = DateTime.UtcNow.Ticks + TimeSpan.TicksPerSecond / 2;
            string view = _view;
            string chan = _channelId;
            string dm = _dmId;
            Dictionary<string, object> patch = new Dictionary<string, object>();
            patch["reaction"] = emoji;
            Bg(delegate (object s)
            {
                if (view == "dm") _api.PatchDm(dm, m.id, patch);
                else _api.PatchMessage(chan, m.id, patch);
                MessagesResponse mr = view == "dm" ? _api.DmMessages(dm) : _api.Messages(chan);
                List<Message> list = mr.messages ?? new List<Message>();
                BeginInvoke(new Action(delegate
                {
                    if (_view == view && (view != "dm" || _dmId == dm) && (view != "channel" || _channelId == chan))
                        RenderMessages(list, _msgScroll.StickBottom);
                }));
            },
            null,
            delegate (Exception ex) { Toast(ex.Message, true); });
        }

        private void ShowMessageMenu(Message m)
        {
            if (m == null) return;
            Point p = Cursor.Position;
            bool mine = m.author != null && _me != null && m.author.id == _me.id;
            bool owner = _me != null && _me.isOwner;
            List<MenuItem> items = new List<MenuItem>();
            items.Add(Menu("\u2764  React with heart", delegate { ToggleReaction(m, "\u2764\uFE0F"); }));
            items.Add(Menu("\uE8BD  Reply", delegate { _reply = m; UpdatePendingBar(); _input.Box.Focus(); }));
            items.Add(Menu("\uE8C8  Copy text", delegate { CopyText(m.content); }));
            items.Add(Menu("\uE74E  Save message", delegate { SaveMessage(m); }));
            items.Add(Menu(m.pinned ? "\uE77A  Unpin message" : "\uE718  Pin message", delegate { PinMessage(m); }));
            items.Add(Menu("\uE716  View author", delegate { ShowProfile(m.author, ""); }));
            items.Add(MenuItem.Sep());
            if (mine) items.Add(Menu("\uE70F  Edit message", delegate { EditMessage(m); }));
            if (mine || owner) items.Add(Menu("\uE74D  Delete message", delegate { DeleteMessage(m); }, true));
            items.Add(Menu("\uE8C8  Copy message ID", delegate { CopyText(m.id); }));
            MenuForm.ShowMenu(_msgScroll, p, items);
        }

        private MenuItem Menu(string label, Action action)
        {
            MenuItem m = new MenuItem();
            m.Label = label;
            m.OnActivate = action;
            return m;
        }

        private MenuItem Menu(string label, Action action, bool danger)
        {
            MenuItem m = Menu(label, action);
            m.Danger = danger;
            return m;
        }

        private void CopyText(string text)
        {
            try { Clipboard.SetText(text ?? ""); Toast("Copied to clipboard.", false); }
            catch { Toast("Could not copy.", true); }
        }

        private void SaveMessage(Message m)
        {
            string scope = _view == "dm" ? "dm" : "channel";
            string chan = _channelId;
            string with = _dmId;
            Bg(delegate (object s) { _api.ToggleSave(scope, m.id, chan, with); },
               delegate { Toast("Saved messages updated.", false); if (_view == "saved") LoadSaved(); },
               delegate (Exception ex) { Toast(ex.Message, true); });
        }

        private void PinMessage(Message m)
        {
            Dictionary<string, object> patch = new Dictionary<string, object>();
            patch["pinned"] = !m.pinned;
            Bg(delegate (object s)
            {
                if (_view == "dm") _api.PatchDm(_dmId, m.id, patch);
                else _api.PatchMessage(_channelId, m.id, patch);
            },
            delegate { Toast(m.pinned ? "Message unpinned." : "Message pinned.", false); RefreshMessages(false); },
            delegate (Exception ex) { Toast(ex.Message, true); });
        }

        private void EditMessage(Message m)
        {
            string text = InputDialog.Ask(this, "Edit message", "New text", m.content, true);
            if (text == null || text.Trim().Length == 0) return;
            Dictionary<string, object> patch = new Dictionary<string, object>();
            patch["content"] = text.Trim();
            Bg(delegate (object s)
            {
                if (_view == "dm") _api.PatchDm(_dmId, m.id, patch);
                else _api.PatchMessage(_channelId, m.id, patch);
            },
            delegate { Toast("Message updated.", false); RefreshMessages(false); },
            delegate (Exception ex) { Toast(ex.Message, true); });
        }

        private void DeleteMessage(Message m)
        {
            if (MessageBox.Show(this, "Delete this message?", "OpenChat", MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return;
            Bg(delegate (object s)
            {
                if (_view == "dm") _api.DeleteDm(_dmId, m.id);
                else _api.DeleteMessage(_channelId, m.id);
            },
            delegate { Toast("Message deleted.", false); RefreshMessages(false); },
            delegate (Exception ex) { Toast(ex.Message, true); });
        }

        private void SearchMessages()
        {
            string q = InputDialog.Ask(this, "Search messages", "Text to find (blank clears)", _msgFilter, false);
            if (q == null) return;
            _msgFilter = q.Trim();
            if (_msgFilter.Length == 0) { RefreshMessages(true); return; }
            RefreshMessages(true);
            Toast("Showing messages containing \"" + _msgFilter + "\".", false);
        }

        private void UpdatePendingBar()
        {
            if (_pendingBar == null) return;
            StringBuilder sb = new StringBuilder();
            if (_reply != null) sb.Append("Replying to ").Append(_reply.username ?? "message").Append(": ").Append(Preview(_reply.content));
            if (_pendingAttachment != null)
            {
                if (sb.Length > 0) sb.Append("  ·  ");
                sb.Append("Attached: ").Append(_pendingAttachment.name);
            }
            _pendingText.Text = sb.ToString();
            _pendingBar.Visible = sb.Length > 0;
            if (_reply != null && _pendingAttachment == null) _pendingBar.BackColor = Theme.Panel2;
            int top = _pendingBar.Visible ? 34 : 14;
            if (_input != null) { _input.Top = top; _input.Height = _pendingBar.Visible ? 40 : 48; }
            if (_attachBtn != null) _attachBtn.Top = _pendingBar.Visible ? 34 : 18;
            if (_emojiBtn != null) _emojiBtn.Top = _pendingBar.Visible ? 34 : 18;
            if (_sendBtn != null) _sendBtn.Top = _pendingBar.Visible ? 34 : 18;
        }

        private static string Preview(string s)
        {
            if (string.IsNullOrEmpty(s)) return "";
            s = s.Replace("\r", " ").Replace("\n", " ");
            return s.Length > 46 ? s.Substring(0, 46) + "…" : s;
        }

        private void ClearPending()
        {
            _reply = null;
            _pendingAttachment = null;
            UpdatePendingBar();
        }

        private void PickAttachment()
        {
            OpenFileDialog d = new OpenFileDialog();
            d.Title = "Attach a file";
            d.Filter = "All files (*.*)|*.*|Images (*.png;*.jpg;*.jpeg;*.gif;*.webp)|*.png;*.jpg;*.jpeg;*.gif;*.webp";
            if (d.ShowDialog(this) != DialogResult.OK) return;
            string path = d.FileName;
            FileInfo fi = new FileInfo(path);
            if (fi.Length > 25 * 1024 * 1024) { Toast("That file is larger than 25 MB.", true); return; }
            Toast("Uploading " + fi.Name + "…", false);
            Bg(delegate (object s)
            {
                Attachment a = _api.UploadAttachment(path);
                BeginInvoke(new Action(delegate
                {
                    _pendingAttachment = a;
                    UpdatePendingBar();
                    Toast("Attached " + a.name + ".", false);
                }));
            },
            null,
            delegate (Exception ex) { Toast(ex.Message, true); });
        }

        // ================= context: notifications / saved / friends =================

        private void OpenNotification(Notification n)
        {
            if (n == null) return;
            if (!n.read) MarkNotif(n, false);
            NotificationTarget t = n.target;
            if (t == null) { _selectedNotif = n; BuildSidebarList(); BuildOtherPage(); return; }
            if (!string.IsNullOrEmpty(t.dm))
            {
                User u = FindUser(t.dm);
                if (u != null) { OpenDm(u, true); return; }
            }
            if (!string.IsNullOrEmpty(t.channel))
            {
                Channel c = FindChannel(t.channel);
                if (c != null) { _view = "channel"; OpenChannel(c); return; }
            }
            _selectedNotif = n;
            BuildSidebarList();
            BuildOtherPage();
        }

        private void MarkNotif(Notification n, bool refresh)
        {
            if (n == null) return;
            bool next = !n.read;
            Bg(delegate (object s) { _api.MarkNotification(n.id, next); },
               delegate
               {
                   n.read = next;
                   UpdateNotifBadge();
                   BuildSidebarList();
                   if (refresh) BuildOtherPage();
               },
               delegate (Exception ex) { Toast(ex.Message, true); });
        }

        private void DeleteNotif(Notification n)
        {
            if (n == null) return;
            Bg(delegate (object s) { _api.DeleteNotification(n.id); },
               delegate
               {
                   _notifs.Remove(n);
                   if (_selectedNotif == n) _selectedNotif = null;
                   UpdateNotifBadge();
                   BuildSidebarList();
                   BuildOtherPage();
                   Toast("Notification deleted.", false);
               },
               delegate (Exception ex) { Toast(ex.Message, true); });
        }

        private void LoadNotifications()
        {
            Bg(delegate (object s)
            {
                NotificationsResponse r = _api.Notifications();
                _notifs = r.notifications ?? new List<Notification>();
            },
            delegate { UpdateNotifBadge(); BuildSidebarList(); BuildOtherPage(); },
            delegate (Exception ex) { Toast(ex.Message, true); });
        }

        private void LoadSaved()
        {
            Bg(delegate (object s)
            {
                SavedResponse r = _api.Saved();
                _saved = r.messages ?? new List<SavedItem>();
            },
            delegate { BuildSidebarList(); BuildOtherPage(); },
            delegate (Exception ex) { Toast(ex.Message, true); });
        }

        private void OpenSaved(SavedItem s)
        {
            if (s == null) return;
            _selectedSaved = s;
            if (s.scope == "dm")
            {
                string other = null;
                string conv = s.conversation ?? "";
                string[] parts = conv.Split(':');
                for (int i = 0; i < parts.Length; i++) if (parts[i] != _me.id) other = parts[i];
                if (other != null)
                {
                    User u = FindUser(other);
                    if (u != null) { OpenDm(u, true); return; }
                    User shim = new User();
                    shim.id = other;
                    shim.username = "Direct message";
                    OpenDm(shim, true);
                    return;
                }
            }
            else if (!string.IsNullOrEmpty(s.conversation))
            {
                Channel c = FindChannel(s.conversation);
                if (c != null) { _view = "channel"; OpenChannel(c); return; }
            }
            BuildSidebarList();
            BuildOtherPage();
        }

        private void Unsave(SavedItem s)
        {
            if (s == null) return;
            string with = null;
            if (s.scope == "dm")
            {
                string[] parts = (s.conversation ?? "").Split(':');
                for (int i = 0; i < parts.Length; i++) if (parts[i] != (_me != null ? _me.id : "")) with = parts[i];
            }
            Bg(delegate (object s2)
            {
                _api.ToggleSave(s.scope, s.messageId, s.scope == "channel" ? s.conversation : null, with);
            },
            delegate
            {
                _saved.Remove(s);
                if (_selectedSaved == s) _selectedSaved = null;
                BuildSidebarList();
                BuildOtherPage();
                Toast("Removed from saved.", false);
            },
            delegate (Exception ex) { Toast(ex.Message, true); });
        }

        private void AcceptFriend(User u)
        {
            if (u == null) return;
            Bg(delegate (object s) { _api.AcceptFriend(u.id); },
               delegate { Toast("You are now friends with @" + u.username + ".", false); ReloadFriends(); },
               delegate (Exception ex) { Toast(ex.Message, true); });
        }

        private void RemoveFriend(User u)
        {
            if (u == null) return;
            if (MessageBox.Show(this, "Remove @" + u.username + " from your friends?", "OpenChat", MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return;
            Bg(delegate (object s) { _api.RemoveFriend(u.id); },
               delegate { Toast("Friend removed.", false); ReloadFriends(); },
               delegate (Exception ex) { Toast(ex.Message, true); });
        }

        private void ReloadFriends()
        {
            Bg(delegate (object s)
            {
                FriendsResponse fr = _api.Friends();
                _friends = fr.friends ?? new List<User>();
                _incoming = fr.incoming ?? new List<User>();
                _outgoing = fr.outgoing ?? new List<User>();
            },
            delegate { BuildSidebarList(); if (_view == "friends") BuildOtherPage(); if (_view == "dm") SetSideSub(Plural(_friends.Count, "friend")); },
            delegate (Exception ex) { Toast(ex.Message, true); });
        }

        private void AddFriend(string username)
        {
            if (string.IsNullOrEmpty(username)) return;
            Bg(delegate (object s) { _api.AddFriend(username); },
               delegate { Toast("Friend request sent.", false); ReloadFriends(); },
               delegate (Exception ex) { Toast(ex.Message, true); });
        }

        // ================= profile =================

        private void ShowProfile(User u, string relationship)
        {
            if (u == null) return;
            bool self = _me != null && u.id == _me.id;
            bool friend = false;
            for (int i = 0; i < _friends.Count; i++) if (_friends[i].id == u.id) friend = true;
            bool inServer = false;
            for (int i = 0; i < _members.Count; i++) if (_members[i].id == u.id) inServer = true;
            string note = null;
            if (_cfg.notes != null) _cfg.notes.TryGetValue(u.id, out note);
            ProfileCard card = new ProfileCard(u, relationship, friend, self, inServer, note);
            ProfilePopup popup = new ProfilePopup(this, card);
            card.NoteChanged += delegate (string value)
            {
                if (_cfg.notes == null) _cfg.notes = new Dictionary<string, string>();
                _cfg.notes[u.id] = value;
                ConfigStore.Save(_cfg);
            };
            card.ActionClicked += delegate (string action)
            {
                if (action == "close") { popup.Close(); return; }
                if (action == "edit")
                {
                    popup.Close();
                    SetView("settings");
                    return;
                }
                if (action == "message")
                {
                    popup.Close();
                    OpenDm(u, true);
                    return;
                }
                if (action == "add")
                {
                    popup.Close();
                    AddFriend(u.username);
                    return;
                }
                if (action == "remove")
                {
                    popup.Close();
                    RemoveFriend(u);
                    return;
                }
                if (action == "copy")
                {
                    CopyText(u.id);
                    return;
                }
                if (action == "copy-handle")
                {
                    CopyText(u.tag);
                    return;
                }
            };
            popup.Show(this);
        }

        private void ShowStatusMenu()
        {
            List<MenuItem> items = new List<MenuItem>();
            string[] states = new string[] { "online", "idle", "dnd", "invisible" };
            for (int i = 0; i < states.Length; i++)
            {
                string st = states[i];
                MenuItem m = Menu(Theme.StatusLabel(st), delegate { SetStatus(st); });
                m.Checked = _me != null && _me.status == st;
                items.Add(m);
            }
            items.Add(MenuItem.Sep());
            items.Add(Menu("\uE713  Settings", delegate { SetView("settings"); }));
            items.Add(Menu("\uE7E8  Sign out", delegate { SignOut(); }, true));
            MenuForm.ShowMenu(_meRow, Cursor.Position, items);
        }

        private void SetStatus(string status)
        {
            Dictionary<string, object> patch = new Dictionary<string, object>();
            patch["status"] = status;
            Bg(delegate (object s) { MeResponse r = _api.UpdateProfile(patch); _me = r.user; },
               delegate { if (_meRow != null) { _meRow.User = _me; _meRow.Invalidate(); } Toast("Status set to " + Theme.StatusLabel(status) + ".", false); },
               delegate (Exception ex) { Toast(ex.Message, true); });
        }

        private void ShowGroup(Group g)
        {
            if (g == null) return;
            StringBuilder sb = new StringBuilder();
            sb.AppendLine(g.name);
            sb.AppendLine();
            if (!string.IsNullOrEmpty(g.description)) sb.AppendLine(g.description).AppendLine();
            sb.AppendLine("Owner: " + (g.ownerName ?? "unknown"));
            sb.AppendLine("Members: " + (g.members != null ? g.members.Count : 0));
            sb.AppendLine();
            sb.Append("Group chats are not part of the OpenChat v2 message API yet, so this desktop build shows group details only.");
            MessageBox.Show(this, sb.ToString(), "Group", MessageBoxButtons.OK, MessageBoxIcon.Information);
        }

        // ================= channel menu =================

        private void ShowChannelMenu()
        {
            List<MenuItem> items = new List<MenuItem>();
            if (_me != null && _me.isOwner)
            {
                items.Add(Menu("\uE710  New channel", delegate { CreateChannel(); }));
                if (!string.IsNullOrEmpty(_channelId)) items.Add(Menu("\uE70F  Rename channel", delegate { RenameChannel(); }));
                items.Add(Menu("\uE74D  Delete channel", delegate { DeleteChannel(); }, true));
                items.Add(MenuItem.Sep());
            }
            items.Add(Menu("\uE716  Toggle member list", delegate { ToggleMembers(); }));
            items.Add(Menu("\uE8C8  Copy channel name", delegate { Channel c = FindChannel(_channelId); if (c != null) CopyText("#" + c.name); }));
            MenuForm.ShowMenu(_channelMoreBtn, Cursor.Position, items);
        }

        private void CreateChannel()
        {
            string name = InputDialog.Ask(this, "New channel", "Channel name", "", false);
            if (name == null || name.Trim().Length == 0) return;
            string clean = name.Trim().ToLowerInvariant().Replace(" ", "-");
            string cat = "Text Channels";
            Bg(delegate (object s) { _api.AddChannel(clean, cat); },
               delegate { Toast("Channel #" + clean + " created.", false); ReloadChannels(); },
               delegate (Exception ex) { Toast(ex.Message, true); });
        }

        private void RenameChannel()
        {
            Channel c = FindChannel(_channelId);
            if (c == null) return;
            string name = InputDialog.Ask(this, "Rename channel", "Channel name", c.name, false);
            if (name == null || name.Trim().Length == 0) return;
            Bg(delegate (object s) { _api.UpdateChannel(c.id, name.Trim()); },
               delegate { Toast("Channel renamed.", false); ReloadChannels(); },
               delegate (Exception ex) { Toast(ex.Message, true); });
        }

        private void DeleteChannel()
        {
            Channel c = FindChannel(_channelId);
            if (c == null) return;
            if (MessageBox.Show(this, "Delete #" + c.name + " and all its messages?", "OpenChat", MessageBoxButtons.YesNo, MessageBoxIcon.Warning) != DialogResult.Yes) return;
            Bg(delegate (object s) { _api.DeleteChannel(c.id); },
               delegate
               {
                   Toast("Channel deleted.", false);
                   _channelId = "";
                   ReloadChannels();
               },
               delegate (Exception ex) { Toast(ex.Message, true); });
        }

        private void ReloadChannels()
        {
            Bg(delegate (object s)
            {
                ChannelsResponse r = _api.Channels();
                _channels = r.channels ?? new List<Channel>();
            },
            delegate
            {
                if (FindChannel(_channelId) == null) _channelId = _channels.Count > 0 ? _channels[0].id : "";
                UpdateChatHeader();
                BuildSidebarList();
                RefreshMessages(true);
            },
            delegate (Exception ex) { Toast(ex.Message, true); });
        }

        // ================= members =================

        private void BuildMembersList()
        {
            if (_membersStack == null) return;
            _membersStack.ClearItems();
            List<User> list = new List<User>();
            for (int i = 0; i < _members.Count; i++) list.Add(_members[i]);
            if (list.Count == 0)
            {
                _membersStack.Controls.Add(EmptyLabel("No members."));
                return;
            }
            list.Sort(delegate (User a, User b)
            {
                int oa = a.isOwner ? 0 : 1;
                int ob = b.isOwner ? 0 : 1;
                if (oa != ob) return oa - ob;
                return string.Compare(a.username, b.username, StringComparison.OrdinalIgnoreCase);
            });
            _membersStack.Controls.Add(HeaderLabel("Members — " + list.Count));
            for (int i = 0; i < list.Count; i++)
            {
                User u = list[i];
                ListRow row = new ListRow();
                row.Kind = "member";
                row.User = u;
                row.Height = 42;
                row.Activated += delegate (ListRow r, string id) { ShowProfile(r.User, ""); };
                _membersStack.Controls.Add(row);
            }
            _membersScroll.RefreshLayout(false);
        }

        // ================= other pages =================

        private void BuildOtherPage()
        {
            if (_otherStack == null) return;
            _otherStack.ClearItems();
            if (_view == "friends") BuildFriendsPage();
            else if (_view == "notif") BuildNotificationsPage();
            else if (_view == "saved") BuildSavedPage();
            else if (_view == "settings") BuildSettingsPage();
            else if (_view == "admin") BuildAdminPage();
            _otherScroll.RefreshLayout(false);
            _otherScroll.ScrollToTop();
        }

        private Label PageTitle(string title, string subtitle)
        {
            Panel p = new Panel();
            p.BackColor = Theme.Panel;
            p.Height = 66;
            Label t = new Label();
            t.Text = title;
            t.Font = Theme.F(20f, FontStyle.Bold);
            t.ForeColor = Theme.Text;
            t.BackColor = Color.Transparent;
            t.SetBounds(0, 2, 500, 32);
            p.Controls.Add(t);
            Label s = new Label();
            s.Text = subtitle;
            s.Font = Theme.F(9f);
            s.ForeColor = Theme.Muted;
            s.BackColor = Color.Transparent;
            s.SetBounds(0, 36, 560, 22);
            p.Controls.Add(s);
            _otherStack.Controls.Add(p);
            return s;
        }

        private Card Section(string title, int height)
        {
            Card c = new Card();
            c.Height = height;
            c.Width = Math.Max(420, _otherStack.Width - 40);
            c.Fill = Theme.Panel2;
            c.Border = true;
            c.Radius = 16;
            Label l = new Label();
            l.Text = title;
            l.Font = Theme.F(9f, FontStyle.Bold);
            l.ForeColor = Theme.Text;
            l.BackColor = Color.Transparent;
            l.SetBounds(18, 14, 420, 20);
            c.Controls.Add(l);
            _otherStack.Controls.Add(c);
            return c;
        }

        private Label CardLabel(Card c, string text, int x, int y, int w, int h, float size, bool bold, Color color)
        {
            Label l = new Label();
            l.Text = text;
            l.Font = Theme.F(size, bold ? FontStyle.Bold : FontStyle.Regular);
            l.ForeColor = color;
            l.BackColor = Color.Transparent;
            l.SetBounds(x, y, w, h);
            c.Controls.Add(l);
            return l;
        }

        private OcTextBox CardInput(Card c, string placeholder, int x, int y, int w)
        {
            OcTextBox t = new OcTextBox();
            t.Placeholder = placeholder;
            t.SetBounds(x, y, w, 42);
            t.Radius = 12;
            c.Controls.Add(t);
            return t;
        }

        private RoundButton CardButton(Card c, string text, int x, int y, int w, RoundButton.Kind kind)
        {
            RoundButton b = new RoundButton();
            b.Text = text;
            b.Style = kind;
            b.SetBounds(x, y, w, 38);
            c.Controls.Add(b);
            return b;
        }

        private void BuildFriendsPage()
        {
            PageTitle("Friends", "Add people by username, accept requests and manage your groups.");

            Card add = Section("ADD A FRIEND", 104);
            OcTextBox name = CardInput(add, "username or username#0001", 18, 44, 360);
            RoundButton send = CardButton(add, "Send request", 390, 44, 130, RoundButton.Kind.Primary);
            send.Click += delegate { AddFriend(name.Value); name.Value = ""; };
            name.Box.KeyDown += delegate (object s, KeyEventArgs e) { if (e.KeyCode == Keys.Enter) { e.SuppressKeyPress = true; AddFriend(name.Value); name.Value = ""; } };

            Card req = Section("INCOMING REQUESTS — " + _incoming.Count, 76 + Math.Max(1, _incoming.Count) * 46);
            if (_incoming.Count == 0) CardLabel(req, "No pending requests.", 18, 44, 420, 24, 9f, false, Theme.Muted);
            for (int i = 0; i < _incoming.Count; i++)
            {
                User u = _incoming[i];
                ListRow row = new ListRow();
                row.Kind = "friend";
                row.User = u;
                row.SetBounds(12, 42 + i * 46, req.Width - 24, 44);
                row.Anchor = AnchorStyles.Left | AnchorStyles.Top | AnchorStyles.Right;
                row.AlwaysShowActions = true;
                RowAction a1 = Action("accept", "\uE73E", Theme.Green);
                RowAction a2 = Action("decline", "\uE711", Theme.Red);
                row.Actions.Add(a1);
                row.Actions.Add(a2);
                row.Activated += delegate (ListRow r, string id)
                {
                    if (id == "accept") AcceptFriend(r.User);
                    else if (id == "decline") RemoveFriend(r.User);
                };
                req.Controls.Add(row);
            }

            if (_outgoing.Count > 0)
            {
                Card outg = Section("SENT REQUESTS — " + _outgoing.Count, 60 + _outgoing.Count * 30);
                for (int i = 0; i < _outgoing.Count; i++)
                {
                    CardLabel(outg, "@" + _outgoing[i].username + "  ·  waiting for a reply", 18, 42 + i * 28, 420, 22, 9f, false, Theme.Muted);
                }
            }

            Card grp = Section("GROUPS — " + _groups.Count, 150 + Math.Max(1, _groups.Count) * 46);
            OcTextBox gname = CardInput(grp, "New group name", 18, 44, 300);
            RoundButton gcreate = CardButton(grp, "Create group", 330, 44, 130, RoundButton.Kind.Ghost);
            gcreate.Click += delegate
            {
                if (gname.Value.Trim().Length == 0) return;
                string nm = gname.Value.Trim();
                Bg(delegate (object s) { _api.CreateGroup(nm, "", new List<string>()); },
                   delegate { Toast("Group created.", false); gname.Value = ""; ReloadGroups(); },
                   delegate (Exception ex) { Toast(ex.Message, true); });
            };
            if (_groups.Count == 0) CardLabel(grp, "You are not in any groups yet.", 18, 96, 420, 22, 9f, false, Theme.Muted);
            for (int i = 0; i < _groups.Count; i++)
            {
                Group g = _groups[i];
                ListRow row = new ListRow();
                row.Kind = "group";
                row.Group = g;
                row.SetBounds(12, 88 + i * 46, grp.Width - 24, 42);
                row.Anchor = AnchorStyles.Left | AnchorStyles.Top | AnchorStyles.Right;
                row.Activated += delegate (ListRow r, string id) { ShowGroup(r.Group); };
                grp.Controls.Add(row);
            }
        }

        private void ReloadGroups()
        {
            Bg(delegate (object s)
            {
                GroupsResponse r = _api.Groups();
                _groups = r.groups ?? new List<Group>();
            },
            delegate { BuildSidebarList(); BuildOtherPage(); },
            delegate (Exception ex) { Toast(ex.Message, true); });
        }

        private void BuildNotificationsPage()
        {
            PageTitle("Notifications", "Replies, friend requests, pins and moderation updates.");
            Card top = Section("INBOX", 100);
            RoundButton all = CardButton(top, "Mark all read", 18, 48, 140, RoundButton.Kind.Ghost);
            all.Click += delegate
            {
                Bg(delegate (object s) { _api.MarkAllNotifications(); },
                   delegate { for (int i = 0; i < _notifs.Count; i++) _notifs[i].read = true; UpdateNotifBadge(); LoadNotifications(); Toast("All notifications marked read.", false); },
                   delegate (Exception ex) { Toast(ex.Message, true); });
            };
            RoundButton clear = CardButton(top, "Clear all", 168, 48, 110, RoundButton.Kind.Ghost);
            clear.Click += delegate
            {
                if (MessageBox.Show(this, "Clear every notification?", "OpenChat", MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return;
                Bg(delegate (object s) { _api.ClearNotifications(); },
                   delegate { _notifs = new List<Notification>(); _selectedNotif = null; UpdateNotifBadge(); BuildSidebarList(); BuildOtherPage(); Toast("Notifications cleared.", false); },
                   delegate (Exception ex) { Toast(ex.Message, true); });
            };
            if (_notifs.Count == 0)
            {
                Card empty = Section("NOTHING HERE YET", 80);
                CardLabel(empty, "When someone interacts with you, it will show up here.", 18, 44, 520, 22, 9f, false, Theme.Muted);
                return;
            }
            for (int i = 0; i < _notifs.Count; i++)
            {
                Notification n = _notifs[i];
                Card c = Section((n.important ? "IMPORTANT · " : "") + (n.title ?? "Notification"), 106);
                CardLabel(c, n.body ?? "", 18, 42, 560, 40, 9f, false, Theme.Muted);
                CardLabel(c, Theme.RelativeTime(n.createdAt) + (n.read ? "" : "  ·  unread"), 18, 78, 200, 18, 8f, false, n.read ? Theme.Muted : Theme.Accent);
                RoundButton open = CardButton(c, "Open", c.Width - 226, 58, 88, RoundButton.Kind.Soft);
                open.Click += delegate { OpenNotification(n); };
                RoundButton del = CardButton(c, "Delete", c.Width - 128, 58, 96, RoundButton.Kind.Ghost);
                del.Click += delegate { DeleteNotif(n); };
                c.Resize += delegate (object s, EventArgs e)
                {
                    open.Left = c.Width - 226;
                    del.Left = c.Width - 128;
                    c.Controls[1].Width = Math.Max(100, c.Width - 260);
                };
            }
        }

        private void BuildSavedPage()
        {
            PageTitle("Saved messages", "Everything you kept for later, newest first.");
            if (_saved.Count == 0)
            {
                Card empty = Section("NO SAVED MESSAGES", 92);
                CardLabel(empty, "Use a message's right-click menu to save it here.", 18, 44, 520, 22, 9f, false, Theme.Muted);
                return;
            }
            for (int i = 0; i < _saved.Count; i++)
            {
                SavedItem s = _saved[i];
                string conv = s.scope == "dm" ? "Direct message" : "#" + (s.conversation ?? "");
                string text = s.message != null ? (s.message.content ?? "") : "";
                if (string.IsNullOrEmpty(text) && s.message != null && s.message.attachment != null) text = s.message.attachment.name;
                Card c = Section((s.message != null && s.message.author != null ? s.message.author.username : "Message") + "  ·  " + conv, 116);
                CardLabel(c, string.IsNullOrEmpty(text) ? "(no text)" : text, 18, 42, 560, 42, 9f, false, Theme.Text);
                CardLabel(c, Theme.RelativeTime(s.savedAt), 18, 88, 220, 18, 8f, false, Theme.Muted);
                RoundButton open = CardButton(c, "Open", c.Width - 226, 70, 88, RoundButton.Kind.Soft);
                open.Click += delegate { OpenSaved(s); };
                RoundButton del = CardButton(c, "Remove", c.Width - 128, 70, 96, RoundButton.Kind.Ghost);
                del.Click += delegate { Unsave(s); };
                c.Resize += delegate (object obj, EventArgs e)
                {
                    open.Left = c.Width - 226;
                    del.Left = c.Width - 128;
                    c.Controls[1].Width = Math.Max(100, c.Width - 260);
                };
            }
        }

        private void BuildSettingsPage()
        {
            PageTitle("Settings", "This window only. Settings save to your Windows profile.");

            // ---- profile ----
            Card profile = Section("PROFILE", 344);
            CardLabel(profile, "Username", 18, 42, 160, 18, 8f, false, Theme.Muted);
            OcTextBox user = CardInput(profile, "username", 18, 62, 260);
            user.Value = _me != null ? _me.username : "";
            CardLabel(profile, "Custom status", 294, 42, 220, 18, 8f, false, Theme.Muted);
            OcTextBox status = CardInput(profile, "What are you up to?", 294, 62, 320);
            status.Value = _me != null ? _me.customStatus : "";
            CardLabel(profile, "About me", 18, 116, 160, 18, 8f, false, Theme.Muted);
            OcTextBox bio = CardInput(profile, "A short bio", 18, 136, 596);
            bio.Value = _me != null ? _me.bio : "";
            bio.Box.Multiline = true;
            bio.Box.ScrollBars = ScrollBars.Vertical;
            bio.Height = 58;
            CardLabel(profile, "Banner colour (#7c5cff)", 18, 202, 220, 18, 8f, false, Theme.Muted);
            OcTextBox banner = CardInput(profile, "#7c5cff", 18, 222, 150);
            banner.Value = _me != null && !string.IsNullOrEmpty(_me.banner) ? _me.banner : "";
            CardButton(profile, "Upload avatar", 18, 282, 132, RoundButton.Kind.Ghost).Click += delegate { UploadAvatar(); };
            RoundButton save = CardButton(profile, "Save profile", 500, 282, 116, RoundButton.Kind.Primary);
            save.Click += delegate
            {
                Dictionary<string, object> patch = new Dictionary<string, object>();
                patch["username"] = user.Value.Trim();
                patch["customStatus"] = status.Value.Trim();
                patch["bio"] = bio.Value.Trim();
                if (banner.Value.Trim().Length == 0) patch["banner"] = "";
                else patch["banner"] = banner.Value.Trim();
                Bg(delegate (object s) { MeResponse r = _api.UpdateProfile(patch); _me = r.user; },
                   delegate
                   {
                       _cfg.username = _me.username;
                       ConfigStore.Save(_cfg);
                       _meRow.User = _me;
                       _meRow.Invalidate();
                       Toast("Profile saved.", false);
                       SetSideSub("@" + _me.username);
                   },
                   delegate (Exception ex) { Toast(ex.Message, true); });
            };

            // ---- appearance ----
            Card look = Section("APPEARANCE", 232);
            CardLabel(look, "Accent colour", 18, 42, 160, 18, 8f, false, Theme.Muted);
            for (int i = 0; i < Theme.Presets.Length; i++)
            {
                string name = Theme.Presets[i][0];
                Color col = Theme.Hex(Theme.Presets[i][1]);
                RoundButton b = CardButton(look, name.Substring(0, 1).ToUpperInvariant() + name.Substring(1), 18 + i * 112, 64, 102, RoundButton.Kind.Ghost);
                b.ForeColor = col;
                b.Style = Theme.AccentName == name ? RoundButton.Kind.Soft : RoundButton.Kind.Ghost;
                b.Tag = name;
                b.Click += delegate (object sender, EventArgs e)
                {
                    RoundButton rb = (RoundButton)sender;
                    Theme.SetAccent((string)rb.Tag);
                    _cfg.accent = Theme.AccentName;
                    ConfigStore.Save(_cfg);
                    Invalidate(true);
                    BuildOtherPage();
                    Toast("Accent set to " + Theme.AccentName + ".", false);
                };
            }
            CardLabel(look, "Animations", 18, 116, 170, 18, 8f, false, Theme.Muted);
            RoundButton anim = CardButton(look, Theme.Anim ? "On" : "Off", 18, 136, 100, Theme.Anim ? RoundButton.Kind.Soft : RoundButton.Kind.Ghost);
            anim.Click += delegate
            {
                Theme.Anim = !Theme.Anim;
                _cfg.anim = Theme.Anim;
                ConfigStore.Save(_cfg);
                BuildOtherPage();
            };
            CardLabel(look, "Compact messages", 208, 116, 170, 18, 8f, false, Theme.Muted);
            RoundButton compact = CardButton(look, Theme.Compact ? "On" : "Off", 208, 136, 100, Theme.Compact ? RoundButton.Kind.Soft : RoundButton.Kind.Ghost);
            compact.Click += delegate
            {
                Theme.Compact = !Theme.Compact;
                _cfg.compactChat = Theme.Compact;
                ConfigStore.Save(_cfg);
                BuildOtherPage();
            };
            CardLabel(look, "Show member list", 398, 116, 170, 18, 8f, false, Theme.Muted);
            RoundButton mem = CardButton(look, _showMembers ? "On" : "Off", 398, 136, 100, _showMembers ? RoundButton.Kind.Soft : RoundButton.Kind.Ghost);
            mem.Click += delegate { ToggleMembers(); BuildOtherPage(); };
            CardLabel(look, "Status", 18, 178, 80, 18, 8f, false, Theme.Muted);
            RoundButton stat = CardButton(look, Theme.StatusLabel(_me != null ? _me.status : "online"), 70, 174, 150, RoundButton.Kind.Ghost);
            stat.Click += delegate { ShowStatusMenu(); };

            // ---- security ----
            Card sec = Section("SECURITY", 224);
            CardLabel(sec, "Current password", 18, 42, 200, 18, 8f, false, Theme.Muted);
            OcTextBox cur = CardInput(sec, "Current password", 18, 62, 250);
            cur.Box.UseSystemPasswordChar = true;
            CardLabel(sec, "New password", 286, 42, 200, 18, 8f, false, Theme.Muted);
            OcTextBox next = CardInput(sec, "12–128 characters", 286, 62, 250);
            next.Box.UseSystemPasswordChar = true;
            RoundButton change = CardButton(sec, "Change password", 18, 120, 150, RoundButton.Kind.Ghost);
            change.Click += delegate
            {
                if (next.Value.Length < 12) { Toast("New password must be at least 12 characters.", true); return; }
                Bg(delegate (object s) { _api.ChangePassword(cur.Value, next.Value); },
                   delegate { cur.Value = ""; next.Value = ""; Toast("Password changed.", false); },
                   delegate (Exception ex) { Toast(ex.Message, true); });
            };
            RoundButton others = CardButton(sec, "Sign out other sessions", 180, 120, 200, RoundButton.Kind.Ghost);
            others.Click += delegate
            {
                Bg(delegate (object s) { _api.LogoutOthers(); },
                   delegate { Toast("Other sessions signed out.", false); },
                   delegate (Exception ex) { Toast(ex.Message, true); });
            };
            RoundButton signout = CardButton(sec, "Sign out", 18, 168, 110, RoundButton.Kind.Danger);
            signout.Click += delegate { SignOut(); };
            RoundButton del = CardButton(sec, "Delete account", 140, 168, 150, RoundButton.Kind.Danger);
            del.Click += delegate { DeleteAccount(); };

            // ---- about ----
            Card about = Section("ABOUT OPENCHAT DESKTOP", 112);
            CardLabel(about, "Native Windows client · connects directly to " + _api.BaseUrl, 18, 42, 560, 22, 9f, false, Theme.Text);
            CardLabel(about, "Build 2.0 · no embedded browser · WinForms / GDI+", 18, 66, 560, 22, 8.5f, false, Theme.Muted);
            RoundButton health = CardButton(about, "Test connection", 18, 64, 140, RoundButton.Kind.Ghost);
            health.Top = 62;
            health.Click += delegate { CheckHealth(); };
        }

        private void UploadAvatar()
        {
            OpenFileDialog d = new OpenFileDialog();
            d.Title = "Choose an avatar";
            d.Filter = "Images (*.png;*.jpg;*.jpeg;*.webp)|*.png;*.jpg;*.jpeg;*.webp";
            if (d.ShowDialog(this) != DialogResult.OK) return;
            try
            {
                FileInfo fi = new FileInfo(d.FileName);
                if (fi.Length > 512 * 1024) { Toast("Avatar must be 512 KB or smaller.", true); return; }
                byte[] bytes = File.ReadAllBytes(d.FileName);
                string ext = Path.GetExtension(d.FileName).ToLowerInvariant();
                string mime = ext == ".png" ? "image/png" : ext == ".webp" ? "image/webp" : "image/jpeg";
                string data = "data:" + mime + ";base64," + Convert.ToBase64String(bytes);
                Bg(delegate (object s) { MeResponse r = _api.UploadAvatar(data); _me = r.user; },
                   delegate { Toast("Avatar updated.", false); _meRow.User = _me; _meRow.Invalidate(); Invalidate(true); },
                   delegate (Exception ex) { Toast(ex.Message, true); });
            }
            catch (Exception ex) { Toast(ex.Message, true); }
        }

        private void DeleteAccount()
        {
            string pass = InputDialog.Ask(this, "Delete account", "Enter your password to confirm", "", false);
            if (pass == null) return;
            if (MessageBox.Show(this, "This permanently deletes your OpenChat account. Continue?", "Delete account", MessageBoxButtons.YesNo, MessageBoxIcon.Warning) != DialogResult.Yes) return;
            Bg(delegate (object s) { _api.DeleteAccount(pass); },
               delegate { Toast("Your account was deleted.", false); SignOut(); },
               delegate (Exception ex) { Toast(ex.Message, true); });
        }

        private void CheckHealth()
        {
            Bg(delegate (object s)
            {
                HealthResponse h = _api.Health();
                BeginInvoke(new Action(delegate { Toast("API connected · " + h.ms + " ms", !h.ok); }));
            },
            null,
            delegate (Exception ex) { Toast("API offline — " + ex.Message, true); });
        }

        private void SignOut()
        {
            if (MessageBox.Show(this, "Sign out of OpenChat?", "OpenChat", MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return;
            _signedOut = true;
            _api.Logout();
            _cfg.token = "";
            ConfigStore.Save(_cfg);
            Close();
        }

        // ================= admin =================

        private void LoadAdmin()
        {
            if (_me == null || !_me.isOwner) return;
            Bg(delegate (object s)
            {
                AdminResponse r = _api.AdminUsers();
                _adminUsers = r.users ?? new List<AdminUser>();
                List<AdminUser> banned = r.bannedUsers;
                _appeals = r.appeals ?? new List<AdminAppeal>();
                if (banned != null)
                {
                    for (int i = 0; i < banned.Count; i++)
                    {
                        bool found = false;
                        for (int j = 0; j < _adminUsers.Count; j++) if (_adminUsers[j].id == banned[i].id) found = true;
                        if (!found) _adminUsers.Add(banned[i]);
                    }
                }
            },
            delegate { BuildSidebarList(); BuildOtherPage(); },
            delegate (Exception ex) { Toast(ex.Message, true); });
        }

        private void BuildAdminPage()
        {
            PageTitle("Admin", "Manage accounts, bans and appeals. Owner only.");
            Card stats = Section("OVERVIEW", 72);
            int bannedCount = 0;
            for (int i = 0; i < _adminUsers.Count; i++) if (_adminUsers[i].bannedAt > 0) bannedCount++;
            CardLabel(stats, _adminUsers.Count + " accounts  ·  " + bannedCount + " banned  ·  " + _appeals.Count + " appeals", 18, 44, 500, 22, 9f, false, Theme.Text);

            if (_appeals.Count > 0)
            {
                Card ap = Section("APPEALS — " + _appeals.Count, 76 + _appeals.Count * 62);
                for (int i = 0; i < _appeals.Count; i++)
                {
                    AdminAppeal a = _appeals[i];
                    CardLabel(ap, "@" + a.username + "  ·  " + Theme.RelativeTime(a.createdAt), 18, 44 + i * 62, 420, 20, 9f, true, Theme.Text);
                    CardLabel(ap, a.message ?? "", 18, 64 + i * 62, 520, 20, 8.5f, false, Theme.Muted);
                }
                ap.Height = 76 + _appeals.Count * 62;
            }

            Card list = Section("ACCOUNTS", 76 + Math.Max(1, _adminUsers.Count) * 52);
            if (_adminUsers.Count == 0) CardLabel(list, "Loading accounts…", 18, 44, 400, 22, 9f, false, Theme.Muted);
            for (int i = 0; i < _adminUsers.Count; i++)
            {
                AdminUser u = _adminUsers[i];
                ListRow row = new ListRow();
                row.Kind = "friend";
                row.User = AdminUserToUser(u);
                row.SetBounds(12, 42 + i * 52, list.Width - 24, 50);
                row.Anchor = AnchorStyles.Left | AnchorStyles.Top | AnchorStyles.Right;
                row.AlwaysShowActions = true;
                row.Actions.Add(Action("ban", "\uE72E", u.bannedAt > 0 ? Theme.Green : Theme.Red));
                row.Activated += delegate (ListRow r, string id)
                {
                    AdminUser target = FindAdmin(r.User.id);
                    if (id == "ban") { if (target != null && target.bannedAt > 0) Restore(target); else Ban(target); return; }
                    ShowAdminUser(target);
                };
                list.Controls.Add(row);
            }
        }

        private void ShowAdminUser(AdminUser u)
        {
            if (u == null) return;
            _selectedAdmin = u;
            StringBuilder sb = new StringBuilder();
            sb.AppendLine("@" + u.username + "#" + u.discriminator);
            sb.AppendLine(u.email ?? "");
            sb.AppendLine("Joined " + Theme.LongDate(u.createdAt));
            if (u.bannedAt > 0)
            {
                sb.AppendLine("BANNED " + Theme.LongDate(u.bannedAt));
                sb.AppendLine("Reason: " + (u.banReason ?? "—"));
            }
            else sb.AppendLine("Active account");
            MessageBox.Show(this, sb.ToString(), "Account", MessageBoxButtons.OK, MessageBoxIcon.Information);
            BuildSidebarList();
        }

        private void Ban(AdminUser u)
        {
            if (u == null) return;
            string reason = InputDialog.Ask(this, "Ban @" + u.username, "Reason shown to the user", "", false);
            if (reason == null) return;
            Bg(delegate (object s) { _api.BanUser(u.id, reason); },
               delegate { Toast("@" + u.username + " banned.", false); LoadAdmin(); },
               delegate (Exception ex) { Toast(ex.Message, true); });
        }

        private void Restore(AdminUser u)
        {
            if (u == null) return;
            string appealId = null;
            for (int i = 0; i < _appeals.Count; i++) if (_appeals[i].accountId == u.id) appealId = _appeals[i].id;
            Bg(delegate (object s) { _api.RestoreUser(u.id, appealId); },
               delegate { Toast("@" + u.username + " restored.", false); LoadAdmin(); },
               delegate (Exception ex) { Toast(ex.Message, true); });
        }

        // ================= keys =================

        private void OnKey(object sender, KeyEventArgs e)
        {
            if (e.Control && e.KeyCode == Keys.K)
            {
                e.SuppressKeyPress = true;
                FocusSearch();
            }
            else if (e.Control && e.KeyCode == Keys.D)
            {
                e.SuppressKeyPress = true;
                SetView("dm");
            }
            else if (e.Control && e.KeyCode == Keys.N)
            {
                e.SuppressKeyPress = true;
                if (_view == "notif") SetView("notif"); else SetView("notif");
            }
            else if (e.Control && e.KeyCode == Keys.S)
            {
                e.SuppressKeyPress = true;
                SetView("saved");
            }
            else if (e.KeyCode == Keys.Escape)
            {
                if (_reply != null || _pendingAttachment != null) { ClearPending(); }
            }
            else if (e.KeyCode == Keys.F5)
            {
                e.SuppressKeyPress = true;
                LoadAll();
            }
        }

        private void FocusSearch()
        {
            _search.Box.Focus();
            _search.Box.SelectAll();
        }
    }
}




