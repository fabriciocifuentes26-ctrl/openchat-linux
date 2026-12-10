using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

namespace OpenChat
{
    class ApiException : Exception
    {
        public int Status;
        public bool Banned;
        public ApiException(int status, string message) : base(message) { Status = status; }
        public ApiException(int status, string message, bool banned) : base(message) { Status = status; Banned = banned; }
    }

    class Api
    {
        public string BaseUrl;
        public string Token;
        private static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 64 * 1024 * 1024 };

        public Api(string baseUrl, string token)
        {
            BaseUrl = string.IsNullOrEmpty(baseUrl) ? "https://sample-belfast-beginners-interventions.trycloudflare.com" : baseUrl.TrimEnd('/');
            Token = token ?? "";
        }

        public static JavaScriptSerializer Serializer { get { return Json; } }

        public string Url(string path)
        {
            if (string.IsNullOrEmpty(path)) return BaseUrl;
            if (path.StartsWith("http://", StringComparison.OrdinalIgnoreCase) || path.StartsWith("https://", StringComparison.OrdinalIgnoreCase)) return path;
            if (!path.StartsWith("/")) path = "/" + path;
            return BaseUrl + path;
        }

        private HttpWebRequest Prepare(string method, string path, bool auth)
        {
            HttpWebRequest req = (HttpWebRequest)WebRequest.Create(Url(path));
            req.Method = method;
            req.Timeout = 25000;
            req.ReadWriteTimeout = 30000;
            req.KeepAlive = true;
            req.UserAgent = "OpenChatDesktop/2.0 (Windows; native)";
            req.Headers["bypass-tunnel-reminder"] = "1";
            req.Headers["X-OpenChat-Desktop"] = "1";
            req.Accept = "application/json";
            if (auth && !string.IsNullOrEmpty(Token)) req.Headers["Authorization"] = "Bearer " + Token;
            return req;
        }

        public string RequestRaw(string method, string path, object body, bool auth)
        {
            HttpWebRequest req = Prepare(method, path, auth);
            try
            {
                if (body != null)
                {
                    string json = Json.Serialize(body);
                    byte[] data = Encoding.UTF8.GetBytes(json);
                    req.ContentType = "application/json; charset=utf-8";
                    req.ContentLength = data.Length;
                    using (Stream s = req.GetRequestStream()) s.Write(data, 0, data.Length);
                }
                using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                using (StreamReader sr = new StreamReader(resp.GetResponseStream(), Encoding.UTF8))
                    return sr.ReadToEnd();
            }
            catch (WebException we)
            {
                HttpWebResponse resp = we.Response as HttpWebResponse;
                int status = resp == null ? 0 : (int)resp.StatusCode;
                string text = "";
                try
                {
                    if (resp != null)
                        using (StreamReader sr = new StreamReader(resp.GetResponseStream(), Encoding.UTF8))
                            text = sr.ReadToEnd();
                }
                catch { }
                string message = null;
                bool banned = false;
                if (!string.IsNullOrEmpty(text))
                {
                    try
                    {
                        Dictionary<string, object> o = Json.Deserialize<Dictionary<string, object>>(text);
                        if (o != null)
                        {
                            object v;
                            if (o.TryGetValue("message", out v) && v != null) message = v.ToString();
                            if (o.TryGetValue("banned", out v) && v != null) banned = v is bool && (bool)v;
                        }
                    }
                    catch { }
                }
                if (string.IsNullOrEmpty(message))
                {
                    if (status == 401) message = "Your session expired. Please sign in again.";
                    else if (status == 408) message = "The tunnel timed out. Check that the server is reachable.";
                    else if (status == 502 || status == 503) message = "The server is unavailable right now.";
                    else message = "Request failed" + (status > 0 ? " (" + status + ")" : "") + ".";
                }
                throw new ApiException(status, message, banned);
            }
        }

        private T Call<T>(string method, string path, object body, bool auth) where T : IApiResult, new()
        {
            string text = RequestRaw(method, path, body, auth);
            T r = Json.Deserialize<T>(text);
            if (r == null) throw new ApiException(0, "The server returned an empty response.");
            if (!r.success) throw new ApiException(0, string.IsNullOrEmpty(r.message) ? "Something went wrong." : r.message);
            return r;
        }

