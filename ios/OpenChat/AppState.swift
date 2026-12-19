import SwiftUI
import Combine
import Foundation

enum MainTab { case home, notifications, settings }
enum HomeMode { case server, friends, discover }

struct RegisterOutcome {
    let error: String?
    let challengeId: String?
    let maskedEmail: String
}

@MainActor
final class AppState: ObservableObject {
    // ---------- session ----------
    @Published var booting = true
    @Published var token = ""
    @Published var me: User? = nil

    // ---------- preferences ----------
    @Published var accentHex = "#5865F2"
    @Published var tab: MainTab = .home
    @Published var view: HomeMode = .server

    // ---------- navigation / data ----------
    @Published var serverConfig = ServerConfig()
    @Published var channels: [Channel] = []
    @Published var userServers: [UserServer] = []
    @Published var activeServerId: String? = nil
    @Published var activeChannelId: String? = nil
    @Published var activeChat: ChatTarget? = nil

    @Published var friends: [User] = []
    @Published var incoming: [User] = []
    @Published var outgoing: [User] = []
    @Published var notifications: [NotificationItem] = []
    @Published var discoverServers: [UserServer] = []
    @Published var discoverLoaded = false

    // ---------- chat ----------
    @Published var messages: [ChatMessage] = []
    @Published var pendingMessages: [ChatMessage] = []
    @Published var messagesLoading = false
    @Published var messagesError: String? = nil
    @Published var dmNeedsRequest = false
    @Published var sending = false

    // ---------- toast ----------
    @Published var toast: String? = nil

    let api: ApiClient
    private let defaults = UserDefaults.standard
    private var pollTask: Task<Void, Never>? = nil
    private var toastTask: Task<Void, Never>? = nil

    var accent: Color { Color(hexString: accentHex) }

    var activeChannels: [Channel] {
        if let id = activeServerId {
            return userServers.first(where: { $0.id == id })?.channels ?? []
        }
        return channels
    }

    var activeServerName: String {
        if let id = activeServerId, let srv = userServers.first(where: { $0.id == id }) {
            return srv.name
        }
        return serverConfig.name
    }

    var activeServerDescription: String {
        if let id = activeServerId, let srv = userServers.first(where: { $0.id == id }) {
            return srv.description
        }
        return serverConfig.description
    }

    var unreadCount: Int { notifications.filter { !$0.read }.count }

    func unreadChannelCount(_ channelId: String) -> Int {
        notifications.filter { !$0.read && $0.targetView == "server" && $0.targetChannel == channelId }.count
    }

    func unreadDmCount(_ userId: String) -> Int {
        notifications.filter { !$0.read && $0.targetView == "dm" && $0.targetDm == userId }.count
    }

    init() {
        let savedDevice = UserDefaults.standard.string(forKey: "device_id") ?? UUID().uuidString
        UserDefaults.standard.set(savedDevice, forKey: "device_id")
        self.api = ApiClient(deviceId: savedDevice)

        token = defaults.string(forKey: "token") ?? ""
        if let raw = defaults.data(forKey: "user"),
           let obj = (try? JSONSerialization.jsonObject(with: raw)) as? JObj {
            me = User.parse(obj)
        }
        let savedAccent = defaults.string(forKey: "accent") ?? "#5865F2"
        if !savedAccent.isEmpty { accentHex = savedAccent }

        api.token = token
        api.accountId = me?.id ?? ""

        Task { await self.boot() }
    }

    // ---------- session lifecycle ----------
    private func boot() async {
        guard !token.isEmpty, me != nil else {
            booting = false
            return
        }
        let res = await api.me()
        if res.success {
            if let j = dictV(res.json["user"]) {
                me = User.parse(j)
                persistSession()
            }
            startSession()
        } else if res.status == 401 || res.status == 403 {
            clearSession()
        } else {
            // Network trouble: keep the cached account and try again.
            startSession()
        }
        booting = false
    }

    private func persistSession() {
        defaults.set(token, forKey: "token")
        if let u = me, let data = try? JSONSerialization.data(withJSONObject: u.dict) {
            defaults.set(data, forKey: "user")
        }
    }

    private func signIn(token newToken: String, user: User) {
        token = newToken
        me = user
        api.token = newToken
        api.accountId = user.id
        tab = .home
        view = .server
        persistSession()
        startSession()
    }

