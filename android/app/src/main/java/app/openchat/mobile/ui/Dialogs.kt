package app.openchat.mobile.ui

import android.graphics.Bitmap
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CameraAlt
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Link
import androidx.compose.material.icons.filled.Logout
import androidx.compose.material.icons.filled.PersonAdd
import androidx.compose.material.icons.filled.SportsEsports
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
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
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.SubcomposeAsyncImage
import app.openchat.mobile.AppState
import app.openchat.mobile.ui.imageToDataUrl
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import app.openchat.mobile.DmRequest
import app.openchat.mobile.GroupInfo
import app.openchat.mobile.InviteInfo
import app.openchat.mobile.User
import app.openchat.mobile.UserServer
import app.openchat.mobile.s
import coil.compose.SubcomposeAsyncImage
import androidx.compose.ui.layout.ContentScale
import kotlinx.coroutines.launch

@Composable
fun OcDialog(
    title: String,
    onDismiss: () -> Unit,
    content: @Composable ColumnScope.() -> Unit,
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = OcBgDeep,
        titleContentColor = OcText,
        textContentColor = OcTextSoft,
        shape = RoundedCornerShape(16.dp),
        title = { Text(title, fontWeight = FontWeight.Bold, fontSize = 18.sp, color = OcText) },
        text = {
            Column(modifier = Modifier.verticalScroll(rememberScrollState()), content = content)
        },
        confirmButton = {},
    )
}

@Composable
fun ConfirmDialog(
    title: String,
    text: String,
    confirmLabel: String = "Confirm",
    danger: Boolean = false,
    onConfirm: () -> Unit,
    onDismiss: () -> Unit,
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = OcBgDeep,
        title = { Text(title, color = OcText, fontWeight = FontWeight.Bold, fontSize = 18.sp) },
        text = { Text(text, color = OcTextSoft, fontSize = 14.sp, lineHeight = 20.sp) },
        shape = RoundedCornerShape(16.dp),
        confirmButton = {
            OcButton(text = confirmLabel, onClick = onConfirm, kind = if (danger) OcButtonKind.DANGER else OcButtonKind.PRIMARY, height = 40.dp)
        },
        dismissButton = {
            OcButton(text = "Cancel", onClick = onDismiss, kind = OcButtonKind.GHOST, height = 40.dp)
        },
    )
}

@Composable
fun PromptDialog(
    title: String,
    label: String,
    initial: String = "",
    placeholder: String = "",
    confirmLabel: String = "Save",
    maxLength: Int = 64,
    onConfirm: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    var value by remember { mutableStateOf(initial) }
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = OcBgDeep,
        title = { Text(title, color = OcText, fontWeight = FontWeight.Bold, fontSize = 18.sp) },
        text = {
            Column {
                FieldLabel(label)
                OcTextField(value = value, onValueChange = { value = it }, placeholder = placeholder, maxLength = maxLength, container = OcInput)
            }
        },
        shape = RoundedCornerShape(16.dp),
        confirmButton = {
            OcButton(text = confirmLabel, onClick = { onConfirm(value.trim()) }, height = 40.dp)
        },
        dismissButton = {
            OcButton(text = "Cancel", onClick = onDismiss, kind = OcButtonKind.GHOST, height = 40.dp)
        },
    )
}

