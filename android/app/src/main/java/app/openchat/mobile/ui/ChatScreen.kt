package app.openchat.mobile.ui

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.AlternateEmail
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.AttachFile
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.EmojiEmotions
import androidx.compose.material.icons.filled.Flag
import androidx.compose.material.icons.filled.Gif
import androidx.compose.material.icons.filled.Groups
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.PersonAdd
import androidx.compose.material.icons.filled.PushPin
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Reply
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Send
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.openchat.mobile.AppState
import app.openchat.mobile.Attachment
import app.openchat.mobile.ChatMessage
import app.openchat.mobile.ChatTarget
import app.openchat.mobile.GifItem
import app.openchat.mobile.User
import app.openchat.mobile.arrayObjects
import app.openchat.mobile.b
import app.openchat.mobile.formatBytes
import app.openchat.mobile.s
import app.openchat.mobile.toGif
import coil.compose.SubcomposeAsyncImage
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private val COMMON_EMOJIS = listOf(
    "😀", "😂", "🥹", "😍", "🥰", "😎", "🤔", "😭", "😡", "🥳", "😴", "🤯",
    "👍", "👎", "👏", "🙏", "💪", "🤝", "👀", "🔥", "❤️", "💜", "✨", "🎉",
    "😅", "🤣", "😇", "🤩", "😘", "😜", "🤗", "😬", "😱", "😤", "🫡", "🤡",
    "🎮", "🎧", "🎵", "⚽", "🏆", "🍕", "☕", "🌙", "⭐", "💯", "✅", "❌",
)

