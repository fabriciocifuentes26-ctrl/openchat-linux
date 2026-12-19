package app.openchat.mobile

import org.json.JSONArray
import org.json.JSONObject

// ---------- JSON helpers ----------
fun JSONObject.s(key: String, def: String = ""): String {
    if (!has(key) || isNull(key)) return def
    val v = opt(key)
    return when (v) {
        null, JSONObject.NULL -> def
        is String -> v
        else -> v.toString()
    }
}

fun JSONObject.b(key: String, def: Boolean = false): Boolean {
    if (!has(key) || isNull(key)) return def
    return when (val v = opt(key)) {
        is Boolean -> v
        is String -> v == "true" || v == "1"
        is Number -> v.toInt() != 0
        else -> def
    }
}

fun JSONObject.l(key: String, def: Long = 0L): Long {
    if (!has(key) || isNull(key)) return def
    return when (val v = opt(key)) {
        is Number -> v.toLong()
        is String -> v.toLongOrNull() ?: def
        else -> def
    }
}

fun JSONObject.i(key: String, def: Int = 0): Int {
    if (!has(key) || isNull(key)) return def
    return when (val v = opt(key)) {
        is Number -> v.toInt()
        is String -> v.toIntOrNull() ?: def
        else -> def
    }
}

fun JSONObject.nullableString(key: String): String? {
    if (!has(key) || isNull(key)) return null
    val v = opt(key) ?: return null
    if (v == JSONObject.NULL) return null
    val text = v.toString()
    return text.ifBlank { null }
}

fun JSONObject.objOrNull(key: String): JSONObject? = optJSONObject(key)

fun JSONArray.objects(): List<JSONObject> {
    val out = ArrayList<JSONObject>(length())
    for (idx in 0 until length()) {
        optJSONObject(idx)?.let { out.add(it) }
    }
    return out
}

fun JSONObject.arrayObjects(key: String): List<JSONObject> = optJSONArray(key)?.objects() ?: emptyList()

fun JSONObject.stringArray(key: String): List<String> {
    val arr = optJSONArray(key) ?: return emptyList()
    val out = ArrayList<String>(arr.length())
    for (idx in 0 until arr.length()) {
        if (!arr.isNull(idx)) out.add(arr.opt(idx).toString())
    }
    return out
}

fun JSONObject.stringListMap(key: String): Map<String, List<String>> {
    val obj = optJSONObject(key) ?: return emptyMap()
    val out = LinkedHashMap<String, List<String>>()
    val keys = obj.keys()
    while (keys.hasNext()) {
        val k = keys.next()
        val arr = obj.optJSONArray(k) ?: continue
        val users = ArrayList<String>()
        for (idx in 0 until arr.length()) if (!arr.isNull(idx)) users.add(arr.opt(idx).toString())
        if (users.isNotEmpty()) out[k] = users
    }
    return out
}

fun JSONObject.toJsonMap(): Map<String, String> {
    val out = LinkedHashMap<String, String>()
    val keys = keys()
    while (keys.hasNext()) {
        val k = keys.next()
        if (!isNull(k)) out[k] = s(k)
    }
    return out
}

// ---------- models ----------
data class User(
    val id: String = "",
    val username: String = "",
    val discriminator: String = "",
    val displayName: String = "",
    val avatar: String? = null,
    val avatarOutline: String = "none",
    val profileEffect: String = "none",
    val banner: String? = null,
    val bannerImage: String? = null,
    val bio: String = "",
    val customStatus: String = "",
    val status: String = "online",
    val playingGame: String? = null,
    val createdAt: Long = 0L,
    val isOwner: Boolean = false,
    val isAdmin: Boolean = false,
    val bugHunter: String? = null,
    val avatarEmojis: List<String> = emptyList(),
    val warnCount: Int = 0,
    val warnLevel: Int = 0,
    val mutedUntil: Long = 0L,
    val lockedUntil: Long = 0L,
    val approved: Boolean = true,
    val hasPassword: Boolean = true,
    val local: Boolean = false,
    val email: String? = null,
    val mustChangePassword: Boolean = false,
) {
    val name: String get() = displayName.ifBlank { username }
    val handle: String get() = if (discriminator.isNotBlank()) "$username#$discriminator" else username
    val isOnline: Boolean get() = status != "offline" && status != "invisible"
    val statusLabel: String
        get() = when (status) {
            "online" -> "Online"
            "idle" -> "Idle"
            "dnd" -> "Do Not Disturb"
            "invisible", "offline" -> "Offline"
            else -> status
        }
}

