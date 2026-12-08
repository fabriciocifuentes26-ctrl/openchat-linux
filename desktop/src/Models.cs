using System;
using System.Collections.Generic;

namespace OpenChat
{
    interface IApiResult
    {
        bool success { get; set; }
        string message { get; set; }
    }

    class User
    {
        public string id { get; set; }
        public string username { get; set; }
        public string discriminator { get; set; }
        public string avatar { get; set; }
        public string banner { get; set; }
        public string bio { get; set; }
        public string customStatus { get; set; }
        public string status { get; set; }
        public bool online { get; set; }
        public bool isOwner { get; set; }
        public long createdAt { get; set; }
        public string email { get; set; }
        public bool hasPassword { get; set; }
        public string createdAtText { get { return Theme.LongDate(createdAt); } }
        public string tag { get { return (username ?? "user") + "#" + (string.IsNullOrEmpty(discriminator) ? "0000" : discriminator); } }
        public string initial { get { return Theme.Initials(username); } }
    }

    class Channel
    {
        public string id { get; set; }
        public string name { get; set; }
        public string cat { get; set; }
    }

    class Attachment
    {
        public string id { get; set; }
        public string name { get; set; }
        public long size { get; set; }
        public string type { get; set; }
        public string url { get; set; }
        public bool isImage
        {
            get
            {
                if (string.IsNullOrEmpty(type)) return false;
                return type.StartsWith("image/", StringComparison.OrdinalIgnoreCase)
                    && type.IndexOf("svg", StringComparison.OrdinalIgnoreCase) < 0;
            }
        }
    }

    class Message
    {
        public string id { get; set; }
        public long ts { get; set; }
        public string content { get; set; }
        public User author { get; set; }
        public string username { get; set; }
        public string type { get; set; }
        public Message replyTo { get; set; }
        public Attachment attachment { get; set; }
        public Dictionary<string, List<string>> reactions { get; set; }
        public bool pinned { get; set; }
        public long? editedAt { get; set; }
    }

    class Group
    {
        public string id { get; set; }
        public string name { get; set; }
        public string description { get; set; }
        public string ownerId { get; set; }
        public string ownerName { get; set; }
        public bool mine { get; set; }
        public List<string> members { get; set; }
        public long createdAt { get; set; }
    }

    class Notification
    {
        public string id { get; set; }
        public string type { get; set; }
        public string category { get; set; }
        public bool important { get; set; }
        public string title { get; set; }
        public string body { get; set; }
        public bool read { get; set; }
        public User actor { get; set; }
        public NotificationTarget target { get; set; }
        public long createdAt { get; set; }
    }

    class NotificationTarget
    {
        public string view { get; set; }
        public string channel { get; set; }
        public string dm { get; set; }
        public string tab { get; set; }
        public string id { get; set; }
    }

    class SavedItem
    {
        public string key { get; set; }
        public string scope { get; set; }
        public string conversation { get; set; }
        public string messageId { get; set; }
        public Message message { get; set; }
        public long savedAt { get; set; }
    }

    class ServerInfo
    {
        public string name { get; set; }
        public string description { get; set; }
        public string welcomeMessage { get; set; }
        public string icon { get; set; }
    }

    class HealthResponse
    {
        public bool ok { get; set; }
        public int ms { get; set; }
    }

    class AuthChallenge : IApiResult
    {
        public bool success { get; set; }
        public string message { get; set; }
        public bool verificationRequired { get; set; }
        public string challengeId { get; set; }
        public string maskedEmail { get; set; }
    }

    class AuthResponse : IApiResult
    {
        public bool success { get; set; }
        public string message { get; set; }
        public string token { get; set; }
        public User user { get; set; }
    }

    class MeResponse : IApiResult
    {
        public bool success { get; set; }
        public string message { get; set; }
        public User user { get; set; }
    }

    class ServerConfigResponse : IApiResult
    {
        public bool success { get; set; }
        public string message { get; set; }
        public ServerInfo server { get; set; }
        public bool isOwner { get; set; }
    }

    class ChannelsResponse : IApiResult
    {
        public bool success { get; set; }
        public string message { get; set; }
        public List<Channel> channels { get; set; }
        public bool isOwner { get; set; }
    }

    class MessagesResponse : IApiResult
    {
        public bool success { get; set; }
        public string message { get; set; }
        public List<Message> messages { get; set; }
    }

    class MembersResponse : IApiResult
    {
        public bool success { get; set; }
        public string message { get; set; }
        public List<User> members { get; set; }
    }

    class FriendsResponse : IApiResult
    {
        public bool success { get; set; }
        public string message { get; set; }
        public List<User> friends { get; set; }
        public List<User> incoming { get; set; }
        public List<User> outgoing { get; set; }
    }

    class GroupsResponse : IApiResult
    {
        public bool success { get; set; }
        public string message { get; set; }
        public List<Group> groups { get; set; }
    }

    class NotificationsResponse : IApiResult
    {
        public bool success { get; set; }
        public string message { get; set; }
        public List<Notification> notifications { get; set; }
    }

    class SavedResponse : IApiResult
    {
        public bool success { get; set; }
        public string message { get; set; }
        public List<SavedItem> messages { get; set; }
    }

    class SimpleResponse : IApiResult
    {
        public bool success { get; set; }
        public string message { get; set; }
        public bool saved { get; set; }
        public bool accepted { get; set; }
        public int removed { get; set; }
    }

    class AdminUser
    {
        public string id { get; set; }
        public string username { get; set; }
        public string discriminator { get; set; }
        public string email { get; set; }
        public long createdAt { get; set; }
        public long bannedAt { get; set; }
        public string banReason { get; set; }
    }

    class AdminAppeal
    {
        public string id { get; set; }
        public string accountId { get; set; }
        public string username { get; set; }
        public string message { get; set; }
        public long createdAt { get; set; }
        public string status { get; set; }
    }

    class AdminResponse : IApiResult
    {
        public bool success { get; set; }
        public string message { get; set; }
        public List<AdminUser> users { get; set; }
        public List<AdminUser> bannedUsers { get; set; }
        public List<AdminAppeal> appeals { get; set; }
        public List<string> blockedUsernames { get; set; }
        public int blockedPasswordCount { get; set; }
    }

    class JsonResult : IApiResult
    {
        public bool success { get; set; }
        public string message { get; set; }
    }

    static class Prefs
    {
        public static string Accent = "violet";
        public static bool Anim = true;
        public static bool Compact = false;
        public static bool HideMembers = false;
    }
}
