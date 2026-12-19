package app.openchat.mobile

import android.content.Context
import android.graphics.Color as AndroidColor
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.Color
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.util.UUID

enum class MainView { SERVER, FRIENDS, DISCOVER }

data class ChatTarget(val dm: Boolean, val id: String)

class AppState(context: Context) {
    private val prefs = context.getSharedPreferences("openchat_mobile", Context.MODE_PRIVATE)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    val deviceId: String = prefs.getString("device_id", null) ?: UUID.randomUUID().toString().also {
        prefs.edit().putString("device_id", it).apply()
    }

    // ---------- session / auth ----------
    var token by mutableStateOf(prefs.getString("token", "").orEmpty())
        private set
    var me by mutableStateOf(
        prefs.getString("user", null)?.let { runCatching { JSONObject(it).toUser() }.getOrNull() }
    )
        private set
    var booting by mutableStateOf(true)
        private set
    var accounts by mutableStateOf(loadAccounts())
        private set
    var needsPasswordChange by mutableStateOf(false)
    var authNotice by mutableStateOf<String?>(null)
    var toast by mutableStateOf<String?>(null)
        private set

    val api = ApiClient({ token }, { me?.id }, deviceId)

    private var pollJob: Job? = null
    private var qrJob: Job? = null
    private var toastJob: Job? = null

    // ---------- preferences ----------
    var accentColor by mutableStateOf(loadAccent(prefs.getString("accent", null)))
        private set
    var animationsEnabled by mutableStateOf(prefs.getBoolean("animations", true))
        private set
    private val recentEmojis = prefs.getString("recent_emojis", "😂,❤️,🔥,👍,😭,😎,🎉,👀")!!.split(",").filter { it.isNotBlank() }.toMutableList()

    private fun loadAccent(hex: String?): Color {
        if (hex.isNullOrBlank()) return Color(0xFF5865F2)
        return runCatching { Color(AndroidColor.parseColor(hex)) }.getOrDefault(Color(0xFF5865F2))
    }

    fun setAccent(color: Color) {
        accentColor = color
        val hex = String.format("#%06X", 0xFFFFFF and AndroidColor.rgb((color.red * 255).toInt(), (color.green * 255).toInt(), (color.blue * 255).toInt()))
        prefs.edit().putString("accent", hex).apply()
    }

    fun setAnimations(enabled: Boolean) {
        animationsEnabled = enabled
        prefs.edit().putBoolean("animations", enabled).apply()
    }

    fun pushRecentEmoji(emoji: String) {
        recentEmojis.remove(emoji)
        recentEmojis.add(0, emoji)
        while (recentEmojis.size > 24) recentEmojis.removeAt(recentEmojis.size - 1)
        prefs.edit().putString("recent_emojis", recentEmojis.joinToString(",")).apply()
    }

    // ---------- navigation / data ----------
    var view by mutableStateOf(MainView.SERVER)
    var activeServerId by mutableStateOf<String?>(null)
    var activeChannelId by mutableStateOf<String?>(null)
    var activeChat by mutableStateOf<ChatTarget?>(null)
        private set
    var dmPeer by mutableStateOf<User?>(null)

    var serverConfig by mutableStateOf(ServerConfig())
    var channels by mutableStateOf<List<Channel>>(emptyList())
    var userServers by mutableStateOf<List<UserServer>>(emptyList())
    val activeChannels: List<Channel>
        get() = if (activeServerId == null) channels else userServers.firstOrNull { it.id == activeServerId }?.channels.orEmpty()
    val activeServerName: String
        get() = if (activeServerId == null) serverConfig.name else userServers.firstOrNull { it.id == activeServerId }?.name ?: "Server"
    val selectedServer: UserServer?
        get() = userServers.firstOrNull { it.id == activeServerId }
    val selectedChannel: Channel?
        get() = activeChannels.firstOrNull { it.id == activeChannelId }

    var friends by mutableStateOf(FriendsData())
    var dmRequests by mutableStateOf<Pair<List<DmRequest>, List<DmRequest>>>(emptyList<DmRequest>() to emptyList())
    var members by mutableStateOf<List<User>>(emptyList())
    var groups by mutableStateOf<List<GroupInfo>>(emptyList())
    var discover by mutableStateOf(DiscoverData())
    var discoverLoading by mutableStateOf(false)
    var notifications by mutableStateOf<List<NotificationItem>>(emptyList())
    var userCache by mutableStateOf<Map<String, User>>(emptyMap())
    var profileUser by mutableStateOf<User?>(null)

    // ---------- chat ----------
    var messages by mutableStateOf<List<ChatMessage>>(emptyList())
    var olderMessages by mutableStateOf<List<ChatMessage>>(emptyList())
    var pendingMessages by mutableStateOf<List<ChatMessage>>(emptyList())
    var messagesLoading by mutableStateOf(false)
    var messagesError by mutableStateOf<String?>(null)
    var dmNeedsRequest by mutableStateOf(false)
    var latestHasMore by mutableStateOf(false)
    var olderHasMore by mutableStateOf(false)
    var loadingOlder by mutableStateOf(false)
    var sending by mutableStateOf(false)
    var replyTo by mutableStateOf<ChatMessage?>(null)
    var pendingAttachment by mutableStateOf<Attachment?>(null)
    var uploadStatus by mutableStateOf<String?>(null)
    val hasOlder: Boolean get() = if (olderMessages.isEmpty()) latestHasMore else olderHasMore

    // ---------- settings data ----------
    var bots by mutableStateOf<List<BotInfo>>(emptyList())
    var botsLoading by mutableStateOf(false)
    var games by mutableStateOf<GamesData?>(null)
    var gamesError by mutableStateOf<String?>(null)
    var gamesLoading by mutableStateOf(false)

    // QR login
    var qrCode by mutableStateOf<QrLogin?>(null)
    var qrState by mutableStateOf("waiting")
    var qrDevice by mutableStateOf("")
    var qrError by mutableStateOf<String?>(null)
    var qrBusy by mutableStateOf(false)
    var qrExpiresAt by mutableStateOf(0L)

    // Bug hunter / admin apply
    var bugHunter by mutableStateOf<BugHunterStatus?>(null)
    var bugHunterLoading by mutableStateOf(false)
    var bugHunterBusy by mutableStateOf(false)
    var adminApplyBusy by mutableStateOf(false)