// ---------- profile sheet ----------
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ProfileSheet(state: AppState, user: User, onDismiss: () -> Unit, onEditProfile: () -> Unit) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val scope = rememberCoroutineScope()
    val clipboard = LocalClipboardManager.current
    var busy by remember { mutableStateOf(false) }
    val isSelf = state.me?.id == user.id
    val isFriend = state.friends.friends.any { it.id == user.id }
    val isIncoming = state.friends.incoming.any { it.id == user.id }
    val isOutgoing = state.friends.outgoing.any { it.id == user.id }
    val accent = LocalAccent.current

    fun message() {
        state.openDm(user)
        onDismiss()
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = OcBgDeep,
        contentColor = OcText,
        dragHandle = { Box(Modifier.padding(top = 10.dp, bottom = 4.dp).size(width = 38.dp, height = 4.dp).clip(RoundedCornerShape(2.dp)).background(OcLine)) },
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(bottom = 24.dp)
                .navigationBarsPadding(),
        ) {
            val bannerUrl = state.api.absoluteUrl(user.bannerImage)
            val bannerColor = parseHexColor(user.banner)
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(100.dp)
                    .background(
                        if (bannerColor != null) Brush.linearGradient(listOf(bannerColor, bannerColor.copy(alpha = 0.7f)))
                        else Brush.linearGradient(listOf(accent, avatarColor(user.username)))
                    ),
            ) {
                if (bannerUrl != null) {
                    SubcomposeAsyncImage(
                        model = bannerUrl,
                        contentDescription = "Profile banner",
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.matchParentSize(),
                    )
                }
            }
            Row(
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp).offset(y = (-30).dp),
                verticalAlignment = Alignment.Bottom,
            ) {
                Avatar(user = user, size = 72.dp, showStatus = true, api = state.api, ringStyle = user.avatarOutline)
                Spacer(Modifier.width(14.dp))
                Column(Modifier.weight(1f).padding(bottom = 4.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(user.name, color = OcText, fontSize = 21.sp, fontWeight = FontWeight.ExtraBold, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                        if (user.isOwner) { Spacer(Modifier.width(6.dp)); Pill("OWNER", background = accent.copy(alpha = 0.25f), color = Color(0xFFC9C4FF)) }
                        else if (user.isAdmin) { Spacer(Modifier.width(6.dp)); Pill("ADMIN", background = OcBlurple.copy(alpha = 0.25f), color = Color(0xFFB8C0FF)) }
                        if (user.bugHunter != null) { Spacer(Modifier.width(6.dp)); Pill("BUG HUNTER", background = OcGreen.copy(alpha = 0.2f), color = Color(0xFF9BE8BC)) }
                        if (user.local) { Spacer(Modifier.width(6.dp)); Pill("LOCAL") }
                    }
                    Text(user.handle, color = OcMuted, fontSize = 13.sp)
                }
            }
            Column(Modifier.padding(horizontal = 18.dp).offset(y = (-16).dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(9.dp).clip(CircleShape).background(statusColor(user.status)))
                    Spacer(Modifier.width(6.dp))
                    Text(user.statusLabel, color = OcTextSoft, fontSize = 13.sp, fontWeight = FontWeight.Medium)
                    if (user.customStatus.isNotBlank()) {
                        Text(" · ${user.customStatus}", color = OcMuted, fontSize = 13.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    }
                }
                if (!user.playingGame.isNullOrBlank()) {
                    Spacer(Modifier.height(10.dp))
                    Row(
                        modifier = Modifier.clip(RoundedCornerShape(8.dp)).background(OcPanel).padding(horizontal = 10.dp, vertical = 7.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(Icons.Filled.SportsEsports, contentDescription = null, tint = OcGreen, modifier = Modifier.size(17.dp))
                        Spacer(Modifier.width(7.dp))
                        Text("Playing ${user.playingGame}", color = OcTextSoft, fontSize = 13.sp, fontWeight = FontWeight.Medium)
                    }
                }
                if (user.bio.isNotBlank()) {
                    Spacer(Modifier.height(14.dp))
                    Text("ABOUT ME", color = OcMuted, fontSize = 11.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.6.sp)
                    Spacer(Modifier.height(5.dp))
                    Text(user.bio, color = OcTextSoft, fontSize = 14.sp, lineHeight = 20.sp)
                }
                Spacer(Modifier.height(14.dp))
                Text("MEMBER SINCE", color = OcMuted, fontSize = 11.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.6.sp)
                Spacer(Modifier.height(3.dp))
                Text(formatDateLong(user.createdAt), color = OcTextSoft, fontSize = 13.sp)
                Spacer(Modifier.height(18.dp))

                when {
                    isSelf -> {
                        OcButton(text = "Edit profile", onClick = { onDismiss(); onEditProfile() }, modifier = Modifier.fillMaxWidth(), icon = Icons.Filled.PersonAdd)
                    }
                    isFriend -> {
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            OcButton(text = "Message", onClick = { message() }, modifier = Modifier.weight(1f))
                            OcButton(
                                text = "Remove friend", kind = OcButtonKind.SECONDARY, modifier = Modifier.weight(1f),
                                loading = busy, onClick = {
                                    if (busy) return@OcButton
                                    busy = true
                                    scope.launch { state.removeFriend(user.id); busy = false; onDismiss() }
                                },
                            )
                        }
                    }
                    isIncoming -> {
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            OcButton(text = "Accept", icon = Icons.Filled.Check, modifier = Modifier.weight(1f), loading = busy, onClick = {
                                if (busy) return@OcButton
                                busy = true
                                scope.launch { state.acceptFriend(user.id); busy = false }
                            })
                            OcButton(text = "Decline", kind = OcButtonKind.SECONDARY, modifier = Modifier.weight(1f), enabled = !busy, onClick = {
                                scope.launch { state.removeFriend(user.id); onDismiss() }
                            })
                        }
                    }
                    isOutgoing -> {
                        OcButton(text = "Cancel friend request", kind = OcButtonKind.SECONDARY, modifier = Modifier.fillMaxWidth(), enabled = !busy, onClick = {
                            scope.launch { state.removeFriend(user.id); onDismiss() }
                        })
                    }
                    else -> {
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            OcButton(text = "Add friend", icon = Icons.Filled.PersonAdd, modifier = Modifier.weight(1f), loading = busy, onClick = {
                                if (busy) return@OcButton
                                busy = true
                                scope.launch {
                                    val res = state.addFriend(user.username)
                                    busy = false
                                    state.showToast(res.body.s("message").ifBlank { res.message })
                                    if (res.success) onDismiss()
                                }
                            })
                            OcButton(text = "Message", kind = OcButtonKind.SECONDARY, modifier = Modifier.weight(1f), enabled = !busy, onClick = { message() })
                        }
                    }
                }
                Spacer(Modifier.height(12.dp))
                Row(
                    modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).clickable {
                        clipboard.setText(AnnotatedString(user.id))
                        state.showToast("User ID copied")
                    }.padding(vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.Center,
                ) {
                    Icon(Icons.Filled.ContentCopy, contentDescription = null, tint = OcMuted, modifier = Modifier.size(15.dp))
                    Spacer(Modifier.width(6.dp))
                    Text(user.id, color = OcMutedDark, fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
        }
    }
}