        public HealthResponse Health()
        {
            DateTime start = DateTime.UtcNow;
            string text = RequestRaw("GET", "/api/health", null, false);
            int ms = (int)(DateTime.UtcNow - start).TotalMilliseconds;
            HealthResponse h = new HealthResponse();
            h.ok = text.IndexOf("\"ok\"", StringComparison.OrdinalIgnoreCase) >= 0 || text.IndexOf("true", StringComparison.OrdinalIgnoreCase) >= 0;
            h.ms = ms;
            return h;
        }

        public AuthChallenge Login(string username, string email, string password)
        {
            Dictionary<string, object> o = new Dictionary<string, object>();
            o["username"] = username;
            o["email"] = email;
            o["password"] = password;
            return Call<AuthChallenge>("POST", "/api/auth/login", o, false);
        }

        public AuthChallenge Register(string username, string email, string password)
        {
            Dictionary<string, object> o = new Dictionary<string, object>();
            o["username"] = username;
            o["email"] = email;
            o["password"] = password;
            return Call<AuthChallenge>("POST", "/api/auth/register", o, false);
        }

        public AuthResponse VerifyCode(string challengeId, string code)
        {
            Dictionary<string, object> o = new Dictionary<string, object>();
            o["challengeId"] = challengeId;
            o["code"] = code;
            return Call<AuthResponse>("POST", "/api/auth/verify-code", o, false);
        }

        public AuthChallenge ResendCode(string challengeId)
        {
            Dictionary<string, object> o = new Dictionary<string, object>();
            o["challengeId"] = challengeId;
            return Call<AuthChallenge>("POST", "/api/auth/resend-code", o, false);
        }

        public MeResponse Me() { return Call<MeResponse>("GET", "/api/auth/me", null, true); }

        public void Logout()
        {
            try { RequestRaw("POST", "/api/auth/logout", new Dictionary<string, object>(), true); } catch { }
        }

        public ServerConfigResponse ServerConfig() { return Call<ServerConfigResponse>("GET", "/api/server/config", null, true); }

        public ServerConfigResponse SaveServerConfig(Dictionary<string, object> patch)
        {
            return Call<ServerConfigResponse>("PATCH", "/api/server/config", patch, true);
        }

        public ChannelsResponse Channels() { return Call<ChannelsResponse>("GET", "/api/chat/channels", null, true); }

        public ChannelsResponse AddChannel(string name, string cat)
        {
            Dictionary<string, object> o = new Dictionary<string, object>();
            o["name"] = name;
            o["cat"] = cat;
            return Call<ChannelsResponse>("POST", "/api/chat/channels", o, true);
        }

        public ChannelsResponse UpdateChannel(string id, string name)
        {
            Dictionary<string, object> o = new Dictionary<string, object>();
            o["name"] = name;
            return Call<ChannelsResponse>("PATCH", "/api/chat/channels/" + Uri.EscapeDataString(id), o, true);
        }

        public ChannelsResponse DeleteChannel(string id)
        {
            return Call<ChannelsResponse>("DELETE", "/api/chat/channels/" + Uri.EscapeDataString(id), null, true);
        }

        public MessagesResponse Messages(string channel)
        {
            return Call<MessagesResponse>("GET", "/api/chat/messages?channel=" + Uri.EscapeDataString(channel ?? ""), null, true);
        }

        public SimpleResponse SendMessage(string channel, string content, string replyToId, Attachment attachment)
        {
            Dictionary<string, object> o = new Dictionary<string, object>();
            o["channel"] = channel;
            o["content"] = content ?? "";
            if (!string.IsNullOrEmpty(replyToId)) o["replyToId"] = replyToId;
            if (attachment != null)
            {
                Dictionary<string, object> a = new Dictionary<string, object>();
                a["id"] = attachment.id;
                a["name"] = attachment.name;
                a["size"] = attachment.size;
                a["type"] = attachment.type;
                a["url"] = attachment.url;
                o["attachment"] = a;
            }
            return Call<SimpleResponse>("POST", "/api/chat/messages", o, true);
        }

        public SimpleResponse PatchMessage(string channel, string id, Dictionary<string, object> patch)
        {
            return Call<SimpleResponse>("PATCH", "/api/chat/messages/" + Uri.EscapeDataString(id) + "?channel=" + Uri.EscapeDataString(channel ?? ""), patch, true);
        }

        public SimpleResponse DeleteMessage(string channel, string id)
        {
            return Call<SimpleResponse>("DELETE", "/api/chat/messages/" + Uri.EscapeDataString(id) + "?channel=" + Uri.EscapeDataString(channel ?? ""), null, true);
        }