    // ---------- lifecycle ----------
    init {
        scope.launch { restoreSession() }
    }

    fun showToast(message: String) {
        toast = message
        toastJob?.cancel()
        toastJob = scope.launch {
            delay(3000)
            if (toast == message) toast = null
        }
    }

    fun dismissToast() { toast = null }

    // ---------- saved accounts (switch without typing the password again) ----------
    private fun loadAccounts(): List<SavedAccount> {
        val raw = prefs.getString("accounts", null) ?: return emptyList()
        return runCatching {
            val arr = org.json.JSONArray(raw)
            (0 until arr.length()).mapNotNull { i ->
                val o = arr.optJSONObject(i) ?: return@mapNotNull null
                val t = o.optString("token")
                val u = o.optJSONObject("user")?.toUser() ?: return@mapNotNull null
                if (t.isBlank()) null else SavedAccount(t, u)
            }
        }.getOrDefault(emptyList())
    }

    private fun saveAccounts(list: List<SavedAccount>) {
        accounts = list
        val arr = org.json.JSONArray()
        list.forEach { a -> arr.put(JSONObject().put("token", a.token).put("user", userToJson(a.user))) }
        prefs.edit().putString("accounts", arr.toString()).apply()
    }

    private fun rememberAccount(t: String, u: User) {
        if (t.isBlank()) return
        saveAccounts(listOf(SavedAccount(t, u)) + accounts.filter { it.user.id != u.id && it.token != t })
    }

    fun switchAccount(token: String) {
        val acc = accounts.firstOrNull { it.token == token } ?: return
        pollJob?.cancel(); pollJob = null
        this.token = acc.token
        me = acc.user
        authNotice = null
        needsPasswordChange = acc.user.mustChangePassword
        rememberUsers(listOf(acc.user))
        persistSession()
        startSession()
    }

    fun addAnotherAccount() { clearSession() }

    private suspend fun net(block: () -> ApiResponse): ApiResponse = withContext(Dispatchers.IO) { block() }

    private fun persistSession() {
        prefs.edit().putString("token", token).putString("user", me?.let { userToJson(it).toString() }).apply()
    }

    private fun userToJson(u: User): JSONObject = JSONObject()
        .put("id", u.id).put("username", u.username).put("discriminator", u.discriminator)
        .put("displayName", u.displayName).put("avatar", u.avatar ?: JSONObject.NULL)
        .put("avatarOutline", u.avatarOutline).put("profileEffect", u.profileEffect)
        .put("banner", u.banner ?: JSONObject.NULL).put("bannerImage", u.bannerImage ?: JSONObject.NULL)
        .put("bio", u.bio).put("customStatus", u.customStatus).put("status", u.status)
        .put("playingGame", u.playingGame ?: JSONObject.NULL).put("createdAt", u.createdAt)
        .put("isOwner", u.isOwner).put("isAdmin", u.isAdmin).put("bugHunter", u.bugHunter ?: JSONObject.NULL)
        .put("hasPassword", u.hasPassword).put("mustChangePassword", u.mustChangePassword)
        .put("local", u.local).put("warnCount", u.warnCount).put("warnLevel", u.warnLevel)
        .put("lockedUntil", u.lockedUntil).put("mutedUntil", u.mutedUntil)

    private suspend fun restoreSession() {
        if (token.isBlank() || me == null) {
            booting = false
            return
        }
        val res = net { api.me() }
        if (res.success) {
            res.body.optJSONObject("user")?.toUser()?.let {
                me = it
                rememberUsers(listOf(it))
                persistSession()
            }
            startSession()
        } else if (res.status == 401 || res.status == 403) {
            authNotice = if (res.status == 403) res.message.ifBlank { "Your session is no longer valid. Sign in again." } else null
            clearSession()
        } else {
            // Network trouble: keep the cached account and try again when polling.
            me?.let { rememberUsers(listOf(it)) }
            startSession()
        }
        booting = false
    }

    private fun signIn(newToken: String, user: User) {
        token = newToken
        me = user
        authNotice = null
        needsPasswordChange = user.mustChangePassword
        rememberUsers(listOf(user))
        persistSession()
        rememberAccount(newToken, user)
        startSession()
    }

    private fun clearSession() {
        pollJob?.cancel(); pollJob = null
        clearQrLogin()
        token = ""
        me = null
        needsPasswordChange = false
        prefs.edit().remove("token").remove("user").apply()
        view = MainView.SERVER
        activeServerId = null
        activeChannelId = null
        activeChat = null
        dmPeer = null
        channels = emptyList()
        userServers = emptyList()
        friends = FriendsData()
        dmRequests = emptyList<DmRequest>() to emptyList()
        members = emptyList()
        groups = emptyList()
        discover = DiscoverData()
        notifications = emptyList()
        messages = emptyList()
        olderMessages = emptyList()
        pendingMessages = emptyList()
        userCache = emptyMap()
        profileUser = null
        replyTo = null
        pendingAttachment = null
        uploadStatus = null
        bots = emptyList()
        games = null
        qrCode = null
        bugHunter = null
        serverConfig = ServerConfig()
    }

    private fun startSession() {
        booting = false
        pollJob?.cancel()
        pollJob = scope.launch {
            refreshAll()
            var tick = 0
            while (isActive && token.isNotBlank()) {
                delay(2000)
                tick++
                refreshNotificationsSilent()
                if (activeChat != null) loadMessages(reset = false, silent = true)
                if (tick % 2 == 0) {
                    loadFriends(silent = true)
                    loadDmRequests(silent = true)
                    loadMembers(silent = true)
                }
                if (tick % 4 == 0) {
                    loadServers(silent = true)
                    loadChannels(silent = true)
                }
                if (tick % 15 == 0) {
                    loadServerConfig(silent = true)
                    refreshMeSilent()
                }
            }
        }
    }

    private suspend fun refreshAll() {
        loadServerConfig()
        loadChannels()
        loadServers()
        loadFriends()
        loadDmRequests()
        loadNotifications()
        loadGroups()
        refreshMeSilent()
    }

