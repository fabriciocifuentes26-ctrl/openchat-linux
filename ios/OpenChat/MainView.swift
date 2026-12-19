import SwiftUI

struct ChannelGroup: Identifiable {
    let cat: String
    let channels: [Channel]
    var id: String { cat }
}

struct MainView: View {
    @EnvironmentObject var state: AppState

    var body: some View {
        VStack(spacing: 0) {
            Group {
                switch state.tab {
                case .home:
                    HomeView()
                case .notifications:
                    NotificationsView()
                case .settings:
                    SettingsView()
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)

            if !(state.tab == .home && state.activeChat != nil) {
                BottomBar()
            }
        }
        .background(Oc.bg)
    }
}

struct HomeView: View {
    @EnvironmentObject var state: AppState

    var body: some View {
        if let target = state.activeChat {
            ChatView(target: target)
        } else {
            HStack(spacing: 0) {
                ServerRail()
                    .frame(width: 68)
                    .background(Oc.rail)
                Group {
                    switch state.view {
                    case .server:
                        ChannelSidebar()
                    case .friends:
                        FriendsPanel()
                    case .discover:
                        DiscoverPanel()
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(Oc.bg)
            }
        }
    }
}

// ---------- server rail ----------
struct ServerRail: View {
    @EnvironmentObject var state: AppState

    var body: some View {
        ScrollView(showsIndicators: false) {
            VStack(spacing: 6) {
                RailButton(
                    selected: state.view == .server && state.activeServerId == nil,
                    action: { state.selectServer(id: nil) }
                ) {
                    Text("OC")
                        .font(.system(size: 16, weight: .black, design: .rounded))
                        .foregroundColor(.white)
                }
                Rectangle()
                    .fill(Oc.line)
                    .frame(width: 30, height: 1)
                    .padding(.vertical, 2)
                ForEach(state.userServers) { server in
                    RailButton(
                        selected: state.view == .server && state.activeServerId == server.id,
                        action: { state.selectServer(id: server.id) }
                    ) {
                        Text(server.letter)
                            .font(.system(size: 18, weight: .heavy))
                            .foregroundColor(.white)
                    }
                }
                Rectangle()
                    .fill(Oc.line)
                    .frame(width: 30, height: 1)
                    .padding(.vertical, 2)
                RailButton(
                    selected: state.view == .friends,
                    action: { state.selectHome(.friends) }
                ) {
                    Image(systemName: "person.2.fill")
                        .font(.system(size: 17, weight: .semibold))
                        .foregroundColor(state.view == .friends ? .white : Oc.muted)
                }
                RailButton(
                    selected: state.view == .discover,
                    action: { state.selectHome(.discover) }
                ) {
                    Image(systemName: "safari.fill")
                        .font(.system(size: 19, weight: .semibold))
                        .foregroundColor(state.view == .discover ? .white : Oc.muted)
                }
            }
            .padding(.vertical, 10)
            .frame(maxWidth: .infinity)
        }
    }
}

struct RailButton<Content: View>: View {
    let selected: Bool
    let action: () -> Void
    let content: Content

    init(selected: Bool, action: @escaping () -> Void, @ViewBuilder content: () -> Content) {
        self.selected = selected
        self.action = action
        self.content = content()
    }

    var body: some View {
        Button(action: action) {
            ZStack(alignment: .leading) {
                if selected {
                    Capsule()
                        .fill(Color.white)
                        .frame(width: 4, height: 30)
                        .offset(x: -10)
                }
                RoundedRectangle(cornerRadius: selected ? 14 : 23)
                    .fill(selected ? Oc.blurple : Oc.panel)
                    .frame(width: 46, height: 46)
                    .overlay(content)
                    .frame(maxWidth: .infinity)
            }
            .frame(width: 68, height: 52)
        }
        .buttonStyle(.plain)
    }
}

// ---------- channel sidebar ----------
struct ChannelSidebar: View {
    @EnvironmentObject var state: AppState

    private var groups: [ChannelGroup] {
        var order: [String] = []
        var map: [String: [Channel]] = [:]
        for channel in state.activeChannels {
            if map[channel.cat] == nil {
                order.append(channel.cat)
                map[channel.cat] = []
            }
            map[channel.cat]?.append(channel)
        }
        return order.map { ChannelGroup(cat: $0, channels: map[$0] ?? []) }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 3) {
                Text(state.activeServerName)
                    .font(.system(size: 17, weight: .bold))
                    .foregroundColor(Oc.text)
                    .lineLimit(1)
                if !state.activeServerDescription.isEmpty {
                    Text(state.activeServerDescription)
                        .font(.system(size: 12))
                        .foregroundColor(Oc.muted)
                        .lineLimit(2)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 14)
            .padding(.vertical, 14)
            .background(Oc.sidebar)

            Rectangle().fill(Oc.lineSoft).frame(height: 1)

            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    if state.activeChannels.isEmpty {
                        Text("No channels yet.")
                            .font(.system(size: 13))
                            .foregroundColor(Oc.muted)
                            .padding(.top, 16)
                            .padding(.horizontal, 8)
                    }
                    ForEach(groups) { group in
                        VStack(alignment: .leading, spacing: 2) {
                            Text(group.cat.uppercased())
                                .font(.system(size: 11, weight: .bold))
                                .foregroundColor(Oc.muted)
                                .padding(.horizontal, 8)
                                .padding(.bottom, 4)
                            ForEach(group.channels) { channel in
                                channelRow(channel)
                            }
                        }
                    }
                }
                .padding(.horizontal, 8)
                .padding(.vertical, 12)
            }

            Rectangle().fill(Oc.lineSoft).frame(height: 1)
            userFooter
        }
        .background(Oc.sidebar)
    }