// ---------- members sheet ----------
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MembersSheet(state: AppState, onDismiss: () -> Unit, onProfile: (User) -> Unit) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val online = state.members.filter { it.isOnline }
    val offline = state.members.filterNot { it.isOnline }
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = sheetState, containerColor = OcSidebar, contentColor = OcText) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(bottom = 20.dp).navigationBarsPadding()) {
            Text("Members — ${state.members.size}", color = OcText, fontSize = 18.sp, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(10.dp))
            Column(Modifier.verticalScroll(rememberScrollState())) {
                MemberGroup("ONLINE — ${online.size}", online, state, onProfile, onDismiss)
                if (offline.isNotEmpty()) {
                    Spacer(Modifier.height(8.dp))
                    MemberGroup("OFFLINE — ${offline.size}", offline, state, onProfile, onDismiss, dim = true)
                }
                if (state.members.isEmpty()) {
                    Text("No members to show.", color = OcMuted, fontSize = 13.sp, modifier = Modifier.padding(vertical = 18.dp))
                }
            }
        }
    }
}

@Composable
private fun MemberGroup(label: String, members: List<User>, state: AppState, onProfile: (User) -> Unit, onDismiss: () -> Unit, dim: Boolean = false) {
    Text(label, color = OcMuted, fontSize = 11.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.6.sp, modifier = Modifier.padding(vertical = 6.dp))
    members.forEach { member ->
        Row(
            modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).clickable { onDismiss(); onProfile(member) }.padding(vertical = 7.dp, horizontal = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Avatar(user = member, size = 36.dp, showStatus = true, api = state.api)
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(member.name, color = if (dim) OcMuted else OcText, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    if (member.isOwner) { Spacer(Modifier.width(5.dp)); Pill("OWNER", background = LocalAccent.current.copy(alpha = 0.25f), color = Color(0xFFC9C4FF)) }
                }
                val sub = member.customStatus.ifBlank { if (!member.playingGame.isNullOrBlank()) "Playing ${member.playingGame}" else "" }
                if (sub.isNotBlank()) Text(sub, color = OcMuted, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}

// ---------- server info sheet ----------
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ServerSheet(state: AppState, server: UserServer, onDismiss: () -> Unit) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val scope = rememberCoroutineScope()
    val clipboard = LocalClipboardManager.current
    var name by remember(server.id) { mutableStateOf(server.name) }
    var description by remember(server.id) { mutableStateOf(server.description) }
    var inviteCode by remember { mutableStateOf("") }
    var confirmDelete by remember { mutableStateOf(false) }
    var confirmLeave by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    val context = LocalContext.current
    var iconBusy by remember { mutableStateOf(false) }
    var icon by remember(server.id, server.icon) { mutableStateOf(server.icon) }
    val iconPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri: android.net.Uri? ->
        if (uri != null) {
            scope.launch {
                iconBusy = true
                val data = withContext(Dispatchers.IO) { imageToDataUrl(context, uri, 256, 256, square = true, format = Bitmap.CompressFormat.PNG, quality = 100) }
                iconBusy = false
                if (data == null) state.showToast("Could not read that image.")
                else {
                    val res = state.updateServerIcon(server.id, data)
                    if (res.success) icon = data else state.showToast(res.message)
                }
            }
        }
    }

    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = sheetState, containerColor = OcBgDeep, contentColor = OcText) {
        Column(
            modifier = Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 18.dp).padding(bottom = 24.dp).navigationBarsPadding(),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    modifier = Modifier.size(52.dp).clip(RoundedCornerShape(16.dp)).background(Brush.linearGradient(listOf(LocalAccent.current, avatarColor(server.name)))),
                    contentAlignment = Alignment.Center,
                ) {
                    val dataIcon = decodeDataImage(icon)
                    val urlIcon = if (icon?.isNotBlank() == true && !icon.startsWith("data:")) state.api.absoluteUrl(icon) else null
                    when {
                        dataIcon != null -> androidx.compose.foundation.Image(bitmap = dataIcon, contentDescription = server.name, contentScale = ContentScale.Crop, modifier = Modifier.matchParentSize())
                        urlIcon != null -> SubcomposeAsyncImage(model = urlIcon, contentDescription = server.name, contentScale = ContentScale.Crop, modifier = Modifier.matchParentSize())
                        else -> Text(server.letter, color = Color.White, fontWeight = FontWeight.ExtraBold, fontSize = 22.sp)
                    }
                }
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text(server.name, color = OcText, fontSize = 19.sp, fontWeight = FontWeight.ExtraBold, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    Text("${server.memberCount} member${if (server.memberCount == 1) "" else "s"} · Owner ${server.ownerName}", color = OcMuted, fontSize = 12.sp)
                }
            }
            if (server.isOwner) {
                Spacer(Modifier.height(10.dp))
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OcButton(text = "Change picture", icon = Icons.Filled.CameraAlt, kind = OcButtonKind.SECONDARY, height = 36.dp, enabled = !iconBusy, onClick = { iconPicker.launch("image/*") })
                    if (icon != null) {
                        OcButton(text = "Remove picture", kind = OcButtonKind.GHOST, height = 36.dp, enabled = !iconBusy, onClick = {
                            scope.launch { val res = state.updateServerIcon(server.id, null); if (res.success) icon = null else state.showToast(res.message) }
                        })
                    }
                    if (iconBusy) CircularProgressIndicator(color = LocalAccent.current, strokeWidth = 2.dp, modifier = Modifier.size(18.dp))
                }
            }
            if (server.description.isNotBlank()) {
                Spacer(Modifier.height(10.dp))
                Text(server.description, color = OcTextSoft, fontSize = 13.sp, lineHeight = 19.sp)
            }
            Spacer(Modifier.height(16.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                OcButton(
                    text = if (inviteCode.isBlank()) "Create invite link" else "New invite link",
                    icon = Icons.Filled.Link, modifier = Modifier.weight(1f), loading = busy,
                    onClick = {
                        if (busy) return@OcButton
                        busy = true
                        scope.launch {
                            val res = state.createInvite(server.id)
                            busy = false
                            if (res.success) {
                                inviteCode = res.body.optJSONObject("invite")?.s("code").orEmpty()
                                if (inviteCode.isNotBlank()) {
                                    clipboard.setText(AnnotatedString("/join/$inviteCode"))
                                    state.showToast("Invite code copied")
                                }
                            } else state.showToast(res.message)
                        }
                    },
                )
            }
            AnimatedVisibility(visible = inviteCode.isNotBlank(), enter = fadeIn(), exit = fadeOut()) {
                Column {
                    Spacer(Modifier.height(10.dp))
                    OcCard(background = OcPanel, padding = 12.dp) {
                        Text("ONE-TIME INVITE CODE", color = OcMuted, fontSize = 10.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.6.sp)
                        Spacer(Modifier.height(4.dp))
                        Text("/join/$inviteCode", color = OcText, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                        Spacer(Modifier.height(6.dp))
                        Text("Share this code with one person. It works once and never expires.", color = OcMuted, fontSize = 12.sp)
                    }
                }
            }
            if (server.isOwner) {
                Spacer(Modifier.height(18.dp))
                FieldLabel("Server name")
                OcTextField(value = name, onValueChange = { name = it }, maxLength = 48, container = OcInput, placeholder = "Server name")
                Spacer(Modifier.height(10.dp))
                FieldLabel("Description")
                OcTextField(value = description, onValueChange = { description = it }, maxLength = 240, container = OcInput, placeholder = "What is this server about?", singleLine = false, minLines = 2)
                Spacer(Modifier.height(12.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    OcButton(
                        text = "Save server", modifier = Modifier.weight(1f), loading = busy,
                        onClick = {
                            if (name.trim().length < 2) { state.showToast("Server name must be 2–48 characters."); return@OcButton }
                            busy = true
                            scope.launch {
                                val res = state.updateServer(server.id, name, description)
                                busy = false
                                if (!res.success) state.showToast(res.message)
                            }
                        },
                    )
                    OcButton(text = "Delete", kind = OcButtonKind.DANGER, modifier = Modifier.weight(1f), enabled = !busy, onClick = { confirmDelete = true })
                }
            } else {
                Spacer(Modifier.height(18.dp))
                OcButton(text = "Leave server", kind = OcButtonKind.SECONDARY, icon = Icons.Filled.Logout, modifier = Modifier.fillMaxWidth(), enabled = !busy, onClick = { confirmLeave = true })
            }
            Spacer(Modifier.height(8.dp))
            OcButton(text = "Close", kind = OcButtonKind.GHOST, modifier = Modifier.fillMaxWidth(), onClick = onDismiss)
        }
    }

    if (confirmDelete) {
        ConfirmDialog(
            title = "Delete ${server.name}?",
            text = "This removes the server, its channels, invites and messages for everyone. This cannot be undone.",
            confirmLabel = "Delete server", danger = true,
            onDismiss = { confirmDelete = false },
            onConfirm = {
                confirmDelete = false
                scope.launch { state.deleteServer(server.id); onDismiss() }
            },
        )
    }
    if (confirmLeave) {
        ConfirmDialog(
            title = "Leave ${server.name}?",
            text = "You will need a new invite to join again.",
            confirmLabel = "Leave server", danger = true,
            onDismiss = { confirmLeave = false },
            onConfirm = {
                confirmLeave = false
                scope.launch { state.leaveServer(server.id); onDismiss() }
            },
        )
    }
}

