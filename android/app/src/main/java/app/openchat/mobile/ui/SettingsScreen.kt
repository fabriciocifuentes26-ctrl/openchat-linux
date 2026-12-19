package app.openchat.mobile.ui

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Rect
import android.net.Uri
import android.util.Base64
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.BugReport
import androidx.compose.material.icons.filled.CameraAlt
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Groups
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.Key
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Logout
import androidx.compose.material.icons.filled.Palette
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.PersonAdd
import androidx.compose.material.icons.filled.PhoneAndroid
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Save
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Shield
import androidx.compose.material.icons.filled.SmartToy
import androidx.compose.material.icons.filled.SportsEsports
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.filled.VisibilityOff
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.openchat.mobile.AppState
import app.openchat.mobile.Attachment
import app.openchat.mobile.BugHunterStatus
import app.openchat.mobile.QrLogin
import app.openchat.mobile.User
import app.openchat.mobile.s
import coil.compose.SubcomposeAsyncImage
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream

@Composable
fun SettingsScreen(state: AppState, initialPage: String, onClose: () -> Unit) {
    var page by remember { mutableStateOf(initialPage.ifBlank { "root" }) }

    fun goRoot() {
        if (page == "phone") state.clearQrLogin()
        page = "root"
    }

    BackHandler(enabled = page != "root") { goRoot() }
    BackHandler(enabled = page == "root") { onClose() }

    AnimatedContent(
        targetState = page,
        transitionSpec = {
            if (targetState == "root") {
                (slideInHorizontally(tween(230)) { -it / 3 } + fadeIn(tween(170))) togetherWith (slideOutHorizontally(tween(210)) { it } + fadeOut(tween(140)))
            } else {
                (slideInHorizontally(tween(230)) { it } + fadeIn(tween(170))) togetherWith (slideOutHorizontally(tween(210)) { -it / 3 } + fadeOut(tween(140)))
            }
        },
        label = "settings-page",
    ) { current ->
        if (current == "root") {
            SettingsRoot(state = state, onClose = onClose, onPage = { page = it })
        } else {
            val titles = mapOf(
                "account" to "My Account", "profile" to "Profile", "security" to "Security", "bots" to "Bots",
                "phone" to "Login on my phone", "activity" to "Game activity", "appearance" to "Appearance",
                "bughunter" to "Bug Hunter", "adminapply" to "Admin apply", "server" to "OpenChat server",
            )
            SettingsPage(title = titles[current] ?: "Settings", onBack = { goRoot() }) {
                when (current) {
                    "account" -> AccountPage(state, onPage = { page = it })
                    "profile" -> ProfilePage(state)
                    "security" -> SecurityPage(state)
                    "bots" -> BotsPage(state)
                    "phone" -> PhonePage(state)
                    "activity" -> ActivityPage(state)
                    "appearance" -> AppearancePage(state)
                    "bughunter" -> BugHunterPage(state)
                    "adminapply" -> AdminApplyPage(state)
                    "server" -> ServerConfigPage(state)
                }
            }
        }
    }
}