@OptIn(ExperimentalFoundationApi::class, ExperimentalMaterial3Api::class)
@Composable
fun ChatScreen(
    state: AppState,
    target: ChatTarget,
    onBack: () -> Unit,
    onOpenMembers: () -> Unit,
    onOpenProfile: (User) -> Unit,
    onOpenSettings: () -> Unit,
    onOpenNotifications: () -> Unit,
    onOpenServerInfo: (app.openchat.mobile.UserServer) -> Unit,
) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val clipboard = LocalClipboardManager.current
    val listState = rememberLazyListState()
    val accent = LocalAccent.current

    val channel = if (target.dm) null else (state.activeChannels.firstOrNull { it.id == target.id } ?: state.channels.firstOrNull { it.id == target.id })
    val title = if (target.dm) (state.dmPeer?.takeIf { it.id == target.id }?.name ?: state.findUser(target.id)?.name ?: "Direct message") else "#${channel?.displayName ?: target.id.substringAfterLast(':')}"
    val subtitle = if (target.dm) {
        val peer = state.dmPeer?.takeIf { it.id == target.id } ?: state.findUser(target.id)
        when {
            peer == null -> ""
            !peer.playingGame.isNullOrBlank() -> "Playing ${peer.playingGame}"
            else -> peer.statusLabel
        }
    } else {
        state.activeServerName
    }
    val peer = if (target.dm) (state.dmPeer?.takeIf { it.id == target.id } ?: state.findUser(target.id)) else null

    val display = remember(state.olderMessages, state.messages, state.pendingMessages, target) {
        state.olderMessages + state.messages + state.pendingMessages
    }
    val unreadCount = state.notifications.count { !it.read }
    val currentChannelName = channel?.displayName ?: target.id.substringAfterLast(':')

    var draft by remember(target) { mutableStateOf("") }
    var panel by remember(target) { mutableStateOf<String?>(null) }
    var selectedMessage by remember { mutableStateOf<ChatMessage?>(null) }
    var editTarget by remember { mutableStateOf<ChatMessage?>(null) }
    var editText by remember { mutableStateOf("") }
    var deleteTarget by remember { mutableStateOf<ChatMessage?>(null) }
    var gifs by remember { mutableStateOf<List<GifItem>>(emptyList()) }
    var gifQuery by remember { mutableStateOf("") }
    var gifLoading by remember { mutableStateOf(false) }
    var gifSearched by remember { mutableStateOf(false) }

    val filePicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri: Uri? ->
        if (uri != null) {
            scope.launch {
                state.uploadStatus = "Reading file…"
                val file = withContext(Dispatchers.IO) { readUri(context, uri) }
                if (file == null) {
                    state.uploadStatus = null
                    state.showToast("Could not read that file.")
                } else {
                    state.uploadAttachment(file.first, file.second, file.third)
                }
            }
        }
    }

    LaunchedEffect(display.lastOrNull()?.id, target) {
        if (display.isNotEmpty()) {
            runCatching { listState.animateScrollToItem(display.lastIndex) }
        }
    }
    LaunchedEffect(panel) {
        if (panel == "gif" && gifs.isEmpty() && !gifLoading) {
            gifLoading = true
            val res = withContext(Dispatchers.IO) { state.api.giphyPremade() }
            if (res.success) gifs = res.body.arrayObjects("gifs").map { it.toGif() }
            gifLoading = false
        }
    }

    fun send() {
        if (state.sending) return
        val text = draft
        if (text.isBlank() && state.pendingAttachment == null) return
        panel = null
        scope.launch {
            val ok = state.sendMessage(text, state.pendingAttachment)
            if (ok) draft = ""
        }
    }

    fun runGifSearch() {
        val q = gifQuery.trim()
        if (q.isBlank() || gifLoading) return
        gifLoading = true
        gifSearched = true
        scope.launch {
            val res = withContext(Dispatchers.IO) { state.api.giphySearch(q, 0) }
            gifLoading = false
            if (res.success) gifs = res.body.arrayObjects("gifs").map { it.toGif() }
            else state.showToast(res.message)
        }
    }

    Column(Modifier.fillMaxSize().background(OcBg).imePadding()) {
        // ---------- header ----------
        Row(
            modifier = Modifier.fillMaxWidth().background(OcBgDeep).statusBarsPadding().height(54.dp).padding(start = 2.dp, end = 2.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconAction(Icons.Filled.ArrowBack, "Back", onClick = onBack, tint = OcText, size = 42.dp)
            Row(
                modifier = Modifier.weight(1f).clip(RoundedCornerShape(8.dp)).clickable {
                    if (target.dm) { if (peer != null) onOpenProfile(peer) } else onOpenMembers()
                }.padding(horizontal = 4.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (target.dm) {
                    if (peer != null) {
                        Avatar(user = peer, size = 30.dp, showStatus = true, api = state.api, ringStyle = "none")
                        Spacer(Modifier.width(8.dp))
                    }
                } else {
                    Text("#", color = OcMuted, fontSize = 21.sp, fontWeight = FontWeight.Medium)
                    Spacer(Modifier.width(3.dp))
                }
                Column(Modifier.weight(1f)) {
                    Text(title, color = OcText, fontSize = 16.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    if (subtitle.isNotBlank()) {
                        Text(subtitle, color = OcMuted, fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
            }
            IconAction(Icons.Filled.Notifications, "Notifications", onClick = onOpenNotifications, tint = OcTextSoft, badge = unreadCount, size = 42.dp, iconSize = 21.dp)
            if (target.dm) {
                if (peer != null) IconAction(Icons.Filled.AlternateEmail, "Profile", onClick = { onOpenProfile(peer) }, tint = OcTextSoft, size = 42.dp, iconSize = 21.dp)
            } else {
                IconAction(Icons.Filled.Groups, "Members", onClick = onOpenMembers, tint = OcTextSoft, size = 42.dp, iconSize = 22.dp)
            }
        }
        DividerLine(color = OcLineSoft)

        // ---------- messages ----------
        Box(Modifier.weight(1f).fillMaxWidth()) {
            when {
                state.messagesLoading && display.isEmpty() -> LoadingRow("Loading messages…")
                state.messagesError != null && display.isEmpty() -> Column(
                    modifier = Modifier.fillMaxSize().padding(24.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.Center,
                ) {
                    Icon(Icons.Filled.Warning, contentDescription = null, tint = OcMutedDark, modifier = Modifier.size(42.dp))
                    Spacer(Modifier.height(10.dp))
                    Text(state.messagesError ?: "Could not load messages.", color = OcTextSoft, fontSize = 14.sp, textAlign = TextAlign.Center)
                    Spacer(Modifier.height(12.dp))
                    OcButton(text = "Try again", icon = Icons.Filled.Refresh, onClick = { scope.launch { state.loadMessages(reset = true) } }, modifier = Modifier.width(150.dp))
                }
                else -> LazyColumn(
                    state = listState,
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(top = 6.dp, bottom = 10.dp),
                    verticalArrangement = Arrangement.spacedBy(2.dp),
                ) {
                    if (state.hasOlder && display.isNotEmpty()) {
                        item(key = "older") {
                            Box(Modifier.fillMaxWidth().padding(vertical = 8.dp), contentAlignment = Alignment.Center) {
                                OcButton(
                                    text = if (state.loadingOlder) "Loading…" else "See older messages",
                                    onClick = { scope.launch { state.loadOlderMessages() } },
                                    kind = OcButtonKind.SECONDARY, height = 36.dp, enabled = !state.loadingOlder,
                                )
                            }
                        }
                    }
                    if (display.isEmpty()) {
                        item(key = "empty") {
                            Column(
                                modifier = Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 36.dp),
                                horizontalAlignment = Alignment.CenterHorizontally,
                            ) {
                                Box(
                                    modifier = Modifier.size(62.dp).clip(CircleShape).background(OcBgDeep),
                                    contentAlignment = Alignment.Center,
                                ) { Text(if (target.dm) "@" else "#", color = OcTextSoft, fontSize = 28.sp, fontWeight = FontWeight.Bold) }
                                Spacer(Modifier.height(12.dp))
                                Text(
                                    if (target.dm) title else "Welcome to #$currentChannelName",
                                    color = OcText, fontSize = 19.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center,
                                )
                                Spacer(Modifier.height(6.dp))
                                Text(
                                    when {
                                        target.dm && state.dmNeedsRequest -> "You are not friends yet. Your first message below becomes a DM request. They must accept it before you can chat."
                                        target.dm -> "This is the start of your conversation with ${peer?.username ?: title}."
                                        state.activeServerId == null -> state.serverConfig.welcomeMessage.ifBlank { "This is the start of the channel. Say hi!" }
                                        else -> state.selectedServer?.description?.ifBlank { "This is the start of the channel. Say hi!" } ?: "This is the start of the channel. Say hi!"
                                    },
                                    color = OcMuted, fontSize = 13.sp, lineHeight = 19.sp, textAlign = TextAlign.Center,
                                )
                                if (target.dm && state.dmNeedsRequest) {
                                    Spacer(Modifier.height(12.dp))
                                    Pill("First message = DM request", background = LocalAccent.current.copy(alpha = 0.22f), color = Color(0xFFC9C4FF))
                                }
                            }
                        }
                    }
                    items(display, key = { it.id }) { message ->
                        val index = display.indexOf(message)
                        val prev = if (index > 0) display[index - 1] else null
                        val first = prev == null || prev.author.id != message.author.id || message.ts - prev.ts > 5 * 60 * 1000
                        MessageRow(
                            state = state,
                            message = message,
                            first = first,
                            onProfile = onOpenProfile,
                            onMore = { selectedMessage = message },
                            onReplyTap = { replyId ->
                                val idx = display.indexOfFirst { it.id == replyId }
                                if (idx >= 0) scope.launch { listState.animateScrollToItem(idx) }
                            },
                            onReact = { emoji -> scope.launch { state.reactToMessage(message, emoji) } },
                        )
                    }
                }
            }
        }

        // ---------- composer area ----------
        DividerLine(color = OcLineSoft)
        Column(Modifier.fillMaxWidth().background(OcBg)) {
            AnimatedVisibility(visible = state.replyTo != null, enter = fadeIn() + expandVertically(), exit = fadeOut() + shrinkVertically()) {
                val reply = state.replyTo
                if (reply != null) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(start = 12.dp, end = 4.dp, top = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(Icons.Filled.Reply, contentDescription = null, tint = accent, modifier = Modifier.size(15.dp))
                        Spacer(Modifier.width(7.dp))
                        Column(Modifier.weight(1f)) {
                            Text("Replying to ${reply.author.username}", color = accent, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                            Text(reply.content.ifBlank { "Attachment" }, color = OcMuted, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                        IconAction(Icons.Filled.Close, "Cancel reply", onClick = { state.replyTo = null }, tint = OcMuted, size = 34.dp, iconSize = 18.dp)
                    }
                }
            }
            AnimatedVisibility(visible = state.pendingAttachment != null, enter = fadeIn() + expandVertically(), exit = fadeOut() + shrinkVertically()) {
                val att = state.pendingAttachment
                if (att != null) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp).padding(top = 6.dp).clip(RoundedCornerShape(8.dp)).background(OcPanel).padding(horizontal = 10.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(if (att.isImage) Icons.Filled.EmojiEmotions else Icons.Filled.AttachFile, contentDescription = null, tint = OcTextSoft, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(8.dp))
                        Column(Modifier.weight(1f)) {
                            Text(att.name, color = OcText, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(formatBytes(att.size), color = OcMuted, fontSize = 11.sp)
                        }
                        if (state.uploadStatus?.startsWith("Ready") == true) {
                            IconAction(Icons.Filled.Close, "Remove attachment", onClick = { state.clearPendingAttachment() }, tint = OcMuted, size = 30.dp, iconSize = 17.dp)
                        } else {
                            CircularProgressIndicator(color = accent, strokeWidth = 2.dp, modifier = Modifier.size(16.dp))
                        }
                    }
                }
            }
            if (state.uploadStatus != null && state.pendingAttachment == null) {
                Text(state.uploadStatus ?: "", color = OcMuted, fontSize = 11.sp, modifier = Modifier.padding(start = 14.dp, top = 6.dp))
            }

            // Emoji / GIF panel
            AnimatedVisibility(visible = panel != null, enter = fadeIn() + expandVertically(), exit = fadeOut() + shrinkVertically()) {
                when (panel) {
                    "emoji" -> Column(Modifier.fillMaxWidth().height(190.dp).background(OcBgDeep).verticalScroll(rememberScrollState()).padding(10.dp)) {
                        COMMON_EMOJIS.chunked(8).forEach { row ->
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                row.forEach { emoji ->
                                    Box(
                                        modifier = Modifier.size(38.dp).clip(RoundedCornerShape(8.dp)).clickable {
                                            if (draft.length + emoji.length <= 2000) draft += emoji
                                            state.pushRecentEmoji(emoji)
                                        },
                                        contentAlignment = Alignment.Center,
                                    ) { Text(emoji, fontSize = 23.sp) }
                                }
                            }
                        }
                    }
                    "gif" -> Column(Modifier.fillMaxWidth().height(210.dp).background(OcBgDeep).padding(10.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth().height(36.dp).clip(RoundedCornerShape(18.dp)).background(OcInput).padding(horizontal = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Icon(Icons.Filled.Search, contentDescription = null, tint = OcMuted, modifier = Modifier.size(17.dp))
                            Spacer(Modifier.width(6.dp))
                            Box(Modifier.weight(1f)) {
                                if (gifQuery.isEmpty()) Text("Search GIPHY", color = OcMuted, fontSize = 13.sp)
                                BasicTextField(
                                    value = gifQuery,
                                    onValueChange = { gifQuery = it },
                                    singleLine = true,
                                    textStyle = TextStyle(color = OcText, fontSize = 13.sp),
                                    cursorBrush = SolidColor(accent),
                                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                                    keyboardActions = KeyboardActions(onSearch = { runGifSearch() }),
                                    modifier = Modifier.fillMaxWidth(),
                                )
                            }
                            Text("Search", color = accent, fontSize = 12.sp, fontWeight = FontWeight.Bold, modifier = Modifier.clickable { runGifSearch() }.padding(6.dp))
                        }
                        Spacer(Modifier.height(8.dp))
                        if (gifLoading) {
                            Box(Modifier.fillMaxWidth().height(130.dp), contentAlignment = Alignment.Center) {
                                CircularProgressIndicator(color = accent, strokeWidth = 2.dp, modifier = Modifier.size(22.dp))
                            }
                        } else if (gifs.isEmpty()) {
                            Box(Modifier.fillMaxWidth().height(130.dp), contentAlignment = Alignment.Center) {
                                Text(if (gifSearched) "No GIFs found." else "Search GIPHY for a GIF.", color = OcMuted, fontSize = 13.sp)
                            }
                        } else {
                            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                items(gifs, key = { it.id + it.preview }) { gif ->
                                    SubcomposeAsyncImage(
                                        model = gif.preview,
                                        contentDescription = gif.label,
                                        contentScale = ContentScale.Crop,
                                        modifier = Modifier.size(width = 118.dp, height = 126.dp).clip(RoundedCornerShape(8.dp)).background(OcInput).clickable {
                                            scope.launch {
                                                val ok = state.sendGif(gif)
                                                if (ok) panel = null
                                            }
                                        },
                                        loading = { Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator(color = accent, strokeWidth = 2.dp, modifier = Modifier.size(18.dp)) } },
                                        error = { Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Text("GIF", color = OcMuted, fontSize = 12.sp) } },
                                    )
                                }
                            }
                        }
                    }
                }
            }

            // Composer row
            Row(
                modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp).padding(top = 6.dp, bottom = 6.dp),
                verticalAlignment = Alignment.Bottom,
            ) {
                IconAction(
                    Icons.Filled.Add, "Add attachment",
                    onClick = { if (state.pendingAttachment == null) filePicker.launch("*/*") },
                    tint = OcTextSoft, background = OcInput, size = 40.dp, iconSize = 23.dp,
                )
                Spacer(Modifier.width(6.dp))
                Row(
                    modifier = Modifier
                        .weight(1f)
                        .heightIn(min = 42.dp, max = 132.dp)
                        .clip(RoundedCornerShape(21.dp))
                        .background(OcInput)
                        .padding(start = 6.dp, end = 4.dp),
                    verticalAlignment = Alignment.Bottom,
                ) {
                    IconAction(
                        Icons.Filled.EmojiEmotions, "Emoji and GIFs",
                        onClick = { panel = if (panel == null) "emoji" else null },
                        tint = if (panel != null) accent else OcMuted, size = 38.dp, iconSize = 22.dp,
                    )
                    Box(modifier = Modifier.weight(1f).padding(vertical = 10.dp)) {
                        if (draft.isEmpty()) {
                            Text(
                                if (target.dm) "Message ${peer?.username ?: ""}" else "Message #$currentChannelName",
                                color = OcMuted, fontSize = 15.sp, maxLines = 1, overflow = TextOverflow.Ellipsis,
                            )
                        }
                        BasicTextField(
                            value = draft,
                            onValueChange = { if (it.length <= 2000) draft = it },
                            textStyle = TextStyle(color = OcText, fontSize = 15.sp, lineHeight = 20.sp),
                            cursorBrush = SolidColor(accent),
                            maxLines = 5,
                            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Default),
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                    IconAction(
                        Icons.Filled.Gif, "GIFs",
                        onClick = {
                            if (panel == "gif") panel = null else {
                                panel = "gif"
                                gifSearched = false
                            }
                        },
                        tint = if (panel == "gif") accent else OcMuted, size = 34.dp, iconSize = 19.dp,
                    )
                }
                Spacer(Modifier.width(6.dp))
                if (state.sending) {
                    Box(Modifier.size(42.dp), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator(color = accent, strokeWidth = 2.dp, modifier = Modifier.size(21.dp))
                    }
                } else {
                    val canSend = draft.isNotBlank() || state.pendingAttachment != null
                    IconAction(
                        Icons.Filled.Send, "Send",
                        onClick = { send() },
                        tint = if (canSend) Color.White else OcMutedDark,
                        background = if (canSend) accent else OcInput,
                        size = 42.dp, iconSize = 21.dp,
                    )
                }
            }
            Spacer(Modifier.navigationBarsPadding())
        }
    }

    // ---------- message action sheet ----------
    selectedMessage?.let { message ->
        MessageActionsSheet(
            state = state,
            message = message,
            onDismiss = { selectedMessage = null },
            onReply = {
                state.replyTo = message
                selectedMessage = null
            },
            onCopy = {
                clipboard.setText(AnnotatedString(message.content))
                state.showToast("Message copied")
                selectedMessage = null
            },
            onCopyId = {
                clipboard.setText(AnnotatedString(message.id))
                state.showToast("Message ID copied")
                selectedMessage = null
            },
            onEdit = {
                editText = message.content
                editTarget = message
                selectedMessage = null
            },
            onDelete = {
                deleteTarget = message
                selectedMessage = null
            },
            onReact = { emoji ->
                scope.launch { state.reactToMessage(message, emoji) }
                selectedMessage = null
            },
            onPin = {
                scope.launch { state.togglePin(message) }
                selectedMessage = null
            },
            onSave = {
                scope.launch { state.saveMessage(message) }
                selectedMessage = null
            },
            onReport = {
                scope.launch { state.reportMessage(message, "Reported from the OpenChat Android app") }
                selectedMessage = null
            },
        )
    }

    // ---------- edit dialog ----------
    editTarget?.let { message ->
        OcDialog(title = "Edit message", onDismiss = { editTarget = null }) {
            OcTextField(
                value = editText, onValueChange = { editText = it },
                placeholder = "Message", maxLength = 2000, singleLine = false, minLines = 3, container = OcInput,
            )
            Spacer(Modifier.height(12.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OcButton(text = "Cancel", kind = OcButtonKind.GHOST, modifier = Modifier.weight(1f), onClick = { editTarget = null })
                OcButton(
                    text = "Save", modifier = Modifier.weight(1f), onClick = {
                        if (editText.isBlank()) return@OcButton
                        scope.launch {
                            val ok = state.editMessage(message, editText)
                            if (ok) editTarget = null
                        }
                    },
                )
            }
        }
    }

    // ---------- delete confirmation ----------
    deleteTarget?.let { message ->
        ConfirmDialog(
            title = "Delete message?",
            text = "This removes your message for everyone in this conversation. This cannot be undone.",
            confirmLabel = "Delete", danger = true,
            onDismiss = { deleteTarget = null },
            onConfirm = {
                deleteTarget = null
                scope.launch { state.deleteMessage(message) }
            },
        )
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun MessageRow(
    state: AppState,
    message: ChatMessage,
    first: Boolean,
    onProfile: (User) -> Unit,
    onMore: () -> Unit,
    onReplyTap: (String) -> Unit,
    onReact: (String) -> Unit,
) {
    val mine = message.author.id == state.me?.id
    val accent = LocalAccent.current
    val pending = message.pending
    val seenByOthers = message.seenBy.any { it != message.author.id }
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .combinedClickable(onClick = {}, onLongClick = { if (!pending) onMore() })
            .padding(start = 10.dp, end = 6.dp, top = if (first) 8.dp else 2.dp, bottom = 1.dp),
        verticalAlignment = Alignment.Top,
    ) {
        if (first) {
            Box(Modifier.clickable { if (!pending) onProfile(message.author) }) {
                Avatar(user = message.author, size = 38.dp, api = state.api)
            }
        } else {
            Spacer(Modifier.width(38.dp))
        }
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f)) {
            if (first) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Row(
                        modifier = Modifier.weight(1f, fill = false).clickable { if (!pending) onProfile(message.author) },
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(message.author.name.ifBlank { "Unknown" }, color = if (pending) OcTextSoft else OcText, fontSize = 15.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                        if (message.author.isOwner) { Spacer(Modifier.width(5.dp)); Pill("OWNER", background = accent.copy(alpha = 0.25f), color = Color(0xFFC9C4FF)) }
                        else if (message.author.isAdmin) { Spacer(Modifier.width(5.dp)); Pill("ADMIN", background = OcBlurple.copy(alpha = 0.25f), color = Color(0xFFB8C0FF)) }
                    }
                    Spacer(Modifier.width(6.dp))
                    Text(formatClock(message.ts), color = OcMutedDark, fontSize = 11.sp, maxLines = 1)
                    if (pending) {
                        Spacer(Modifier.width(5.dp))
                        Text("Sending…", color = OcMutedDark, fontSize = 10.sp, fontStyle = androidx.compose.ui.text.font.FontStyle.Italic)
                    } else if (mine) {
                        Spacer(Modifier.width(4.dp))
                        Text(if (seenByOthers) "✓✓" else "✓", color = if (seenByOthers) OcLink else OcMuted, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                    }
                    if (message.editedAt != null && !pending) {
                        Spacer(Modifier.width(5.dp))
                        Text("(edited)", color = OcMutedDark, fontSize = 10.sp)
                    }
                    if (!pending) {
                        Icon(
                            Icons.Filled.MoreVert, contentDescription = "Message options", tint = OcMutedDark,
                            modifier = Modifier.size(20.dp).clip(CircleShape).clickable { onMore() }.padding(1.dp),
                        )
                    }
                }
            }
            if (message.pinned) {
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 2.dp, bottom = 2.dp)) {
                    Icon(Icons.Filled.PushPin, contentDescription = null, tint = OcYellow, modifier = Modifier.size(12.dp))
                    Spacer(Modifier.width(4.dp))
                    Text("Pinned message", color = OcYellow, fontSize = 11.sp, fontWeight = FontWeight.Medium)
                }
            }
            message.replyTo?.let { reply ->
                Row(
                    modifier = Modifier.padding(top = 2.dp, bottom = 3.dp).fillMaxWidth().clip(RoundedCornerShape(6.dp)).clickable { onReplyTap(reply.id) }.padding(vertical = 1.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(Icons.Filled.Reply, contentDescription = null, tint = OcMuted, modifier = Modifier.size(13.dp))
                    Spacer(Modifier.width(5.dp))
                    Text(reply.username.ifBlank { "Reply" }, color = OcTextSoft, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                    Spacer(Modifier.width(5.dp))
                    Text(reply.content, color = OcMuted, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                }
            }
            val emojiOnly = message.content.isNotBlank() && message.content.length <= 12 && message.content.all { it.code > 0x2000 && !it.isLetterOrDigit() || it.isWhitespace() || it == '\uFE0F' || it == '\u200D' }
            if (message.content.isNotBlank()) {
                Text(
                    text = message.content,
                    color = if (pending) OcTextSoft.copy(alpha = 0.7f) else OcText,
                    fontSize = if (emojiOnly) 30.sp else 15.sp,
                    lineHeight = if (emojiOnly) 36.sp else 21.sp,
                    modifier = Modifier.padding(top = if (first) 1.dp else 0.dp).fillMaxWidth(),
                )
            }
            message.attachment?.let { att ->
                AttachmentView(state, att, pending)
            }
            if (message.reactions.isNotEmpty()) {
                Spacer(Modifier.height(5.dp))
                Row(
                    modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    message.reactions.forEach { (emoji, users) ->
                        val mineReacted = state.me?.id?.let { it in users } == true
                        Row(
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .background(if (mineReacted) accent.copy(alpha = 0.28f) else OcPanel)
                                .border(1.dp, if (mineReacted) accent.copy(alpha = 0.7f) else Color.Transparent, RoundedCornerShape(8.dp))
                                .clickable { if (!pending) onReact(emoji) }
                                .padding(horizontal = 8.dp, vertical = 3.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(emoji, fontSize = 14.sp)
                            Spacer(Modifier.width(4.dp))
                            Text(users.size.toString(), color = OcTextSoft, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun AttachmentView(state: AppState, att: Attachment, pending: Boolean) {
    val url = state.api.absoluteUrl(att.url)
    if (att.isImage && url != null) {
        SubcomposeAsyncImage(
            model = url,
            contentDescription = att.name,
            contentScale = ContentScale.Fit,
            modifier = Modifier
                .padding(top = 6.dp)
                .fillMaxWidth()
                .heightIn(min = 90.dp, max = 300.dp)
                .clip(RoundedCornerShape(10.dp))
                .background(OcInputDark),
            loading = {
                Box(Modifier.fillMaxWidth().height(140.dp), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(color = LocalAccent.current, strokeWidth = 2.dp, modifier = Modifier.size(22.dp))
                }
            },
            error = {
                Box(Modifier.fillMaxWidth().height(90.dp).padding(12.dp), contentAlignment = Alignment.Center) {
                    Text("Image could not be loaded", color = OcMuted, fontSize = 12.sp)
                }
            },
        )
    } else {
        Row(
            modifier = Modifier.padding(top = 6.dp).fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(OcPanel).border(1.dp, OcLineSoft, RoundedCornerShape(10.dp)).padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Icons.Filled.AttachFile, contentDescription = null, tint = OcTextSoft, modifier = Modifier.size(22.dp))
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Text(att.name, color = OcText, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(formatBytes(att.size), color = OcMuted, fontSize = 11.sp)
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun MessageActionsSheet(
    state: AppState,
    message: ChatMessage,
    onDismiss: () -> Unit,
    onReply: () -> Unit,
    onCopy: () -> Unit,
    onCopyId: () -> Unit,
    onEdit: () -> Unit,
    onDelete: () -> Unit,
    onReact: (String) -> Unit,
    onPin: () -> Unit,
    onSave: () -> Unit,
    onReport: () -> Unit,
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val mine = message.author.id == state.me?.id
    val accent = LocalAccent.current
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = sheetState, containerColor = OcBgDeep, contentColor = OcText) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(bottom = 18.dp).navigationBarsPadding()) {
            Text("Message actions", color = OcMuted, fontSize = 11.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.6.sp)
            Spacer(Modifier.height(8.dp))
            Row(
                modifier = Modifier.fillMaxWidth().padding(bottom = 6.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                listOf("👍", "❤️", "😂", "🎉", "🔥", "👀").forEach { emoji ->
                    Box(
                        modifier = Modifier.size(44.dp).clip(RoundedCornerShape(12.dp)).background(OcInput).clickable { onReact(emoji) },
                        contentAlignment = Alignment.Center,
                    ) { Text(emoji, fontSize = 22.sp) }
                }
            }
            DividerLine(color = OcLineSoft)
            ActionRow(Icons.Filled.Reply, "Reply", onClick = onReply)
            ActionRow(Icons.Filled.AlternateEmail, "Quote in composer", onClick = {
                // handled through reply + copy fallback
                onReply()
            })
            ActionRow(Icons.Filled.ContentCopy, "Copy message text", onClick = onCopy)
            ActionRow(Icons.Filled.PushPin, if (message.pinned) "Unpin message" else "Pin message", onClick = onPin)
            ActionRow(Icons.Filled.Star, "Save message", onClick = onSave)
            if (mine) {
                ActionRow(Icons.Filled.Edit, "Edit message", onClick = onEdit)
                ActionRow(Icons.Filled.Delete, "Delete message", tint = OcRed, onClick = onDelete)
            }
            DividerLine(color = OcLineSoft)
            ActionRow(Icons.Filled.Flag, "Report message", tint = OcRed, onClick = onReport)
            ActionRow(Icons.Filled.Close, "Cancel", onClick = onDismiss)
        }
    }
}

@Composable
private fun ActionRow(icon: androidx.compose.ui.graphics.vector.ImageVector, label: String, tint: Color = OcTextSoft, onClick: () -> Unit) {
    Row(
        modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).clickable(onClick = onClick).padding(horizontal = 8.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icon, contentDescription = null, tint = tint, modifier = Modifier.size(20.dp))
        Spacer(Modifier.width(12.dp))
        Text(label, color = tint, fontSize = 15.sp, fontWeight = FontWeight.Medium)
    }
}

private fun readUri(context: Context, uri: Uri): Triple<String, String, ByteArray>? {
    return runCatching {
        val mime = context.contentResolver.getType(uri) ?: "application/octet-stream"
        var name = "attachment"
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) {
                val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                if (idx >= 0) cursor.getString(idx)?.let { if (it.isNotBlank()) name = it }
            }
        }
        val bytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() } ?: return null
        Triple(name, mime, bytes)
    }.getOrNull()
}