    private func clearSession() {
        pollTask?.cancel()
        pollTask = nil
        token = ""
        me = nil
        api.token = ""
        api.accountId = ""
        defaults.removeObject(forKey: "token")
        defaults.removeObject(forKey: "user")
        tab = .home
        view = .server
        activeServerId = nil
        activeChannelId = nil
        activeChat = nil
        channels = []
        userServers = []
        friends = []
        incoming = []
        outgoing = []
        notifications = []
        discoverServers = []
        discoverLoaded = false
        messages = []
        pendingMessages = []
        messagesError = nil
        messagesLoading = false
        dmNeedsRequest = false
        serverConfig = ServerConfig()
        toast = nil
    }

    func logout() {
        Task {
            if !self.token.isEmpty {
                _ = await self.api.logout()
            }
            self.clearSession()
        }
    }

    private func startSession() {
        pollTask?.cancel()
        pollTask = Task { [weak self] in
            guard let self = self else { return }
            await self.refreshAll()
            var tick = 0
            while !Task.isCancelled {
                if self.token.isEmpty { break }
                try? await Task.sleep(nanoseconds: 2_000_000_000)
                if Task.isCancelled { break }
                tick += 1
                if self.activeChat != nil {
                    await self.loadMessages(reset: false, silent: true)
                }
                await self.loadNotifications(silent: true)
                if tick % 3 == 0 {
                    await self.loadFriends(silent: true)
                }
                if tick % 6 == 0 {
                    await self.loadServers()
                }
            }
        }
    }

    private func refreshAll() async {
        await loadServerConfig()
        await loadChannels()
        await loadServers()
        await loadFriends(silent: true)
        await loadNotifications(silent: true)
    }

    // ---------- auth actions ----------
    func login(username: String, password: String) async -> String? {
        let res = await api.login(username: username, password: password)
        if res.success, let newToken = optStr(res.json["token"]), let j = dictV(res.json["user"]) {
            signIn(token: newToken, user: User.parse(j))
            return nil
        }
        return res.message.isEmpty ? "Invalid username or password." : res.message
    }

    func register(username: String, password: String, email: String, displayName: String, dob: String, acceptTerms: Bool) async -> RegisterOutcome {
        let res = await api.register(username: username, password: password, email: email, displayName: displayName, dob: dob, acceptTerms: acceptTerms)
        guard res.success else {
            let message = res.message.isEmpty ? "Could not create the account." : res.message
            return RegisterOutcome(error: message, challengeId: nil, maskedEmail: "")
        }
        if boolV(res.json["verificationRequired"]) {
            return RegisterOutcome(error: nil, challengeId: optStr(res.json["challengeId"]), maskedEmail: str(res.json["maskedEmail"]))
        }
        if let newToken = optStr(res.json["token"]), let j = dictV(res.json["user"]) {
            signIn(token: newToken, user: User.parse(j))
            return RegisterOutcome(error: nil, challengeId: nil, maskedEmail: "")
        }
        let message = res.message.isEmpty ? "Could not create the account." : res.message
        return RegisterOutcome(error: message, challengeId: nil, maskedEmail: "")
    }

    func verifyCode(challengeId: String, code: String) async -> String? {
        let res = await api.verifyCode(challengeId: challengeId, code: code)
        if res.success, let newToken = optStr(res.json["token"]), let j = dictV(res.json["user"]) {
            signIn(token: newToken, user: User.parse(j))
            return nil
        }
        return res.message.isEmpty ? "That code did not work. Try again." : res.message
    }

    func skipVerification(challengeId: String) async -> String? {
        let res = await api.skipVerification(challengeId: challengeId)
        if res.success, let newToken = optStr(res.json["token"]), let j = dictV(res.json["user"]) {
            signIn(token: newToken, user: User.parse(j))
            return nil
        }
        return res.message.isEmpty ? "Could not continue. Try again." : res.message
    }

    // ---------- loaders ----------
    func loadServerConfig() async {
        guard !token.isEmpty else { return }
        let res = await api.serverConfig()
        if res.success, let j = dictV(res.json["server"]) {
            serverConfig = ServerConfig.parse(j)
        }
    }

    func loadChannels() async {
        guard !token.isEmpty else { return }
        let res = await api.channels()
        if res.success {
            channels = arrDict(res.json["channels"]).map { Channel.parse($0) }
            if activeServerId == nil && (activeChannelId == nil || !channels.contains(where: { $0.id == activeChannelId })) {
                activeChannelId = channels.first?.id
            }
        } else if res.status == 401 {
            clearSession()
        }
    }