@Composable
private fun SettingsPage(title: String, onBack: () -> Unit, content: @Composable ColumnScope.() -> Unit) {
    Column(Modifier.fillMaxSize().background(OcBg)) {
        Row(
            modifier = Modifier.fillMaxWidth().background(OcBg).statusBarsPadding().height(54.dp).padding(start = 2.dp, end = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconAction(Icons.Filled.ArrowBack, "Back", onClick = onBack, tint = OcText, size = 42.dp)
            Text(title, color = OcText, fontSize = 19.sp, fontWeight = FontWeight.ExtraBold, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        }
        DividerLine(color = OcLineSoft)
        Column(
            modifier = Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(bottom = 28.dp).navigationBarsPadding(),
            content = content,
        )
    }
}

@Composable
private fun SettingsGroup(content: @Composable ColumnScope.() -> Unit) {
    Column(
        modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(OcBgDeep).border(1.dp, OcLineSoft, RoundedCornerShape(12.dp)),
        content = content,
    )
}

@Composable
private fun SettingsRoot(state: AppState, onClose: () -> Unit, onPage: (String) -> Unit) {
    val me = state.me
    Column(Modifier.fillMaxSize().background(OcBg)) {
        Row(
            modifier = Modifier.fillMaxWidth().background(OcBg).statusBarsPadding().height(54.dp).padding(start = 16.dp, end = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("Settings", color = OcText, fontSize = 21.sp, fontWeight = FontWeight.ExtraBold, modifier = Modifier.weight(1f))
            IconAction(Icons.Filled.Close, "Close settings", onClick = onClose, tint = OcTextSoft)
        }
        DividerLine(color = OcLineSoft)
        Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 14.dp).padding(top = 12.dp, bottom = 28.dp).navigationBarsPadding()) {
            if (me != null) {
                OcCard(background = OcBgDeep, padding = 14.dp, modifier = Modifier.clickable { onPage("account") }) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Avatar(user = me, size = 58.dp, showStatus = true, api = state.api)
                        Spacer(Modifier.width(14.dp))
                        Column(Modifier.weight(1f)) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text(me.name, color = OcText, fontSize = 19.sp, fontWeight = FontWeight.ExtraBold, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                                if (me.isOwner) { Spacer(Modifier.width(6.dp)); Pill("OWNER", background = LocalAccent.current.copy(alpha = 0.25f), color = Color(0xFFC9C4FF)) }
                            }
                            Text(me.handle, color = OcMuted, fontSize = 13.sp)
                            Text(me.statusLabel + if (me.customStatus.isNotBlank()) " · ${me.customStatus}" else "", color = OcMuted, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
                Spacer(Modifier.height(14.dp))
            }
            SettingsGroup {
                SettingsRow(Icons.Filled.Person, "My Account", "Profile, username and account details", onClick = { onPage("account") })
                DividerLine(color = OcLineSoft)
                SettingsRow(Icons.Filled.Edit, "Profile", "Avatar, banner, bio and custom status", onClick = { onPage("profile") })
                DividerLine(color = OcLineSoft)
                SettingsRow(Icons.Filled.Lock, "Security", "Password, devices and account deletion", onClick = { onPage("security") })
            }
            Spacer(Modifier.height(12.dp))
            SettingsGroup {
                SettingsRow(Icons.Filled.SmartToy, "Bots", "Create bots for the OpenChat API", onClick = { onPage("bots") })
                DividerLine(color = OcLineSoft)
                SettingsRow(Icons.Filled.PhoneAndroid, "Login on my phone", "QR code to sign in on another device", onClick = { onPage("phone") }, tint = Color(0xFF9BE8BC))
                DividerLine(color = OcLineSoft)
                SettingsRow(Icons.Filled.SportsEsports, "Game activity", "Show friends what you are playing", onClick = { onPage("activity") }, tint = Color(0xFFC9C4FF))
                DividerLine(color = OcLineSoft)
                SettingsRow(Icons.Filled.Palette, "Appearance", "Accent colour, avatar ring and animations", onClick = { onPage("appearance") })
            }
            Spacer(Modifier.height(12.dp))
            SettingsGroup {
                SettingsRow(Icons.Filled.BugReport, "Bug Hunter", "Apply to hunt bugs or send a report", onClick = { onPage("bughunter") }, tint = Color(0xFFF0B232))
                DividerLine(color = OcLineSoft)
                SettingsRow(Icons.Filled.Shield, "Admin apply", "Apply to become a server admin", onClick = { onPage("adminapply") })
                if (me?.isOwner == true) {
                    DividerLine(color = OcLineSoft)
                    SettingsRow(Icons.Filled.Settings, "OpenChat server", "Main server name, welcome text and channels", onClick = { onPage("server") })
                }
            }
            Spacer(Modifier.height(12.dp))
            if (state.accounts.size > 1) {
                SettingsGroup {
                    state.accounts.forEach { acc ->
                        val active = acc.token == state.token
                        SettingsRow(
                            Icons.Filled.Person, if (active) "${acc.user.name} (current)" else "Switch to ${acc.user.name}",
                            "@${acc.user.username}",
                            onClick = { if (!active) { onClose(); state.switchAccount(acc.token) } },
                            tint = if (active) OcGreen else LocalAccent.current,
                        )
                        DividerLine(color = OcLineSoft)
                    }
                    SettingsRow(Icons.Filled.PersonAdd, "Add another account", "Sign in with another username", onClick = { onClose(); state.addAnotherAccount() })
                }
                Spacer(Modifier.height(12.dp))
            }
            SettingsGroup {
                SettingsRow(Icons.Filled.Logout, "Log out", "Sign out on this phone", onClick = { onClose(); state.logout() }, tint = OcRed)
            }
            Spacer(Modifier.height(18.dp))
            Text(
                "OpenChat for Android 1.0.0\nAPI: openchat-pjym.onrender.com",
                color = OcMutedDark, fontSize = 11.sp, lineHeight = 16.sp, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth(),
            )
        }
    }
}

@Composable
private fun NoteText(text: String?, ok: Boolean = false) {
    AnimatedVisibility(visible = !text.isNullOrBlank(), enter = fadeIn() + expandVertically(), exit = fadeOut() + shrinkVertically()) {
        Text(
            text.orEmpty(),
            color = if (ok) Color(0xFF9BE8BC) else Color(0xFFFFB4B8),
            fontSize = 13.sp, lineHeight = 18.sp,
            modifier = Modifier.padding(top = 10.dp),
        )
    }
}

// =====================================================================
// MY ACCOUNT
// =====================================================================
@Composable
private fun AccountPage(state: AppState, onPage: (String) -> Unit) {
    val me = state.me ?: return
    val scope = rememberCoroutineScope()
    val clipboard = LocalClipboardManager.current
    var editUsername by remember { mutableStateOf(false) }

    Column(Modifier.padding(14.dp)) {
        OcCard(background = OcBgDeep, padding = 0.dp) {
            Box(
                modifier = Modifier.fillMaxWidth().height(86.dp).background(
                    Brush.linearGradient(listOf(LocalAccent.current, avatarColor(me.username)))
                ),
            )
            Column(Modifier.padding(horizontal = 16.dp).padding(bottom = 16.dp)) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Bottom) {
                    Box(Modifier.offset(y = (-24).dp)) { Avatar(user = me, size = 66.dp, showStatus = true, api = state.api) }
                    Spacer(Modifier.width(12.dp))
                    Column(Modifier.weight(1f).padding(bottom = 4.dp)) {
                        Text(me.name, color = OcText, fontSize = 20.sp, fontWeight = FontWeight.ExtraBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(me.handle, color = OcMuted, fontSize = 13.sp)
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.offset(y = (-10).dp)) {
                    OcButton(text = "Edit profile", icon = Icons.Filled.Edit, height = 38.dp, modifier = Modifier.weight(1f), onClick = { onPage("profile") })
                    OcButton(text = "Security", icon = Icons.Filled.Lock, kind = OcButtonKind.SECONDARY, height = 38.dp, modifier = Modifier.weight(1f), onClick = { onPage("security") })
                }
            }
        }
        Spacer(Modifier.height(14.dp))
        SettingsGroup {
            InfoRow("Display name", me.displayName.ifBlank { "Not set" })
            DividerLine(color = OcLineSoft)
            InfoRow("Username", me.username, actionLabel = "Edit") { editUsername = true }
            DividerLine(color = OcLineSoft)
            InfoRow("Email", me.email ?: "Not set (kept private)")
            DividerLine(color = OcLineSoft)
            InfoRow("Member since", formatDateLong(me.createdAt))
            DividerLine(color = OcLineSoft)
            InfoRow("User ID", me.id, actionIcon = true) {
                clipboard.setText(AnnotatedString(me.id))
                state.showToast("User ID copied")
            }
            DividerLine(color = OcLineSoft)
            InfoRow("Account type", when {
                me.isOwner -> "Owner"
                me.isAdmin -> "Admin"
                me.local -> "Local guest user"
                else -> "Member"
            })
            if (!me.playingGame.isNullOrBlank()) {
                DividerLine(color = OcLineSoft)
                InfoRow("Playing now", me.playingGame ?: "")
            }
        }
        Spacer(Modifier.height(14.dp))
        OcCard(background = OcBgDeep, padding = 14.dp) {
            Text("Your data", color = OcText, fontSize = 15.sp, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(4.dp))
            Text(
                "OpenChat stores a SHA-256 hash of your email, date of birth, name and username on your account. Account email addresses are never sent back to apps.",
                color = OcMuted, fontSize = 12.sp, lineHeight = 18.sp,
            )
        }
    }

    if (editUsername) {
        PromptDialog(
            title = "Change username", label = "Username", initial = me.username, placeholder = "username", maxLength = 32,
            onDismiss = { editUsername = false },
            onConfirm = { value ->
                editUsername = false
                if (value.isBlank() || value == me.username) return@PromptDialog
                scope.launch {
                    val res = state.updateUsername(value)
                    if (!res.success) state.showToast(res.message)
                }
            },
        )
    }
}

@Composable
private fun InfoRow(label: String, value: String, actionLabel: String? = null, actionIcon: Boolean = false, onAction: (() -> Unit)? = null) {
    Row(
        modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(label.uppercase(), color = OcMuted, fontSize = 10.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.5.sp)
            Spacer(Modifier.height(2.dp))
            Text(value, color = OcText, fontSize = 14.sp, fontWeight = FontWeight.Medium, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        if (actionLabel != null && onAction != null) {
            OcButton(text = actionLabel, kind = OcButtonKind.GHOST, height = 34.dp, onClick = onAction)
        } else if (actionIcon && onAction != null) {
            IconAction(Icons.Filled.ContentCopy, "Copy", onClick = onAction, tint = OcMuted, size = 36.dp, iconSize = 18.dp)
        }
    }
}

// =====================================================================
// PROFILE
// =====================================================================
@Composable
private fun ProfilePage(state: AppState) {
    val me = state.me ?: return
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var displayName by remember(me.id) { mutableStateOf(me.displayName) }
    var bio by remember(me.id) { mutableStateOf(me.bio) }
    var customStatus by remember(me.id) { mutableStateOf(me.customStatus) }
    var banner by remember(me.id) { mutableStateOf(me.banner ?: "") }
    var customHex by remember { mutableStateOf("") }
    var note by remember { mutableStateOf<String?>(null) }
    var noteOk by remember { mutableStateOf(false) }
    var saving by remember { mutableStateOf(false) }
    var imageBusy by remember { mutableStateOf(false) }

    val avatarPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri: Uri? ->
        if (uri != null) {
            scope.launch {
                imageBusy = true; note = null
                val data = withContext(Dispatchers.IO) { imageToDataUrl(context, uri, 256, 256, square = true, format = Bitmap.CompressFormat.PNG, quality = 100) }
                imageBusy = false
                if (data == null) { note = "Could not read that image."; noteOk = false }
                else {
                    val res = state.updateAvatar(data)
                    if (!res.success) { note = res.message; noteOk = false }
                }
            }
        }
    }
    val bannerPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri: Uri? ->
        if (uri != null) {
            scope.launch {
                imageBusy = true; note = null
                val data = withContext(Dispatchers.IO) { imageToDataUrl(context, uri, 960, 320, square = false, format = Bitmap.CompressFormat.JPEG, quality = 84) }
                imageBusy = false
                if (data == null) { note = "Could not read that image."; noteOk = false }
                else {
                    val res = state.updateBanner(data)
                    if (!res.success) { note = res.message; noteOk = false }
                }
            }
        }
    }

    val bannerColors = listOf("#7c5cff", "#5865f2", "#4f8cff", "#23a55a", "#f0b232", "#f97316", "#f23f43", "#eb459e", "#1abc9c", "#2f3136")

    Column(Modifier.padding(14.dp)) {
        OcCard(background = OcBgDeep, padding = 14.dp) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Avatar(user = me, size = 62.dp, showStatus = true, api = state.api)
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text(me.name, color = OcText, fontSize = 17.sp, fontWeight = FontWeight.Bold)
                    Text(me.handle, color = OcMuted, fontSize = 12.sp)
                }
                if (imageBusy) CircularProgressIndicator(color = LocalAccent.current, strokeWidth = 2.dp, modifier = Modifier.size(20.dp))
            }
            Spacer(Modifier.height(12.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OcButton(text = "Change avatar", icon = Icons.Filled.CameraAlt, height = 38.dp, modifier = Modifier.weight(1f), enabled = !imageBusy, onClick = { avatarPicker.launch("image/*") })
                OcButton(text = "Remove", kind = OcButtonKind.SECONDARY, height = 38.dp, modifier = Modifier.weight(1f), enabled = !imageBusy && me.avatar != null, onClick = {
                    scope.launch { val res = state.updateAvatar(null); if (!res.success) { note = res.message; noteOk = false } }
                })
            }
            Spacer(Modifier.height(12.dp))
            DividerLine(color = OcLineSoft)
            Spacer(Modifier.height(12.dp))
            FieldLabel("Banner image")
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OcButton(text = "Upload banner", icon = Icons.Filled.CameraAlt, height = 38.dp, modifier = Modifier.weight(1f), enabled = !imageBusy, onClick = { bannerPicker.launch("image/*") })
                OcButton(text = "Remove", kind = OcButtonKind.SECONDARY, height = 38.dp, modifier = Modifier.weight(1f), enabled = !imageBusy && me.bannerImage != null, onClick = {
                    scope.launch { val res = state.updateBanner(null); if (!res.success) { note = res.message; noteOk = false } }
                })
            }
        }
        Spacer(Modifier.height(12.dp))
        OcCard(background = OcBgDeep, padding = 14.dp) {
            FieldLabel("Display name")
            OcTextField(value = displayName, onValueChange = { displayName = it; note = null }, placeholder = me.username, maxLength = 32, container = OcInput)
            Spacer(Modifier.height(12.dp))
            FieldLabel("Custom status")
            OcTextField(value = customStatus, onValueChange = { customStatus = it; note = null }, placeholder = "What are you up to?", maxLength = 60, container = OcInput)
            Spacer(Modifier.height(12.dp))
            FieldLabel("About me")
            OcTextField(value = bio, onValueChange = { bio = it; note = null }, placeholder = "Tell people a little about you", maxLength = 190, container = OcInput, singleLine = false, minLines = 3)
            Spacer(Modifier.height(12.dp))
            FieldLabel("Banner colour")
            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(9.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(
                    modifier = Modifier.size(38.dp).clip(CircleShape).background(OcInput).border(2.dp, if (banner.isBlank()) Color.White else Color.Transparent, CircleShape).clickable { banner = ""; note = null },
                    contentAlignment = Alignment.Center,
                ) { Text("Off", color = OcTextSoft, fontSize = 10.sp, fontWeight = FontWeight.Bold) }
                bannerColors.forEach { hex ->
                    val c = parseHexColor(hex) ?: OcBlurple
                    val selected = banner.equals(hex, ignoreCase = true)
                    Box(
                        modifier = Modifier.size(38.dp).clip(CircleShape).background(c).border(2.dp, if (selected) Color.White else Color.Transparent, CircleShape).clickable { banner = hex; note = null },
                        contentAlignment = Alignment.Center,
                    ) { if (selected) Icon(Icons.Filled.Check, contentDescription = null, tint = Color.White, modifier = Modifier.size(18.dp)) }
                }
            }
            Spacer(Modifier.height(10.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                OcTextField(value = customHex, onValueChange = { customHex = it.take(7); note = null }, placeholder = "#7c5cff", maxLength = 7, container = OcInput, modifier = Modifier.weight(1f))
                Spacer(Modifier.width(8.dp))
                OcButton(text = "Use colour", kind = OcButtonKind.SECONDARY, height = 42.dp, onClick = {
                    val v = customHex.trim()
                    if (Regex("^#[0-9a-fA-F]{6}$").matches(v)) { banner = v.lowercase(); note = null } else { note = "Enter a hex colour like #7c5cff."; noteOk = false }
                })
            }
            if (banner.isNotBlank()) {
                Spacer(Modifier.height(10.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(22.dp).clip(CircleShape).background(parseHexColor(banner) ?: OcBlurple))
                    Spacer(Modifier.width(8.dp))
                    Text("Banner colour: $banner", color = OcMuted, fontSize = 12.sp)
                }
            }
            NoteText(note, noteOk)
            Spacer(Modifier.height(14.dp))
            OcButton(
                text = "Save changes", icon = Icons.Filled.Save, modifier = Modifier.fillMaxWidth(), loading = saving, height = 46.dp,
                onClick = {
                    if (saving) return@OcButton
                    saving = true; note = null
                    scope.launch {
                        val res = state.updateProfile(displayName.trim(), bio, customStatus.trim(), banner.ifBlank { null })
                        saving = false
                        noteOk = res.success
                        note = if (res.success) "Profile saved." else res.message.ifBlank { "Could not save your profile." }
                    }
                },
            )
        }
        Spacer(Modifier.height(10.dp))
        Text("Changes to avatar and banner image save right away. Other fields save when you press Save changes.", color = OcMutedDark, fontSize = 11.sp, lineHeight = 16.sp)
    }
}

