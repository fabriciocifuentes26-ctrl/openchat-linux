import Foundation

typealias JObj = [String: Any]

// ---------- lenient JSON helpers ----------
func str(_ v: Any?) -> String {
    guard let v = v, !(v is NSNull) else { return "" }
    if let s = v as? String { return s }
    if let n = v as? NSNumber { return n.stringValue }
    return "\(v)"
}

func optStr(_ v: Any?) -> String? {
    let s = str(v)
    return s.isEmpty ? nil : s
}

func boolV(_ v: Any?) -> Bool {
    guard let v = v, !(v is NSNull) else { return false }
    if let b = v as? Bool { return b }
    if let n = v as? NSNumber { return n.intValue != 0 }
    if let s = v as? String { return s == "true" || s == "1" }
    return false
}

func intV(_ v: Any?) -> Int {
    guard let v = v, !(v is NSNull) else { return 0 }
    if let n = v as? NSNumber { return n.intValue }
    if let s = v as? String { return Int(s) ?? 0 }
    return 0
}

func longV(_ v: Any?) -> Int64 {
    guard let v = v, !(v is NSNull) else { return 0 }
    if let n = v as? NSNumber { return n.int64Value }
    if let s = v as? String { return Int64(s) ?? 0 }
    return 0
}

func dictV(_ v: Any?) -> JObj? {
    v as? JObj
}

func arrDict(_ v: Any?) -> [JObj] {
    guard let a = v as? [Any] else { return [] }
    return a.compactMap { $0 as? JObj }
}

func arrStr(_ v: Any?) -> [String] {
    guard let a = v as? [Any] else { return [] }
    return a.map { str($0) }.filter { !$0.isEmpty }
}

// ---------- models ----------
struct User: Identifiable, Equatable {
    var id = ""
    var username = ""
    var discriminator = ""
    var displayName = ""
    var avatar: String? = nil
    var bio = ""
    var customStatus = ""
    var status = "online"
    var playingGame: String? = nil
    var isOwner = false
    var isAdmin = false
    var banner: String? = nil
    var bannerImage: String? = nil
    var avatarOutline = "none"
    var createdAt: Int64 = 0
    var bugHunter: String? = nil
    var isBot = false
    var brand = false
    var ownerId: String? = nil
    var local = false

    var name: String { displayName.isEmpty ? username : displayName }
    var handle: String { discriminator.isEmpty ? "@\(username)" : "@\(username)" }
    var isOnline: Bool { status != "offline" && status != "invisible" }

    static func parse(_ j: JObj) -> User {
        var u = User()
        u.id = str(j["id"])
        u.username = str(j["username"])
        u.discriminator = str(j["discriminator"])
        u.displayName = str(j["displayName"])
        u.avatar = optStr(j["avatar"])
        u.bio = str(j["bio"])
        u.customStatus = str(j["customStatus"])
        let st = str(j["status"])
        u.status = st.isEmpty ? "online" : st
        u.playingGame = optStr(j["playingGame"])
        u.isOwner = boolV(j["isOwner"])
        u.isAdmin = boolV(j["isAdmin"])
        u.banner = optStr(j["banner"])
        u.bannerImage = optStr(j["bannerImage"])
        let ring = str(j["avatarOutline"])
        u.avatarOutline = ring.isEmpty ? "none" : ring
        u.createdAt = longV(j["createdAt"])
        u.bugHunter = optStr(j["bugHunter"])
        u.isBot = boolV(j["isBot"])
        u.brand = boolV(j["brand"])
        u.ownerId = optStr(j["ownerId"])
        u.local = boolV(j["local"])
        return u
    }

    var dict: JObj {
        [
            "id": id,
            "username": username,
            "discriminator": discriminator,
            "displayName": displayName,
            "avatar": avatar ?? "",
            "bio": bio,
            "customStatus": customStatus,
            "status": status,
            "playingGame": playingGame ?? "",
            "isOwner": isOwner,
            "isAdmin": isAdmin,
            "banner": banner ?? "",
            "bannerImage": bannerImage ?? "",
            "avatarOutline": avatarOutline,
            "createdAt": createdAt,
            "bugHunter": bugHunter ?? "",
            "isBot": isBot,
            "brand": brand,
            "ownerId": ownerId ?? "",
            "local": local,
        ]
    }
}

struct SavedAccount: Identifiable, Equatable {
    var id = ""
    var token = ""
    var username = ""
    var displayName = ""
    var avatar: String? = nil

    static func parse(_ j: JObj) -> SavedAccount {
        var a = SavedAccount()
        a.id = str(j["id"])
        a.token = str(j["token"])
        a.username = str(j["username"])
        a.displayName = str(j["displayName"])
        a.avatar = optStr(j["avatar"])
        return a
    }

    var dict: JObj { ["id": id, "token": token, "username": username, "displayName": displayName, "avatar": avatar ?? ""] }
    var name: String { displayName.isEmpty ? username : displayName }
}

struct Bot: Identifiable, Equatable {
    var id = ""
    var tag = ""
    var name = ""
    var avatar: String? = nil
    var token = ""
    var isBot = true

    static func parse(_ j: JObj) -> Bot {
        var b = Bot()
        b.id = str(j["id"])
        b.tag = str(j["tag"])
        b.name = str(j["name"])
        b.avatar = optStr(j["avatar"])
        b.token = str(j["token"])
        b.isBot = boolV(j["isBot"])
        return b
    }
}