// ---------- create / join server sheet ----------
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CreateJoinSheet(state: AppState, onDismiss: () -> Unit) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val scope = rememberCoroutineScope()
    val clipboard = LocalClipboardManager.current
    var tab by remember { mutableStateOf("create") }
    var name by remember { mutableStateOf("") }
    var description by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var createdServer by remember { mutableStateOf<UserServer?>(null) }
    var createdInvite by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    var invite by remember { mutableStateOf<InviteInfo?>(null) }
    var inviteBusy by remember { mutableStateOf(false) }

    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = sheetState, containerColor = OcBgDeep, contentColor = OcText) {
        Column(
            modifier = Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 18.dp).padding(bottom = 24.dp).navigationBarsPadding(),
        ) {
            Text("Your servers", color = OcText, fontSize = 20.sp, fontWeight = FontWeight.ExtraBold)
            Spacer(Modifier.height(4.dp))
            Text("Create your own space, or join a friend's server with an invite code.", color = OcMuted, fontSize = 13.sp)
            Spacer(Modifier.height(14.dp))
            if (createdServer != null) {
                OcCard(background = OcPanel, padding = 16.dp) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.size(42.dp).clip(RoundedCornerShape(13.dp)).background(LocalAccent.current), contentAlignment = Alignment.Center) {
                            Text(createdServer!!.letter, color = Color.White, fontWeight = FontWeight.ExtraBold, fontSize = 18.sp)
                        }
                        Spacer(Modifier.width(10.dp))
                        Column {
                            Text("${createdServer!!.name} is ready!", color = OcText, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                            Text("You are the owner. Invite someone to join.", color = OcMuted, fontSize = 12.sp)
                        }
                    }
                    if (createdInvite.isNotBlank()) {
                        Spacer(Modifier.height(12.dp))
                        Text("ONE-TIME INVITE CODE", color = OcMuted, fontSize = 10.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.6.sp)
                        Spacer(Modifier.height(4.dp))
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text("/join/$createdInvite", color = OcText, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                            OcButton(text = "Copy", icon = Icons.Filled.ContentCopy, kind = OcButtonKind.SECONDARY, height = 36.dp, onClick = {
                                clipboard.setText(AnnotatedString("/join/$createdInvite"))
                                state.showToast("Invite code copied")
                            })
                        }
                        Spacer(Modifier.height(6.dp))
                        Text("The code works once and never expires.", color = OcMuted, fontSize = 12.sp)
                    }
                    Spacer(Modifier.height(14.dp))
                    OcButton(text = "Done", onClick = onDismiss, modifier = Modifier.fillMaxWidth())
                }
                return@Column
            }

            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                TabPill("Create a server", selected = tab == "create", onClick = { tab = "create"; error = null })
                TabPill("Join with invite", selected = tab == "join", onClick = { tab = "join"; error = null })
            }
            Spacer(Modifier.height(16.dp))
            if (tab == "create") {
                FieldLabel("Server name", required = true)
                OcTextField(value = name, onValueChange = { name = it; error = null }, placeholder = "e.g. Late Night Gaming", maxLength = 48, container = OcInput)
                Spacer(Modifier.height(12.dp))
                FieldLabel("Description (optional)")
                OcTextField(value = description, onValueChange = { description = it; error = null }, placeholder = "What is your server about?", maxLength = 240, container = OcInput, singleLine = false, minLines = 2)
                AuthError(error)
                Spacer(Modifier.height(14.dp))
                OcButton(
                    text = "Create server", modifier = Modifier.fillMaxWidth(), loading = busy, height = 46.dp,
                    onClick = {
                        if (busy) return@OcButton
                        val clean = name.trim()
                        if (clean.length < 2) { error = "Server name must be 2–48 characters."; return@OcButton }
                        error = null; busy = true
                        scope.launch {
                            val res = state.createServer(clean, description.trim())
                            busy = false
                            if (res.success) {
                                createdServer = res.body.optJSONObject("server")?.let {
                                    UserServer(
                                        id = it.s("id"), name = it.s("name", clean), description = it.s("description"),
                                        ownerId = it.s("ownerId"), ownerName = it.s("ownerName"), isOwner = true,
                                        memberCount = it.optInt("memberCount", 1), isMember = true,
                                    )
                                } ?: UserServer(name = clean, isOwner = true)
                                createdInvite = res.body.optJSONObject("invite")?.s("code").orEmpty()
                            } else error = res.message
                        }
                    },
                )
                Spacer(Modifier.height(6.dp))
                Text("You can own up to 5 servers. Channels are named #general at first.", color = OcMutedDark, fontSize = 11.sp)
            } else {
                FieldLabel("Invite code", required = true)
                OcTextField(value = code, onValueChange = { code = it; error = null; invite = null }, placeholder = "Paste an invite code or link", maxLength = 200, container = OcInput)
                AuthError(error)
                Spacer(Modifier.height(12.dp))
                OcButton(
                    text = "Check invite", modifier = Modifier.fillMaxWidth(), loading = inviteBusy, height = 44.dp,
                    onClick = {
                        if (inviteBusy) return@OcButton
                        var clean = code.trim().trimEnd('/')
                        if (clean.contains("/join/")) clean = clean.substringAfterLast("/join/")
                        else clean = clean.substringAfterLast('/')
                        if (clean.isBlank()) { error = "Paste an invite code or link."; return@OcButton }
                        code = clean
                        error = null; inviteBusy = true
                        scope.launch {
                            val res = state.lookupInvite(clean)
                            inviteBusy = false
                            if (res.success) {
                                val inv = res.body.optJSONObject("invite")
                                if (inv != null) invite = InviteInfo(
                                    code = inv.s("code", clean), serverId = inv.s("serverId"), name = inv.s("name", "Server"),
                                    description = inv.s("description"), memberCount = inv.optInt("memberCount"),
                                    isMember = inv.optBoolean("isMember"), status = inv.s("status", "open"),
                                )
                            } else error = res.message
                        }
                    },
                )
                val inv = invite
                if (inv != null) {
                    Spacer(Modifier.height(14.dp))
                    OcCard(background = OcPanel, padding = 14.dp) {
                        Text(inv.name, color = OcText, fontSize = 17.sp, fontWeight = FontWeight.Bold)
                        Text("${inv.memberCount} member${if (inv.memberCount == 1) "" else "s"}", color = OcMuted, fontSize = 12.sp)
                        if (inv.description.isNotBlank()) {
                            Spacer(Modifier.height(6.dp))
                            Text(inv.description, color = OcTextSoft, fontSize = 13.sp, lineHeight = 18.sp)
                        }
                        Spacer(Modifier.height(12.dp))
                        if (inv.isMember) {
                            OcButton(text = "Open server", modifier = Modifier.fillMaxWidth(), onClick = {
                                if (inv.serverId.isNotBlank() && inv.serverId != "main") state.selectServer(inv.serverId)
                                onDismiss()
                            })
                        } else if (inv.status == "used") {
                            Text("This one-time invite link was already used.", color = Color(0xFFFFB4B8), fontSize = 13.sp)
                        } else {
                            OcButton(
                                text = "Join ${inv.name}", modifier = Modifier.fillMaxWidth(), loading = inviteBusy, onClick = {
                                    if (inviteBusy) return@OcButton
                                    inviteBusy = true
                                    scope.launch {
                                        val res = state.joinInvite(inv.code)
                                        inviteBusy = false
                                        if (res.success) onDismiss() else error = res.message
                                    }
                                },
                            )
                        }
                    }
                }
            }
            Spacer(Modifier.height(8.dp))
            OcButton(text = "Close", kind = OcButtonKind.GHOST, modifier = Modifier.fillMaxWidth(), onClick = onDismiss)
        }
    }
}

@Composable
fun TabPill(text: String, selected: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier) {
    Box(
        modifier = modifier
            .clip(RoundedCornerShape(8.dp))
            .background(if (selected) LocalAccent.current else OcInput)
            .clickable(onClick = onClick)
            .padding(horizontal = 14.dp, vertical = 8.dp),
    ) {
        Text(text, color = if (selected) Color.White else OcTextSoft, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
fun AuthError(text: String?) {
    AnimatedVisibility(visible = !text.isNullOrBlank(), enter = fadeIn(), exit = fadeOut()) {
        Box(
            modifier = Modifier.fillMaxWidth().padding(top = 10.dp).clip(RoundedCornerShape(8.dp)).background(OcRed.copy(alpha = 0.14f)).padding(horizontal = 10.dp, vertical = 8.dp),
        ) { Text(text.orEmpty(), color = Color(0xFFFFB4B8), fontSize = 12.sp, lineHeight = 17.sp) }
    }
}