internal fun imageToDataUrl(context: Context, uri: Uri, targetW: Int, targetH: Int, square: Boolean, format: Bitmap.CompressFormat, quality: Int): String? {
    return runCatching {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
        var sample = 1
        while (bounds.outWidth / (sample * 2) >= targetW && bounds.outHeight / (sample * 2) >= targetH) sample *= 2
        val opts = BitmapFactory.Options().apply { inSampleSize = sample }
        val src = context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, opts) } ?: return null
        val out = Bitmap.createBitmap(targetW, targetH, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(out)
        val paint = Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG)
        val w = src.width; val h = src.height
        if (square) {
            val m = minOf(w, h)
            val srcRect = Rect((w - m) / 2, (h - m) / 2, (w - m) / 2 + m, (h - m) / 2 + m)
            canvas.drawBitmap(src, srcRect, Rect(0, 0, targetW, targetH), paint)
        } else {
            val scale = maxOf(targetW.toFloat() / w, targetH.toFloat() / h)
            val sw = (targetW / scale).toInt().coerceAtLeast(1)
            val sh = (targetH / scale).toInt().coerceAtLeast(1)
            val srcRect = Rect((w - sw) / 2, (h - sh) / 2, (w - sw) / 2 + sw, (h - sh) / 2 + sh)
            canvas.drawBitmap(src, srcRect, Rect(0, 0, targetW, targetH), paint)
        }
        val baos = ByteArrayOutputStream()
        out.compress(format, quality, baos)
        val mime = if (format == Bitmap.CompressFormat.PNG) "png" else "jpeg"
        "data:image/$mime;base64," + Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP)
    }.getOrNull()
}

