package app.openchat.mobile.ui

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.AlternateEmail
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.BugReport
import androidx.compose.material.icons.filled.Chat
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.ChevronRight
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.DoneAll
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.ExpandLess
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material.icons.filled.Explore
import androidx.compose.material.icons.filled.Flag
import androidx.compose.material.icons.filled.Groups
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Link
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.PersonAdd
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.SportsEsports
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.filled.StarBorder
import androidx.compose.material.icons.filled.Tag
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.openchat.mobile.AppState
import app.openchat.mobile.Channel
import app.openchat.mobile.ChatTarget
import app.openchat.mobile.DmRequest
import app.openchat.mobile.GroupInfo
import app.openchat.mobile.MainView
import app.openchat.mobile.NotificationItem
import app.openchat.mobile.User
import app.openchat.mobile.UserServer
import app.openchat.mobile.s
import coil.compose.SubcomposeAsyncImage
import androidx.compose.ui.layout.ContentScale
import kotlinx.coroutines.launch

@Composable
fun MainScreen(state: AppState) {
    var showNotifications by remember { mutableStateOf(false) }
    var showSettings by remember { mutableStateOf(false) }
    var settingsInitialPage by remember { mutableStateOf("root") }
    var showCreateJoin by remember { mutableStateOf(false) }
    var showMembers by remember { mutableStateOf(false) }
    var serverSheet by remember { mutableStateOf<UserServer?>(null) }

    fun openSettings(page: String = "root") {
        settingsInitialPage = page
        showSettings = true
    }

    val profileUser = state.profileUser
    val activeChat = state.activeChat

    BackHandler(enabled = state.activeChat == null && !showNotifications && !showSettings && state.view == MainView.DISCOVER) {
        state.selectHome(MainView.FRIENDS)
    }
    BackHandler(enabled = activeChat != null && !showNotifications && !showSettings && profileUser == null && !showCreateJoin && !showMembers && serverSheet == null) {
        state.closeChat()
    }
    BackHandler(enabled = showNotifications && !showSettings) {
        showNotifications = false
    }

    Box(Modifier.fillMaxSize().background(OcRail)) {
        AnimatedContent(
            targetState = activeChat,
            transitionSpec = {
                if (targetState != null) {
                    (slideInHorizontally(tween(230)) { it } + fadeIn(tween(180))) togetherWith (fadeOut(tween(120)))
                } else {
                    (slideInHorizontally(tween(230)) { -it / 4 } + fadeIn(tween(180))) togetherWith (slideOutHorizontally(tween(200)) { it } + fadeOut(tween(150)))
                }
            },
            label = "main-chat",
        ) { target ->
            if (target == null) {
                HomeShell(
                    state = state,
                    onOpenNotifications = { showNotifications = true },
                    onOpenSettings = { openSettings("root") },
                    onOpenDiscover = { state.selectHome(MainView.DISCOVER) },
                    onOpenHome = { state.selectHome(MainView.FRIENDS) },
                    onOpenCreateJoin = { showCreateJoin = true },
                    onOpenServerInfo = { serverSheet = it },
                    onCreateChannel = { state.selectServer(state.activeServerId) }, // handled inside sidebar for owner; kept for callbacks
                )
            } else {
                ChatScreen(
                    state = state,
                    target = target,
                    onBack = { state.closeChat() },
                    onOpenMembers = { showMembers = true },
                    onOpenProfile = { state.openProfile(it) },
                    onOpenSettings = { openSettings("root") },
                    onOpenNotifications = { showNotifications = true },
                    onOpenServerInfo = { serverSheet = it },
                )
            }
        }

        // Notifications overlay (full screen)
        AnimatedVisibility(
            visible = showNotifications,
            enter = slideInVertically(tween(240)) { it / 5 } + fadeIn(tween(180)),
            exit = slideOutVertically(tween(200)) { it / 5 } + fadeOut(tween(150)),
        ) {
            NotificationsScreen(
                state = state,
                onClose = { showNotifications = false },
                onOpenProfile = { state.openProfile(it) },
                onHandled = { showNotifications = false },
            )
        }

        // Settings overlay (full screen)
        AnimatedVisibility(
            visible = showSettings,
            enter = slideInVertically(tween(260)) { it } + fadeIn(tween(180)),
            exit = slideOutVertically(tween(220)) { it } + fadeOut(tween(150)),
        ) {
            SettingsScreen(
                state = state,
                initialPage = settingsInitialPage,
                onClose = { showSettings = false },
            )
        }
    }

    if (profileUser != null) {
        ProfileSheet(
            state = state,
            user = profileUser,
            onDismiss = { state.closeProfile() },
            onEditProfile = { openSettings("profile") },
        )
    }
    if (showMembers) {
        MembersSheet(
            state = state,
            onDismiss = { showMembers = false },
            onProfile = { state.openProfile(it) },
        )
    }
    serverSheet?.let { srv ->
        ServerSheet(state = state, server = srv, onDismiss = { serverSheet = null })
    }
    if (showCreateJoin) {
        CreateJoinSheet(state = state, onDismiss = { showCreateJoin = false })
    }
}

// =====================================================================
// HOME SHELL: rail + panel + bottom navigation
// =====================================================================
@Composable
private fun HomeShell(
    state: AppState,
    onOpenNotifications: () -> Unit,
    onOpenSettings: () -> Unit,
    onOpenDiscover: () -> Unit,
    onOpenHome: () -> Unit,
    onOpenCreateJoin: () -> Unit,
    onOpenServerInfo: (UserServer) -> Unit,
    onCreateChannel: () -> Unit,
) {
    var showCreateJoin by remember { mutableStateOf(false) }
    var serverSheet by remember { mutableStateOf<UserServer?>(null) }

    Column(Modifier.fillMaxSize().background(OcBg)) {
        Row(Modifier.weight(1f).fillMaxWidth()) {
            ServerRail(
                state = state,
                onHome = {
                    state.closeChat()
                    state.selectHome(MainView.FRIENDS)
                },
                onOpenCreateJoin = { showCreateJoin = true },
            )
            Box(Modifier.weight(1f).fillMaxHeight()) {
                when (state.view) {
                    MainView.SERVER -> ChannelSidebar(
                        state = state,
                        onOpenChannel = { state.openChannel(it) },
                        onOpenSettings = { onOpenSettings() },
                        onOpenServerInfo = { serverSheet = it },
                        onOpenCreateJoin = { showCreateJoin = true },
                    )
                    MainView.FRIENDS -> FriendsScreen(
                        state = state,
                        onOpenDiscover = onOpenDiscover,
                        onOpenSettings = onOpenSettings,
                    )
                    MainView.DISCOVER -> DiscoverScreen(
                        state = state,
                        onBack = { state.selectHome(MainView.FRIENDS) },
                        onOpenProfile = { state.openProfile(it) },
                    )
                }
            }
        }
        BottomNav(
            state = state,
            unread = state.notifications.count { !it.read },
            onHome = {
                state.closeChat()
                state.selectHome(MainView.FRIENDS)
            },
            onNotifications = onOpenNotifications,
            onYou = { onOpenSettings() },
        )
    }

    if (showCreateJoin) {
        CreateJoinSheet(state = state, onDismiss = { showCreateJoin = false })
    }
    serverSheet?.let { srv -> ServerSheet(state = state, server = srv, onDismiss = { serverSheet = null }) }
}

