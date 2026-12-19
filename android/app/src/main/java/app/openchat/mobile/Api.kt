package app.openchat.mobile

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

class ApiResponse(val ok: Boolean, val status: Int, val body: JSONObject) {
    val success: Boolean
        get() = ok && (body.optBoolean("success", false) || body.optBoolean("ok", false))
    val message: String
        get() = body.s("message").ifBlank { if (ok) "" else "The request could not be completed." }
}

fun enc(value: String): String = URLEncoder.encode(value, "UTF-8")

class ApiClient(
    private val tokenProvider: () -> String?,
    private val accountIdProvider: () -> String?,
    private val deviceId: String,
) {
    companion object {
        val BASE_URL: String = BuildConfig.API_BASE_URL
        private val JSON_MEDIA = "application/json; charset=utf-8".toMediaType()
    }

    private val client = OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(45, TimeUnit.SECONDS)
        .writeTimeout(180, TimeUnit.SECONDS)
        .callTimeout(210, TimeUnit.SECONDS)
        .retryOnConnectionFailure(true)
        .build()

    fun absoluteUrl(value: String?): String? {
        if (value.isNullOrBlank()) return null
        if (value.startsWith("http://") || value.startsWith("https://") || value.startsWith("data:")) return value
        return BASE_URL + (if (value.startsWith("/")) value else "/$value")
    }

    private fun execute(method: String, path: String, body: RequestBody? = null): ApiResponse {
        val builder = Request.Builder()
            .url(BASE_URL + path)
            .header("Accept", "application/json")
            .header("X-OpenChat-Device-Id", deviceId)
        tokenProvider()?.takeIf { it.isNotBlank() }?.let { builder.header("Authorization", "Bearer $it") }
        accountIdProvider()?.takeIf { it.isNotBlank() }?.let { builder.header("X-OpenChat-Account-Id", it) }
        when (method) {
            "GET" -> builder.get()
            "POST" -> builder.post(body ?: "{}".toRequestBody(JSON_MEDIA))
            "PUT" -> builder.put(body ?: "{}".toRequestBody(JSON_MEDIA))
            "PATCH" -> builder.patch(body ?: "{}".toRequestBody(JSON_MEDIA))
            "DELETE" -> if (body != null) builder.delete(body) else builder.delete()
        }
        return try {
            client.newCall(builder.build()).execute().use { response ->
                val raw = response.body?.string().orEmpty()
                val json = try {
                    if (raw.isBlank()) JSONObject() else JSONObject(raw)
                } catch (_: Exception) {
                    JSONObject().put("success", false).put("message", if (response.isSuccessful) "Unexpected server response." else "Server error (${response.code}).")
                }
                ApiResponse(response.isSuccessful, response.code, json)
            }
        } catch (_: IOException) {
            ApiResponse(false, 0, JSONObject().put("success", false).put("message", "Network error. Check your connection and try again."))
        } catch (_: Exception) {
            ApiResponse(false, 0, JSONObject().put("success", false).put("message", "Something went wrong. Try again."))
        }
    }

    private fun jsonBody(obj: JSONObject): RequestBody = obj.toString().toRequestBody(JSON_MEDIA)

    fun get(path: String): ApiResponse = execute("GET", path)

    fun post(path: String, body: JSONObject = JSONObject()): ApiResponse = execute("POST", path, jsonBody(body))

    fun put(path: String, body: JSONObject): ApiResponse = execute("PUT", path, jsonBody(body))

    fun patch(path: String, body: JSONObject): ApiResponse = execute("PATCH", path, jsonBody(body))

    fun delete(path: String, body: JSONObject? = null): ApiResponse = execute("DELETE", path, body?.let { jsonBody(it) })

    // ---------- auth ----------
    fun login(username: String, password: String): ApiResponse =
        post("/api/auth/login", JSONObject().put("username", username).put("password", password))

    fun register(username: String, password: String, email: String, displayName: String, dob: String, acceptTerms: Boolean): ApiResponse {
        val body = JSONObject()
            .put("username", username)
            .put("password", password)
            .put("email", email)
            .put("displayName", displayName)
            .put("dob", dob)
            .put("acceptTerms", acceptTerms)
        return post("/api/auth/register", body)
    }

    fun verifyCode(challengeId: String, code: String): ApiResponse =
        post("/api/auth/verify-code", JSONObject().put("challengeId", challengeId).put("code", code))

    fun resendCode(challengeId: String): ApiResponse =
        post("/api/auth/resend-code", JSONObject().put("challengeId", challengeId))

    fun skipVerification(challengeId: String): ApiResponse =
        post("/api/auth/skip-verification", JSONObject().put("challengeId", challengeId))

    fun forgot(ident: String): ApiResponse =
        post("/api/auth/forgot", JSONObject().put("email", ident).put("username", ident))

    fun resetPassword(challengeId: String, code: String, password: String): ApiResponse =
        post("/api/auth/reset-password", JSONObject().put("challengeId", challengeId).put("code", code).put("password", password))

    fun localLogin(): ApiResponse = post("/api/auth/local")

    fun me(): ApiResponse = get("/api/auth/me")

    fun logout(): ApiResponse = post("/api/auth/logout")

    fun appeal(username: String, message: String): ApiResponse =
        post("/api/appeals", JSONObject().put("username", username).put("message", message))

    // ---------- state / server / channels ----------
    fun state(): ApiResponse = get("/api/state")

    fun serverConfig(): ApiResponse = get("/api/server/config")

    fun patchServerConfig(body: JSONObject): ApiResponse = patch("/api/server/config", body)

    fun channels(): ApiResponse = get("/api/chat/channels")

    fun createChannel(name: String, cat: String): ApiResponse =
        post("/api/chat/channels", JSONObject().put("name", name).put("cat", cat))

    fun updateChannel(id: String, body: JSONObject): ApiResponse = patch("/api/chat/channels/${enc(id)}", body)

    fun deleteChannel(id: String): ApiResponse = delete("/api/chat/channels/${enc(id)}")

    fun messages(channel: String, before: Long = 0L): ApiResponse =
        get("/api/chat/messages?channel=${enc(channel)}" + if (before > 0) "&before=$before" else "")

    fun sendMessage(channel: String, content: String, attachment: Attachment?, replyToId: String?): ApiResponse {
        val body = JSONObject().put("channel", channel).put("content", content)
        if (attachment != null) body.put("attachment", attachment.toJson())
        if (replyToId != null) body.put("replyToId", replyToId)
        return post("/api/chat/messages", body)
    }

    fun patchMessage(id: String, channel: String, body: JSONObject): ApiResponse =
        patch("/api/chat/messages/${enc(id)}?channel=${enc(channel)}", body)

    fun deleteMessage(id: String, channel: String): ApiResponse =
        delete("/api/chat/messages/${enc(id)}?channel=${enc(channel)}")

    fun members(serverId: String? = null): ApiResponse =
        get("/api/chat/members" + if (!serverId.isNullOrBlank()) "?server=${enc(serverId)}" else "")

    // ---------- attachments / giphy ----------
    fun uploadAttachment(name: String, mime: String, bytes: ByteArray): ApiResponse {
        val type = (mime.ifBlank { "application/octet-stream" }).toMediaType()
        return execute("POST", "/api/attachments?name=${enc(name)}", bytes.toRequestBody(type))
    }

    fun giphyPremade(): ApiResponse = get("/api/giphy/premade")

    fun giphySearch(query: String, offset: Int): ApiResponse =
        get("/api/giphy/search?q=${enc(query)}&offset=$offset")

    fun giphySend(id: String): ApiResponse = post("/api/giphy/send", JSONObject().put("id", id))

    // ---------- friends / DMs ----------
    fun friends(): ApiResponse = get("/api/friends")

    fun addFriend(username: String): ApiResponse =
        post("/api/friends/request", JSONObject().put("username", username))

    fun acceptFriend(id: String): ApiResponse =
        post("/api/friends/accept", JSONObject().put("id", id))

    fun removeFriend(id: String): ApiResponse = delete("/api/friends/${enc(id)}")

    fun dmRequests(): ApiResponse = get("/api/dm/requests")

    fun acceptDmRequest(fromId: String): ApiResponse =
        post("/api/dm/requests/accept", JSONObject().put("fromId", fromId))

    fun declineDmRequest(fromId: String): ApiResponse =
        post("/api/dm/requests/decline", JSONObject().put("fromId", fromId))

    fun dmMessages(with: String, before: Long = 0L): ApiResponse =
        get("/api/dm/messages?with=${enc(with)}" + if (before > 0) "&before=$before" else "")

    fun sendDm(to: String, content: String, attachment: Attachment?, replyToId: String?): ApiResponse {
        val body = JSONObject().put("to", to).put("content", content)
        if (attachment != null) body.put("attachment", attachment.toJson())
        if (replyToId != null) body.put("replyToId", replyToId)
        return post("/api/dm/messages", body)
    }

    fun patchDm(id: String, with: String, body: JSONObject): ApiResponse =
        patch("/api/dm/messages/${enc(id)}?with=${enc(with)}", body)

    fun deleteDm(id: String, with: String): ApiResponse =
        delete("/api/dm/messages/${enc(id)}?with=${enc(with)}")

    // ---------- notifications / saved / reports ----------
    fun notifications(): ApiResponse = get("/api/notifications")

    fun patchNotification(id: String, body: JSONObject): ApiResponse =
        patch("/api/notifications/${enc(id)}", body)

    fun readAllNotifications(): ApiResponse = post("/api/notifications/read-all")

    fun deleteNotification(id: String): ApiResponse = delete("/api/notifications/${enc(id)}")

    fun clearNotifications(): ApiResponse = delete("/api/notifications")

    fun saveMessage(messageId: String, channel: String?, with: String?): ApiResponse {
        val body = JSONObject().put("messageId", messageId)
        if (with != null) body.put("scope", "dm").put("with", with) else body.put("scope", "channel").put("channel", channel ?: "")
        return post("/api/messages/saved", body)
    }

    fun reportMessage(messageId: String, channel: String?, with: String?, reason: String): ApiResponse {
        val body = JSONObject().put("messageId", messageId).put("reason", reason)
        if (with != null) body.put("scope", "dm").put("with", with) else body.put("scope", "channel").put("channel", channel ?: "")
        return post("/api/messages/report", body)
    }

    // ---------- user servers / discover / groups ----------
    fun servers(): ApiResponse = get("/api/servers")

    fun discover(): ApiResponse = get("/api/discover")

    fun createServer(name: String, description: String): ApiResponse =
        post("/api/servers", JSONObject().put("name", name).put("description", description))

    fun updateServer(id: String, body: JSONObject): ApiResponse = patch("/api/servers/${enc(id)}", body)

    fun deleteServer(id: String): ApiResponse = delete("/api/servers/${enc(id)}")

    fun joinServer(id: String): ApiResponse = post("/api/servers/${enc(id)}/join")

    fun leaveServer(id: String): ApiResponse = post("/api/servers/${enc(id)}/leave")

    fun createInvite(serverId: String): ApiResponse = post("/api/servers/${enc(serverId)}/invites")

    fun lookupInvite(code: String): ApiResponse = get("/api/invites/${enc(code)}")

    fun joinInvite(code: String): ApiResponse = post("/api/invites/${enc(code)}/join")

    fun groups(): ApiResponse = get("/api/groups")

    fun createGroup(name: String, description: String, members: List<String>): ApiResponse {
        val arr = JSONArray()
        members.forEach { arr.put(it) }
        return post("/api/groups", JSONObject().put("name", name).put("description", description).put("members", arr))
    }

    fun deleteGroup(id: String): ApiResponse = delete("/api/groups/${enc(id)}")

    // ---------- account / profile ----------
    fun patchProfile(body: JSONObject): ApiResponse = patch("/api/account/profile", body)

    fun uploadAvatar(dataUrl: String?): ApiResponse {
        val body = JSONObject()
        if (dataUrl == null) body.put("data", JSONObject.NULL) else body.put("data", dataUrl)
        return post("/api/account/avatar", body)
    }

    fun uploadBanner(dataUrl: String?): ApiResponse {
        val body = JSONObject()
        if (dataUrl == null) body.put("data", JSONObject.NULL) else body.put("data", dataUrl)
        return post("/api/account/banner", body)
    }

    fun changePassword(current: String, next: String): ApiResponse =
        post("/api/account/password", JSONObject().put("current", current).put("next", next))

    fun logoutOthers(): ApiResponse = post("/api/account/logout-others")

    fun deleteAccount(password: String): ApiResponse =
        post("/api/account/delete", JSONObject().put("password", password))

    // ---------- bots ----------
    fun bots(): ApiResponse = get("/api/account/bots")

    fun createBot(tag: String, name: String): ApiResponse =
        post("/api/account/bots", JSONObject().put("tag", tag).put("name", name))

    fun regenerateBotToken(id: String): ApiResponse = post("/api/account/bots/${enc(id)}/token")

    fun deleteBot(id: String): ApiResponse = delete("/api/account/bots/${enc(id)}")

    // ---------- games ----------
    fun games(): ApiResponse = get("/api/games")

    fun addCustomGame(name: String): ApiResponse = post("/api/games/custom", JSONObject().put("name", name))

    fun removeCustomGame(name: String): ApiResponse = post("/api/games/custom/remove", JSONObject().put("name", name))

    fun playGame(name: String?): ApiResponse {
        val body = JSONObject()
        if (name == null) body.put("name", JSONObject.NULL) else body.put("name", name)
        return post("/api/games/play", body)
    }

    // ---------- QR login ----------
    fun createQrLogin(): ApiResponse = post("/api/qr-login/create")

    fun qrLoginStatus(code: String): ApiResponse = get("/api/qr-login/${enc(code)}/status")

    fun deleteQrLogin(code: String): ApiResponse = delete("/api/qr-login/${enc(code)}")

    fun respondQrLogin(code: String, approve: Boolean): ApiResponse =
        post("/api/qr-login/${enc(code)}/respond", JSONObject().put("approve", approve))

    // ---------- bug hunter / admin apply ----------
    fun bugHunterStatus(): ApiResponse = get("/api/bughunter/status")

    fun applyBugHunter(reason: String): ApiResponse =
        post("/api/bughunter/apply", JSONObject().put("reason", reason))

    fun submitBugReport(title: String, details: String): ApiResponse =
        post("/api/bughunter/reports", JSONObject().put("title", title).put("details", details))

    fun applyAdmin(why: String): ApiResponse {
        val answers = JSONArray()
        repeat(12) { answers.put("") }
        return post("/api/admin/apply", JSONObject().put("application", JSONObject().put("why", why).put("answers", answers)))
    }
}

fun Attachment.toJson(): JSONObject = JSONObject()
    .put("id", id)
    .put("name", name)
    .put("size", size)
    .put("type", type)
    .put("url", url)