// =====================================================================
// SECURITY
// =====================================================================
@Composable
private fun SecurityPage(state: AppState) {
    val me = state.me ?: return
    val scope = rememberCoroutineScope()
    var current by remember { mutableStateOf("") }
    var next by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf("") }
    var pwNote by remember { mutableStateOf<String?>(null) }
    var pwOk by remember { mutableStateOf(false) }
    var pwBusy by remember { mutableStateOf(false) }
    var showPw by remember { mutableStateOf(false) }
    var devicesNote by remember { mutableStateOf<String?>(null) }
    var devicesOk by remember { mutableStateOf(false) }
    var deletePass by remember { mutableStateOf("") }
    var deleteNote by remember { mutableStateOf<String?>(null) }
    var confirmDelete by remember { mutableStateOf(false) }

    Column(Modifier.padding(14.dp)) {
        if (me.hasPassword) {
            OcCard(background = OcBgDeep, padding = 14.dp) {
                Text("Change password", color = OcText, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                Spacer(Modifier.height(3.dp))
                Text("A password change signs every other device out.", color = OcMuted, fontSize = 12.sp)
                Spacer(Modifier.height(12.dp))
                FieldLabel("Current password")
                OcTextField(value = current, onValueChange = { current = it; pwNote = null }, placeholder = "Current password", maxLength = 128, container = OcInput, visualTransformation = if (showPw) VisualTransformation.None else PasswordVisualTransformation())
                Spacer(Modifier.height(10.dp))
                FieldLabel("New password (12+ characters)")
                OcTextField(value = next, onValueChange = { next = it; pwNote = null }, placeholder = "New password", maxLength = 128, container = OcInput, visualTransformation = if (showPw) VisualTransformation.None else PasswordVisualTransformation())
                Spacer(Modifier.height(10.dp))
                FieldLabel("Confirm new password")
                OcTextField(value = confirm, onValueChange = { confirm = it; pwNote = null }, placeholder = "Confirm new password", maxLength = 128, container = OcInput, visualTransformation = if (showPw) VisualTransformation.None else PasswordVisualTransformation())
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.clickable { showPw = !showPw }.padding(top = 8.dp)) {
                    Icon(if (showPw) Icons.Filled.VisibilityOff else Icons.Filled.Visibility, contentDescription = null, tint = OcMuted, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(6.dp))
                    Text(if (showPw) "Hide passwords" else "Show passwords", color = OcMuted, fontSize = 12.sp)
                }
                NoteText(pwNote, pwOk)
                Spacer(Modifier.height(12.dp))
                OcButton(
                    text = "Change password", icon = Icons.Filled.Key, modifier = Modifier.fillMaxWidth(), loading = pwBusy, onClick = {
                        if (pwBusy) return@OcButton
                        if (current.isEmpty() || next.isEmpty()) { pwNote = "Fill in your current and new password."; pwOk = false; return@OcButton }
                        if (next.length < 12) { pwNote = "New password must be 12–128 characters."; pwOk = false; return@OcButton }
                        if (next != confirm) { pwNote = "The new passwords do not match."; pwOk = false; return@OcButton }
                        pwNote = null; pwBusy = true
                        scope.launch {
                            val res = state.changePassword(current, next)
                            pwBusy = false
                            pwOk = res.success
                            pwNote = if (res.success) "Password changed. Other devices were signed out." else res.message.ifBlank { "Could not change your password." }
                            if (res.success) { current = ""; next = ""; confirm = "" }
                        }
                    },
                )
            }
            Spacer(Modifier.height(12.dp))
        } else {
            OcCard(background = OcBgDeep, padding = 14.dp) {
                Text("Password", color = OcText, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                Spacer(Modifier.height(4.dp))
                Text("This account signs in with Google, so there is no password to change here.", color = OcMuted, fontSize = 13.sp)
            }
            Spacer(Modifier.height(12.dp))
        }

        OcCard(background = OcBgDeep, padding = 14.dp) {
            Text("Devices", color = OcText, fontSize = 16.sp, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(4.dp))
            Text("Sign out of every other phone, browser and computer. This phone stays signed in.", color = OcMuted, fontSize = 12.sp, lineHeight = 18.sp)
            NoteText(devicesNote, devicesOk)
            Spacer(Modifier.height(12.dp))
            OcButton(text = "Log out other devices", icon = Icons.Filled.Logout, kind = OcButtonKind.SECONDARY, modifier = Modifier.fillMaxWidth(), onClick = {
                scope.launch {
                    val res = state.logoutOthers()
                    devicesOk = res.success
                    devicesNote = if (res.success) "Signed out of ${res.body.optInt("removed", 0)} other device(s)." else res.message
                }
            })
        }
        Spacer(Modifier.height(12.dp))

        OcCard(background = OcBgDeep, padding = 14.dp, border = OcRed.copy(alpha = 0.35f)) {
            Text("Delete account", color = OcRed, fontSize = 16.sp, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(4.dp))
            Text("Removes your account, friends list, bots, servers you own and avatar. Messages you already sent stay in their channels. This cannot be undone.", color = OcMuted, fontSize = 12.sp, lineHeight = 18.sp)
            Spacer(Modifier.height(12.dp))
            FieldLabel(if (me.hasPassword) "Password" else "Type DELETE to confirm")
            OcTextField(value = deletePass, onValueChange = { deletePass = it; deleteNote = null }, placeholder = if (me.hasPassword) "Your password" else "DELETE", maxLength = 128, container = OcInput, visualTransformation = if (me.hasPassword) PasswordVisualTransformation() else VisualTransformation.None)
            NoteText(deleteNote)
            Spacer(Modifier.height(12.dp))
            OcButton(text = "Delete account", icon = Icons.Filled.Delete, kind = OcButtonKind.DANGER, modifier = Modifier.fillMaxWidth(), onClick = { confirmDelete = true })
        }
    }

    if (confirmDelete) {
        ConfirmDialog(
            title = "Delete your account?",
            text = "This permanently removes your OpenChat account for ${me.username}. You cannot undo this.",
            confirmLabel = "Delete account", danger = true,
            onDismiss = { confirmDelete = false },
            onConfirm = {
                confirmDelete = false
                scope.launch {
                    val res = state.deleteAccount(deletePass)
                    if (!res.success) { deleteNote = res.message.ifBlank { "Could not delete the account." }; deletePass = "" }
                }
            },
        )
    }
}

// =====================================================================
// BOTS
// =====================================================================
@Composable
private fun BotsPage(state: AppState) {
    val scope = rememberCoroutineScope()
    val clipboard = LocalClipboardManager.current
    var tag by remember { mutableStateOf("") }
    var name by remember { mutableStateOf("") }
    var note by remember { mutableStateOf<String?>(null) }
    var noteOk by remember { mutableStateOf(false) }
    var creating by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) { state.loadBots() }

    Column(Modifier.padding(14.dp)) {
        Text("Bots talk to OpenChat through the REST API only. They have no browser page.", color = OcMuted, fontSize = 13.sp, lineHeight = 19.sp)
        Spacer(Modifier.height(12.dp))
        OcCard(background = OcBgDeep, padding = 14.dp) {
            Text("Create a bot", color = OcText, fontSize = 16.sp, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(10.dp))
            FieldLabel("Bot tag", required = true)
            OcTextField(value = tag, onValueChange = { tag = it; note = null }, placeholder = "myhelperbot", maxLength = 32, container = OcInput)
            Spacer(Modifier.height(10.dp))
            FieldLabel("Display name")
            OcTextField(value = name, onValueChange = { name = it; note = null }, placeholder = "My Helper Bot", maxLength = 32, container = OcInput)
            NoteText(note, noteOk)
            Spacer(Modifier.height(12.dp))
            OcButton(
                text = "Create bot", icon = Icons.Filled.SmartToy, modifier = Modifier.fillMaxWidth(), loading = creating, onClick = {
                    if (creating) return@OcButton
                    if (tag.trim().length < 2) { note = "Tag must be 2–32 characters."; noteOk = false; return@OcButton }
                    creating = true; note = null
                    scope.launch {
                        val res = state.createBot(tag.trim(), name.trim())
                        creating = false
                        noteOk = res.success
                        note = if (res.success) "Bot created. Copy its token below." else res.message.ifBlank { "Could not create the bot." }
                        if (res.success) { tag = ""; name = "" }
                    }
                },
            )
        }
        Spacer(Modifier.height(14.dp))
        Text("YOUR BOTS", color = OcMuted, fontSize = 11.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.6.sp)
        Spacer(Modifier.height(6.dp))
        if (state.botsLoading && state.bots.isEmpty()) {
            LoadingRow("Loading bots…")
        } else if (state.bots.isEmpty()) {
            Text("You have no bots yet.", color = OcMuted, fontSize = 13.sp, modifier = Modifier.padding(vertical = 10.dp))
        }
        state.bots.forEach { bot ->
            OcCard(background = OcPanel, padding = 12.dp, modifier = Modifier.padding(bottom = 10.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(42.dp).clip(CircleShape).background(avatarColor(bot.tag)), contentAlignment = Alignment.Center) {
                        Text((bot.name.ifBlank { bot.tag }.firstOrNull() ?: 'B').uppercaseChar().toString(), color = Color.White, fontWeight = FontWeight.Bold, fontSize = 18.sp)
                    }
                    Spacer(Modifier.width(10.dp))
                    Column(Modifier.weight(1f)) {
                        Text(bot.name, color = OcText, fontSize = 15.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text("@${bot.tag}", color = OcMuted, fontSize = 12.sp)
                    }
                }
                Spacer(Modifier.height(10.dp))
                val token = bot.token
                if (!token.isNullOrBlank()) {
                    Box(Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).background(OcInputDark).padding(10.dp)) {
                        SelectionContainer {
                            Text(token, color = OcTextSoft, fontSize = 10.sp, lineHeight = 14.sp, fontFamily = FontFamily.Monospace)
                        }
                    }
                    Spacer(Modifier.height(8.dp))
                } else {
                    Text("Token hidden. Press New token to create and reveal one.", color = OcMuted, fontSize = 11.sp)
                    Spacer(Modifier.height(8.dp))
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (!token.isNullOrBlank()) {
                        OcButton(text = "Copy token", icon = Icons.Filled.ContentCopy, height = 36.dp, kind = OcButtonKind.SECONDARY, modifier = Modifier.weight(1f), onClick = {
                            clipboard.setText(AnnotatedString(token))
                            state.showToast("Bot token copied")
                        })
                    }
                    OcButton(text = "New token", icon = Icons.Filled.Refresh, height = 36.dp, kind = OcButtonKind.SECONDARY, modifier = Modifier.weight(1f), onClick = {
                        scope.launch { state.regenerateBotToken(bot.id) }
                    })
                    OcButton(text = "Delete", icon = Icons.Filled.Delete, height = 36.dp, kind = OcButtonKind.DANGER, modifier = Modifier.weight(1f), onClick = {
                        scope.launch { state.deleteBot(bot.id) }
                    })
                }
            }
        }
        Spacer(Modifier.height(6.dp))
        OcCard(background = OcBgDeep, padding = 12.dp) {
            Text("API help", color = OcText, fontSize = 14.sp, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(4.dp))
            Text("Send the bot token as an Authorization: Bearer <token> header to https://openchat-pjym.onrender.com/api/. Bots can read channels and post messages with their own identity.", color = OcMuted, fontSize = 12.sp, lineHeight = 18.sp)
        }
    }
}