        public MembersResponse Members() { return Call<MembersResponse>("GET", "/api/chat/members", null, true); }

        public FriendsResponse Friends() { return Call<FriendsResponse>("GET", "/api/friends", null, true); }

        public SimpleResponse AddFriend(string username)
        {
            Dictionary<string, object> o = new Dictionary<string, object>();
            o["username"] = username;
            return Call<SimpleResponse>("POST", "/api/friends/request", o, true);
        }

        public SimpleResponse AcceptFriend(string id)
        {
            Dictionary<string, object> o = new Dictionary<string, object>();
            o["id"] = id;
            return Call<SimpleResponse>("POST", "/api/friends/accept", o, true);
        }

        public SimpleResponse RemoveFriend(string id)
        {
            return Call<SimpleResponse>("DELETE", "/api/friends/" + Uri.EscapeDataString(id), null, true);
        }

        public MessagesResponse DmMessages(string with)
        {
            return Call<MessagesResponse>("GET", "/api/dm/messages?with=" + Uri.EscapeDataString(with ?? ""), null, true);
        }

        public SimpleResponse SendDm(string to, string content, string replyToId, Attachment attachment)
        {
            Dictionary<string, object> o = new Dictionary<string, object>();
            o["to"] = to;
            o["content"] = content ?? "";
            if (!string.IsNullOrEmpty(replyToId)) o["replyToId"] = replyToId;
            if (attachment != null)
            {
                Dictionary<string, object> a = new Dictionary<string, object>();
                a["id"] = attachment.id;
                a["name"] = attachment.name;
                a["size"] = attachment.size;
                a["type"] = attachment.type;
                a["url"] = attachment.url;
                o["attachment"] = a;
            }
            return Call<SimpleResponse>("POST", "/api/dm/messages", o, true);
        }

        public SimpleResponse PatchDm(string with, string id, Dictionary<string, object> patch)
        {
            return Call<SimpleResponse>("PATCH", "/api/dm/messages/" + Uri.EscapeDataString(id) + "?with=" + Uri.EscapeDataString(with ?? ""), patch, true);
        }

        public SimpleResponse DeleteDm(string with, string id)
        {
            return Call<SimpleResponse>("DELETE", "/api/dm/messages/" + Uri.EscapeDataString(id) + "?with=" + Uri.EscapeDataString(with ?? ""), null, true);
        }

        public GroupsResponse Groups() { return Call<GroupsResponse>("GET", "/api/groups", null, true); }

        public GroupsResponse CreateGroup(string name, string description, List<string> members)
        {
            Dictionary<string, object> o = new Dictionary<string, object>();
            o["name"] = name;
            o["description"] = description;
            o["members"] = members;
            return Call<GroupsResponse>("POST", "/api/groups", o, true);
        }

        public GroupsResponse UpdateGroup(string id, Dictionary<string, object> patch)
        {
            return Call<GroupsResponse>("PATCH", "/api/groups/" + Uri.EscapeDataString(id), patch, true);
        }

        public GroupsResponse DeleteGroup(string id)
        {
            return Call<GroupsResponse>("DELETE", "/api/groups/" + Uri.EscapeDataString(id), null, true);
        }

        public NotificationsResponse Notifications() { return Call<NotificationsResponse>("GET", "/api/notifications", null, true); }

        public SimpleResponse MarkNotification(string id, bool read)
        {
            Dictionary<string, object> o = new Dictionary<string, object>();
            o["read"] = read;
            return Call<SimpleResponse>("PATCH", "/api/notifications/" + Uri.EscapeDataString(id), o, true);
        }

        public SimpleResponse MarkAllNotifications()
        {
            return Call<SimpleResponse>("POST", "/api/notifications/read-all", new Dictionary<string, object>(), true);
        }

        public SimpleResponse DeleteNotification(string id)
        {
            return Call<SimpleResponse>("DELETE", "/api/notifications/" + Uri.EscapeDataString(id), null, true);
        }

        public SimpleResponse ClearNotifications()
        {
            return Call<SimpleResponse>("DELETE", "/api/notifications", null, true);
        }

        public SavedResponse Saved() { return Call<SavedResponse>("GET", "/api/messages/saved", null, true); }

        public SimpleResponse ToggleSave(string scope, string messageId, string channel, string with)
        {
            Dictionary<string, object> o = new Dictionary<string, object>();
            o["scope"] = scope;
            o["messageId"] = messageId;
            if (scope == "dm") o["with"] = with;
            else o["channel"] = channel;
            return Call<SimpleResponse>("POST", "/api/messages/saved", o, true);
        }