@Composable
private fun ServerRail(state: AppState, onHome: () -> Unit, onOpenCreateJoin: () -> Unit) {
    val accent = LocalAccent.current
    Column(
        modifier = Modifier
            .width(66.dp)
            .fillMaxHeight()
            .background(OcRail)
            .verticalScroll(rememberScrollState())
            .statusBarsPadding()
            .padding(top = 8.dp, bottom = 12.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        RailButton(selected = state.view == MainView.FRIENDS, onClick = onHome, bgColor = OcPanel) {
            Icon(Icons.Filled.Home, contentDescription = "Home", tint = if (state.view == MainView.FRIENDS) Color.White else OcTextSoft, modifier = Modifier.size(24.dp))
        }
        Spacer(Modifier.height(8.dp))
        Box(Modifier.width(30.dp).height(2.dp).clip(RoundedCornerShape(1.dp)).background(OcLineSoft))
        Spacer(Modifier.height(8.dp))

        // Main OpenChat server
        RailButton(
            selected = state.view == MainView.SERVER && state.activeServerId == null,
            onClick = { state.selectServer(null) },
            gradient = Brush.linearGradient(listOf(Color(0xFF7C5CFF), Color(0xFF5865F2))),
        ) {
            val dataIcon = decodeDataImage(state.serverConfig.icon)
            val urlIcon = if (state.serverConfig.icon?.startsWith("data:") == false) state.api.absoluteUrl(state.serverConfig.icon) else null
            when {
                dataIcon != null -> androidx.compose.foundation.Image(bitmap = dataIcon, contentDescription = "OpenChat server", contentScale = ContentScale.Crop, modifier = Modifier.matchParentSize())
                urlIcon != null -> SubcomposeAsyncImage(model = urlIcon, contentDescription = "OpenChat server", contentScale = ContentScale.Crop, modifier = Modifier.matchParentSize())
                else -> Text("O", color = Color.White, fontWeight = FontWeight.Black, fontSize = 21.sp)
            }
        }
        Spacer(Modifier.height(4.dp))

        // User servers
        state.userServers.forEach { server ->
            val unread = state.notifications.count { !it.read && it.targetView == "server" && (it.targetChannel ?: "").startsWith(server.id + ":") }
            Box {
                RailButton(
                    selected = state.view == MainView.SERVER && state.activeServerId == server.id,
                    onClick = { state.selectServer(server.id) },
                    gradient = Brush.linearGradient(listOf(avatarColor(server.name), avatarColor(server.name + server.id).copy(alpha = 0.75f))),
                ) {
                    val dataIcon = decodeDataImage(server.icon)
                    val urlIcon = if (server.icon?.isNotBlank() == true && !server.icon.startsWith("data:")) state.api.absoluteUrl(server.icon) else null
                    when {
                        dataIcon != null -> androidx.compose.foundation.Image(bitmap = dataIcon, contentDescription = server.name, contentScale = ContentScale.Crop, modifier = Modifier.matchParentSize())
                        urlIcon != null -> SubcomposeAsyncImage(model = urlIcon, contentDescription = server.name, contentScale = ContentScale.Crop, modifier = Modifier.matchParentSize())
                        else -> Text(server.letter, color = Color.White, fontWeight = FontWeight.ExtraBold, fontSize = 19.sp)
                    }
                }
                if (unread > 0) {
                    Box(
                        modifier = Modifier.align(Alignment.TopEnd).offset(x = (-5).dp, y = 5.dp).size(18.dp).clip(CircleShape).background(OcRed).border(2.dp, OcRail, CircleShape),
                        contentAlignment = Alignment.Center,
                    ) { Text(if (unread > 9) "9+" else unread.toString(), color = Color.White, fontSize = 9.sp, fontWeight = FontWeight.Bold) }
                }
            }
            Spacer(Modifier.height(4.dp))
        }

        // Add / join server
        RailButton(selected = false, onClick = onOpenCreateJoin, bgColor = OcPanel) {
            Icon(Icons.Filled.Add, contentDescription = "Create or join a server", tint = OcGreen, modifier = Modifier.size(26.dp))
        }
    }
}

@Composable
private fun RailButton(
    selected: Boolean,
    onClick: () -> Unit,
    bgColor: Color? = null,
    gradient: Brush? = null,
    content: @Composable BoxScope.() -> Unit,
) {
    val indicatorHeight by animateDpAsState(targetValue = if (selected) 36.dp else 14.dp, label = "rail-indicator")
    Box(modifier = Modifier.fillMaxWidth().height(56.dp), contentAlignment = Alignment.Center) {
        Box(
            modifier = Modifier
                .align(Alignment.CenterStart)
                .width(4.dp)
                .height(indicatorHeight)
                .clip(RoundedCornerShape(topEnd = 4.dp, bottomEnd = 4.dp))
                .background(if (selected) Color.White else Color.Transparent),
        )
        Box(
            modifier = Modifier
                .size(46.dp)
                .clip(RoundedCornerShape(if (selected) 14.dp else 23.dp))
                .then(
                    when {
                        gradient != null -> Modifier.background(gradient)
                        else -> Modifier.background(bgColor ?: OcPanel)
                    }
                )
                .clickable(onClick = onClick),
            contentAlignment = Alignment.Center,
        ) { content() }
    }
}

@Composable
private fun BottomNav(
    state: AppState,
    unread: Int,
    onHome: () -> Unit,
    onNotifications: () -> Unit,
    onYou: () -> Unit,
) {
    Column(Modifier.fillMaxWidth().background(OcRailDark)) {
        DividerLine(color = OcLineSoft)
        Row(
            modifier = Modifier.fillMaxWidth().navigationBarsPadding().height(60.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            BottomNavItem(label = "Home", selected = true, onClick = onHome) {
                Icon(Icons.Filled.Home, contentDescription = "Home", tint = if (true) Color.White else OcMuted, modifier = Modifier.size(24.dp))
            }
            BottomNavItem(label = "Notifications", selected = false, onClick = onNotifications, badge = unread) {
                Icon(Icons.Filled.Notifications, contentDescription = "Notifications", tint = OcMuted, modifier = Modifier.size(24.dp))
            }
            val me = state.me
            BottomNavItem(label = "You", selected = false, onClick = onYou) {
                if (me != null) {
                    Avatar(user = me, size = 25.dp, showStatus = true, api = state.api, ringStyle = "none")
                } else {
                    Icon(Icons.Filled.Person, contentDescription = "You", tint = OcMuted, modifier = Modifier.size(24.dp))
                }
            }
        }
    }
}

@Composable
private fun RowScope.BottomNavItem(
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
    badge: Int = 0,
    icon: @Composable () -> Unit,
) {
    Column(
        modifier = Modifier.weight(1f).fillMaxHeight().clickable(onClick = onClick).padding(top = 8.dp, bottom = 6.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Box {
            icon()
            if (badge > 0) {
                Box(
                    modifier = Modifier.align(Alignment.TopEnd).offset(x = 8.dp, y = (-4).dp).clip(RoundedCornerShape(8.dp)).background(OcRed).padding(horizontal = 4.dp, vertical = 1.dp),
                ) { Text(if (badge > 99) "99+" else badge.toString(), color = Color.White, fontSize = 9.sp, fontWeight = FontWeight.Bold) }
            }
        }
        Spacer(Modifier.height(3.dp))
        Text(label, color = if (selected) Color.White else OcMuted, fontSize = 11.sp, fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium)
    }
}

// =====================================================================
// CHANNEL SIDEBAR
// =====================================================================
@Composable
private fun ChannelSidebar(
    state: AppState,
    onOpenChannel: (String) -> Unit,
    onOpenSettings: () -> Unit,
    onOpenServerInfo: (UserServer) -> Unit,
    onOpenCreateJoin: () -> Unit,
) {
    val accent = LocalAccent.current
    val scope = rememberCoroutineScope()
    val isMain = state.activeServerId == null
    val server = state.selectedServer
    val isOwnerMain = isMain && state.me?.isOwner == true
    var query by remember { mutableStateOf("") }
    val collapsed = remember(state.activeServerId) { mutableStateMapOf<String, Boolean>() }
    var statusMenu by remember { mutableStateOf(false) }
    var manageChannel by remember { mutableStateOf<Channel?>(null) }
    var deleteTarget by remember { mutableStateOf<Channel?>(null) }
    var pendingRename by remember { mutableStateOf<Channel?>(null) }
    var showCreateChannel by remember { mutableStateOf(false) }

    val allChannels = state.activeChannels
    val filtered = allChannels.filter {
        query.isBlank() || it.displayName.contains(query.trim(), ignoreCase = true) || it.cat.contains(query.trim(), ignoreCase = true)
    }
    val categories = LinkedHashMap<String, MutableList<Channel>>()
    filtered.forEach { ch -> categories.getOrPut(ch.cat) { mutableListOf() }.add(ch) }
    val title = if (server != null) server.name else state.serverConfig.name
    val memberLine = if (server != null) {
        "${server.memberCount} Member${if (server.memberCount == 1) "" else "s"}${if (server.description.isNotBlank()) " · ${server.description}" else ""}"
    } else {
        val n = state.members.size
        if (n > 0) "$n Member${if (n == 1) "" else "s"} · Friends" else state.serverConfig.description.ifBlank { "Friends and servers, simply." }
    }

    Column(Modifier.fillMaxSize().background(OcSidebar).statusBarsPadding()) {
        // Banner
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(104.dp)
                .background(
                    Brush.linearGradient(
                        listOf(
                            accent.copy(alpha = 0.92f),
                            avatarColor(title).copy(alpha = 0.85f),
                            Color(0xFF1E1F22),
                        )
                    )
                ),
        ) {
            Box(Modifier.matchParentSize().background(Brush.verticalGradient(listOf(Color.Transparent, Color(0x991E1F22)))))
            Column(Modifier.align(Alignment.BottomStart).padding(start = 14.dp, end = 14.dp, bottom = 10.dp)) {
                Text(title, color = Color.White, fontSize = 21.sp, fontWeight = FontWeight.ExtraBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(memberLine, color = Color(0xFFE3E5E8), fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        // Action row + search pill
        Row(
            modifier = Modifier.fillMaxWidth().padding(start = 14.dp, end = 6.dp, top = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("CHANNELS", color = OcMuted, fontSize = 11.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.7.sp, modifier = Modifier.weight(1f))
            if (server != null) {
                IconAction(Icons.Filled.Link, "Create invite", onClick = { onOpenServerInfo(server) }, tint = OcMuted, size = 34.dp, iconSize = 19.dp)
                IconAction(Icons.Filled.Settings, "Server info", onClick = { onOpenServerInfo(server) }, tint = OcMuted, size = 34.dp, iconSize = 19.dp)
            } else if (isOwnerMain) {
                IconAction(Icons.Filled.Add, "New channel", onClick = { showCreateChannel = true }, tint = OcMuted, size = 34.dp, iconSize = 21.dp)
                IconAction(Icons.Filled.Settings, "OpenChat server settings", onClick = onOpenSettings, tint = OcMuted, size = 34.dp, iconSize = 19.dp)
            } else {
                IconAction(Icons.Filled.Explore, "Discover", onClick = { state.selectHome(MainView.DISCOVER) }, tint = OcMuted, size = 34.dp, iconSize = 19.dp)
            }
        }
        Row(
            modifier = Modifier
                .padding(horizontal = 12.dp)
                .padding(top = 2.dp, bottom = 8.dp)
                .fillMaxWidth()
                .height(38.dp)
                .clip(RoundedCornerShape(19.dp))
                .background(OcInputDark)
                .padding(horizontal = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Icons.Filled.Search, contentDescription = null, tint = OcMuted, modifier = Modifier.size(17.dp))
            Spacer(Modifier.width(7.dp))
            Box(Modifier.weight(1f)) {
                if (query.isEmpty()) Text("Search channels", color = OcMuted, fontSize = 13.sp)
                BasicTextField(
                    value = query,
                    onValueChange = { query = it },
                    singleLine = true,
                    textStyle = TextStyle(color = OcText, fontSize = 13.sp),
                    cursorBrush = SolidColor(accent),
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            if (query.isNotEmpty()) {
                Icon(Icons.Filled.Close, contentDescription = "Clear search", tint = OcMuted, modifier = Modifier.size(17.dp).clickable { query = "" })
            }
        }
        DividerLine(color = OcLineSoft)

        // Channel list
        Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(top = 4.dp, bottom = 8.dp)) {
            if (allChannels.isEmpty()) {
                EmptyState(Icons.Filled.Tag, "No channels yet", "This server has no channels right now.")
            } else if (filtered.isEmpty()) {
                EmptyState(Icons.Filled.Search, "No channels match", "Try a different search.")
            }
            categories.forEach { (cat, list) ->
                val isCollapsed = collapsed[cat] == true
                Row(
                    modifier = Modifier.fillMaxWidth().clickable { collapsed[cat] = !isCollapsed }.padding(horizontal = 12.dp, vertical = 9.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(if (isCollapsed) Icons.Filled.ChevronRight else Icons.Filled.ExpandMore, contentDescription = null, tint = OcMuted, modifier = Modifier.size(17.dp))
                    Spacer(Modifier.width(3.dp))
                    Text(cat.uppercase(), color = OcMuted, fontSize = 11.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.6.sp, modifier = Modifier.weight(1f))
                }
                if (!isCollapsed) {
                    list.forEach { ch ->
                        val selected = state.activeChannelId == ch.id
                        val unread = state.unreadChannelCount(ch.id)
                        Row(
                            modifier = Modifier
                                .padding(horizontal = 8.dp, vertical = 1.dp)
                                .fillMaxWidth()
                                .height(42.dp)
                                .clip(RoundedCornerShape(8.dp))
                                .background(if (selected) OcInput else Color.Transparent)
                                .clickable { onOpenChannel(ch.id) }
                                .padding(start = 8.dp, end = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text("#", color = if (unread > 0 || selected) OcTextSoft else OcMuted, fontSize = 21.sp, fontWeight = FontWeight.Medium, modifier = Modifier.width(25.dp))
                            Text(
                                ch.displayName,
                                color = if (selected) Color.White else if (unread > 0) OcTextSoft else OcMuted,
                                fontSize = 15.sp,
                                fontWeight = if (selected || unread > 0) FontWeight.Bold else FontWeight.SemiBold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f),
                            )
                            if (unread > 0) BadgeCount(unread, Modifier.padding(end = 4.dp))
                            if (isOwnerMain) {
                                IconAction(Icons.Filled.MoreVert, "Manage channel", onClick = { manageChannel = ch }, tint = OcMutedDark, size = 30.dp, iconSize = 18.dp)
                            }
                        }
                    }
                }
            }
            Spacer(Modifier.height(8.dp))
            if (server == null) {
                Row(
                    modifier = Modifier.fillMaxWidth().clickable(onClick = onOpenSettings).padding(horizontal = 14.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(Icons.Filled.Settings, contentDescription = null, tint = OcMuted, modifier = Modifier.size(17.dp))
                    Spacer(Modifier.width(7.dp))
                    Text("Open server settings", color = OcMuted, fontSize = 12.sp, fontWeight = FontWeight.Medium)
                }
            }
        }

        // User panel
        val me = state.me
        if (me != null) {
            DividerLine(color = OcLineSoft)
            Row(
                modifier = Modifier.fillMaxWidth().padding(start = 10.dp, end = 4.dp, top = 8.dp, bottom = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(Modifier.clickable { state.openProfile(me) }) {
                    Avatar(user = me, size = 34.dp, showStatus = true, api = state.api)
                }
                Spacer(Modifier.width(8.dp))
                Column(Modifier.weight(1f).clickable { state.openProfile(me) }) {
                    Text(me.name, color = OcText, fontSize = 13.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(me.customStatus.ifBlank { me.statusLabel }.take(28), color = OcMuted, fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                Box {
                    IconAction(Icons.Filled.Settings, "Status", onClick = { statusMenu = true }, tint = OcMuted, size = 34.dp, iconSize = 19.dp)
                    DropdownMenu(expanded = statusMenu, onDismissRequest = { statusMenu = false }) {
                        listOf("online" to "Online", "idle" to "Idle", "dnd" to "Do Not Disturb", "invisible" to "Invisible").forEach { (value, label) ->
                            DropdownMenuItem(
                                text = { Text(label, color = OcText, fontSize = 14.sp) },
                                leadingIcon = { Box(Modifier.size(10.dp).clip(CircleShape).background(statusColor(value))) },
                                onClick = {
                                    statusMenu = false
                                    scope.launch { state.setStatus(value) }
                                },
                            )
                        }
                    }
                }
                IconAction(Icons.Filled.Settings, "Settings", onClick = onOpenSettings, tint = OcMuted, size = 34.dp, iconSize = 19.dp)
            }
        }
    }

    manageChannel?.let { ch ->
        OcDialog(title = "#${ch.displayName}", onDismiss = { manageChannel = null }) {
            Text("Category: ${ch.cat}", color = OcMuted, fontSize = 12.sp)
            Spacer(Modifier.height(10.dp))
            OcButton(text = "Rename channel", icon = Icons.Filled.Edit, kind = OcButtonKind.SECONDARY, modifier = Modifier.fillMaxWidth(), onClick = {
                pendingRename = ch
                manageChannel = null
            })
            Spacer(Modifier.height(8.dp))
            OcButton(text = "Delete channel", icon = Icons.Filled.Delete, kind = OcButtonKind.DANGER, modifier = Modifier.fillMaxWidth(), onClick = {
                deleteTarget = ch
                manageChannel = null
            })
        }
    }
    pendingRename?.let { ch ->
        PromptDialog(
            title = "Rename channel", label = "Channel name", initial = ch.displayName, placeholder = "channel-name", maxLength = 32,
            onDismiss = { pendingRename = null },
            onConfirm = { newName ->
                pendingRename = null
                if (newName.isNotBlank()) scope.launch { val res = state.updateChannel(ch.id, newName, ch.cat); if (!res.success) state.showToast(res.message) }
            },
        )
    }
    deleteTarget?.let { ch ->
        ConfirmDialog(
            title = "Delete #${ch.displayName}?", text = "All messages in this channel will be removed for everyone.", confirmLabel = "Delete channel", danger = true,
            onDismiss = { deleteTarget = null },
            onConfirm = {
                deleteTarget = null
                scope.launch { state.deleteChannel(ch.id) }
            },
        )
    }
    if (showCreateChannel) {
        PromptDialog(
            title = "Create channel", label = "Channel name", placeholder = "new-channel", confirmLabel = "Create", maxLength = 32,
            onDismiss = { showCreateChannel = false },
            onConfirm = { newName ->
                showCreateChannel = false
                if (newName.isNotBlank()) scope.launch {
                    val res = state.createChannel(newName, "Text Channels")
                    if (!res.success) state.showToast(res.message)
                }
            },
        )
    }
}

// =====================================================================
// FRIENDS HOME
// =====================================================================
@Composable
private fun FriendsScreen(state: AppState, onOpenDiscover: () -> Unit, onOpenSettings: () -> Unit) {
    val scope = rememberCoroutineScope()
    var tab by remember { mutableStateOf("online") }
    var addName by remember { mutableStateOf("") }
    var addBusy by remember { mutableStateOf(false) }
    var addNote by remember { mutableStateOf<String?>(null) }
    var addOk by remember { mutableStateOf(false) }
    var groupName by remember { mutableStateOf("") }
    var groupDesc by remember { mutableStateOf("") }
    var groupBusy by remember { mutableStateOf(false) }
    var groupNote by remember { mutableStateOf<String?>(null) }
    var groupOk by remember { mutableStateOf(false) }
    val pendingCount = state.friends.incoming.size + state.dmRequests.first.size
    val myGroups = state.groups.filter { it.mine || it.ownerId == state.me?.id }
    val tabs = listOf(
        Triple("online", "Online", 0),
        Triple("all", "All", 0),
        Triple("pending", "Pending", pendingCount),
        Triple("add", "Add friend", 0),
        Triple("groups", "Groups", 0),
    )

    Column(Modifier.fillMaxSize().background(OcBg).statusBarsPadding()) {
        Row(
            modifier = Modifier.fillMaxWidth().height(54.dp).padding(start = 14.dp, end = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("Home", color = OcText, fontSize = 21.sp, fontWeight = FontWeight.ExtraBold, modifier = Modifier.weight(1f))
            IconAction(Icons.Filled.Explore, "Discover servers and people", onClick = onOpenDiscover, tint = OcTextSoft)
            IconAction(Icons.Filled.Settings, "Settings", onClick = onOpenSettings, tint = OcTextSoft)
        }
        Row(
            modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 12.dp).padding(bottom = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            tabs.forEach { (id, label, count) ->
                Row(
                    modifier = Modifier
                        .clip(RoundedCornerShape(8.dp))
                        .background(if (tab == id) LocalAccent.current else OcInput)
                        .clickable { tab = id; addNote = null; groupNote = null }
                        .padding(horizontal = 13.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(label, color = if (tab == id) Color.White else OcTextSoft, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                    if (count > 0) {
                        Spacer(Modifier.width(5.dp))
                        BadgeCount(count)
                    }
                }
            }
        }
        DividerLine(color = OcLineSoft)

        when (tab) {
            "add" -> Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
                Text("Add a friend", color = OcText, fontSize = 19.sp, fontWeight = FontWeight.Bold)
                Spacer(Modifier.height(4.dp))
                Text("Type their username, or username#1234 if you know it.", color = OcMuted, fontSize = 13.sp)
                Spacer(Modifier.height(14.dp))
                OcTextField(value = addName, onValueChange = { addName = it; addNote = null }, placeholder = "Username", maxLength = 40, container = OcInput)
                Spacer(Modifier.height(10.dp))
                OcButton(
                    text = "Send request", icon = Icons.Filled.PersonAdd, modifier = Modifier.fillMaxWidth(), loading = addBusy, onClick = {
                        if (addBusy) return@OcButton
                        val name = addName.trim()
                        if (name.isEmpty()) { addNote = "Type a username."; addOk = false; return@OcButton }
                        addBusy = true; addNote = null
                        scope.launch {
                            val res = state.addFriend(name)
                            addBusy = false
                            addOk = res.success
                            addNote = res.body.s("message").ifBlank { res.message.ifBlank { if (res.success) "Friend request sent." else "Could not send the request." } }
                            if (res.success) addName = ""
                        }
                    },
                )
                addNote?.let {
                    Spacer(Modifier.height(10.dp))
                    Text(it, color = if (addOk) Color(0xFF9BE8BC) else Color(0xFFFFB4B8), fontSize = 13.sp, lineHeight = 18.sp)
                }
            }
            "groups" -> Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
                Text("My groups", color = OcText, fontSize = 19.sp, fontWeight = FontWeight.Bold)
                Spacer(Modifier.height(4.dp))
                Text("Groups let people @mention a team in chat. You can create up to 50.", color = OcMuted, fontSize = 13.sp)
                Spacer(Modifier.height(12.dp))
                OcCard(background = OcBgDeep, padding = 14.dp) {
                    FieldLabel("Group name")
                    OcTextField(value = groupName, onValueChange = { groupName = it; groupNote = null }, placeholder = "e.g. Design Team", maxLength = 40, container = OcInput)
                    Spacer(Modifier.height(8.dp))
                    FieldLabel("Description (optional)")
                    OcTextField(value = groupDesc, onValueChange = { groupDesc = it; groupNote = null }, placeholder = "What is this group for?", maxLength = 180, container = OcInput, singleLine = false, minLines = 2)
                    Spacer(Modifier.height(10.dp))
                    OcButton(
                        text = "Create group", icon = Icons.Filled.Groups, modifier = Modifier.fillMaxWidth(), loading = groupBusy, onClick = {
                            if (groupBusy) return@OcButton
                            if (groupName.trim().isEmpty()) { groupNote = "Group name is required."; return@OcButton }
                            groupBusy = true; groupNote = null
                            scope.launch {
                                val res = state.createGroup(groupName.trim(), groupDesc.trim())
                                groupBusy = false
                                groupOk = res.success
                                groupNote = if (res.success) "Group created." else res.message.ifBlank { "Could not create the group." }
                                if (res.success) { groupName = ""; groupDesc = "" }
                            }
                        },
                    )
                    groupNote?.let { Text(it, color = if (groupOk) Color(0xFF9BE8BC) else Color(0xFFFFB4B8), fontSize = 12.sp, modifier = Modifier.padding(top = 8.dp)) }
                }
                Spacer(Modifier.height(14.dp))
                if (myGroups.isEmpty()) {
                    Text("You have no groups yet.", color = OcMuted, fontSize = 13.sp, modifier = Modifier.padding(vertical = 10.dp))
                }
                myGroups.forEach { g ->
                    OcCard(background = OcPanel, padding = 12.dp, modifier = Modifier.padding(bottom = 8.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(g.name, color = OcText, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                                Text("${g.memberCount} member${if (g.memberCount == 1) "" else "s"} · Owner ${g.ownerName.ifBlank { "you" }}", color = OcMuted, fontSize = 12.sp)
                                if (g.description.isNotBlank()) Text(g.description, color = OcTextSoft, fontSize = 13.sp, modifier = Modifier.padding(top = 4.dp))
                            }
                            if (g.mine || g.ownerId == state.me?.id) {
                                IconAction(Icons.Filled.Delete, "Delete group", onClick = { scope.launch { state.deleteGroup(g.id) } }, tint = OcRed, size = 36.dp, iconSize = 19.dp)
                            }
                        }
                    }
                }
            }
            else -> LazyColumn(Modifier.fillMaxSize(), contentPadding = androidx.compose.foundation.layout.PaddingValues(bottom = 18.dp)) {
                if (tab == "pending") {
                    val incoming = state.friends.incoming
                    val outgoing = state.friends.outgoing
                    val dmIncoming = state.dmRequests.first
                    if (incoming.isEmpty() && outgoing.isEmpty() && dmIncoming.isEmpty()) {
                        item { EmptyState(Icons.Filled.PersonAdd, "No pending requests", "Friend requests and DM requests will show up here.") }
                    }
                    if (dmIncoming.isNotEmpty()) {
                        item { PendingHeader("DM REQUESTS — ${dmIncoming.size}") }
                        items(dmIncoming, key = { "dm-" + it.fromId + "-" + it.ts }) { req -> DmRequestRow(state, req) }
                    }
                    if (incoming.isNotEmpty()) {
                        item { PendingHeader("INCOMING FRIEND REQUESTS — ${incoming.size}") }
                        items(incoming, key = { "in-" + it.id }) { user ->
                            PendingUserRow(state, user) {
                                IconAction(Icons.Filled.Check, "Accept", onClick = { scope.launch { state.acceptFriend(user.id) } }, tint = OcGreen, background = OcInput, size = 38.dp)
                                Spacer(Modifier.width(6.dp))
                                IconAction(Icons.Filled.Close, "Decline", onClick = { scope.launch { state.removeFriend(user.id) } }, tint = OcRed, background = OcInput, size = 38.dp)
                            }
                        }
                    }
                    if (outgoing.isNotEmpty()) {
                        item { PendingHeader("OUTGOING FRIEND REQUESTS — ${outgoing.size}") }
                        items(outgoing, key = { "out-" + it.id }) { user ->
                            PendingUserRow(state, user, subtitle = "Request sent") {
                                IconAction(Icons.Filled.Close, "Cancel request", onClick = { scope.launch { state.removeFriend(user.id) } }, tint = OcMuted, background = OcInput, size = 38.dp)
                            }
                        }
                    }
                } else {
                    val list = (if (tab == "online") state.friends.friends.filter { it.isOnline } else state.friends.friends)
                        .sortedWith(compareByDescending<User> { it.isOnline }.thenBy { it.username.lowercase() })
                    if (list.isEmpty()) {
                        item {
                            EmptyState(
                                Icons.Filled.Person, if (tab == "online") "Nobody is online right now" else "No friends yet",
                                "Add someone with the Add friend tab, or find people in Discover.", Modifier.padding(top = 30.dp),
                            )
                        }
                    } else {
                        item { PendingHeader(if (tab == "online") "ONLINE — ${list.size}" else "ALL FRIENDS — ${list.size}") }
                        items(list, key = { it.id }) { friend ->
                            Row(
                                modifier = Modifier.fillMaxWidth().clickable { state.openProfile(friend) }.padding(horizontal = 14.dp, vertical = 10.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Avatar(user = friend, size = 44.dp, showStatus = true, api = state.api)
                                Spacer(Modifier.width(12.dp))
                                Column(Modifier.weight(1f)) {
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Text(friend.name, color = OcText, fontSize = 15.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                                        if (friend.isOwner) { Spacer(Modifier.width(5.dp)); Pill("OWNER", background = LocalAccent.current.copy(alpha = 0.25f), color = Color(0xFFC9C4FF)) }
                                    }
                                    Text(
                                        "#${friend.discriminator} · ${friend.statusLabel}" + if (friend.customStatus.isNotBlank()) " · ${friend.customStatus}" else "",
                                        color = OcMuted, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis,
                                    )
                                    if (!friend.playingGame.isNullOrBlank()) {
                                        Text("Playing ${friend.playingGame}", color = OcGreen, fontSize = 12.sp, fontWeight = FontWeight.Medium)
                                    }
                                }
                                IconAction(Icons.Filled.Chat, "Message", onClick = { state.openDm(friend) }, tint = OcTextSoft, background = OcInput, size = 38.dp, iconSize = 19.dp)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun PendingHeader(text: String) {
    Text(text, color = OcMuted, fontSize = 11.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.6.sp, modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 6.dp))
}

@Composable
private fun PendingUserRow(state: AppState, user: User, subtitle: String? = null, actions: @Composable () -> Unit) {
    Row(
        modifier = Modifier.fillMaxWidth().clickable { state.openProfile(user) }.padding(horizontal = 14.dp, vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Avatar(user = user, size = 42.dp, showStatus = true, api = state.api)
        Spacer(Modifier.width(11.dp))
        Column(Modifier.weight(1f)) {
            Text(user.name, color = OcText, fontSize = 15.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(subtitle ?: ("#${user.discriminator} · ${user.statusLabel}"), color = OcMuted, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        actions()
    }
}

@Composable
private fun DmRequestRow(state: AppState, req: DmRequest) {
    val scope = rememberCoroutineScope()
    val user = req.from
    Row(
        modifier = Modifier.fillMaxWidth().clickable { if (user != null) state.openProfile(user) }.padding(horizontal = 14.dp, vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (user != null) Avatar(user = user, size = 42.dp, showStatus = true, api = state.api)
        else Box(Modifier.size(42.dp).clip(CircleShape).background(OcInput), contentAlignment = Alignment.Center) { Icon(Icons.Filled.AlternateEmail, contentDescription = null, tint = OcMuted) }
        Spacer(Modifier.width(11.dp))
        Column(Modifier.weight(1f)) {
            Text(user?.name ?: "Someone", color = OcText, fontSize = 15.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(req.content.ifBlank { "wants to message you" }, color = OcMuted, fontSize = 12.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        IconAction(Icons.Filled.Check, "Accept DM request", onClick = { scope.launch { state.acceptDmRequest(req.fromId) } }, tint = OcGreen, background = OcInput, size = 38.dp)
        Spacer(Modifier.width(6.dp))
        IconAction(Icons.Filled.Close, "Decline DM request", onClick = { scope.launch { state.declineDmRequest(req.fromId) } }, tint = OcRed, background = OcInput, size = 38.dp)
    }
}

// =====================================================================
// DISCOVER
// =====================================================================
@Composable
private fun DiscoverScreen(state: AppState, onBack: () -> Unit, onOpenProfile: (User) -> Unit) {
    val scope = rememberCoroutineScope()
    var tab by remember { mutableStateOf("servers") }
    androidx.compose.runtime.LaunchedEffect(Unit) { if (state.discover.servers.isEmpty() && state.discover.people.isEmpty()) state.refreshDiscover() }

    Column(Modifier.fillMaxSize().background(OcBg).statusBarsPadding()) {
        Row(
            modifier = Modifier.fillMaxWidth().height(54.dp).padding(start = 4.dp, end = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconAction(Icons.Filled.ArrowBack, "Back", onClick = onBack, tint = OcTextSoft)
            Text("Discover", color = OcText, fontSize = 21.sp, fontWeight = FontWeight.ExtraBold, modifier = Modifier.weight(1f))
            if (state.discoverLoading) {
                androidx.compose.material3.CircularProgressIndicator(color = LocalAccent.current, strokeWidth = 2.dp, modifier = Modifier.size(20.dp))
                Spacer(Modifier.width(10.dp))
            }
            IconAction(Icons.Filled.Refresh, "Refresh", onClick = { scope.launch { state.refreshDiscover() } }, tint = OcTextSoft)
        }
        Row(
            modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 12.dp).padding(bottom = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            listOf("servers" to "Servers", "people" to "People", "groups" to "Groups").forEach { (id, label) ->
                TabPill(label, selected = tab == id, onClick = { tab = id })
            }
        }
        DividerLine(color = OcLineSoft)
        LazyColumn(Modifier.fillMaxSize(), contentPadding = androidx.compose.foundation.layout.PaddingValues(top = 6.dp, bottom = 20.dp)) {
            when (tab) {
                "servers" -> {
                    val servers = state.discover.servers
                    if (servers.isEmpty() && !state.discoverLoading) {
                        item { EmptyState(Icons.Filled.Explore, "No servers to show", "Create a server and share its invite code, or pull to refresh.") }
                    }
                    items(servers, key = { "d-" + it.id }) { server ->
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Box(
                                modifier = Modifier.size(46.dp).clip(RoundedCornerShape(14.dp)).background(Brush.linearGradient(listOf(avatarColor(server.name), avatarColor(server.name + server.id)))),
                                contentAlignment = Alignment.Center,
                            ) { Text(server.letter, color = Color.White, fontWeight = FontWeight.ExtraBold, fontSize = 19.sp) }
                            Spacer(Modifier.width(11.dp))
                            Column(Modifier.weight(1f)) {
                                Text(server.name, color = OcText, fontSize = 15.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text("${server.memberCount} member${if (server.memberCount == 1) "" else "s"} · by ${server.ownerName}", color = OcMuted, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                if (server.description.isNotBlank()) Text(server.description, color = OcTextSoft, fontSize = 12.sp, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 2.dp))
                            }
                            Spacer(Modifier.width(8.dp))
                            if (server.isMember) {
                                OcButton(text = "Open", kind = OcButtonKind.SECONDARY, height = 36.dp, onClick = { state.selectServer(server.id) })
                            } else {
                                OcButton(text = "Join", height = 36.dp, onClick = { scope.launch { state.joinServer(server.id) } })
                            }
                        }
                    }
                }
                "people" -> {
                    val people = state.discover.people.filter { it.user.id != state.me?.id }
                    if (people.isEmpty() && !state.discoverLoading) {
                        item { EmptyState(Icons.Filled.Person, "No people to show", "Pull to refresh the list.") }
                    }
                    items(people, key = { "p-" + it.user.id }) { person ->
                        val u = person.user
                        Row(
                            modifier = Modifier.fillMaxWidth().clickable { onOpenProfile(u) }.padding(horizontal = 14.dp, vertical = 9.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Avatar(user = u, size = 42.dp, showStatus = true, api = state.api)
                            Spacer(Modifier.width(11.dp))
                            Column(Modifier.weight(1f)) {
                                Text(u.name, color = OcText, fontSize = 15.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                val relation = when (person.friendState) {
                                    "friend" -> "Friend"
                                    "incoming" -> "Sent you a friend request"
                                    "outgoing" -> "Request sent"
                                    else -> "#${u.discriminator}" + if (person.mutualFriends > 0) " · ${person.mutualFriends} mutual" else ""
                                }
                                Text(relation, color = OcMuted, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                            when (person.friendState) {
                                "friend" -> OcButton(text = "Message", kind = OcButtonKind.SECONDARY, height = 36.dp, onClick = { state.openDm(u) })
                                "incoming" -> OcButton(text = "Accept", kind = OcButtonKind.SUCCESS, height = 36.dp, onClick = {
                                    scope.launch { state.acceptFriend(u.id); state.refreshDiscover() }
                                })
                                "outgoing" -> Pill("Sent")
                                else -> OcButton(text = "Add", height = 36.dp, onClick = {
                                    scope.launch {
                                        val res = state.addFriend(u.username)
                                        state.showToast(res.body.s("message").ifBlank { res.message })
                                        state.refreshDiscover()
                                    }
                                })
                            }
                        }
                    }
                }
                else -> {
                    val groups = state.discover.groups.ifEmpty { state.groups }
                    if (groups.isEmpty() && !state.discoverLoading) {
                        item { EmptyState(Icons.Filled.Groups, "No groups yet", "Create your own group from Home → Groups.") }
                    }
                    items(groups, key = { "g-" + it.id + it.ownerId }) { g ->
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 9.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Box(Modifier.size(42.dp).clip(RoundedCornerShape(12.dp)).background(OcInput), contentAlignment = Alignment.Center) {
                                Icon(Icons.Filled.Groups, contentDescription = null, tint = OcTextSoft, modifier = Modifier.size(21.dp))
                            }
                            Spacer(Modifier.width(11.dp))
                            Column(Modifier.weight(1f)) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Text(g.name, color = OcText, fontSize = 15.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                                    if (g.mine) { Spacer(Modifier.width(5.dp)); Pill("YOURS", background = LocalAccent.current.copy(alpha = 0.25f), color = Color(0xFFC9C4FF)) }
                                }
                                Text("${g.memberCount} member${if (g.memberCount == 1) "" else "s"} · by ${g.ownerName}", color = OcMuted, fontSize = 12.sp)
                                if (g.description.isNotBlank()) Text(g.description, color = OcTextSoft, fontSize = 12.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            }
                            if (g.mine) {
                                IconAction(Icons.Filled.Delete, "Delete group", onClick = { scope.launch { state.deleteGroup(g.id); state.refreshDiscover() } }, tint = OcRed, size = 36.dp, iconSize = 19.dp)
                            }
                        }
                    }
                }
            }
        }
    }
}

// =====================================================================
// NOTIFICATIONS
// =====================================================================
@Composable
fun NotificationsScreen(
    state: AppState,
    onClose: () -> Unit,
    onOpenProfile: (User) -> Unit,
    onHandled: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    var filter by remember { mutableStateOf("all") }
    val unread = state.notifications.count { !it.read }
    val filters = listOf(
        Triple("all", "All", 0),
        Triple("unread", "Unread", unread),
        Triple("mentions", "Mentions", state.notifications.count { it.isMention }),
        Triple("group", "Group", state.notifications.count { it.isGroup }),
        Triple("important", "Important", state.notifications.count { it.important }),
    )
    val list = state.notifications.filter {
        when (filter) {
            "unread" -> !it.read
            "mentions" -> it.isMention
            "group" -> it.isGroup
            "important" -> it.important
            else -> true
        }
    }

    Column(Modifier.fillMaxSize().background(OcBg)) {
        Row(
            modifier = Modifier.fillMaxWidth().background(OcBg).statusBarsPadding().padding(start = 4.dp, end = 4.dp, top = 6.dp, bottom = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconAction(Icons.Filled.ArrowBack, "Back", onClick = onClose, tint = OcTextSoft)
            Column(Modifier.weight(1f)) {
                Text("Notifications", color = OcText, fontSize = 20.sp, fontWeight = FontWeight.ExtraBold)
                Text(if (unread > 0) "$unread unread" else "You're up to date", color = OcMuted, fontSize = 12.sp)
            }
            IconAction(Icons.Filled.DoneAll, "Mark all as read", onClick = { scope.launch { state.markAllNotificationsRead() } }, tint = if (unread > 0) OcTextSoft else OcMutedDark)
            IconAction(Icons.Filled.Delete, "Clear all notifications", onClick = { scope.launch { state.clearNotifications() } }, tint = OcTextSoft)
        }
        Row(
            modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 12.dp).padding(bottom = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            filters.forEach { (id, label, count) ->
                Row(
                    modifier = Modifier.clip(RoundedCornerShape(8.dp)).background(if (filter == id) LocalAccent.current else OcInput).clickable { filter = id }.padding(horizontal = 12.dp, vertical = 7.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(label, color = if (filter == id) Color.White else OcTextSoft, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                    if (count > 0) { Spacer(Modifier.width(5.dp)); BadgeCount(count) }
                }
            }
        }
        DividerLine(color = OcLineSoft)
        if (list.isEmpty()) {
            Column(Modifier.fillMaxSize().navigationBarsPadding(), verticalArrangement = Arrangement.Center) {
                EmptyState(
                    Icons.Filled.Notifications, if (filter == "all") "You're all caught up" else "Nothing here",
                    "New activity, mentions, friend updates and DM requests will show up here.",
                )
            }
        } else {
            LazyColumn(Modifier.fillMaxSize().navigationBarsPadding(), contentPadding = androidx.compose.foundation.layout.PaddingValues(bottom = 20.dp)) {
                items(list, key = { it.id }) { n ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(if (!n.read) OcBgDeep else Color.Transparent)
                            .clickable {
                                scope.launch {
                                    val handled = state.openNotification(n)
                                    if (handled) onHandled()
                                }
                            }
                            .padding(start = 14.dp, end = 4.dp, top = 10.dp, bottom = 10.dp),
                        verticalAlignment = Alignment.Top,
                    ) {
                        val actor = n.actor
                        if (actor != null) {
                            Box(Modifier.clickable { onOpenProfile(actor) }) { Avatar(user = actor, size = 42.dp, api = state.api) }
                        } else {
                            Box(Modifier.size(42.dp).clip(CircleShape).background(OcInput), contentAlignment = Alignment.Center) {
                                Icon(notificationIcon(n), contentDescription = null, tint = OcTextSoft, modifier = Modifier.size(20.dp))
                            }
                        }
                        Spacer(Modifier.width(11.dp))
                        Column(Modifier.weight(1f)) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                if (!n.read) {
                                    Box(Modifier.size(7.dp).clip(CircleShape).background(LocalAccent.current))
                                    Spacer(Modifier.width(6.dp))
                                }
                                Text(n.title.ifBlank { notificationLabel(n) }, color = OcText, fontSize = 14.sp, fontWeight = FontWeight.Bold, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            }
                            if (n.body.isNotBlank()) {
                                Text(n.body, color = OcTextSoft, fontSize = 13.sp, lineHeight = 18.sp, maxLines = 3, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 2.dp))
                            }
                            Spacer(Modifier.height(4.dp))
                            Text(
                                relativeTime(n.createdAt) + when {
                                    n.isMention -> " · Mention"
                                    n.isGroup -> " · Group"
                                    else -> ""
                                },
                                color = OcMuted, fontSize = 11.sp,
                            )
                        }
                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            IconAction(if (n.important) Icons.Filled.Star else Icons.Filled.StarBorder, "Mark important", onClick = { scope.launch { state.toggleNotificationImportant(n) } }, tint = if (n.important) OcYellow else OcMuted, size = 34.dp, iconSize = 19.dp)
                            IconAction(Icons.Filled.Close, "Remove notification", onClick = { scope.launch { state.deleteNotification(n) } }, tint = OcMuted, size = 34.dp, iconSize = 18.dp)
                        }
                    }
                    DividerLine(color = OcLineSoft, modifier = Modifier.padding(start = 68.dp))
                }
            }
        }
    }
}

private fun notificationLabel(n: NotificationItem): String = when (n.type) {
    "friend_request" -> "Friend request"
    "friend_accepted" -> "Friend update"
    "direct_message" -> "Direct message"
    "channel_message" -> "Server message"
    "mention" -> "You were mentioned"
    "group_mention" -> "Group mention"
    "dm_request" -> "DM request"
    "dm_request_accepted" -> "DM request accepted"
    "bughunter_apply" -> "Bug Hunter application"
    "bug_report" -> "Bug report"
    else -> "OpenChat activity"
}

private fun notificationIcon(n: NotificationItem): ImageVector = when (n.type) {
    "friend_request", "friend_accepted" -> Icons.Filled.PersonAdd
    "direct_message", "dm_request", "dm_request_accepted" -> Icons.Filled.AlternateEmail
    "channel_message" -> Icons.Filled.Tag
    "mention" -> Icons.Filled.AlternateEmail
    "group_mention" -> Icons.Filled.Groups
    "bughunter_apply", "bug_report", "bughunter_decision", "bug_report_decision" -> Icons.Filled.BugReport
    else -> Icons.Filled.Notifications
}