    func loadServers() async {
        guard !token.isEmpty else { return }
        let res = await api.servers()
        if res.success {
            userServers = arrDict(res.json["servers"]).map { UserServer.parse($0) }
            if let sid = activeServerId {
                if let srv = userServers.first(where: { $0.id == sid }) {
                    if activeChannelId == nil || !srv.channels.contains(where: { $0.id == activeChannelId }) {
                        activeChannelId = srv.channels.first?.id
                    }
                } else {
                    activeServerId = nil
                    activeChannelId = channels.first?.id
                    activeChat = nil
                }
            }
        }
    }

    func loadFriends(silent: Bool = false) async {
        guard !token.isEmpty else { return }
        let res = await api.friends()
        if res.success {
            friends = arrDict(res.json["friends"]).map { User.parse($0) }
            incoming = arrDict(res.json["incoming"]).map { User.parse($0) }
            outgoing = arrDict(res.json["outgoing"]).map { User.parse($0) }
        }
    }

    func loadNotifications(silent: Bool = false) async {
        guard !token.isEmpty else { return }
        let res = await api.notifications()
        guard res.success else { return }
        notifications = arrDict(res.json["notifications"]).map { NotificationItem.parse($0) }
        if let target = activeChat {
            let ids = notifications.filter { !$0.read && isForTarget($0, target) }.map { $0.id }
            for id in ids {
                setNotificationReadLocally(id)
                _ = await api.patchNotification(id: id, read: true)
            }
        }
    }

    private func isForTarget(_ n: NotificationItem, _ target: ChatTarget) -> Bool {
        if target.dm {
            return n.targetView == "dm" && n.targetDm == target.id
        }
        return n.targetView == "server" && n.targetChannel == target.id
    }

    private func setNotificationReadLocally(_ id: String) {
        notifications = notifications.map { item in
            if item.id == id {
                var copy = item
                copy.read = true
                return copy
            }
            return item
        }
    }

    func markRead(_ n: NotificationItem) async {
        if n.read { return }
        setNotificationReadLocally(n.id)
        let res = await api.patchNotification(id: n.id, read: true)
        if !res.success { showToast(res.message) }
    }

    func markAllRead() async {
        let old = notifications
        notifications = notifications.map { item in
            var copy = item
            copy.read = true
            return copy
        }
        let res = await api.readAllNotifications()
        if !res.success {
            notifications = old
            showToast(res.message)
        }
    }

    func handleNotification(_ n: NotificationItem) async {
        await markRead(n)
        tab = .home
        if n.targetView == "dm", let dm = n.targetDm {
            openDm(knownUser(dm))
        } else if let channel = n.targetChannel {
            openChannelById(channel)
        }
    }

    // ---------- navigation ----------
    func selectHome(_ mode: HomeMode) {
        view = mode
        activeChat = nil
        messages = []
        pendingMessages = []
        if mode == .discover && !discoverLoaded {
            Task { await self.refreshDiscover() }
        }
        if mode == .server && activeServerId == nil && activeChannelId == nil {
            activeChannelId = channels.first?.id
        }
    }

    func selectServer(id: String?) {
        view = .server
        activeServerId = id
        activeChat = nil
        messages = []
        pendingMessages = []
        if let id = id {
            activeChannelId = userServers.first(where: { $0.id == id })?.channels.first?.id
        } else {
            activeChannelId = channels.first?.id
        }
    }

    func openChannel(_ channel: Channel) {
        openChannel(id: channel.id, title: channel.displayName)
    }

    func openChannel(id: String, title: String) {
        view = .server
        activeChannelId = id
        let target = ChatTarget(dm: false, id: id, title: title)
        if activeChat == target { return }
        activeChat = target
        resetChatState()
        Task { await self.loadMessages(reset: true) }
    }

    func openChannelById(_ id: String) {
        let all = channels + userServers.flatMap { $0.channels }
        let name = all.first(where: { $0.id == id })?.displayName
            ?? (id.split(separator: ":").last.map(String.init) ?? id)
        if let srv = userServers.first(where: { server in server.channels.contains(where: { $0.id == id }) }) {
            activeServerId = srv.id
        } else {
            activeServerId = nil
        }
        openChannel(id: id, title: name)
    }

    func openDm(_ user: User) {
        tab = .home
        view = .friends
        let target = ChatTarget(dm: true, id: user.id, title: user.name)
        if activeChat == target { return }
        activeChat = target
        resetChatState()
        Task { await self.loadMessages(reset: true) }
    }

    func openDmById(_ id: String) {
        openDm(knownUser(id))
    }

    func closeChat() {
        activeChat = nil
        messages = []
        pendingMessages = []
        messagesError = nil
        messagesLoading = false
        dmNeedsRequest = false
        Task {
            await self.loadFriends(silent: true)
            await self.loadNotifications(silent: true)
        }
    }

