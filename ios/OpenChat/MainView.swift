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
    @State private var showCreateJoin = false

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
                        ServerIconView(icon: server.icon, name: server.name, size: 40)
                    }
                }
                RailButton(selected: false, action: { showCreateJoin = true }) {
                    Image(systemName: "plus")
                        .font(.system(size: 18, weight: .bold))
                        .foregroundColor(Oc.muted)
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
        .sheet(isPresented: $showCreateJoin) {
            CreateJoinSheet().environmentObject(state)
        }
    }
}

struct CreateJoinSheet: View {
    @EnvironmentObject var state: AppState
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var about = ""
    @State private var invite = ""
    @State private var error: String? = nil
    @State private var busy = false

    var body: some View {
        NavigationView {
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    if let err = error {
                        NoticeBanner(text: err)
                    }
                    Text("CREATE A SERVER")
                        .font(.system(size: 11, weight: .bold))
                        .foregroundColor(Oc.muted)
                    OcField(label: "Name", text: $name, placeholder: "Server name", caps: .words)
                    OcField(label: "Description", text: $about, placeholder: "What is it about?", caps: .sentences)
                    PrimaryButton(title: "Create server", busy: busy) {
                        if busy { return }
                        busy = true
                        error = nil
                        let n = name
                        let d = about
                        Task {
                            let err = await state.createServer(name: n.trimmingCharacters(in: .whitespacesAndNewlines), description: d)
                            busy = false
                            error = err
                            if err == nil { dismiss() }
                        }
                    }
                    Rectangle().fill(Oc.lineSoft).frame(height: 1).padding(.vertical, 6)
                    Text("JOIN WITH AN INVITE CODE")
                        .font(.system(size: 11, weight: .bold))
                        .foregroundColor(Oc.muted)
                    OcField(label: "Invite code", text: $invite, placeholder: "Paste invite code")
                    PrimaryButton(title: "Join server", busy: busy) {
                        if busy { return }
                        busy = true
                        error = nil
                        let code = invite.trimmingCharacters(in: .whitespacesAndNewlines)
                        Task {
                            let err = await state.joinInvite(code: code)
                            busy = false
                            error = err
                            if err == nil { dismiss() }
                        }
                    }
                }
                .padding(14)
            }
            .background(Oc.bg.ignoresSafeArea())
            .navigationTitle("Add a server")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close") { dismiss() }
                        .foregroundColor(Oc.muted)
                }
            }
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
    @State private var showServerSettings = false

    private var activeIcon: String? {
        if let id = state.activeServerId, let srv = state.userServers.first(where: { $0.id == id }) {
            return srv.icon
        }
        return state.serverConfig.icon
    }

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
            HStack(spacing: 10) {
                ServerIconView(icon: activeIcon, name: state.activeServerName, size: 38)
                VStack(alignment: .leading, spacing: 2) {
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
                Spacer(minLength: 0)
                Button {
                    showServerSettings = true
                } label: {
                    Image(systemName: "gearshape.fill")
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundColor(Oc.muted)
                        .frame(width: 30, height: 30)
                }
                .buttonStyle(.plain)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 12)
            .padding(.vertical, 12)
            .background(Oc.sidebar)
            .sheet(isPresented: $showServerSettings) {
                ServerSettingsSheet(serverId: state.activeServerId).environmentObject(state)
            }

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
    @State private var profileUser: User? = nil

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
        .sheet(item: $profileUser) { user in
            ProfileSheet(user: user).environmentObject(state)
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
        HStack(spacing: 10) {
            ZStack(alignment: .bottomTrailing) {
                Button {
                    profileUser = user
                } label: {
                    UserAvatar(user: user, size: 40)
                }
                .buttonStyle(.plain)
                Circle()
                    .fill(user.isOnline ? Oc.green : Oc.mutedDark)
                    .frame(width: 11, height: 11)
                    .overlay(Circle().stroke(Oc.bg, lineWidth: 2))
                    .offset(x: 2, y: 2)
            }
            VStack(alignment: .leading, spacing: 1) {
                HStack(spacing: 5) {
                    Text(user.name)
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundColor(Oc.text)
                    BadgesRow(user: user)
                }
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
            } else {
                if state.unreadDmCount(user.id) > 0 {
                    Text("\(state.unreadDmCount(user.id))")
                        .font(.system(size: 11, weight: .bold))
                        .foregroundColor(.white)
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                        .background(Oc.red)
                        .clipShape(Capsule())
                }
                Button {
                    state.openDm(user)
                } label: {
                    Image(systemName: "bubble.left.fill")
                        .font(.system(size: 14))
                        .foregroundColor(.white)
                        .frame(width: 32, height: 32)
                        .background(state.accent)
                        .cornerRadius(8)
                }
                .buttonStyle(.plain)
            }
        }
        .padding(10)
        .background(Oc.sidebar)
        .cornerRadius(10)
    }

    private func friendRequestRow(_ user: User) -> some View {
        HStack(spacing: 10) {
            Button {
                profileUser = user
            } label: {
                UserAvatar(user: user, size: 40)
            }
            .buttonStyle(.plain)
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
    @State private var profileUser: User? = nil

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
                            ServerIconView(icon: server.icon, name: server.name, size: 40)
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
                    if !state.discoverPeople.isEmpty {
                        Text("PEOPLE")
                            .font(.system(size: 11, weight: .bold))
                            .foregroundColor(Oc.muted)
                            .padding(.top, 6)
                        ForEach(state.discoverPeople.filter { $0.id != state.me?.id }) { person in
                            HStack(spacing: 10) {
                                Button {
                                    profileUser = person
                                } label: {
                                    HStack(spacing: 10) {
                                        UserAvatar(user: person, size: 38)
                                        VStack(alignment: .leading, spacing: 1) {
                                            Text(person.name)
                                                .font(.system(size: 14, weight: .semibold))
                                                .foregroundColor(Oc.text)
                                            Text(person.handle)
                                                .font(.system(size: 11))
                                                .foregroundColor(Oc.muted)
                                        }
                                    }
                                }
                                .buttonStyle(.plain)
                                Spacer()
                                if state.friends.contains(where: { $0.id == person.id }) {
                                    Button("Message") { state.openDm(person) }
                                        .font(.system(size: 12, weight: .semibold))
                                        .foregroundColor(.white)
                                        .padding(.horizontal, 10)
                                        .padding(.vertical, 6)
                                        .background(state.accent)
                                        .cornerRadius(8)
                                } else if state.incoming.contains(where: { $0.id == person.id }) {
                                    Button("Accept") {
                                        Task { await state.acceptFriend(person.id) }
                                    }
                                    .font(.system(size: 12, weight: .semibold))
                                    .foregroundColor(.white)
                                    .padding(.horizontal, 10)
                                    .padding(.vertical, 6)
                                    .background(Oc.green)
                                    .cornerRadius(8)
                                } else if !state.outgoing.contains(where: { $0.id == person.id }) {
                                    Button("Add friend") {
                                        Task {
                                            if let err = await state.addFriend(person.username) {
                                                state.showToast(err)
                                            } else {
                                                state.showToast("Friend request sent")
                                                await state.refreshDiscover()
                                            }
                                        }
                                    }
                                    .font(.system(size: 12, weight: .semibold))
                                    .foregroundColor(.white)
                                    .padding(.horizontal, 10)
                                    .padding(.vertical, 6)
                                    .background(Oc.blurple)
                                    .cornerRadius(8)
                                }
                            }
                            .padding(10)
                            .background(Oc.sidebar)
                            .cornerRadius(10)
                        }
                    }
                }
            }
            .padding(14)
        }
        .sheet(item: $profileUser) { user in
            ProfileSheet(user: user).environmentObject(state)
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