        public MeResponse UpdateProfile(Dictionary<string, object> patch)
        {
            return Call<MeResponse>("PATCH", "/api/account/profile", patch, true);
        }

        public MeResponse UploadAvatar(string dataUrl)
        {
            Dictionary<string, object> o = new Dictionary<string, object>();
            o["data"] = dataUrl;
            return Call<MeResponse>("POST", "/api/account/avatar", o, true);
        }

        public SimpleResponse ChangePassword(string current, string next)
        {
            Dictionary<string, object> o = new Dictionary<string, object>();
            o["current"] = current;
            o["next"] = next;
            return Call<SimpleResponse>("POST", "/api/account/password", o, true);
        }

        public SimpleResponse LogoutOthers()
        {
            return Call<SimpleResponse>("POST", "/api/account/logout-others", new Dictionary<string, object>(), true);
        }

        public SimpleResponse DeleteAccount(string password)
        {
            Dictionary<string, object> o = new Dictionary<string, object>();
            o["password"] = password;
            return Call<SimpleResponse>("POST", "/api/account/delete", o, true);
        }

        public Attachment UploadAttachment(string filePath)
        {
            string name = Path.GetFileName(filePath);
            string mime = MimeFor(filePath);
            string query = "/api/attachments?name=" + Uri.EscapeDataString(name) + "&type=" + Uri.EscapeDataString(mime);
            HttpWebRequest req = Prepare("POST", query, true);
            FileInfo fi = new FileInfo(filePath);
            req.ContentType = mime;
            req.ContentLength = fi.Length;
            req.AllowWriteStreamBuffering = false;
            using (FileStream fs = File.OpenRead(filePath))
            using (Stream rs = req.GetRequestStream())
                fs.CopyTo(rs, 81920);
            using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
            using (StreamReader sr = new StreamReader(resp.GetResponseStream(), Encoding.UTF8))
            {
                AttachmentResponse a = Json.Deserialize<AttachmentResponse>(sr.ReadToEnd());
                if (a == null || !a.success || a.attachment == null) throw new ApiException(0, a == null ? "Upload failed." : a.message);
                return a.attachment;
            }
        }

        class AttachmentResponse : IApiResult
        {
            public bool success { get; set; }
            public string message { get; set; }
            public Attachment attachment { get; set; }
        }

        public static string MimeFor(string path)
        {
            string ext = Path.GetExtension(path).ToLowerInvariant();
            if (ext == ".png") return "image/png";
            if (ext == ".jpg" || ext == ".jpeg") return "image/jpeg";
            if (ext == ".gif") return "image/gif";
            if (ext == ".webp") return "image/webp";
            if (ext == ".mp4") return "video/mp4";
            if (ext == ".webm") return "video/webm";
            if (ext == ".mp3") return "audio/mpeg";
            if (ext == ".wav") return "audio/wav";
            if (ext == ".ogg") return "audio/ogg";
            if (ext == ".pdf") return "application/pdf";
            if (ext == ".txt") return "text/plain";
            if (ext == ".zip") return "application/zip";
            return "application/octet-stream";
        }

        public string EmojiDataRaw()
        {
            return RequestRaw("GET", "/api/emoji-data", null, true);
        }

        public AdminResponse AdminUsers() { return Call<AdminResponse>("GET", "/api/admin/users", null, true); }

        public SimpleResponse BanUser(string id, string reason)
        {
            Dictionary<string, object> o = new Dictionary<string, object>();
            o["reason"] = reason;
            return Call<SimpleResponse>("POST", "/api/admin/users/" + Uri.EscapeDataString(id) + "/ban", o, true);
        }

        public SimpleResponse RestoreUser(string id, string appealId)
        {
            Dictionary<string, object> o = new Dictionary<string, object>();
            o["appealId"] = appealId;
            return Call<SimpleResponse>("POST", "/api/admin/users/" + Uri.EscapeDataString(id) + "/restore", o, true);
        }