    private suspend fun refreshMeSilent() {
        if (token.isBlank()) return
        val res = net { api.me() }
        if (res.success) {
            res.body.optJSONObject("user")?.toUser()?.let {
                me = it
                rememberUsers(listOf(it))
                persistSession()
            }
        }
    }

    private fun rememberUsers(users: List<User>) {
        val add = users.filter { it.id.isNotBlank() }.associateBy { it.id }
        if (add.isNotEmpty()) userCache = userCache + add
    }

    fun findUser(id: String): User? {
        if (id.isBlank()) return null
        if (me?.id == id) return me
        return userCache[id]
            ?: friends.friends.firstOrNull { it.id == id }
            ?: friends.incoming.firstOrNull { it.id == id }
            ?: friends.outgoing.firstOrNull { it.id == id }
            ?: members.firstOrNull { it.id == id }
            ?: discover.people.firstOrNull { it.user.id == id }?.user
    }

    fun openProfile(user: User) {
        rememberUsers(listOf(user))
        profileUser = userCache[user.id] ?: user
    }

    fun closeProfile() { profileUser = null }

    // ---------- auth actions ----------
    suspend fun login(username: String, password: String): ApiResponse {
        val res = net { api.login(username, password) }
        if (res.success) {
            val t = res.body.s("token")
            val u = res.body.optJSONObject("user")?.toUser()
            if (t.isNotBlank() && u != null) {
                signIn(t, u)
                if (res.body.b("forcePasswordChange") || u.mustChangePassword) needsPasswordChange = true
            }
        }
        return res
    }

    suspend fun register(
        username: String, password: String, email: String, displayName: String, dob: String, acceptTerms: Boolean,
    ): ApiResponse {
        val res = net { api.register(username, password, email, displayName, dob, acceptTerms) }
        if (res.success && res.body.s("token").isNotBlank()) {
            val u = res.body.optJSONObject("user")?.toUser()
            if (u != null) signIn(res.body.s("token"), u)
        }
        return res
    }

    suspend fun verifyCode(challengeId: String, code: String): ApiResponse {
        val res = net { api.verifyCode(challengeId, code) }
        if (res.success) {
            val u = res.body.optJSONObject("user")?.toUser()
            if (u != null) signIn(res.body.s("token"), u)
        }
        return res
    }

    suspend fun resendCode(challengeId: String): ApiResponse = net { api.resendCode(challengeId) }

    suspend fun skipVerification(challengeId: String): ApiResponse {
        val res = net { api.skipVerification(challengeId) }
        if (res.success) {
            val u = res.body.optJSONObject("user")?.toUser()
            if (u != null) signIn(res.body.s("token"), u)
        }
        return res
    }

    suspend fun forgot(ident: String): ApiResponse = net { api.forgot(ident) }

    suspend fun resetPassword(challengeId: String, code: String, password: String): ApiResponse {
        val res = net { api.resetPassword(challengeId, code, password) }
        if (res.success) {
            val u = res.body.optJSONObject("user")?.toUser()
            if (u != null) signIn(res.body.s("token"), u)
        }
        return res
    }

    suspend fun localLogin(): ApiResponse {
        val res = net { api.localLogin() }
        if (res.success) {
            val u = res.body.optJSONObject("user")?.toUser()
            if (u != null) signIn(res.body.s("token"), u)
        }
        return res
    }

    suspend fun appeal(username: String, message: String): ApiResponse = net { api.appeal(username, message) }

    fun logout() {
        val oldToken = token
        scope.launch {
            if (oldToken.isNotBlank()) withContext(Dispatchers.IO) { api.logout() }
            clearSession()
        }
    }

    fun forceLocalLogout() { clearSession() }

    // ---------- loaders ----------
    suspend fun loadServerConfig(silent: Boolean = false) {
        if (token.isBlank()) return
        val res = net { api.serverConfig() }
        if (res.success) {
            res.body.optJSONObject("server")?.let { serverConfig = it.toServerConfig() }
            val owner = res.body.b("isOwner")
            me?.let { if (it.isOwner != owner) { me = it.copy(isOwner = owner); persistSession() } }
        }
    }

    suspend fun saveServerConfig(name: String, description: String, welcome: String): ApiResponse {
        val res = net { api.patchServerConfig(JSONObject().put("name", name).put("description", description).put("welcomeMessage", welcome)) }
        if (res.success) {
            res.body.optJSONObject("server")?.let { serverConfig = it.toServerConfig() }
            showToast("Server settings saved")
        }
        return res
    }

    suspend fun loadChannels(silent: Boolean = false) {
        if (token.isBlank()) return
        val res = net { api.channels() }
        if (res.success) {
            val list = res.body.arrayObjects("channels").map { it.toChannel() }
            val owner = res.body.b("isOwner")
            me?.let { if (it.isOwner != owner) { me = it.copy(isOwner = owner) } }
            if (list != channels) channels = list
            if (activeServerId == null && (activeChannelId == null || channels.none { it.id == activeChannelId })) {
                activeChannelId = channels.firstOrNull()?.id
            }
        } else if (!silent && res.status == 401) {
            forceLocalLogout()
        }
    }

    suspend fun loadServers(silent: Boolean = false) {
        if (token.isBlank()) return
        val res = net { api.servers() }
        if (res.success) {
            val list = res.body.arrayObjects("servers").map { it.toUserServer() }
            if (list != userServers) userServers = list
            val srvId = activeServerId
            if (srvId != null) {
                val srv = list.firstOrNull { it.id == srvId }
                if (srv == null) {
                    if (!silent) showToast("That server is no longer available.")
                    activeServerId = null
                    activeChannelId = channels.firstOrNull()?.id
                    activeChat = null
                } else if (activeChannelId == null || srv.channels.none { it.id == activeChannelId }) {
                    activeChannelId = srv.channels.firstOrNull()?.id
                }
            }
        }
    }

    suspend fun loadFriends(silent: Boolean = false) {
        if (token.isBlank()) return
        val res = net { api.friends() }
        if (res.success) {
            val data = FriendsData(
                friends = res.body.arrayObjects("friends").map { it.toUser() },
                incoming = res.body.arrayObjects("incoming").map { it.toUser() },
                outgoing = res.body.arrayObjects("outgoing").map { it.toUser() },
            )
            if (data != friends) friends = data
            rememberUsers(data.friends + data.incoming + data.outgoing)
        }
    }