    private func resetChatState() {
        messages = []
        pendingMessages = []
        messagesError = nil
        messagesLoading = true
        dmNeedsRequest = false
    }

    func knownUser(_ id: String) -> User {
        if let me = me, me.id == id { return me }
        if let u = friends.first(where: { $0.id == id }) { return u }
        if let u = incoming.first(where: { $0.id == id }) { return u }
        if let u = outgoing.first(where: { $0.id == id }) { return u }
        var fallback = User()
        fallback.id = id
        fallback.username = "Direct message"
        return fallback
    }

    // ---------- messages ----------
    func loadMessages(reset: Bool = false, silent: Bool = false) async {
        guard let target = activeChat else { return }
        if reset {
            messages = []
            pendingMessages = []
            messagesError = nil
            messagesLoading = true
            dmNeedsRequest = false
        }
        let res: ApiResult
        if target.dm {
            res = await api.dmMessages(with: target.id)
        } else {
            res = await api.messages(channel: target.id)
        }
        guard activeChat == target else { return }
        if res.success {
            messages = arrDict(res.json["messages"]).map { ChatMessage.parse($0) }
            messagesLoading = false
            messagesError = nil
            dmNeedsRequest = false
        } else {
            messagesLoading = false
            if target.dm && res.status == 403 {
                dmNeedsRequest = true
                messagesError = nil
            } else if !silent || messages.isEmpty {
                messagesError = res.message
            }
        }
    }

    func sendMessage(_ text: String) async -> Bool {
        guard let target = activeChat, let currentMe = me else { return false }
        let content = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if content.isEmpty || sending { return false }
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        let tempId = "pending-\(now)"
        let temp = ChatMessage(id: tempId, ts: now, content: content, author: currentMe, attachment: nil, pinned: false)
        pendingMessages.append(temp)
        sending = true
        let res: ApiResult
        if target.dm {
            res = await api.sendDm(to: target.id, content: content)
        } else {
            res = await api.sendMessage(channel: target.id, content: content)
        }
        pendingMessages.removeAll { $0.id == tempId }
        sending = false
        if res.success {
            if boolV(res.json["dmRequestSent"]) {
                dmNeedsRequest = true
                let note = str(res.json["message"])
                showToast(note.isEmpty ? "DM request sent. They need to accept it before you can chat." : note)
            } else {
                await loadMessages(reset: true)
            }
            return true
        }
        showToast(res.message)
        return false
    }

    // ---------- friends ----------
    func addFriend(_ username: String) async -> String? {
        let clean = username.trimmingCharacters(in: .whitespacesAndNewlines)
        if clean.isEmpty { return "Enter a username." }
        let res = await api.addFriend(username: clean)
        if res.success {
            await loadFriends(silent: true)
            return nil
        }
        return res.message.isEmpty ? "Could not send the friend request." : res.message
    }

    func acceptFriend(_ id: String) async {
        let res = await api.acceptFriend(id: id)
        if res.success {
            await loadFriends(silent: true)
        } else {
            showToast(res.message)
        }
    }

    // ---------- servers / discover ----------
    func refreshDiscover() async {
        let res = await api.discover()
        if res.success {
            discoverServers = arrDict(res.json["servers"]).map { UserServer.parse($0) }
            discoverLoaded = true
        } else {
            showToast(res.message)
        }
    }

    func joinServer(_ id: String) async {
        let res = await api.joinServer(id: id)
        if res.success {
            await loadServers()
            selectServer(id: id)
            await refreshDiscover()
            showToast("Joined the server")
        } else {
            showToast(res.message)
        }
    }

    // ---------- profile ----------
    func updateProfile(displayName: String, bio: String, customStatus: String, status: String) async -> String? {
        let body: JObj = [
            "displayName": displayName,
            "bio": bio,
            "customStatus": customStatus,
            "status": status,
        ]
        let res = await api.patchProfile(body)
        if res.success, let j = dictV(res.json["user"]) {
            me = User.parse(j)
            api.accountId = me?.id ?? ""
            persistSession()
            showToast("Profile saved")
            return nil
        }
        return res.message.isEmpty ? "Could not save the profile." : res.message
    }

    // ---------- preferences / toast ----------
    func setAccent(_ hex: String) {
        accentHex = hex
        defaults.set(hex, forKey: "accent")
    }

    func showToast(_ message: String) {
        toast = message
        toastTask?.cancel()
        toastTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 3_000_000_000)
            guard let self = self, !Task.isCancelled else { return }
            if self.toast == message { self.toast = nil }
        }
    }
}