fun JSONObject.toUser(): User = User(
    id = s("id"),
    username = s("username"),
    discriminator = s("discriminator"),
    displayName = s("displayName"),
    avatar = nullableString("avatar"),
    avatarOutline = s("avatarOutline", "none").ifBlank { "none" },
    profileEffect = s("profileEffect", "none").ifBlank { "none" },
    banner = nullableString("banner"),
    bannerImage = nullableString("bannerImage"),
    bio = s("bio"),
    customStatus = s("customStatus"),
    status = s("status", "online").ifBlank { "online" },
    playingGame = nullableString("playingGame"),
    createdAt = l("createdAt"),
    isOwner = b("isOwner"),
    isAdmin = b("isAdmin"),
    bugHunter = nullableString("bugHunter"),
    avatarEmojis = stringArray("avatarEmojis"),
    warnCount = i("warnCount"),
    warnLevel = i("warnLevel"),
    mutedUntil = l("mutedUntil"),
    lockedUntil = l("lockedUntil"),
    approved = b("approved", true),
    hasPassword = b("hasPassword", true),
    local = b("local"),
    email = nullableString("email"),
    mustChangePassword = b("mustChangePassword"),
)

data class Attachment(
    val id: String = "",
    val name: String = "attachment",
    val size: Long = 0L,
    val type: String = "application/octet-stream",
    val url: String = "",
) {
    val isImage: Boolean get() = type.startsWith("image/")
    val isGif: Boolean get() = type == "image/gif"
}

fun JSONObject.toAttachment(): Attachment = Attachment(
    id = s("id"),
    name = s("name", "attachment"),
    size = l("size"),
    type = s("type", "application/octet-stream"),
    url = s("url"),
)

data class ReplyRef(
    val id: String = "",
    val username: String = "",
    val content: String = "",
)

fun JSONObject.toReplyRef(): ReplyRef = ReplyRef(s("id"), s("username"), s("content"))

data class ChatMessage(
    val id: String = "",
    val ts: Long = 0L,
    val content: String = "",
    val author: User = User(),
    val replyTo: ReplyRef? = null,
    val attachment: Attachment? = null,
    val reactions: Map<String, List<String>> = emptyMap(),
    val pinned: Boolean = false,
    val editedAt: Long? = null,
    val seenBy: List<String> = emptyList(),
) {
    val pending: Boolean get() = id.startsWith("pending-")
}

fun JSONObject.toMessage(): ChatMessage = ChatMessage(
    id = s("id"),
    ts = l("ts"),
    content = s("content"),
    author = optJSONObject("author")?.toUser() ?: User(id = "unknown", username = "Unknown"),
    replyTo = optJSONObject("replyTo")?.takeIf { it.length() > 0 }?.toReplyRef(),
    attachment = optJSONObject("attachment")?.takeIf { it.length() > 0 }?.toAttachment(),
    reactions = stringListMap("reactions"),
    pinned = b("pinned"),
    editedAt = if (has("editedAt") && !isNull("editedAt")) l("editedAt") else null,
    seenBy = stringArray("seenBy"),
)

data class Channel(
    val id: String = "",
    val name: String = "",
    val cat: String = "Text Channels",
) {
    val displayName: String get() = name.ifBlank { id.substringAfterLast(':') }
}

fun JSONObject.toChannel(): Channel = Channel(s("id"), s("name"), s("cat", "Text Channels").ifBlank { "Text Channels" })

data class ServerConfig(
    val name: String = "OpenChat",
    val description: String = "Friends and servers, simply.",
    val welcomeMessage: String = "Welcome to the OpenChat community.",
    val icon: String? = null,
)

fun JSONObject.toServerConfig(): ServerConfig = ServerConfig(
    name = s("name", "OpenChat"),
    description = s("description"),
    welcomeMessage = s("welcomeMessage"),
    icon = nullableString("icon"),
)

data class UserServer(
    val id: String = "",
    val name: String = "",
    val description: String = "",
    val ownerId: String = "",
    val ownerName: String = "",
    val isOwner: Boolean = false,
    val memberCount: Int = 0,
    val createdAt: Long = 0L,
    val isMember: Boolean = true,
    val canModerate: Boolean = false,
    val channels: List<Channel> = emptyList(),
    val icon: String? = null,
) {
    val letter: String get() = (name.trim().firstOrNull() ?: '?').uppercaseChar().toString()
}

data class SavedAccount(val token: String, val user: User)

fun JSONObject.toUserServer(): UserServer = UserServer(
    id = s("id"),
    name = s("name"),
    description = s("description"),
    ownerId = s("ownerId"),
    ownerName = s("ownerName"),
    isOwner = b("isOwner"),
    memberCount = i("memberCount"),
    createdAt = l("createdAt"),
    isMember = b("isMember", true),
    canModerate = b("canModerate"),
    channels = arrayObjects("channels").map { it.toChannel() },
    icon = nullableString("icon"),
)

data class FriendsData(
    val friends: List<User> = emptyList(),
    val incoming: List<User> = emptyList(),
    val outgoing: List<User> = emptyList(),
)