    suspend fun loadDmRequests(silent: Boolean = false) {
        if (token.isBlank() || me?.local == true) return
        val res = net { api.dmRequests() }
        if (res.success) {
            val incoming = res.body.arrayObjects("incoming").map { it.toDmRequest() }
            val outgoing = res.body.arrayObjects("outgoing").map { it.toDmRequest() }
            val next = incoming to outgoing
            if (next != dmRequests) dmRequests = next
            rememberUsers(incoming.mapNotNull { it.from })
        }
    }

    suspend fun loadMembers(silent: Boolean = false) {
        if (token.isBlank() || view != MainView.SERVER) return
        val srv = activeServerId
        val res = net { api.members(srv) }
        if (res.success && srv == activeServerId) {
            val list = res.body.arrayObjects("members").map { it.toUser() }
            if (list != members) members = list
            rememberUsers(list)
        }
    }

    suspend fun loadGroups() {
        if (token.isBlank()) return
        val res = net { api.groups() }
        if (res.success) {
            val list = res.body.arrayObjects("groups").map { it.toGroupInfo() }
            if (list != groups) groups = list
        }
    }

    suspend fun refreshDiscover() {
        discoverLoading = true
        val res = net { api.discover() }
        discoverLoading = false
        if (res.success) {
            val people = res.body.arrayObjects("people").map {
                Person(user = it.toUser(), friendState = it.s("friendState", "none"), mutualFriends = it.i("mutualFriends"), friendCount = it.i("friendCount"))
            }
            val data = DiscoverData(
                servers = res.body.arrayObjects("servers").map { it.toUserServer() },
                people = people,
                groups = res.body.arrayObjects("groups").map { it.toGroupInfo() },
                dmRequests = res.body.arrayObjects("dmRequests").map { it.toDmRequest() },
            )
            discover = data
            rememberUsers(people.map { it.user })
            dmRequests = data.dmRequests to dmRequests.second
        } else {
            showToast(res.message)
        }
    }

    // ---------- notifications ----------
    suspend fun loadNotifications() {
        if (token.isBlank()) return
        val res = net { api.notifications() }
        if (res.success) applyNotifications(res.body.arrayObjects("notifications").map { it.toNotification() })
    }

    private suspend fun refreshNotificationsSilent() {
        if (token.isBlank()) return
        val res = net { api.notifications() }
        if (res.success) applyNotifications(res.body.arrayObjects("notifications").map { it.toNotification() })
    }

    private suspend fun applyNotifications(list: List<NotificationItem>) {
        val target = activeChat
        val next = list.toMutableList()
        if (target != null) {
            val toMark = next.filter { !it.read && isForTarget(it, target) }
            if (toMark.isNotEmpty()) {
                for (n in toMark) {
                    next[next.indexOf(n)] = n.copy(read = true)
                    net { api.patchNotification(n.id, JSONObject().put("read", true)) }
                }
            }
        }
        if (next != notifications) notifications = next
        rememberUsers(list.mapNotNull { it.actor })
    }

    private fun isForTarget(n: NotificationItem, target: ChatTarget): Boolean {
        return if (target.dm) n.targetView == "dm" && n.targetDm == target.id
        else n.targetView == "server" && n.targetChannel == target.id
    }

    fun unreadChannelCount(channelId: String): Int =
        notifications.count { !it.read && it.targetView == "server" && it.targetChannel == channelId }

    fun unreadDmCount(userId: String): Int =
        notifications.count { !it.read && it.targetView == "dm" && it.targetDm == userId }

    suspend fun markNotificationRead(n: NotificationItem) {
        if (n.read) return
        notifications = notifications.map { if (it.id == n.id) it.copy(read = true) else it }
        val res = net { api.patchNotification(n.id, JSONObject().put("read", true)) }
        if (!res.success) showToast(res.message)
    }

    suspend fun toggleNotificationImportant(n: NotificationItem) {
        val newValue = !n.important
        notifications = notifications.map { if (it.id == n.id) it.copy(important = newValue) else it }
        val res = net { api.patchNotification(n.id, JSONObject().put("important", newValue)) }
        if (!res.success) {
            notifications = notifications.map { if (it.id == n.id) it.copy(important = n.important) else it }
            showToast(res.message)
        }
    }

    suspend fun deleteNotification(n: NotificationItem) {
        val old = notifications
        notifications = notifications.filterNot { it.id == n.id }
        val res = net { api.deleteNotification(n.id) }
        if (!res.success) { notifications = old; showToast(res.message) }
    }

    suspend fun markAllNotificationsRead() {
        val old = notifications
        notifications = notifications.map { it.copy(read = true) }
        val res = net { api.readAllNotifications() }
        if (!res.success) { notifications = old; showToast(res.message) }
    }

    suspend fun clearNotifications() {
        val old = notifications
        notifications = emptyList()
        val res = net { api.clearNotifications() }
        if (!res.success) { notifications = old; showToast(res.message) }
    }

    suspend fun openNotification(n: NotificationItem): Boolean {
        markNotificationRead(n)
        return when (n.targetView) {
            "dm" -> {
                val id = n.targetDm ?: return false
                openDmById(id); true
            }
            "server" -> {
                val channel = n.targetChannel ?: return false
                val serverId = n.targetServer ?: channel.substringBefore(":", "")
                if (serverId.isNotBlank() && serverId.startsWith("srv-")) {
                    activeServerId = userServers.firstOrNull { it.id == serverId }?.id ?: serverId
                } else {
                    activeServerId = null
                }
                view = MainView.SERVER
                val ch = activeChannels.firstOrNull { it.id == channel }
                activeChannelId = channel
                if (ch != null || serverId.isBlank()) openChannelInternal(channel) else { activeChat = null }
                true
            }
            "group" -> { view = MainView.DISCOVER; activeChat = null; true }
            "admin" -> false
            else -> { view = MainView.FRIENDS; activeChat = null; true }
        }
    }