        public SimpleResponse RejectAppeal(string id, string note)
        {
            Dictionary<string, object> o = new Dictionary<string, object>();
            o["note"] = note;
            return Call<SimpleResponse>("POST", "/api/admin/appeals/" + Uri.EscapeDataString(id) + "/reject", o, true);
        }
    }

    static class ImageCache
    {
        public static string BaseUrl = "https://sample-belfast-beginners-interventions.trycloudflare.com";
        private static readonly Dictionary<string, Bitmap> Mem = new Dictionary<string, Bitmap>();
        private static readonly Dictionary<string, List<Action<string>>> Loading = new Dictionary<string, List<Action<string>>>();
        private static readonly Dictionary<string, DateTime> FailedAt = new Dictionary<string, DateTime>();
        private static readonly object Gate = new object();

        public static string ResolveUrl(string url)
        {
            if (string.IsNullOrEmpty(url)) return url;
            Uri absolute;
            if (Uri.TryCreate(url, UriKind.Absolute, out absolute)) return url;
            string baseUrl = BaseUrl;
            if (string.IsNullOrEmpty(baseUrl)) return url;
            Uri baseUri, resolved;
            if (!Uri.TryCreate(baseUrl.TrimEnd('/') + "/", UriKind.Absolute, out baseUri)) return url;
            if (Uri.TryCreate(baseUri, url, out resolved)) return resolved.ToString();
            return url;
        }

        private static string KeyFor(string url)
        {
            using (SHA1 sha = SHA1.Create())
            {
                byte[] h = sha.ComputeHash(Encoding.UTF8.GetBytes(url));
                StringBuilder sb = new StringBuilder();
                for (int i = 0; i < h.Length; i++) sb.Append(h[i].ToString("x2"));
                return sb.ToString();
            }
        }

        public static Bitmap Get(string url)
        {
            if (string.IsNullOrEmpty(url)) return null;
            url = ResolveUrl(url);
            lock (Gate)
            {
                if (Mem.ContainsKey(url)) return Mem[url];
            }
            try
            {
                string file = Path.Combine(ConfigStore.CacheDir, KeyFor(url) + ".img");
                if (File.Exists(file))
                {
                    byte[] bytes = File.ReadAllBytes(file);
                    using (MemoryStream ms = new MemoryStream(bytes))
                    {
                        Bitmap bmp;
                        using (Bitmap decoded = new Bitmap(ms)) bmp = new Bitmap(decoded);
                        lock (Gate) { Mem[url] = bmp; }
                        return bmp;
                    }
                }
            }
            catch { }
            return null;
        }

        public static void GetAsync(string url, Action<string> done)
        {
            if (string.IsNullOrEmpty(url)) return;
            url = ResolveUrl(url);
            lock (Gate)
            {
                if (Mem.ContainsKey(url)) return;
                List<Action<string>> callbacks;
                if (Loading.TryGetValue(url, out callbacks))
                {
                    if (done != null) callbacks.Add(done);
                    return;
                }
                DateTime failed;
                if (FailedAt.TryGetValue(url, out failed) && (DateTime.UtcNow - failed).TotalSeconds < 30) return;
                callbacks = new List<Action<string>>();
                if (done != null) callbacks.Add(done);
                Loading[url] = callbacks;
            }
            ThreadPool.QueueUserWorkItem(delegate
            {
                bool loaded = false;
                try
                {
                    HttpWebRequest req = (HttpWebRequest)WebRequest.Create(url);
                    req.Timeout = 20000;
                    req.ReadWriteTimeout = 20000;
                    req.UserAgent = "OpenChatDesktop/2.0";
                    req.Headers["bypass-tunnel-reminder"] = "1";
                    using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                    using (Stream s = resp.GetResponseStream())
                    using (MemoryStream ms = new MemoryStream())
                    {
                        s.CopyTo(ms);
                        byte[] bytes = ms.ToArray();
                        if (bytes.Length < 8) throw new Exception("empty");
                        using (MemoryStream src = new MemoryStream(bytes))
                        {
                            Bitmap bmp;
                            using (Bitmap decoded = new Bitmap(src)) bmp = new Bitmap(decoded);
                            lock (Gate) { Mem[url] = bmp; }
                            loaded = true;
                            try { File.WriteAllBytes(Path.Combine(ConfigStore.CacheDir, KeyFor(url) + ".img"), bytes); } catch { }
                        }
                    }
                }
                catch { }
                finally
                {
                    List<Action<string>> callbacks;
                    lock (Gate)
                    {
                        if (!Loading.TryGetValue(url, out callbacks)) callbacks = new List<Action<string>>();
                        Loading.Remove(url);
                        if (loaded) FailedAt.Remove(url);
                        else FailedAt[url] = DateTime.UtcNow;
                    }
                    for (int i = 0; i < callbacks.Count; i++) try { callbacks[i](url); } catch { }
                }
            });
        }
    }
}
