using System;
using System.Collections.Generic;
using System.IO;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace OpenChat
{
    class StoredConfig
    {
        public string baseUrl = "https://sample-belfast-beginners-interventions.trycloudflare.com";
        public string token = "";
        public string accent = "violet";
        public bool anim = true;
        public bool compactChat = false;
        public bool hideMembers = false;
        public string username = "";
        public string lastView = "channel";
        public string lastChannelId = "";
        public string lastDmId = "";
        public string lastDmName = "";
        public string lastViewAccountId = "";
        public Dictionary<string, string> notes = new Dictionary<string, string>();
    }

    static class ConfigStore
    {
        public static string Dir
        {
            get
            {
                string d = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "OpenChat");
                if (!Directory.Exists(d)) Directory.CreateDirectory(d);
                return d;
            }
        }

        public static string FilePath { get { return Path.Combine(Dir, "desktop.json"); } }
        public static string CacheDir
        {
            get
            {
                string d = Path.Combine(Dir, "cache");
                if (!Directory.Exists(d)) Directory.CreateDirectory(d);
                return d;
            }
        }

        public static StoredConfig Load()
        {
            try
            {
                if (File.Exists(FilePath))
                {
                    string json = File.ReadAllText(FilePath, System.Text.Encoding.UTF8);
                    StoredConfig c = new JavaScriptSerializer { MaxJsonLength = 10 * 1024 * 1024 }.Deserialize<StoredConfig>(json);
                    if (c != null)
                    {
                        if (c.notes == null) c.notes = new Dictionary<string, string>();
                        if (string.IsNullOrEmpty(c.baseUrl)) c.baseUrl = "https://sample-belfast-beginners-interventions.trycloudflare.com";
                        return c;
                    }
                }
            }
            catch { }
            return new StoredConfig();
        }

        public static void Save(StoredConfig c)
        {
            try
            {
                string json = new JavaScriptSerializer { MaxJsonLength = 10 * 1024 * 1024 }.Serialize(c);
                File.WriteAllText(FilePath, json, System.Text.Encoding.UTF8);
            }
            catch { }
        }
    }
}