    // ---------- navigation ----------
    fun selectHome(newView: MainView) {
        view = newView
        activeChat = null
        replyTo = null
        pendingAttachment = null
        uploadStatus = null
        if (newView == MainView.SERVER && activeServerId == null) {
            if (activeChannelId == null) activeChannelId = channels.firstOrNull()?.id
        }
        if (newView != MainView.SERVER) {
            // Keep server selection for later, but home content is shown.
        }
        scope.launch {
            if (newView == MainView.DISCOVER) refreshDiscover()
            if (newView == MainView.SERVER) loadMembers(silent = true)
        }
    }

    fun selectServer(id: String?) {
        activeServerId = id
        activeChannelId = if (id == null) channels.firstOrNull()?.id else userServers.firstOrNull { it.id == id }?.channels?.firstOrNull()?.id
        view = MainView.SERVER
        activeChat = null
        replyTo = null
        pendingAttachment = null
        uploadStatus = null
        members = emptyList()
        scope.launch { loadMembers(silent = true) }
    }

    fun openChannel(channelId: String) {
        openChannelInternal(channelId)
    }

    private fun openChannelInternal(channelId: String) {
        view = MainView.SERVER
        activeChannelId = channelId
        val target = ChatTarget(dm = false, id = channelId)
        if (activeChat == target) return
        activeChat = target
        resetChatState()
        scope.launch { loadMessages(reset = true) }
    }

    fun openDm(user: User) {
        rememberUsers(listOf(user))
        dmPeer = user
        view = MainView.FRIENDS
        val target = ChatTarget(dm = true, id = user.id)
        if (activeChat == target) return
        activeChat = target
        resetChatState()
        scope.launch { loadMessages(reset = true) }
    }

    fun openDmById(id: String) {
        val user = findUser(id) ?: User(id = id, username = "Direct message")
        openDm(user)
    }

    fun closeChat() {
        activeChat = null
        replyTo = null
        pendingAttachment = null
        uploadStatus = null
        pendingMessages = emptyList()
        messages = emptyList()
        olderMessages = emptyList()
        messagesError = null
        dmNeedsRequest = false
        scope.launch {
            loadFriends(silent = true)
            loadDmRequests(silent = true)
            refreshNotificationsSilent()
        }
    }

    private fun resetChatState() {
        messages = emptyList()
        olderMessages = emptyList()
        pendingMessages = emptyList()
        messagesLoading = true
        messagesError = null
        dmNeedsRequest = false
        latestHasMore = false
        olderHasMore = false
        loadingOlder = false
        replyTo = null
        pendingAttachment = null
        uploadStatus = null
    }

    // ---------- messages ----------
    private fun messageSignature(list: List<ChatMessage>): String = list.joinToString("|") {
        "${it.id}:${it.editedAt}:${it.pinned}:${it.content}:${it.reactions}:${it.seenBy}"
    }

    suspend fun loadMessages(reset: Boolean = false, silent: Boolean = false) {
        val target = activeChat ?: return
        if (reset) {
            messages = emptyList()
            olderMessages = emptyList()
            pendingMessages = emptyList()
            messagesError = null
            dmNeedsRequest = false
            latestHasMore = false
            olderHasMore = false
            messagesLoading = true
        }
        val res = net { if (target.dm) api.dmMessages(target.id) else api.messages(target.id) }
        if (activeChat != target) return
        if (res.success) {
            val list = res.body.arrayObjects("messages").map { it.toMessage() }
            rememberUsers(list.map { it.author })
            val sig = messageSignature(list)
            val prevSig = messageSignature(messages)
            if (reset || sig != prevSig) {
                messages = list
                if (olderMessages.isEmpty()) latestHasMore = res.body.b("hasMore")
            }
            messagesLoading = false
            messagesError = null
            dmNeedsRequest = false
            if (target.dm && dmPeer?.id != target.id) {
                dmPeer = findUser(target.id) ?: User(id = target.id, username = "Direct message")
            }
        } else {
            messagesLoading = false
            if (target.dm && res.status == 403) {
                dmNeedsRequest = true
                messagesError = null
                if (dmPeer?.id != target.id) dmPeer = findUser(target.id) ?: dmPeer
            } else if (!silent || messages.isEmpty()) {
                messagesError = res.message
            }
        }
    }

    suspend fun loadOlderMessages() {
        val target = activeChat ?: return
        if (loadingOlder || !hasOlder) return
        val oldest = (olderMessages.firstOrNull() ?: messages.firstOrNull()) ?: return
        loadingOlder = true
        val res = net { if (target.dm) api.dmMessages(target.id, oldest.ts) else api.messages(target.id, oldest.ts) }
        if (activeChat != target) { loadingOlder = false; return }
        if (res.success) {
            val have = (olderMessages + messages).map { it.id }.toSet()
            val older = res.body.arrayObjects("messages").map { it.toMessage() }.filter { it.id !in have }
            olderMessages = older + olderMessages
            rememberUsers(older.map { it.author })
            val more = res.body.b("hasMore")
            if (olderMessages.isEmpty()) latestHasMore = more else olderHasMore = more
        } else {
            showToast(res.message)
        }
        loadingOlder = false
    }

    suspend fun sendMessage(content: String, attachment: Attachment?): Boolean {
        val target = activeChat ?: return false
        val text = content.trim()
        if ((text.isEmpty() && attachment == null) || sending) return false
        val currentMe = me ?: return false
        val reply = replyTo
        val tempId = "pending-${System.currentTimeMillis()}"
        val temp = ChatMessage(
            id = tempId,
            ts = System.currentTimeMillis(),
            content = text,
            author = currentMe,
            replyTo = reply?.let { ReplyRef(it.id, it.author.username, it.content) },
            attachment = attachment,
            seenBy = listOfNotNull(currentMe.id),
        )
        pendingMessages = pendingMessages + temp
        sending = true
        val res = net {
            if (target.dm) api.sendDm(target.id, text, attachment, reply?.id)
            else api.sendMessage(target.id, text, attachment, reply?.id)
        }
        pendingMessages = pendingMessages.filterNot { it.id == tempId }
        sending = false
        if (res.success) {
            pendingAttachment = null
            uploadStatus = null
            replyTo = null
            if (res.body.b("dmRequestSent")) {
                dmNeedsRequest = true
                showToast(res.body.s("message", "DM request sent. They need to accept it before you can chat."))
            } else {
                loadMessages(reset = true)
            }
            return true
        }
        showToast(res.message)
        return false
    }