    private func channelRow(_ channel: Channel) -> some View {
        let unread = state.unreadChannelCount(channel.id)
        let selected = channel.id == state.activeChannelId
        return Button {
            state.openChannel(channel)
        } label: {
            HStack(spacing: 6) {
                Text("#")
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundColor(Oc.muted)
                Text(channel.displayName)
                    .font(.system(size: 15, weight: .medium))
                    .foregroundColor(selected ? Oc.text : Oc.textSoft)
                    .lineLimit(1)
                Spacer(minLength: 4)
                if unread > 0 {
                    Text(unread > 99 ? "99+" : "\(unread)")
                        .font(.system(size: 11, weight: .bold))
                        .foregroundColor(.white)
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                        .background(Oc.red)
                        .clipShape(Capsule())
                }
            }
            .padding(.horizontal, 8)
            .padding(.vertical, 7)
            .background(selected ? Oc.input : Color.clear)
            .cornerRadius(6)
        }
        .buttonStyle(.plain)
    }

    private var userFooter: some View {
        Button {
            state.tab = .settings
        } label: {
            HStack(spacing: 8) {
                AvatarView(name: state.me?.name ?? "?", size: 34)
                VStack(alignment: .leading, spacing: 1) {
                    Text(state.me?.name ?? "")
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundColor(Oc.text)
                        .lineLimit(1)
                    Text(statusLabel(state.me?.status ?? "online"))
                        .font(.system(size: 11))
                        .foregroundColor(Oc.muted)
                        .lineLimit(1)
                }
                Spacer()
                Image(systemName: "gearshape.fill")
                    .foregroundColor(Oc.muted)
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 9)
            .background(Oc.panel)
        }
        .buttonStyle(.plain)
    }
}

// ---------- friends ----------
struct FriendsPanel: View {
    @EnvironmentObject var state: AppState
    @State private var query = ""
    @State private var addBusy = false
    @State private var addError: String? = nil

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                HStack {
                    Text("Friends")
                        .font(.system(size: 20, weight: .heavy))
                        .foregroundColor(Oc.text)
                    Spacer()
                    Text("\(state.friends.count)")
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundColor(Oc.muted)
                }