// =====================================================================
// LOGIN ON MY PHONE
// =====================================================================
@Composable
private fun PhonePage(state: AppState) {
    val scope = rememberCoroutineScope()
    LaunchedEffect(Unit) { state.createQrLogin() }
    DisposableEffect(Unit) { onDispose { state.clearQrLogin() } }

    var nowMs by remember { mutableStateOf(System.currentTimeMillis()) }
    LaunchedEffect(Unit) {
        while (true) {
            delay(500)
            nowMs = System.currentTimeMillis()
        }
    }
    val qr = state.qrCode
    val secondsLeft = if (state.qrExpiresAt > 0) ((state.qrExpiresAt - nowMs) / 1000).toInt().coerceAtLeast(0) else 0
    val expiredNow = qr != null && secondsLeft <= 0 && state.qrState in listOf("waiting", "scanned")
    val effectiveState = if (expiredNow) "expired" else state.qrState

    Column(Modifier.padding(14.dp)) {
        Text("Sign in on your phone without typing your password. Scan this QR code with your phone camera, then approve the request here. The app never opens a browser.", color = OcMuted, fontSize = 13.sp, lineHeight = 19.sp)
        Spacer(Modifier.height(14.dp))
        OcCard(background = OcBgDeep, padding = 18.dp) {
            when {
                effectiveState == "loading" || (qr == null && effectiveState != "error") -> {
                    Column(Modifier.fillMaxWidth().padding(vertical = 26.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        CircularProgressIndicator(color = LocalAccent.current, strokeWidth = 2.dp, modifier = Modifier.size(24.dp))
                        Spacer(Modifier.height(10.dp))
                        Text("Making a QR code…", color = OcMuted, fontSize = 13.sp)
                    }
                }
                effectiveState == "error" || (qr == null && state.qrError != null) -> {
                    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(state.qrError ?: "Could not create a phone login code.", color = Color(0xFFFFB4B8), fontSize = 14.sp, textAlign = TextAlign.Center)
                        Spacer(Modifier.height(12.dp))
                        OcButton(text = "Try again", icon = Icons.Filled.Refresh, onClick = { scope.launch { state.createQrLogin() } })
                    }
                }
                effectiveState == "approved" -> PhoneStateCard("✓", "Phone signed in", "Your phone is now logged in to ${state.me?.username ?: "your account"}.", OcGreen) {
                    OcButton(text = "Make another code", icon = Icons.Filled.Refresh, modifier = Modifier.fillMaxWidth(), onClick = { scope.launch { state.createQrLogin() } })
                }
                effectiveState == "denied" -> PhoneStateCard("×", "Login denied", "The phone was not signed in. No account changes were made.", OcRed) {
                    OcButton(text = "Make a new code", icon = Icons.Filled.Refresh, modifier = Modifier.fillMaxWidth(), onClick = { scope.launch { state.createQrLogin() } })
                }
                effectiveState == "expired" -> PhoneStateCard("!", "Code expired", "This QR code is no longer valid. Make a new one and scan it again.", OcYellow) {
                    OcButton(text = "Make a new code", icon = Icons.Filled.Refresh, modifier = Modifier.fillMaxWidth(), onClick = { scope.launch { state.createQrLogin() } })
                }
                else -> {
                    val bmp = remember(qr?.qr) { decodeDataImage(qr?.qr) }
                    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
                        Box(
                            modifier = Modifier.clip(RoundedCornerShape(14.dp)).background(Color.White).padding(12.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            if (bmp != null) {
                                Image(bitmap = bmp, contentDescription = "QR code to log in on your phone", modifier = Modifier.size(230.dp), contentScale = ContentScale.Fit)
                            } else {
                                Box(Modifier.size(230.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator(color = OcBlurple, strokeWidth = 2.dp, modifier = Modifier.size(24.dp)) }
                            }
                        }
                        Spacer(Modifier.height(12.dp))
                        Text(
                            "Code expires in ${secondsLeft / 60}:${(secondsLeft % 60).toString().padStart(2, '0')}",
                            color = if (secondsLeft <= 20) OcYellow else OcTextSoft, fontSize = 13.sp, fontWeight = FontWeight.SemiBold,
                        )
                        if (state.qrState == "scanned") {
                            Spacer(Modifier.height(14.dp))
                            Box(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(OcPanel).border(1.dp, LocalAccent.current.copy(alpha = 0.65f), RoundedCornerShape(12.dp)).padding(14.dp)) {
                                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Icon(Icons.Filled.PhoneAndroid, contentDescription = null, tint = LocalAccent.current, modifier = Modifier.size(17.dp))
                                        Spacer(Modifier.width(6.dp))
                                        Text("NEW PHONE LOGIN", color = Color(0xFFC9C4FF), fontSize = 11.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.6.sp)
                                    }
                                    Spacer(Modifier.height(8.dp))
                                    Text("A phone wants to log in", color = OcText, fontSize = 17.sp, fontWeight = FontWeight.Bold)
                                    Spacer(Modifier.height(4.dp))
                                    Text(state.qrDevice.ifBlank { "Unknown device" }, color = OcMuted, fontSize = 12.sp, textAlign = TextAlign.Center, maxLines = 3, overflow = TextOverflow.Ellipsis)
                                    Spacer(Modifier.height(12.dp))
                                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                        OcButton(text = "Approve", icon = Icons.Filled.Check, kind = OcButtonKind.SUCCESS, modifier = Modifier.weight(1f), loading = state.qrBusy, onClick = { scope.launch { state.respondQrLogin(true) } })
                                        OcButton(text = "Deny", kind = OcButtonKind.SECONDARY, modifier = Modifier.weight(1f), enabled = !state.qrBusy, onClick = { scope.launch { state.respondQrLogin(false) } })
                                    }
                                }
                            }
                        } else {
                            Spacer(Modifier.height(10.dp))
                            Text("Open the camera on your phone and scan this code. Keep this screen open.", color = OcMuted, fontSize = 13.sp, textAlign = TextAlign.Center, lineHeight = 19.sp)
                        }
                        Spacer(Modifier.height(12.dp))
                        OcButton(text = "New code", kind = OcButtonKind.GHOST, icon = Icons.Filled.Refresh, onClick = { scope.launch { state.createQrLogin() } })
                    }
                }
            }
        }
        Spacer(Modifier.height(12.dp))
        OcCard(background = OcBgDeep, padding = 14.dp) {
            Text("How it works", color = OcText, fontSize = 16.sp, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(10.dp))
            PhoneStep("1", "Open the camera on the phone you want to sign in.")
            PhoneStep("2", "Point it at the QR code on this screen and open the OpenChat link.")
            PhoneStep("3", "Come back here and press Approve.")
            Spacer(Modifier.height(6.dp))
            Text("The code works once and expires after 2 minutes. Only approve a phone you control.", color = OcMuted, fontSize = 12.sp, lineHeight = 18.sp)
        }
    }
}