func badgeLabels(_ u: User) -> [String] {
    var out: [String] = []
    if u.isOwner { out.append("OWNER") } else if u.isAdmin { out.append("ADMIN") }
    if u.bugHunter != nil { out.append("BUG HUNTER") }
    if u.isBot { out.append("BOT") } else if u.brand { out.append("BRAND") }
    if u.local { out.append("LOCAL") }
    return out
}

struct Channel: Identifiable, Equatable {
    var id = ""
    var name = ""
    var cat = "Text Channels"

    var displayName: String {
        if !name.isEmpty { return name }
        if let last = id.split(separator: ":").last { return String(last) }
        return id
    }

    static func parse(_ j: JObj) -> Channel {
        var c = Channel()
        c.id = str(j["id"])
        c.name = str(j["name"])
        let cat = str(j["cat"])
        c.cat = cat.isEmpty ? "Text Channels" : cat
        return c
    }
}

struct ServerConfig: Equatable {
    var name = "OpenChat"
    var description = "Friends and servers, simply."
    var welcomeMessage = "Welcome to the OpenChat community."
    var icon: String? = nil

    static func parse(_ j: JObj) -> ServerConfig {
        var s = ServerConfig()
        let name = str(j["name"])
        if !name.isEmpty { s.name = name }
        s.description = str(j["description"])
        s.welcomeMessage = str(j["welcomeMessage"])
        s.icon = optStr(j["icon"])
        return s
    }
}

struct UserServer: Identifiable, Equatable {
    var id = ""
    var name = ""
    var description = ""
    var memberCount = 0
    var isOwner = false
    var channels: [Channel] = []
    var icon: String? = nil
    var ownerId = ""
    var ownerName = ""

    var letter: String {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        if let first = trimmed.first { return String(first).uppercased() }
        return "?"
    }

    static func parse(_ j: JObj) -> UserServer {
        var s = UserServer()
        s.id = str(j["id"])
        s.name = str(j["name"])
        s.description = str(j["description"])
        s.memberCount = intV(j["memberCount"])
        s.isOwner = boolV(j["isOwner"])
        s.channels = arrDict(j["channels"]).map { Channel.parse($0) }
        s.icon = optStr(j["icon"])
        s.ownerId = str(j["ownerId"])
        s.ownerName = str(j["ownerName"])
        return s
    }
}

struct Attachment: Equatable {
    var id = ""
    var name = "attachment"
    var type = "application/octet-stream"
    var url = ""
    var size: Int64 = 0

    var isImage: Bool { type.hasPrefix("image/") }

    var dict: JObj { ["id": id, "name": name, "type": type, "url": url, "size": size] }

    static func parse(_ j: JObj) -> Attachment {
        var a = Attachment()
        a.id = str(j["id"])
        let name = str(j["name"])
        if !name.isEmpty { a.name = name }
        let type = str(j["type"])
        if !type.isEmpty { a.type = type }
        a.url = str(j["url"])
        a.size = longV(j["size"])
        return a
    }
}

struct ChatMessage: Identifiable, Equatable {
    var id = ""
    var ts: Int64 = 0
    var content = ""
    var author = User()
    var attachment: Attachment? = nil
    var pinned = false
    var replyToUser = ""
    var replyToContent = ""
    var reactions: [String: [String]] = [:]
    var editedAt: Int64 = 0

    var pending: Bool { id.hasPrefix("pending-") }

    static func parse(_ j: JObj) -> ChatMessage {
        var m = ChatMessage()
        m.id = str(j["id"])
        m.ts = longV(j["ts"])
        m.content = str(j["content"])
        if let a = dictV(j["author"]) { m.author = User.parse(a) }
        if let att = dictV(j["attachment"]), !att.isEmpty { m.attachment = Attachment.parse(att) }
        m.pinned = boolV(j["pinned"])
        if let r = dictV(j["replyTo"]) {
            m.replyToUser = str(r["username"])
            m.replyToContent = str(r["content"])
        }
        if let raw = dictV(j["reactions"]) {
            for (emoji, users) in raw {
                m.reactions[emoji] = arrStr(users)
            }
        }
        m.editedAt = longV(j["editedAt"])
        return m
    }
}

struct NotificationItem: Identifiable, Equatable {
    var id = ""
    var title = ""
    var body = ""
    var read = false
    var important = false
    var targetView = "friends"
    var targetDm: String? = nil
    var targetChannel: String? = nil
    var targetServer: String? = nil
    var createdAt: Int64 = 0

    static func parse(_ j: JObj) -> NotificationItem {
        var n = NotificationItem()
        n.id = str(j["id"])
        n.title = str(j["title"])
        n.body = str(j["body"])
        n.read = boolV(j["read"])
        n.important = boolV(j["important"])
        let t = dictV(j["target"])
        let view = str(t?["view"])
        n.targetView = view.isEmpty ? "friends" : view
        n.targetDm = optStr(t?["dm"])
        n.targetChannel = optStr(t?["channel"])
        n.targetServer = optStr(t?["server"])
        n.createdAt = longV(j["createdAt"])
        return n
    }
}

struct ChatTarget: Equatable {
    let dm: Bool
    let id: String
    let title: String
}

struct ApiResult {
    let ok: Bool
    let status: Int
    let json: JObj

    var success: Bool { ok && (boolV(json["success"]) || boolV(json["ok"])) }

    var message: String {
        let m = str(json["message"])
        if !m.isEmpty { return m }
        return ok ? "" : "The request could not be completed."
    }
}
