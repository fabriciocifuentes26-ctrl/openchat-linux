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
}