data class DmRequest(
    val fromId: String = "",
    val toId: String = "",
    val content: String = "",
    val ts: Long = 0L,
    val from: User? = null,
)

fun JSONObject.toDmRequest(): DmRequest = DmRequest(
    fromId = s("fromId"),
    toId = s("toId"),
    content = s("content"),
    ts = l("ts"),
    from = optJSONObject("from")?.toUser(),
)

data class NotificationsData(val items: List<NotificationItem> = emptyList())

data class NotificationItem(
    val id: String = "",
    val type: String = "activity",
    val category: String = "activity",
    val important: Boolean = false,
    val title: String = "",
    val body: String = "",
    val actor: User? = null,
    val targetView: String = "friends",
    val targetDm: String? = null,
    val targetChannel: String? = null,
    val targetServer: String? = null,
    val targetGroupId: String? = null,
    val createdAt: Long = 0L,
    val read: Boolean = false,
) {
    val isMention: Boolean get() = category == "mention" || type == "mention" || type == "user_mention"
    val isGroup: Boolean get() = category == "group" || type.startsWith("group_") || targetView == "group"
}

fun JSONObject.toNotification(): NotificationItem {
    val t = optJSONObject("target")
    return NotificationItem(
        id = s("id"),
        type = s("type", "activity"),
        category = s("category", "activity"),
        important = b("important"),
        title = s("title"),
        body = s("body"),
        actor = optJSONObject("actor")?.toUser(),
        targetView = t?.s("view", "friends") ?: "friends",
        targetDm = t?.nullableString("dm"),
        targetChannel = t?.nullableString("channel"),
        targetServer = t?.nullableString("server"),
        targetGroupId = t?.nullableString("groupId") ?: nullableString("groupId"),
        createdAt = l("createdAt"),
        read = b("read"),
    )
}

data class GroupInfo(
    val id: String = "",
    val name: String = "",
    val description: String = "",
    val ownerId: String = "",
    val ownerName: String = "",
    val memberCount: Int = 0,
    val isMember: Boolean = true,
    val mine: Boolean = false,
)

fun JSONObject.toGroupInfo(): GroupInfo = GroupInfo(
    id = s("id"),
    name = s("name"),
    description = s("description"),
    ownerId = s("ownerId"),
    ownerName = s("ownerName"),
    memberCount = i("memberCount"),
    isMember = b("isMember", true),
    mine = b("mine"),
)

data class Person(
    val user: User,
    val friendState: String = "none",
    val mutualFriends: Int = 0,
    val friendCount: Int = 0,
)

data class DiscoverData(
    val servers: List<UserServer> = emptyList(),
    val people: List<Person> = emptyList(),
    val groups: List<GroupInfo> = emptyList(),
    val dmRequests: List<DmRequest> = emptyList(),
)

data class GamesData(
    val presets: List<String> = emptyList(),
    val mine: List<String> = emptyList(),
    val playing: String? = null,
    val maxCustom: Int = 20,
)

fun JSONObject.toGamesData(): GamesData = GamesData(
    presets = stringArray("presets"),
    mine = stringArray("mine"),
    playing = nullableString("playing"),
    maxCustom = i("max_custom", 20),
)

data class QrLogin(
    val code: String = "",
    val qr: String = "",
    val expiresIn: Int = 120,
)

data class BotInfo(
    val id: String = "",
    val tag: String = "",
    val name: String = "",
    val avatar: String? = null,
    val token: String? = null,
    val createdAt: Long = 0L,
)

fun JSONObject.toBot(): BotInfo = BotInfo(
    id = s("id"),
    tag = s("tag"),
    name = s("name", s("tag")),
    avatar = nullableString("avatar"),
    token = nullableString("token"),
    createdAt = l("createdAt"),
)

data class BugHunterStatus(
    val status: String = "none",
    val isHunter: Boolean = false,
    val level: String? = null,
    val label: String? = null,
    val requestStatus: String? = null,
    val requestReason: String = "",
    val message: String = "",
    val stats: JSONObject? = null,
)

fun JSONObject.toBugHunterStatus(): BugHunterStatus {
    val req = optJSONObject("request")
    return BugHunterStatus(
        status = s("status", "none"),
        isHunter = b("isHunter"),
        level = nullableString("level"),
        label = nullableString("label"),
        requestStatus = req?.nullableString("status"),
        requestReason = req?.s("reason") ?: "",
        message = s("message"),
        stats = optJSONObject("stats"),
    )
}

data class GifItem(val id: String = "", val label: String = "", val preview: String = "")

fun JSONObject.toGif(): GifItem = GifItem(s("id"), s("label"), s("preview"))

data class InviteInfo(
    val code: String = "",
    val serverId: String = "",
    val name: String = "",
    val description: String = "",
    val memberCount: Int = 0,
    val isMember: Boolean = false,
    val status: String = "open",
)