    suspend fun uploadAttachment(name: String, mime: String, bytes: ByteArray): Attachment? {
        uploadStatus = "Uploading $name…"
        val res = net { api.uploadAttachment(name, mime, bytes) }
        if (res.success) {
            val att = res.body.optJSONObject("attachment")?.toAttachment()
            if (att != null) {
                pendingAttachment = att
                uploadStatus = "Ready to send: ${att.name} · ${formatBytes(att.size)}"
                return att
            }
        }
        uploadStatus = null
        showToast(res.message.ifBlank { "Upload failed." })
        return null
    }

    fun clearPendingAttachment() {
        pendingAttachment = null
        uploadStatus = null
    }

    suspend fun sendGif(gif: GifItem): Boolean {
        val target = activeChat ?: return false
        val res = net { api.giphySend(gif.id) }
        if (!res.success) { showToast(res.message); return false }
        val att = res.body.optJSONObject("attachment")?.toAttachment() ?: return false
        val ok = sendMessage("", att)
        if (ok) pushRecentEmoji("GIF")
        return ok
    }

    suspend fun reactToMessage(m: ChatMessage, emoji: String): ChatMessage? {
        val target = activeChat ?: return null
        val res = net {
            if (target.dm) api.patchDm(m.id, target.id, JSONObject().put("reaction", emoji))
            else api.patchMessage(m.id, target.id, JSONObject().put("reaction", emoji))
        }
        if (res.success) {
            val updated = res.body.optJSONObject("message")?.toMessage()
            if (updated != null) {
                messages = messages.map { if (it.id == updated.id) updated else it }
                return updated
            }
        } else showToast(res.message)
        return null
    }

    suspend fun editMessage(m: ChatMessage, newContent: String): Boolean {
        val target = activeChat ?: return false
        val text = newContent.trim()
        if (text.isEmpty()) return false
        val res = net {
            if (target.dm) api.patchDm(m.id, target.id, JSONObject().put("content", text))
            else api.patchMessage(m.id, target.id, JSONObject().put("content", text))
        }
        if (res.success) {
            val updated = res.body.optJSONObject("message")?.toMessage()
            if (updated != null) messages = messages.map { if (it.id == updated.id) updated else it }
            showToast("Message edited")
            return true
        }
        showToast(res.message); return false
    }

    suspend fun deleteMessage(m: ChatMessage): Boolean {
        val target = activeChat ?: return false
        val res = net { if (target.dm) api.deleteDm(m.id, target.id) else api.deleteMessage(m.id, target.id) }
        if (res.success) {
            messages = messages.filterNot { it.id == m.id }
            return true
        }
        showToast(res.message); return false
    }

    suspend fun togglePin(m: ChatMessage): Boolean {
        val target = activeChat ?: return false
        val newValue = !m.pinned
        val res = net {
            if (target.dm) api.patchDm(m.id, target.id, JSONObject().put("pinned", newValue))
            else api.patchMessage(m.id, target.id, JSONObject().put("pinned", newValue))
        }
        if (res.success) {
            val updated = res.body.optJSONObject("message")?.toMessage()
            if (updated != null) messages = messages.map { if (it.id == updated.id) updated else it }
            showToast(if (newValue) "Message pinned" else "Message unpinned")
            return true
        }
        showToast(res.message); return false
    }

    suspend fun saveMessage(m: ChatMessage): Boolean {
        val target = activeChat ?: return false
        val res = net { api.saveMessage(m.id, if (target.dm) null else target.id, if (target.dm) target.id else null) }
        if (res.success) showToast(if (res.body.b("saved")) "Message saved" else "Removed from saved messages")
        else showToast(res.message)
        return res.success
    }

    suspend fun reportMessage(m: ChatMessage, reason: String): Boolean {
        val target = activeChat ?: return false
        val res = net { api.reportMessage(m.id, if (target.dm) null else target.id, if (target.dm) target.id else null, reason) }
        if (res.success) showToast("Report sent to the owner")
        else showToast(res.message)
        return res.success
    }

    // ---------- friends / DM requests ----------
    suspend fun addFriend(username: String): ApiResponse {
        val res = net { api.addFriend(username) }
        if (res.success) loadFriends(silent = true)
        return res
    }

    suspend fun acceptFriend(id: String) {
        val res = net { api.acceptFriend(id) }
        if (res.success) loadFriends(silent = true) else showToast(res.message)
    }

    suspend fun removeFriend(id: String) {
        val res = net { api.removeFriend(id) }
        if (res.success) loadFriends(silent = true) else showToast(res.message)
    }

    suspend fun acceptDmRequest(fromId: String) {
        val res = net { api.acceptDmRequest(fromId) }
        if (res.success) {
            loadDmRequests(silent = true)
            loadFriends(silent = true)
            loadNotifications()
            showToast("DM request accepted")
        } else showToast(res.message)
    }

    suspend fun declineDmRequest(fromId: String) {
        val res = net { api.declineDmRequest(fromId) }
        if (res.success) loadDmRequests(silent = true) else showToast(res.message)
    }

    // ---------- servers / discover / groups ----------
    suspend fun createServer(name: String, description: String): ApiResponse {
        val res = net { api.createServer(name, description) }
        if (res.success) {
            loadServers(silent = true)
            res.body.optJSONObject("server")?.toUserServer()?.let { selectServer(it.id) }
        }
        return res
    }

    suspend fun joinServer(id: String) {
        val res = net { api.joinServer(id) }
        if (res.success) {
            loadServers(silent = true)
            selectServer(id)
            showToast("Joined the server")
        } else showToast(res.message)
    }

    suspend fun leaveServer(id: String) {
        val res = net { api.leaveServer(id) }
        if (res.success) {
            if (activeServerId == id) selectServer(null)
            loadServers(silent = true)
            showToast("Left the server")
        } else showToast(res.message)
    }

    suspend fun deleteServer(id: String) {
        val res = net { api.deleteServer(id) }
        if (res.success) {
            if (activeServerId == id) selectServer(null)
            loadServers(silent = true)
            showToast("Server deleted")
        } else showToast(res.message)
    }

    suspend fun updateServer(id: String, name: String, description: String): ApiResponse {
        val res = net { api.updateServer(id, JSONObject().put("name", name).put("description", description)) }
        if (res.success) {
            loadServers(silent = true)
            showToast("Server saved")
        }
        return res
    }