@Composable
private fun PhoneStateCard(symbol: String, title: String, copy: String, color: Color, action: @Composable () -> Unit) {
    Column(Modifier.fillMaxWidth().padding(vertical = 8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Box(Modifier.size(64.dp).clip(CircleShape).background(color.copy(alpha = 0.18f)).border(2.dp, color, CircleShape), contentAlignment = Alignment.Center) {
            Text(symbol, color = color, fontSize = 30.sp, fontWeight = FontWeight.Black)
        }
        Spacer(Modifier.height(12.dp))
        Text(title, color = OcText, fontSize = 18.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(5.dp))
        Text(copy, color = OcMuted, fontSize = 13.sp, textAlign = TextAlign.Center, lineHeight = 19.sp)
        Spacer(Modifier.height(16.dp))
        action()
    }
}

@Composable
private fun PhoneStep(number: String, text: String) {
    Row(Modifier.fillMaxWidth().padding(vertical = 5.dp), verticalAlignment = Alignment.Top) {
        Box(Modifier.size(24.dp).clip(CircleShape).background(LocalAccent.current), contentAlignment = Alignment.Center) {
            Text(number, color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold)
        }
        Spacer(Modifier.width(10.dp))
        Text(text, color = OcTextSoft, fontSize = 13.sp, lineHeight = 19.sp, modifier = Modifier.padding(top = 2.dp))
    }
}

// =====================================================================
// GAME ACTIVITY
// =====================================================================
@Composable
private fun ActivityPage(state: AppState) {
    val scope = rememberCoroutineScope()
    var query by remember { mutableStateOf("") }
    var customName by remember { mutableStateOf("") }
    var note by remember { mutableStateOf<String?>(null) }
    var noteOk by remember { mutableStateOf(false) }
    var busyName by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(Unit) { if (state.games == null) state.loadGames() }

    val g = state.games
    Column(Modifier.padding(14.dp)) {
        Text("Pick the game you are playing right now. Your friends see it on your profile and in friend lists.", color = OcMuted, fontSize = 13.sp, lineHeight = 19.sp)
        Spacer(Modifier.height(14.dp))

        when {
            g == null && state.gamesLoading -> OcCard(background = OcBgDeep, padding = 14.dp) { LoadingRow("Loading games…") }
            g == null -> OcCard(background = OcBgDeep, padding = 14.dp) {
                Text(state.gamesError ?: "Could not load game activity.", color = Color(0xFFFFB4B8), fontSize = 13.sp)
                Spacer(Modifier.height(10.dp))
                OcButton(text = "Try again", icon = Icons.Filled.Refresh, onClick = { scope.launch { state.loadGames() } })
            }
            else -> {
                OcCard(background = OcBgDeep, padding = 14.dp) {
                    Text("PLAYING NOW", color = OcMuted, fontSize = 10.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.6.sp)
                    Spacer(Modifier.height(8.dp))
                    if (g.playing != null) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(g.playing, color = OcText, fontSize = 17.sp, fontWeight = FontWeight.Bold, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                Text("Visible to your friends", color = OcMuted, fontSize = 12.sp)
                            }
                            Spacer(Modifier.width(8.dp))
                            OcButton(text = "Stop playing", kind = OcButtonKind.DANGER, height = 36.dp, loading = busyName == "__stop__", onClick = {
                                if (busyName != null) return@OcButton
                                busyName = "__stop__"
                                scope.launch { state.playGame(null); busyName = null }
                            })
                        }
                    } else {
                        Text("You are not playing a game right now.", color = OcMuted, fontSize = 13.sp)
                    }
                }
                Spacer(Modifier.height(12.dp))
                OcCard(background = OcBgDeep, padding = 14.dp) {
                    Text("Choose a game", color = OcText, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                    Spacer(Modifier.height(10.dp))
                    OcTextField(value = query, onValueChange = { query = it }, placeholder = "Search games", maxLength = 40, container = OcInput, leadingIcon = Icons.Filled.Search)
                    Spacer(Modifier.height(8.dp))
                    val mineKeys = g.mine.map { it.lowercase() }.toSet()
                    val items = (g.mine.map { it to true } + g.presets.filter { it.lowercase() !in mineKeys }.map { it to false })
                        .filter { query.isBlank() || it.first.contains(query.trim(), ignoreCase = true) }
                    if (items.isEmpty()) {
                        Text(if (query.isBlank()) "No games yet." else "No games match your search.", color = OcMuted, fontSize = 13.sp, modifier = Modifier.padding(vertical = 14.dp))
                    }
                    items.forEach { (name, yours) ->
                        val playing = g.playing?.equals(name, ignoreCase = true) == true
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(vertical = 5.dp).clip(RoundedCornerShape(8.dp)).background(if (playing) OcInput else Color.Transparent).padding(horizontal = 8.dp, vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(Modifier.weight(1f)) {
                                Text(name, color = if (playing) Color.White else OcText, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                Row(horizontalArrangement = Arrangement.spacedBy(5.dp), modifier = Modifier.padding(top = 2.dp)) {
                                    if (yours) Pill("Yours")
                                    if (playing) Pill("Playing", background = OcGreen.copy(alpha = 0.25f), color = Color(0xFF9BE8BC))
                                }
                            }
                            Spacer(Modifier.width(6.dp))
                            if (playing) {
                                OcButton(text = "Stop", kind = OcButtonKind.DANGER, height = 34.dp, loading = busyName == "__stop__", onClick = {
                                    if (busyName != null) return@OcButton
                                    busyName = "__stop__"
                                    scope.launch { state.playGame(null); busyName = null }
                                })
                            } else {
                                OcButton(text = "Play", height = 34.dp, loading = busyName == name, onClick = {
                                    if (busyName != null) return@OcButton
                                    busyName = name
                                    scope.launch { state.playGame(name); busyName = null }
                                })
                            }
                            if (yours) {
                                Spacer(Modifier.width(6.dp))
                                OcButton(text = "Remove", kind = OcButtonKind.SECONDARY, height = 34.dp, enabled = busyName == null, onClick = {
                                    busyName = name
                                    scope.launch { state.removeGame(name); busyName = null }
                                })
                            }
                        }
                    }
                }
                Spacer(Modifier.height(12.dp))
                OcCard(background = OcBgDeep, padding = 14.dp) {
                    Text("Add your own game", color = OcText, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                    Spacer(Modifier.height(4.dp))
                    Text("Not on the list? Add up to ${g.maxCustom} games of your own.", color = OcMuted, fontSize = 12.sp)
                    Spacer(Modifier.height(10.dp))
                    FieldLabel("Game name")
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        OcTextField(value = customName, onValueChange = { customName = it; note = null }, placeholder = "e.g. Hades II", maxLength = 40, container = OcInput, modifier = Modifier.weight(1f))
                        Spacer(Modifier.width(8.dp))
                        OcButton(text = "Add game", height = 42.dp, loading = busyName == "__add__", onClick = {
                            if (busyName != null) return@OcButton
                            val name = customName.trim()
                            if (name.isEmpty()) { note = "Type a game name."; noteOk = false; return@OcButton }
                            busyName = "__add__"; note = null
                            scope.launch {
                                val res = state.addGame(name)
                                busyName = null
                                noteOk = res.success
                                note = if (res.success) "\"$name\" was added to your games." else res.message.ifBlank { "Could not add that game." }
                                if (res.success) customName = ""
                            }
                        })
                    }
                    NoteText(note, noteOk)
                }
            }
        }
    }
}

// =====================================================================
// APPEARANCE
// =====================================================================
@Composable
private fun AppearancePage(state: AppState) {
    val me = state.me ?: return
    val scope = rememberCoroutineScope()
    val accentHex = state.accentColor.toHexString()
    val ringStyles = listOf(
        "none" to "None", "rainbow" to "Rainbow", "gold" to "Gold", "rose" to "Rose",
        "ocean" to "Ocean", "neon-pink" to "Neon pink", "neon-green" to "Neon green",
        "aurora" to "Aurora", "fire" to "Fire", "ice" to "Ice", "galaxy" to "Galaxy", "pulse" to "Pulse",
    )
    val effects = listOf("none" to "Off", "emerald" to "Emerald", "crimson" to "Crimson", "violet" to "Violet", "ocean" to "Ocean", "gold" to "Gold", "rose" to "Rose", "ice" to "Ice", "rainbow" to "Rainbow")

    Column(Modifier.padding(14.dp)) {
        OcCard(background = OcBgDeep, padding = 14.dp) {
            Text("Accent colour", color = OcText, fontSize = 16.sp, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(3.dp))
            Text("Personal interface colour. It does not change the shared OpenChat branding.", color = OcMuted, fontSize = 12.sp, lineHeight = 18.sp)
            Spacer(Modifier.height(12.dp))
            AccentPalette.chunked(4).forEach { rowItems ->
                Row(Modifier.fillMaxWidth().padding(bottom = 10.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                    rowItems.forEach { (name, color) ->
                        val selected = accentHex.equals(color.toHexString(), ignoreCase = true)
                        Column(
                            modifier = Modifier.width(74.dp).clip(RoundedCornerShape(10.dp)).clickable { state.setAccent(color) }.padding(vertical = 4.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                        ) {
                            Box(
                                modifier = Modifier.size(42.dp).clip(CircleShape).background(color).border(2.5.dp, if (selected) Color.White else Color.Transparent, CircleShape),
                                contentAlignment = Alignment.Center,
                            ) { if (selected) Icon(Icons.Filled.Check, contentDescription = null, tint = Color.White, modifier = Modifier.size(21.dp)) }
                            Spacer(Modifier.height(4.dp))
                            Text(name, color = if (selected) OcText else OcMuted, fontSize = 11.sp, fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium, maxLines = 1)
                        }
                    }
                    repeat(4 - rowItems.size) { Spacer(Modifier.width(74.dp)) }
                }
            }
        }
        Spacer(Modifier.height(12.dp))

        OcCard(background = OcBgDeep, padding = 14.dp) {
            Text("Profile picture ring", color = OcText, fontSize = 16.sp, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(3.dp))
            Text("A ring around your profile picture that everyone sees next to your name.", color = OcMuted, fontSize = 12.sp, lineHeight = 18.sp)
            Spacer(Modifier.height(12.dp))
            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                ringStyles.forEach { (value, label) ->
                    val selected = me.avatarOutline.equals(value, ignoreCase = true)
                    Column(
                        modifier = Modifier.width(72.dp).clip(RoundedCornerShape(10.dp)).background(if (selected) OcInput else Color.Transparent).clickable {
                            if (me.avatarOutline != value) scope.launch { state.updateAvatarRing(value) }
                        }.padding(vertical = 8.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        Avatar(user = me, size = 40.dp, api = state.api, ringStyle = value)
                        Spacer(Modifier.height(4.dp))
                        Text(label, color = if (selected) OcText else OcMuted, fontSize = 11.sp, fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium, maxLines = 1)
                    }
                }
            }
        }
        Spacer(Modifier.height(12.dp))

        OcCard(background = OcBgDeep, padding = 14.dp) {
            Text("Profile effect", color = OcText, fontSize = 16.sp, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(3.dp))
            Text("Choose the colour of the magic ship effect on your profile card.", color = OcMuted, fontSize = 12.sp, lineHeight = 18.sp)
            Spacer(Modifier.height(12.dp))
            val currentFx = state.me?.profileEffect?.lowercase() ?: "none"
            effects.chunked(3).forEach { rowItems ->
                Row(Modifier.fillMaxWidth().padding(bottom = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    rowItems.forEach { (value, label) ->
                        val selected = currentFx == value
                        Box(
                            modifier = Modifier.weight(1f).clip(RoundedCornerShape(9.dp)).background(if (selected) LocalAccent.current else OcInput).clickable {
                                if (!selected) scope.launch { state.updateProfileEffect(value) }
                            }.padding(vertical = 10.dp),
                            contentAlignment = Alignment.Center,
                        ) { Text(label, color = if (selected) Color.White else OcTextSoft, fontSize = 13.sp, fontWeight = FontWeight.SemiBold) }
                    }
                    repeat(3 - rowItems.size) { Spacer(Modifier.weight(1f)) }
                }
            }
        }
        Spacer(Modifier.height(12.dp))

        OcCard(background = OcBgDeep, padding = 14.dp) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Animations", color = OcText, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                    Spacer(Modifier.height(2.dp))
                    Text("Animate page changes, sheets, message actions and panels. Turn off to reduce motion.", color = OcMuted, fontSize = 12.sp, lineHeight = 17.sp)
                }
                Spacer(Modifier.width(10.dp))
                Switch(
                    checked = state.animationsEnabled,
                    onCheckedChange = { state.setAnimations(it) },
                    colors = SwitchDefaults.colors(
                        checkedThumbColor = Color.White, checkedTrackColor = LocalAccent.current,
                        uncheckedThumbColor = OcTextSoft, uncheckedTrackColor = OcInput, uncheckedBorderColor = OcLine,
                    ),
                )
            }
        }
        Spacer(Modifier.height(12.dp))
        OcButton(text = "Preview my profile", icon = Icons.Filled.Person, kind = OcButtonKind.SECONDARY, modifier = Modifier.fillMaxWidth(), onClick = { state.openProfile(me) })
        Spacer(Modifier.height(8.dp))
        Text("Accent colour and motion are saved on this phone. The ring and profile effect are saved to your account.", color = OcMutedDark, fontSize = 11.sp, lineHeight = 16.sp)
    }
}

// =====================================================================
// BUG HUNTER
// =====================================================================
@Composable
private fun BugHunterPage(state: AppState) {
    val scope = rememberCoroutineScope()
    var reason by remember { mutableStateOf("") }
    var applyNote by remember { mutableStateOf<String?>(null) }
    var applyOk by remember { mutableStateOf(false) }
    var title by remember { mutableStateOf("") }
    var details by remember { mutableStateOf("") }
    var reportNote by remember { mutableStateOf<String?>(null) }
    var reportOk by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) { state.loadBugHunter() }
    val bh: BugHunterStatus? = state.bugHunter

    Column(Modifier.padding(14.dp)) {
        when {
            bh == null && state.bugHunterLoading -> OcCard(background = OcBgDeep, padding = 14.dp) { LoadingRow("Loading Bug Hunter details…") }
            bh == null -> OcCard(background = OcBgDeep, padding = 14.dp) {
                Text("Could not load Bug Hunter details.", color = Color(0xFFFFB4B8), fontSize = 13.sp)
                Spacer(Modifier.height(10.dp))
                OcButton(text = "Try again", icon = Icons.Filled.Refresh, onClick = { scope.launch { state.loadBugHunter() } })
            }
            else -> {
                OcCard(background = OcBgDeep, padding = 14.dp) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.size(46.dp).clip(CircleShape).background(OcYellow.copy(alpha = 0.18f)), contentAlignment = Alignment.Center) {
                            Icon(Icons.Filled.BugReport, contentDescription = null, tint = OcYellow, modifier = Modifier.size(24.dp))
                        }
                        Spacer(Modifier.width(12.dp))
                        Column(Modifier.weight(1f)) {
                            Text(bh.label ?: when {
                                bh.isHunter -> "Bug Hunter"
                                bh.requestStatus == "pending" -> "Application pending"
                                bh.requestStatus == "rejected" -> "Application not accepted"
                                else -> "Not a Bug Hunter yet"
                            }, color = OcText, fontSize = 17.sp, fontWeight = FontWeight.Bold)
                            Text(
                                when {
                                    bh.isHunter -> "Thank you for helping keep OpenChat safe."
                                    bh.requestStatus == "pending" -> "The owner is reviewing your application."
                                    else -> "Bug Hunters can send detailed bug reports to the owner."
                                },
                                color = OcMuted, fontSize = 12.sp, lineHeight = 17.sp,
                            )
                        }
                    }
                    val stats = bh.stats
                    if (stats != null && stats.length() > 0) {
                        Spacer(Modifier.height(12.dp))
                        DividerLine(color = OcLineSoft)
                        Spacer(Modifier.height(10.dp))
                        val keys = stats.keys()
                        while (keys.hasNext()) {
                            val k = keys.next()
                            if (stats.isNull(k)) continue
                            val v = stats.opt(k)?.toString() ?: continue
                            Row(Modifier.fillMaxWidth().padding(vertical = 3.dp), verticalAlignment = Alignment.CenterVertically) {
                                Text(k.replace('_', ' ').replaceFirstChar { it.uppercase() }, color = OcMuted, fontSize = 12.sp, modifier = Modifier.weight(1f))
                                Text(v, color = OcText, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                            }
                        }
                    }
                }
                Spacer(Modifier.height(12.dp))

                if (bh.isHunter) {
                    OcCard(background = OcBgDeep, padding = 14.dp) {
                        Text("Report a bug", color = OcText, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                        Spacer(Modifier.height(4.dp))
                        Text("Describe what went wrong and how to see it again.", color = OcMuted, fontSize = 12.sp)
                        Spacer(Modifier.height(10.dp))
                        FieldLabel("Title")
                        OcTextField(value = title, onValueChange = { title = it; reportNote = null }, placeholder = "Short summary", maxLength = 120, container = OcInput)
                        Spacer(Modifier.height(10.dp))
                        FieldLabel("Details")
                        OcTextField(value = details, onValueChange = { details = it; reportNote = null }, placeholder = "Steps to reproduce, what you expected, what happened…", maxLength = 2000, container = OcInput, singleLine = false, minLines = 4)
                        NoteText(reportNote, reportOk)
                        Spacer(Modifier.height(12.dp))
                        OcButton(
                            text = "Send bug report", icon = Icons.Filled.BugReport, modifier = Modifier.fillMaxWidth(), loading = state.bugHunterBusy, onClick = {
                                if (state.bugHunterBusy) return@OcButton
                                if (title.trim().isEmpty() || details.trim().isEmpty()) { reportNote = "Write a title and describe the bug."; reportOk = false; return@OcButton }
                                reportNote = null
                                scope.launch {
                                    val res = state.submitBugReport(title.trim(), details.trim())
                                    reportOk = res.success
                                    reportNote = if (res.success) "Bug report sent. Thank you!" else res.message.ifBlank { "Could not send the report." }
                                    if (res.success) { title = ""; details = "" }
                                }
                            },
                        )
                    }
                } else {
                    OcCard(background = OcBgDeep, padding = 14.dp) {
                        Text("Apply to be a Bug Hunter", color = OcText, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                        Spacer(Modifier.height(4.dp))
                        Text("Tell the owner why you want to help find and report bugs.", color = OcMuted, fontSize = 12.sp, lineHeight = 18.sp)
                        if (bh.requestStatus == "pending") {
                            Spacer(Modifier.height(10.dp))
                            Pill("APPLICATION PENDING", background = OcYellow.copy(alpha = 0.2f), color = Color(0xFFFFD98A))
                        }
                        if (bh.requestStatus == "rejected" && bh.requestReason.isNotBlank()) {
                            Spacer(Modifier.height(10.dp))
                            Text("Previous application: ${bh.requestReason}", color = OcMuted, fontSize = 12.sp)
                        }
                        Spacer(Modifier.height(10.dp))
                        FieldLabel("Why do you want to be a Bug Hunter?")
                        OcTextField(value = reason, onValueChange = { reason = it; applyNote = null }, placeholder = "Your answer", maxLength = 500, container = OcInput, singleLine = false, minLines = 4)
                        NoteText(applyNote, applyOk)
                        Spacer(Modifier.height(12.dp))
                        OcButton(
                            text = "Send application", icon = Icons.Filled.BugReport, modifier = Modifier.fillMaxWidth(), loading = state.bugHunterBusy,
                            enabled = bh.requestStatus != "pending", onClick = {
                                if (state.bugHunterBusy) return@OcButton
                                applyNote = null
                                scope.launch {
                                    val res = state.applyBugHunter(reason.trim())
                                    applyOk = res.success
                                    applyNote = res.body.s("message").ifBlank { res.message.ifBlank { if (res.success) "Application sent." else "Could not send the application." } }
                                    if (res.success) reason = ""
                                }
                            },
                        )
                    }
                }
            }
        }
    }
}