                VStack(alignment: .leading, spacing: 6) {
                    HStack(spacing: 8) {
                        TextField("Add friend by username", text: $query)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .foregroundColor(Oc.text)
                            .padding(.horizontal, 12)
                            .frame(height: 42)
                            .background(Oc.input)
                            .cornerRadius(8)
                        Button {
                            submitAdd()
                        } label: {
                            Text("Add")
                                .font(.system(size: 14, weight: .semibold))
                                .foregroundColor(.white)
                                .padding(.horizontal, 14)
                                .frame(height: 42)
                                .background(Oc.blurple)
                                .cornerRadius(8)
                        }
                        .buttonStyle(.plain)
                        .disabled(addBusy || query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    }
                    if let err = addError {
                        NoticeBanner(text: err)
                    }
                }

                if !state.incoming.isEmpty {
                    sectionLabel("REQUESTS")
                    ForEach(state.incoming) { user in
                        friendRequestRow(user)
                    }
                }
                if !state.outgoing.isEmpty {
                    sectionLabel("PENDING")
                    ForEach(state.outgoing) { user in
                        friendRow(user, pending: true)
                    }
                }

                sectionLabel("ALL FRIENDS")
                if state.friends.isEmpty {
                    Text("No friends yet. Add someone by username.")
                        .font(.system(size: 13))
                        .foregroundColor(Oc.muted)
                        .padding(.top, 4)
                }
                ForEach(state.friends) { user in
                    friendRow(user, pending: false)
                }
            }
            .padding(14)
        }
    }

    private func sectionLabel(_ text: String) -> some View {
        Text(text)
            .font(.system(size: 11, weight: .bold))
            .foregroundColor(Oc.muted)
    }

    private func submitAdd() {
        if addBusy { return }
        addError = nil
        addBusy = true
        let name = query
        Task {
            let err = await state.addFriend(name)
            addBusy = false
            if let err = err {
                addError = err
            } else {
                query = ""
                state.showToast("Friend request sent")
            }
        }
    }

    private func friendRow(_ user: User, pending: Bool) -> some View {
        Button {
            if !pending { state.openDm(user) }
        } label: {
            HStack(spacing: 10) {
                ZStack(alignment: .bottomTrailing) {
                    AvatarView(name: user.name, size: 40)
                    Circle()
                        .fill(user.isOnline ? Oc.green : Oc.mutedDark)
                        .frame(width: 11, height: 11)
                        .overlay(Circle().stroke(Oc.bg, lineWidth: 2))
                        .offset(x: 2, y: 2)
                }
                VStack(alignment: .leading, spacing: 1) {
                    Text(user.name)
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundColor(Oc.text)
                    Text(user.customStatus.isEmpty ? user.handle : user.customStatus)
                        .font(.system(size: 12))
                        .foregroundColor(Oc.muted)
                        .lineLimit(1)
                }
                Spacer()
                if pending {
                    Text("Pending")
                        .font(.system(size: 12))
                        .foregroundColor(Oc.muted)
                } else if state.unreadDmCount(user.id) > 0 {
                    Text("\(state.unreadDmCount(user.id))")
                        .font(.system(size: 11, weight: .bold))
                        .foregroundColor(.white)
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                        .background(Oc.red)
                        .clipShape(Capsule())
                }
            }
            .padding(10)
            .background(Oc.sidebar)
            .cornerRadius(10)
        }
        .buttonStyle(.plain)
    }

    private func friendRequestRow(_ user: User) -> some View {
        HStack(spacing: 10) {
            AvatarView(name: user.name, size: 40)
            VStack(alignment: .leading, spacing: 1) {
                Text(user.name)
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundColor(Oc.text)
                Text(user.handle)
                    .font(.system(size: 12))
                    .foregroundColor(Oc.muted)
                    .lineLimit(1)
            }
            Spacer()
            Button {
                Task { await state.acceptFriend(user.id) }
            } label: {
                Text("Accept")
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundColor(.white)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                    .background(Oc.green)
                    .cornerRadius(8)
            }
            .buttonStyle(.plain)
        }
        .padding(10)
        .background(Oc.sidebar)
        .cornerRadius(10)
    }
}

// ---------- discover ----------
struct DiscoverPanel: View {
    @EnvironmentObject var state: AppState
    @State private var joining: String? = nil

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                HStack {
                    Text("Discover")
                        .font(.system(size: 20, weight: .heavy))
                        .foregroundColor(Oc.text)
                    Spacer()
                    Button {
                        Task { await state.refreshDiscover() }
                    } label: {
                        Image(systemName: "arrow.clockwise")
                            .font(.system(size: 15, weight: .semibold))
                            .foregroundColor(Oc.muted)
                    }
                    .buttonStyle(.plain)
                }
                if !state.discoverLoaded {
                    ProgressView()
                        .tint(state.accent)
                        .frame(maxWidth: .infinity)
                        .padding(.top, 30)
                } else if state.discoverServers.isEmpty {
                    Text("No servers to discover yet.")
                        .font(.system(size: 13))
                        .foregroundColor(Oc.muted)
                } else {
                    ForEach(state.discoverServers) { server in
                        HStack(alignment: .top, spacing: 10) {
                            Circle()
                                .fill(avatarColor(server.name + server.id))
                                .frame(width: 40, height: 40)
                                .overlay(
                                    Text(server.letter)
                                        .font(.system(size: 16, weight: .bold))
                                        .foregroundColor(.white)
                                )
                            VStack(alignment: .leading, spacing: 2) {
                                Text(server.name)
                                    .font(.system(size: 15, weight: .semibold))
                                    .foregroundColor(Oc.text)
                                if !server.description.isEmpty {
                                    Text(server.description)
                                        .font(.system(size: 12))
                                        .foregroundColor(Oc.muted)
                                        .lineLimit(2)
                                }
                                Text("\(server.memberCount) members")
                                    .font(.system(size: 11))
                                    .foregroundColor(Oc.mutedDark)
                            }
                            Spacer()
                            Button {
                                join(server)
                            } label: {
                                Text(joining == server.id ? "Joining…" : "Join")
                                    .font(.system(size: 13, weight: .semibold))
                                    .foregroundColor(.white)
                                    .padding(.horizontal, 12)
                                    .padding(.vertical, 7)
                                    .background(Oc.blurple)
                                    .cornerRadius(8)
                            }
                            .buttonStyle(.plain)
                            .disabled(joining != nil)
                        }
                        .padding(10)
                        .background(Oc.sidebar)
                        .cornerRadius(10)
                    }
                }
            }
            .padding(14)
        }
    }

    private func join(_ server: UserServer) {
        joining = server.id
        Task {
            await state.joinServer(server.id)
            joining = nil
        }
    }
}