    suspend fun updateServerIcon(id: String, icon: String?): ApiResponse {
        val srv = userServers.firstOrNull { it.id == id }
        val body = JSONObject().put("name", srv?.name ?: "").put("description", srv?.description ?: "")
            .put("icon", icon ?: JSONObject.NULL)
        val res = net { api.updateServer(id, body) }
        if (res.success) {
            loadServers(silent = true)
            showToast(if (icon == null) "Server picture removed" else "Server picture updated")
        }
        return res
    }

    suspend fun createInvite(serverId: String): ApiResponse = net { api.createInvite(serverId) }

    suspend fun lookupInvite(code: String): ApiResponse = net { api.lookupInvite(code) }

    suspend fun joinInvite(code: String): ApiResponse {
        val res = net { api.joinInvite(code) }
        if (res.success) {
            loadServers(silent = true)
            val sid = res.body.s("serverId")
            if (sid.isNotBlank() && sid != "main") selectServer(sid)
            showToast(if (res.body.b("already")) "You are already in that server" else "Joined the server")
        }
        return res
    }

    suspend fun createGroup(name: String, description: String): ApiResponse {
        val res = net { api.createGroup(name, description, emptyList()) }
        if (res.success) loadGroups()
        return res
    }

    suspend fun deleteGroup(id: String) {
        val res = net { api.deleteGroup(id) }
        if (res.success) loadGroups() else showToast(res.message)
    }

    // ---------- profile / settings ----------
    suspend fun updateProfile(displayName: String, bio: String, customStatus: String, banner: String?): ApiResponse {
        val body = JSONObject().put("displayName", displayName).put("bio", bio).put("customStatus", customStatus.trim())
        if (banner.isNullOrBlank()) body.put("banner", JSONObject.NULL) else body.put("banner", banner)
        val res = net { api.patchProfile(body) }
        if (res.success) {
            res.body.optJSONObject("user")?.toUser()?.let {
                me = it
                rememberUsers(listOf(it))
                persistSession()
                showToast("Profile saved")
            }
        }
        return res
    }

    suspend fun updateUsername(username: String): ApiResponse {
        val res = net { api.patchProfile(JSONObject().put("username", username)) }
        if (res.success) {
            res.body.optJSONObject("user")?.toUser()?.let {
                me = it
                rememberUsers(listOf(it))
                persistSession()
                showToast("Username updated")
            }
        }
        return res
    }

    suspend fun updateAvatar(dataUrl: String?): ApiResponse {
        val res = net { api.uploadAvatar(dataUrl) }
        if (res.success) {
            res.body.optJSONObject("user")?.toUser()?.let {
                me = it
                rememberUsers(listOf(it))
                persistSession()
                showToast(if (dataUrl == null) "Avatar removed" else "Avatar updated")
            }
        } else showToast(res.message)
        return res
    }

    suspend fun updateBanner(dataUrl: String?): ApiResponse {
        val res = net { api.uploadBanner(dataUrl) }
        if (res.success) {
            res.body.optJSONObject("user")?.toUser()?.let {
                me = it
                rememberUsers(listOf(it))
                persistSession()
                showToast(if (dataUrl == null) "Banner image removed" else "Banner updated")
            }
        } else showToast(res.message)
        return res
    }

    suspend fun updateAvatarRing(value: String): ApiResponse {
        val res = net { api.patchProfile(JSONObject().put("avatarOutline", value)) }
        if (res.success) {
            res.body.optJSONObject("user")?.toUser()?.let {
                me = it
                rememberUsers(listOf(it))
                persistSession()
                showToast("Profile picture ring updated")
            }
        } else showToast(res.message)
        return res
    }

    suspend fun updateProfileEffect(value: String): ApiResponse {
        val res = net { api.patchProfile(JSONObject().put("profileEffect", value)) }
        if (res.success) {
            res.body.optJSONObject("user")?.toUser()?.let {
                me = it
                rememberUsers(listOf(it))
                persistSession()
                showToast("Profile effect updated")
            }
        } else showToast(res.message)
        return res
    }

    suspend fun setStatus(status: String): ApiResponse {
        val res = net { api.patchProfile(JSONObject().put("status", status)) }
        if (res.success) {
            res.body.optJSONObject("user")?.toUser()?.let {
                me = it
                rememberUsers(listOf(it))
                persistSession()
            }
        } else showToast(res.message)
        return res
    }

    suspend fun changePassword(current: String, next: String): ApiResponse {
        val res = net { api.changePassword(current, next) }
        if (res.success) {
            needsPasswordChange = false
            me?.let { me = it.copy(mustChangePassword = false, hasPassword = true); persistSession() }
        }
        return res
    }

    suspend fun logoutOthers(): ApiResponse {
        val res = net { api.logoutOthers() }
        if (res.success) showToast("Signed out of other devices")
        return res
    }

    suspend fun deleteAccount(password: String): ApiResponse {
        val res = net { api.deleteAccount(password) }
        if (res.success) clearSession()
        return res
    }

    // ---------- bots ----------
    suspend fun loadBots() {
        if (botsLoading) return
        botsLoading = true
        val res = net { api.bots() }
        botsLoading = false
        if (res.success) bots = res.body.arrayObjects("bots").map { it.toBot() } else showToast(res.message)
    }

    suspend fun createBot(tag: String, name: String): ApiResponse {
        val res = net { api.createBot(tag, name) }
        if (res.success) loadBots()
        return res
    }

    suspend fun regenerateBotToken(id: String) {
        val res = net { api.regenerateBotToken(id) }
        if (res.success) {
            res.body.optJSONObject("bot")?.toBot()?.let { updated -> bots = bots.map { if (it.id == id) updated else it } }
            showToast("New bot token created")
        } else showToast(res.message)
    }

    suspend fun deleteBot(id: String) {
        val res = net { api.deleteBot(id) }
        if (res.success) bots = bots.filterNot { it.id == id } else showToast(res.message)
    }

    // ---------- games ----------
    suspend fun loadGames() {
        if (gamesLoading) return
        gamesLoading = true
        gamesError = null
        val res = net { api.games() }
        gamesLoading = false
        if (res.success) {
            val data = res.body.toGamesData()
            games = data
            me?.let { if (it.playingGame != data.playing) me = it.copy(playingGame = data.playing) }
        } else {
            gamesError = res.message.ifBlank { "Could not load game activity." }
        }
    }