// =====================================================================
// ADMIN APPLY
// =====================================================================
@Composable
private fun AdminApplyPage(state: AppState) {
    val me = state.me ?: return
    val scope = rememberCoroutineScope()
    var why by remember { mutableStateOf("") }
    var note by remember { mutableStateOf<String?>(null) }
    var noteOk by remember { mutableStateOf(false) }

    Column(Modifier.padding(14.dp)) {
        if (me.isOwner || me.isAdmin) {
            OcCard(background = OcBgDeep, padding = 14.dp) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Filled.Shield, contentDescription = null, tint = LocalAccent.current, modifier = Modifier.size(24.dp))
                    Spacer(Modifier.width(10.dp))
                    Column {
                        Text(if (me.isOwner) "You are the OpenChat owner" else "You are an admin", color = OcText, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                        Text("You already have admin access.", color = OcMuted, fontSize = 12.sp)
                    }
                }
            }
        } else {
            OcCard(background = OcBgDeep, padding = 14.dp) {
                Text("Become an admin", color = OcText, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                Spacer(Modifier.height(4.dp))
                Text("Admins help welcome new members, keep chat friendly and join every server. The owner MrTristin reviews each application.", color = OcMuted, fontSize = 13.sp, lineHeight = 19.sp)
                Spacer(Modifier.height(12.dp))
                FieldLabel("Why do you want to join OpenChat and become an admin?")
                OcTextField(value = why, onValueChange = { why = it; note = null }, placeholder = "Tell the owner why you want to be an admin…", maxLength = 1200, container = OcInput, singleLine = false, minLines = 5)
                NoteText(note, noteOk)
                Spacer(Modifier.height(12.dp))
                OcButton(
                    text = "Send application", icon = Icons.Filled.Shield, modifier = Modifier.fillMaxWidth(), loading = state.adminApplyBusy, onClick = {
                        if (state.adminApplyBusy) return@OcButton
                        note = null
                        scope.launch {
                            val res = state.applyAdmin(why.trim())
                            noteOk = res.success
                            note = res.body.s("message").ifBlank { res.message.ifBlank { if (res.success) "Application sent." else "Could not send the application." } }
                            if (res.success) why = ""
                        }
                    },
                )
                Spacer(Modifier.height(8.dp))
                Text("The question is optional. You can send an empty application.", color = OcMutedDark, fontSize = 11.sp)
            }
        }
    }
}