// ---------- bottom bar ----------
struct BottomBar: View {
    @EnvironmentObject var state: AppState

    var body: some View {
        HStack(spacing: 0) {
            tabButton(.home, "Home", "house.fill", 0)
            tabButton(.notifications, "Notifications", "bell.fill", state.unreadCount)
            tabButton(.settings, "You", "person.crop.circle.fill", 0)
        }
        .padding(.top, 8)
        .padding(.bottom, 4)
        .background(
            Oc.railDark
                .ignoresSafeArea(edges: .bottom)
        )
        .overlay(alignment: .top) {
            Rectangle().fill(Oc.lineSoft).frame(height: 1)
        }
    }

    private func tabButton(_ tab: MainTab, _ label: String, _ icon: String, _ badge: Int) -> some View {
        let selected = state.tab == tab
        return Button {
            state.tab = tab
        } label: {
            VStack(spacing: 3) {
                ZStack(alignment: .topTrailing) {
                    Image(systemName: icon)
                        .font(.system(size: 21, weight: .semibold))
                        .foregroundColor(selected ? state.accent : Oc.muted)
                    if badge > 0 {
                        Text(badge > 9 ? "9+" : "\(badge)")
                            .font(.system(size: 9, weight: .bold))
                            .foregroundColor(.white)
                            .padding(.horizontal, 4)
                            .padding(.vertical, 1)
                            .background(Oc.red)
                            .clipShape(Capsule())
                            .offset(x: 10, y: -4)
                    }
                }
                Text(label)
                    .font(.system(size: 11, weight: selected ? .bold : .medium))
                    .foregroundColor(selected ? state.accent : Oc.muted)
            }
            .frame(maxWidth: .infinity)
        }
        .buttonStyle(.plain)
    }
}

// ---------- notifications ----------
struct NotificationsView: View {
    @EnvironmentObject var state: AppState

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                HStack(alignment: .center) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Notifications")
                            .font(.system(size: 20, weight: .heavy))
                            .foregroundColor(Oc.text)
                        Text(state.unreadCount > 0 ? "\(state.unreadCount) unread" : "You're up to date")
                            .font(.system(size: 12))
                            .foregroundColor(Oc.muted)
                    }
                    Spacer()
                    if state.unreadCount > 0 {
                        Button {
                            Task { await state.markAllRead() }
                        } label: {
                            Text("Mark all read")
                                .font(.system(size: 12, weight: .semibold))
                                .foregroundColor(state.accent)
                        }
                        .buttonStyle(.plain)
                    }
                }

                if state.notifications.isEmpty {
                    VStack(spacing: 8) {
                        Image(systemName: "bell.slash")
                            .font(.system(size: 26))
                            .foregroundColor(Oc.mutedDark)
                        Text("You're all caught up.")
                            .font(.system(size: 13))
                            .foregroundColor(Oc.muted)
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.top, 50)
                }

                ForEach(state.notifications) { item in
                    Button {
                        Task { await state.handleNotification(item) }
                    } label: {
                        HStack(alignment: .top, spacing: 10) {
                            Circle()
                                .fill(item.read ? Color.clear : state.accent)
                                .frame(width: 8, height: 8)
                                .padding(.top, 6)
                            VStack(alignment: .leading, spacing: 3) {
                                Text(item.title)
                                    .font(.system(size: 14, weight: .semibold))
                                    .foregroundColor(Oc.text)
                                    .multilineTextAlignment(.leading)
                                if !item.body.isEmpty {
                                    Text(item.body)
                                        .font(.system(size: 13))
                                        .foregroundColor(Oc.textSoft)
                                        .lineLimit(3)
                                        .multilineTextAlignment(.leading)
                                }
                                if item.createdAt > 0 {
                                    Text(formatTime(item.createdAt))
                                        .font(.system(size: 11))
                                        .foregroundColor(Oc.muted)
                                }
                            }
                            Spacer()
                            if item.important {
                                Image(systemName: "star.fill")
                                    .font(.system(size: 12))
                                    .foregroundColor(Oc.yellow)
                            }
                        }
                        .padding(12)
                        .background(Oc.sidebar)
                        .cornerRadius(12)
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(14)
        }
    }
}