    suspend fun addGame(name: String): ApiResponse {
        val res = net { api.addCustomGame(name) }
        if (res.success) { games = res.body.toGamesData(); gamesError = null } else showToast(res.message)
        return res
    }

    suspend fun removeGame(name: String) {
        val res = net { api.removeCustomGame(name) }
        if (res.success) {
            val data = res.body.toGamesData()
            games = data
            me?.let { me2 -> if (me2.playingGame != data.playing) { me = me2.copy(playingGame = data.playing); persistSession() } }
        } else showToast(res.message)
    }

    suspend fun playGame(name: String?) {
        val res = net { api.playGame(name) }
        if (res.success) {
            val data = res.body.toGamesData()
            games = data
            gamesError = null
            me?.let { me = it.copy(playingGame = data.playing); persistSession() }
        } else showToast(res.message)
    }

    // ---------- QR login ----------
    suspend fun createQrLogin() {
        clearQrLogin()
        qrError = null
        qrState = "loading"
        val res = net { api.createQrLogin() }
        if (res.success) {
            val code = res.body.s("code")
            val qr = res.body.s("qr")
            val expires = res.body.i("expires_in", 120)
            qrCode = QrLogin(code, qr, expires)
            qrExpiresAt = System.currentTimeMillis() + expires * 1000L
            qrState = "waiting"
            qrDevice = ""
            startQrPolling(code)
        } else {
            qrState = "error"
            qrError = res.message.ifBlank { "Could not create a phone login code." }
        }
    }

    private fun startQrPolling(code: String) {
        qrJob?.cancel()
        qrJob = scope.launch {
            while (isActive) {
                delay(1500)
                if (qrCode?.code != code) break
                if (qrState in listOf("approved", "denied", "expired", "error")) break
                if (System.currentTimeMillis() >= qrExpiresAt) { qrState = "expired"; break }
                val res = net { api.qrLoginStatus(code) }
                if (qrCode?.code != code) break
                if (res.success) {
                    val st = res.body.s("state", "waiting")
                    if (st == "scanned") {
                        qrState = "scanned"
                        qrDevice = res.body.s("device")
                    } else if (st == "denied" || st == "expired") {
                        qrState = st
                        break
                    }
                } else if (res.status == 410) {
                    qrState = "expired"
                    break
                }
            }
        }
    }

    fun clearQrLogin() {
        qrJob?.cancel(); qrJob = null
        qrCode = null
        qrState = "waiting"
        qrDevice = ""
        qrError = null
        qrBusy = false
        qrExpiresAt = 0L
    }

    suspend fun respondQrLogin(approve: Boolean) {
        val code = qrCode?.code ?: return
        if (qrBusy) return
        qrBusy = true
        val res = net { api.respondQrLogin(code, approve) }
        qrBusy = false
        if (res.success) {
            qrState = if (approve) "approved" else "denied"
            showToast(if (approve) "Phone login approved" else "Phone login denied")
        } else {
            showToast(res.message)
            if (res.status == 410 || res.status == 409) qrState = "expired"
        }
    }

    // ---------- bug hunter / admin apply ----------
    suspend fun loadBugHunter() {
        if (bugHunterLoading) return
        bugHunterLoading = true
        val res = net { api.bugHunterStatus() }
        bugHunterLoading = false
        if (res.success) bugHunter = res.body.toBugHunterStatus() else showToast(res.message)
    }

    suspend fun applyBugHunter(reason: String): ApiResponse {
        if (bugHunterBusy) return ApiResponse(false, 0, JSONObject().put("message", "Please wait."))
        bugHunterBusy = true
        val res = net { api.applyBugHunter(reason) }
        bugHunterBusy = false
        if (res.success) { loadBugHunter(); showToast(res.body.s("message", "Application sent.")) } else showToast(res.message)
        return res
    }

    suspend fun submitBugReport(title: String, details: String): ApiResponse {
        if (bugHunterBusy) return ApiResponse(false, 0, JSONObject().put("message", "Please wait."))
        bugHunterBusy = true
        val res = net { api.submitBugReport(title, details) }
        bugHunterBusy = false
        if (res.success) showToast("Bug report sent") else showToast(res.message)
        return res
    }

    suspend fun applyAdmin(why: String): ApiResponse {
        if (adminApplyBusy) return ApiResponse(false, 0, JSONObject().put("message", "Please wait."))
        adminApplyBusy = true
        val res = net { api.applyAdmin(why) }
        adminApplyBusy = false
        if (res.success) showToast(res.body.s("message", "Application sent.")) else showToast(res.message)
        return res
    }

    // ---------- channel management ----------
    suspend fun createChannel(name: String, cat: String): ApiResponse {
        val res = net { api.createChannel(name, cat) }
        if (res.success) {
            channels = res.body.arrayObjects("channels").map { it.toChannel() }
            showToast("Channel created")
        }
        return res
    }

    suspend fun updateChannel(id: String, name: String, cat: String): ApiResponse {
        val res = net { api.updateChannel(id, JSONObject().put("name", name).put("cat", cat)) }
        if (res.success) {
            channels = res.body.arrayObjects("channels").map { it.toChannel() }
            showToast("Channel updated")
        }
        return res
    }

    suspend fun deleteChannel(id: String) {
        val res = net { api.deleteChannel(id) }
        if (res.success) {
            channels = res.body.arrayObjects("channels").map { it.toChannel() }
            if (activeChannelId == id) activeChannelId = channels.firstOrNull()?.id
            if (activeChat?.id == id) closeChat()
            showToast("Channel removed")
        } else showToast(res.message)
    }
}

fun formatBytes(bytes: Long): String {
    if (bytes <= 0) return "0 B"
    val units = arrayOf("B", "KB", "MB", "GB")
    var value = bytes.toDouble()
    var idx = 0
    while (value >= 1024 && idx < units.lastIndex) { value /= 1024; idx++ }
    return if (idx == 0) "${value.toInt()} ${units[idx]}" else String.format(java.util.Locale.US, "%.1f %s", value, units[idx])
}