// =====================================================================
// OPENCHAT SERVER (owner)
// =====================================================================
@Composable
private fun ServerConfigPage(state: AppState) {
    val scope = rememberCoroutineScope()
    if (state.me?.isOwner != true) {
        Box(Modifier.padding(14.dp)) { Text("Only MrTristin can manage this server.", color = OcMuted, fontSize = 13.sp) }
        return
    }
    val config = state.serverConfig
    var name by remember(config.name) { mutableStateOf(config.name) }
    var description by remember(config.description) { mutableStateOf(config.description) }
    var welcome by remember(config.welcomeMessage) { mutableStateOf(config.welcomeMessage) }
    var note by remember { mutableStateOf<String?>(null) }
    var noteOk by remember { mutableStateOf(false) }
    var saving by remember { mutableStateOf(false) }
    var showAdd by remember { mutableStateOf(false) }
    var deleteTarget by remember { mutableStateOf<app.openchat.mobile.Channel?>(null) }

    Column(Modifier.padding(14.dp)) {
        OcCard(background = OcBgDeep, padding = 14.dp) {
            Text("Main server details", color = OcText, fontSize = 16.sp, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(3.dp))
            Text("Only you can edit the main server details and channels.", color = OcMuted, fontSize = 12.sp)
            Spacer(Modifier.height(12.dp))
            FieldLabel("Server name")
            OcTextField(value = name, onValueChange = { name = it; note = null }, maxLength = 48, container = OcInput, placeholder = "OpenChat")
            Spacer(Modifier.height(10.dp))
            FieldLabel("Description")
            OcTextField(value = description, onValueChange = { description = it; note = null }, maxLength = 240, container = OcInput, placeholder = "Short description", singleLine = false, minLines = 2)
            Spacer(Modifier.height(10.dp))
            FieldLabel("Welcome message")
            OcTextField(value = welcome, onValueChange = { welcome = it; note = null }, maxLength = 300, container = OcInput, placeholder = "Welcome to OpenChat!", singleLine = false, minLines = 2)
            NoteText(note, noteOk)
            Spacer(Modifier.height(12.dp))
            OcButton(
                text = "Save server changes", icon = Icons.Filled.Save, modifier = Modifier.fillMaxWidth(), loading = saving, onClick = {
                    if (saving) return@OcButton
                    if (name.trim().length < 1) { note = "Server name cannot be empty."; noteOk = false; return@OcButton }
                    note = null; saving = true
                    scope.launch {
                        val res = state.saveServerConfig(name.trim(), description.trim(), welcome.trim())
                        saving = false
                        noteOk = res.success
                        note = if (res.success) "Server changes saved." else res.message.ifBlank { "Could not save server settings." }
                    }
                },
            )
        }
        Spacer(Modifier.height(12.dp))
        OcCard(background = OcBgDeep, padding = 14.dp) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Channel management", color = OcText, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                    Spacer(Modifier.height(2.dp))
                    Text("Create, rename or remove channels in the main server.", color = OcMuted, fontSize = 12.sp)
                }
                OcButton(text = "New", icon = Icons.Filled.Add, height = 36.dp, onClick = { showAdd = true })
            }
            Spacer(Modifier.height(10.dp))
            state.channels.forEachIndexed { idx, ch ->
                if (idx > 0) DividerLine(color = OcLineSoft)
                Row(Modifier.fillMaxWidth().padding(vertical = 7.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("#", color = OcMuted, fontSize = 19.sp, fontWeight = FontWeight.Medium, modifier = Modifier.width(24.dp))
                    Column(Modifier.weight(1f)) {
                        Text(ch.displayName, color = OcText, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                        Text(ch.cat, color = OcMuted, fontSize = 11.sp)
                    }
                    IconAction(
                        Icons.Filled.Delete, "Delete channel", onClick = { deleteTarget = ch }, tint = OcRed, size = 34.dp, iconSize = 18.dp,
                    )
                }
            }
            if (state.channels.isEmpty()) Text("No channels yet.", color = OcMuted, fontSize = 13.sp)
        }
    }

    if (showAdd) {
        PromptDialog(
            title = "Create channel", label = "Channel name", placeholder = "new-channel", confirmLabel = "Create", maxLength = 32,
            onDismiss = { showAdd = false },
            onConfirm = { value ->
                showAdd = false
                if (value.isNotBlank()) scope.launch { val res = state.createChannel(value, "Text Channels"); if (!res.success) state.showToast(res.message) }
            },
        )
    }
    deleteTarget?.let { ch ->
        ConfirmDialog(
            title = "Delete #${ch.displayName}?",
            text = "All messages in this channel will be removed for everyone. OpenChat must keep at least one channel.",
            confirmLabel = "Delete channel", danger = true,
            onDismiss = { deleteTarget = null },
            onConfirm = {
                deleteTarget = null
                scope.launch { state.deleteChannel(ch.id) }
            },
        )
    }
}
