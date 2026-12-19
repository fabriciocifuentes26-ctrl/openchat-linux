import Foundation

final class ApiClient {
    // Release builds always talk to the live OpenChat REST API.
    static let baseURL = "https://openchat-pjym.onrender.com"

    var token: String = ""
    var accountId: String = ""
    let deviceId: String

    init(deviceId: String) {
        self.deviceId = deviceId
    }

    private func enc(_ value: String) -> String {
        value.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? value
    }

    private func request(_ method: String, _ path: String, body: JObj? = nil) async -> ApiResult {
        guard let url = URL(string: Self.baseURL + path) else {
            return ApiResult(ok: false, status: 0, json: ["message": "Bad request URL."])
        }
        var req = URLRequest(url: url)
        req.httpMethod = method
        req.timeoutInterval = 60
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        req.setValue(deviceId, forHTTPHeaderField: "X-OpenChat-Device-Id")
        if !token.isEmpty {
            req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        if !accountId.isEmpty {
            req.setValue(accountId, forHTTPHeaderField: "X-OpenChat-Account-Id")
        }
        if let body = body {
            req.setValue("application/json; charset=utf-8", forHTTPHeaderField: "Content-Type")
            req.httpBody = try? JSONSerialization.data(withJSONObject: body)
        }
        do {
            let (data, response) = try await URLSession.shared.data(for: req)
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            var json: JObj = [:]
            if let parsed = try? JSONSerialization.jsonObject(with: data) as? JObj {
                json = parsed
            }
            let ok = (200...299).contains(status)
            if json.isEmpty && !ok {
                json["message"] = "Server error (\(status))."
            }
            return ApiResult(ok: ok, status: status, json: json)
        } catch {
            return ApiResult(ok: false, status: 0, json: [
                "message": "Network error. Check your connection and try again.",
            ])
        }
    }

    private func get(_ path: String) async -> ApiResult { await request("GET", path) }
    private func post(_ path: String, _ body: JObj = [:]) async -> ApiResult { await request("POST", path, body: body) }
    private func patch(_ path: String, _ body: JObj) async -> ApiResult { await request("PATCH", path, body: body) }

    // ---------- auth ----------
    func login(username: String, password: String) async -> ApiResult {
        await post("/api/auth/login", ["username": username, "password": password])
    }

    func register(username: String, password: String, email: String, displayName: String, dob: String, acceptTerms: Bool) async -> ApiResult {
        await post("/api/auth/register", [
            "username": username,
            "password": password,
            "email": email,
            "displayName": displayName,
            "dob": dob,
            "acceptTerms": acceptTerms,
        ])
    }

    func verifyCode(challengeId: String, code: String) async -> ApiResult {
        await post("/api/auth/verify-code", ["challengeId": challengeId, "code": code])
    }

    func skipVerification(challengeId: String) async -> ApiResult {
        await post("/api/auth/skip-verification", ["challengeId": challengeId])
    }

    func me() async -> ApiResult { await get("/api/auth/me") }

    func logout() async -> ApiResult { await post("/api/auth/logout") }

    // ---------- state / channels ----------
    func state() async -> ApiResult { await get("/api/state") }

    func serverConfig() async -> ApiResult { await get("/api/server/config") }

    func channels() async -> ApiResult { await get("/api/chat/channels") }

    func messages(channel: String) async -> ApiResult {
        await get("/api/chat/messages?channel=\(enc(channel))")
    }

    func sendMessage(channel: String, content: String) async -> ApiResult {
        await post("/api/chat/messages", ["channel": channel, "content": content])
    }

    // ---------- friends / DMs ----------
    func friends() async -> ApiResult { await get("/api/friends") }

    func addFriend(username: String) async -> ApiResult {
        await post("/api/friends/request", ["username": username])
    }

    func acceptFriend(id: String) async -> ApiResult {
        await post("/api/friends/accept", ["id": id])
    }

    func dmMessages(with userId: String) async -> ApiResult {
        await get("/api/dm/messages?with=\(enc(userId))")
    }

    func sendDm(to userId: String, content: String) async -> ApiResult {
        await post("/api/dm/messages", ["to": userId, "content": content])
    }

    // ---------- notifications ----------
    func notifications() async -> ApiResult { await get("/api/notifications") }

    func patchNotification(id: String, read: Bool) async -> ApiResult {
        await patch("/api/notifications/\(enc(id))", ["read": read])
    }

    func readAllNotifications() async -> ApiResult { await post("/api/notifications/read-all") }

    // ---------- servers / discover ----------
    func servers() async -> ApiResult { await get("/api/servers") }

    func discover() async -> ApiResult { await get("/api/discover") }

    func joinServer(id: String) async -> ApiResult {
        await post("/api/servers/\(enc(id))/join")
    }

    // ---------- profile ----------
    func patchProfile(_ body: JObj) async -> ApiResult {
        await patch("/api/account/profile", body)
    }

    func uploadAvatar(data: String?) async -> ApiResult {
        await post("/api/account/avatar", ["data": data ?? NSNull()])
    }

    func uploadBanner(data: String?) async -> ApiResult {
        await post("/api/account/banner", ["data": data ?? NSNull()])
    }

    static func assetURL(_ path: String?) -> URL? {
        guard let raw = path, !raw.isEmpty else { return nil }
        if raw.hasPrefix("http://") || raw.hasPrefix("https://") || raw.hasPrefix("data:") {
            return URL(string: raw)
        }
        if raw.hasPrefix("/") {
            return URL(string: baseURL + raw)
        }
        return nil
    }

    // ---------- messages actions ----------
    private func delete(_ path: String) async -> ApiResult { await request("DELETE", path) }

    func members(serverId: String?) async -> ApiResult {
        if let sid = serverId, !sid.isEmpty {
            return await get("/api/chat/members?server=\(enc(sid))")
        }
        return await get("/api/chat/members")
    }

    func sendMessage(channel: String, content: String, attachment: Attachment?, replyToId: String?) async -> ApiResult {
        var body: JObj = ["channel": channel, "content": content]
        if let a = attachment { body["attachment"] = a.dict }
        if let r = replyToId, !r.isEmpty { body["replyToId"] = r }
        return await post("/api/chat/messages", body)
    }

    func sendDm(to userId: String, content: String, attachment: Attachment?, replyToId: String?) async -> ApiResult {
        var body: JObj = ["to": userId, "content": content]
        if let a = attachment { body["attachment"] = a.dict }
        if let r = replyToId, !r.isEmpty { body["replyToId"] = r }
        return await post("/api/dm/messages", body)
    }

    func patchMessage(id: String, channel: String, body: JObj) async -> ApiResult {
        await patch("/api/chat/messages/\(enc(id))?channel=\(enc(channel))", body)
    }

    func deleteMessage(id: String, channel: String) async -> ApiResult {
        await delete("/api/chat/messages/\(enc(id))?channel=\(enc(channel))")
    }

    func patchDm(id: String, with userId: String, body: JObj) async -> ApiResult {
        await patch("/api/dm/messages/\(enc(id))?with=\(enc(userId))", body)
    }

    func deleteDm(id: String, with userId: String) async -> ApiResult {
        await delete("/api/dm/messages/\(enc(id))?with=\(enc(userId))")
    }

    func saveMessage(scope: String, messageId: String, channel: String?, withId: String?) async -> ApiResult {
        var body: JObj = ["scope": scope, "messageId": messageId]
        if let c = channel { body["channel"] = c }
        if let w = withId { body["with"] = w }
        return await post("/api/messages/saved", body)
    }

    func reportMessage(scope: String, messageId: String, channel: String?, withId: String?, reason: String) async -> ApiResult {
        var body: JObj = ["scope": scope, "messageId": messageId, "reason": reason]
        if let c = channel { body["channel"] = c }
        if let w = withId { body["with"] = w }
        return await post("/api/messages/report", body)
    }

    func uploadAttachment(name: String, mime: String, data: Data) async -> ApiResult {
        guard let url = URL(string: Self.baseURL + "/api/attachments?name=\(enc(name))") else {
            return ApiResult(ok: false, status: 0, json: ["message": "Bad upload URL."])
        }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.timeoutInterval = 120
        req.setValue(mime.isEmpty ? "application/octet-stream" : mime, forHTTPHeaderField: "Content-Type")
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        req.setValue(deviceId, forHTTPHeaderField: "X-OpenChat-Device-Id")
        if !token.isEmpty { req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        req.httpBody = data
        do {
            let (respData, response) = try await URLSession.shared.data(for: req)
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            var json: JObj = [:]
            if let parsed = try? JSONSerialization.jsonObject(with: respData) as? JObj { json = parsed }
            let ok = (200...299).contains(status)
            if json.isEmpty && !ok { json["message"] = "Upload failed (\(status))." }
            return ApiResult(ok: ok, status: status, json: json)
        } catch {
            return ApiResult(ok: false, status: 0, json: ["message": "Network error during upload."])
        }
    }

    // ---------- friends extras ----------
    func removeFriend(id: String) async -> ApiResult {
        await delete("/api/friends/\(enc(id))")
    }

    // ---------- servers extras ----------
    func createServer(name: String, description: String) async -> ApiResult {
        await post("/api/servers", ["name": name, "description": description])
    }

    func updateServer(id: String, body: JObj) async -> ApiResult {
        await patch("/api/servers/\(enc(id))", body)
    }

    func deleteServer(id: String) async -> ApiResult {
        await delete("/api/servers/\(enc(id))")
    }

    func leaveServer(id: String) async -> ApiResult {
        await post("/api/servers/\(enc(id))/leave")
    }

    func createInvite(serverId: String) async -> ApiResult {
        await post("/api/servers/\(enc(serverId))/invites")
    }

    func joinInvite(code: String) async -> ApiResult {
        await post("/api/invites/\(enc(code))/join")
    }

    func patchServerConfig(_ body: JObj) async -> ApiResult {
        await patch("/api/server/config", body)
    }

    // ---------- bots ----------
    func bots() async -> ApiResult { await get("/api/account/bots") }

    func createBot(tag: String, name: String, isBot: Bool) async -> ApiResult {
        await post("/api/account/bots", ["tag": tag, "name": name, "isBot": isBot])
    }

    func deleteBot(id: String) async -> ApiResult {
        await delete("/api/account/bots/\(enc(id))")
    }

    func botSignin(id: String) async -> ApiResult {
        await post("/api/account/bots/\(enc(id))/signin")
    }

    func botAvatar(id: String, data: String) async -> ApiResult {
        await post("/api/account/bots/\(enc(id))/avatar", ["data": data])
    }

    // ---------- notifications extras ----------
    func deleteNotification(id: String) async -> ApiResult {
        await delete("/api/notifications/\(enc(id))")
    }

    func clearNotifications() async -> ApiResult {
        await delete("/api/notifications")
    }

    // ---------- gifs ----------
    func giphyPremade() async -> ApiResult { await get("/api/giphy/premade") }

    func giphySearch(query: String) async -> ApiResult {
        await get("/api/giphy/search?q=\(enc(query))&offset=0")
    }

    func giphySend(id: String) async -> ApiResult {
        await post("/api/giphy/send", ["id": id])
    }
}
