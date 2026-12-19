import SwiftUI
import PhotosUI
import UIKit

struct SettingsView: View {
    @EnvironmentObject var state: AppState
    @State private var newBotTag = ""
    @State private var newBotName = ""
    @State private var newBotIsBot = true
    @State private var botsError: String? = nil

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text("You")
                    .font(.system(size: 22, weight: .heavy))
                    .foregroundColor(Oc.text)
                profileCard

                sectionTitle("EDIT PROFILE")
                ProfileEditorView()
                    .environmentObject(state)

                sectionTitle("APPEARANCE")
                appearanceSection

                sectionTitle("NOTIFICATIONS")
                notificationsSection

                sectionTitle("BOTS & BRAND ACCOUNTS")
                botsSection

                sectionTitle("ACCOUNTS")
                accountsSection

                sectionTitle("ABOUT")
                VStack(alignment: .leading, spacing: 4) {
                    Text("OpenChat for iOS 2.0.0")
                        .font(.system(size: 13))
                        .foregroundColor(Oc.textSoft)
                    Text("Native SwiftUI app. Connects directly to the OpenChat REST API. No browser view.")
                        .font(.system(size: 12))
                        .foregroundColor(Oc.muted)
                }
                .padding(.bottom, 12)
            }
            .padding(14)
        }
        .onAppear {
            Task { await state.loadBots() }
        }
    }

    private var profileCard: some View {
        HStack(spacing: 14) {
            if let me = state.me {
                AvatarView(name: me.name, avatarUrl: me.avatar, size: 64, ring: me.avatarOutline)
            }
            VStack(alignment: .leading, spacing: 3) {
                Text(state.me?.name ?? "")
                    .font(.system(size: 19, weight: .bold))
                    .foregroundColor(Oc.text)
                Text(state.me?.handle ?? "")
                    .font(.system(size: 13))
                    .foregroundColor(Oc.muted)
                if let me = state.me, !me.customStatus.isEmpty {
                    Text(me.customStatus)
                        .font(.system(size: 12))
                        .foregroundColor(Oc.textSoft)
                        .lineLimit(1)
                }
            }
            Spacer()
        }
        .padding(14)
        .background(Oc.sidebar)
        .cornerRadius(14)
    }

    private func sectionTitle(_ text: String) -> some View {
        Text(text)
            .font(.system(size: 11, weight: .bold))
            .foregroundColor(Oc.muted)
    }

    private var appearanceSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Accent color")
                .font(.system(size: 13))
                .foregroundColor(Oc.muted)
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 10) {
                    ForEach(accentPalette.indices, id: \.self) { index in
                        accentDot(accentPalette[index])
                    }
                }
            }
            Toggle(isOn: Binding(
                get: { state.animationsEnabled },
                set: { state.setAnimations($0) }
            )) {
                Text("Animations")
                    .font(.system(size: 14))
                    .foregroundColor(Oc.textSoft)
            }
            .tint(state.accent)
            Toggle(isOn: Binding(
                get: { state.compactChat },
                set: { state.setCompactChat($0) }
            )) {
                Text("Compact chat spacing")
                    .font(.system(size: 14))
                    .foregroundColor(Oc.textSoft)
            }
            .tint(state.accent)
        }
    }

    private func accentDot(_ item: (name: String, hex: String)) -> some View {
        let selected = state.accentHex == item.hex
        return Button {
            state.setAccent(item.hex)
        } label: {
            Circle()
                .fill(Color(hexString: item.hex))
                .frame(width: 34, height: 34)
                .overlay(
                    Circle()
                        .stroke(Color.white, lineWidth: selected ? 3 : 0)
                )
        }
        .buttonStyle(.plain)
    }

    private var notificationsSection: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(state.unreadCount > 0 ? "\(state.unreadCount) unread" : "You're up to date")
                    .font(.system(size: 12))
                    .foregroundColor(Oc.muted)
                Spacer()
                if !state.notifications.isEmpty {
                    Button("Mark all read") {
                        Task { await state.markAllRead() }
                    }
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundColor(state.accent)
                    Button("Clear all") {
                        Task { await state.clearNotifications() }
                    }
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundColor(Oc.red)
                }
            }
            if state.notifications.isEmpty {
                Text("No notifications yet.")
                    .font(.system(size: 13))
                    .foregroundColor(Oc.muted)
            }
            ForEach(state.notifications.prefix(15)) { item in
                HStack(alignment: .top, spacing: 8) {
                    Circle()
                        .fill(item.read ? Color.clear : state.accent)
                        .frame(width: 7, height: 7)
                        .padding(.top, 5)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(item.title)
                            .font(.system(size: 13, weight: .semibold))
                            .foregroundColor(Oc.text)
                        if !item.body.isEmpty {
                            Text(item.body)
                                .font(.system(size: 12))
                                .foregroundColor(Oc.textSoft)
                                .lineLimit(2)
                        }
                    }
                    Spacer()
                    Button {
                        Task { await state.deleteNotification(item) }
                    } label: {
                        Image(systemName: "xmark")
                            .font(.system(size: 11, weight: .bold))
                            .foregroundColor(Oc.muted)
                    }
                    .buttonStyle(.plain)
                }
                .padding(10)
                .background(Oc.sidebar)
                .cornerRadius(10)
            }
        }
    }

    private var botsSection: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Bots and brand accounts stay linked to your account. Switch to one any time.")
                .font(.system(size: 12))
                .foregroundColor(Oc.muted)
            if let err = botsError {
                NoticeBanner(text: err)
            }
            ForEach(state.bots) { bot in
                HStack(spacing: 10) {
                    AvatarView(name: bot.name, avatarUrl: bot.avatar, size: 34)
                    VStack(alignment: .leading, spacing: 1) {
                        Text("\(bot.name)  ·  \(bot.isBot ? "BOT" : "BRAND")")
                            .font(.system(size: 13, weight: .semibold))
                            .foregroundColor(Oc.text)
                        Text("@\(bot.tag)")
                            .font(.system(size: 11))
                            .foregroundColor(Oc.muted)
                    }
                    Spacer()
                    Button("Switch") {
                        Task { await state.switchToBot(bot) }
                    }
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundColor(.white)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                    .background(state.accent)
                    .cornerRadius(8)
                    Button {
                        UIPasteboard.general.string = bot.token
                        state.showToast("Bot token copied")
                    } label: {
                        Image(systemName: "doc.on.doc")
                            .font(.system(size: 13))
                            .foregroundColor(Oc.muted)
                    }
                    .buttonStyle(.plain)
                    Button(role: .destructive) {
                        Task { await state.deleteBot(id: bot.id) }
                    } label: {
                        Image(systemName: "trash")
                            .font(.system(size: 13))
                            .foregroundColor(Oc.red)
                    }
                    .buttonStyle(.plain)
                }
                .padding(10)
                .background(Oc.sidebar)
                .cornerRadius(10)
            }
            HStack(spacing: 6) {
                Picker("Kind", selection: $newBotIsBot) {
                    Text("Bot").tag(true)
                    Text("Brand").tag(false)
                }
                .pickerStyle(.segmented)
                .frame(width: 130)
                TextField("tag", text: $newBotTag)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .foregroundColor(Oc.text)
                    .padding(.horizontal, 8)
                    .frame(height: 38)
                    .background(Oc.input)
                    .cornerRadius(8)
                TextField("Name", text: $newBotName)
                    .foregroundColor(Oc.text)
                    .padding(.horizontal, 8)
                    .frame(height: 38)
                    .background(Oc.input)
                    .cornerRadius(8)
            }
            Button {
                createBot()
            } label: {
                Text("Create")
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundColor(.white)
                    .frame(maxWidth: .infinity)
                    .frame(height: 40)
                    .background(state.accent)
                    .cornerRadius(8)
            }
            .buttonStyle(.plain)
        }
    }

    private func createBot() {
        let tag = newBotTag.trimmingCharacters(in: .whitespacesAndNewlines)
        if tag.isEmpty { return }
        botsError = nil
        let name = newBotName.trimmingCharacters(in: .whitespacesAndNewlines)
        let isBot = newBotIsBot
        Task {
            let err = await state.createBot(tag: tag, name: name.isEmpty ? tag : name, isBot: isBot)
            if let err = err {
                botsError = err
            } else {
                newBotTag = ""
                newBotName = ""
            }
        }
    }

    private var accountsSection: some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(state.savedAccounts) { acc in
                HStack(spacing: 10) {
                    AvatarView(name: acc.name, avatarUrl: acc.avatar, size: 34)
                    VStack(alignment: .leading, spacing: 1) {
                        Text(acc.name)
                            .font(.system(size: 13, weight: .semibold))
                            .foregroundColor(Oc.text)
                        Text("@\(acc.username)")
                            .font(.system(size: 11))
                            .foregroundColor(Oc.muted)
                    }
                    Spacer()
                    if acc.token == state.token {
                        Text("Current")
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundColor(Oc.green)
                    } else {
                        Button("Switch") {
                            state.switchAccount(acc)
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
            Button {
                state.addAnotherAccount()
            } label: {
                Text("Add another account")
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundColor(Oc.text)
                    .frame(maxWidth: .infinity)
                    .frame(height: 42)
                    .background(Oc.input)
                    .cornerRadius(10)
            }
            .buttonStyle(.plain)

            Button {
                state.logout()
            } label: {
                Text("Log Out")
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundColor(Oc.red)
                    .frame(maxWidth: .infinity)
                    .frame(height: 44)
                    .background(Oc.red.opacity(0.12))
                    .cornerRadius(10)
            }
            .buttonStyle(.plain)
        }
    }
}

// Server settings sheet: rename, description, picture (crop upload), invite, leave/delete.
struct ServerSettingsSheet: View {
    @EnvironmentObject var state: AppState
    let serverId: String?
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var description = ""
    @State private var loaded = false
    @State private var saving = false
    @State private var error: String? = nil
    @State private var inviteCode = ""
    @State private var iconPick: PhotosPickerItem? = nil
    @State private var cropImage: UIImage? = nil
    @State private var showCrop = false
    @State private var cropToken = 0

    private var server: UserServer? {
        state.userServers.first(where: { $0.id == serverId })
    }
    private var currentIcon: String? {
        if let sid = serverId, let srv = server { return srv.icon }
        return state.serverConfig.icon
    }
    private var currentName: String {
        if let srv = server { return srv.name }
        return state.serverConfig.name
    }

    var body: some View {
        NavigationView {
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    if let err = error {
                        NoticeBanner(text: err)
                    }
                    ProfileBannerView(imageUrl: currentIcon, colorHex: "#7c5cff", height: 90)
                        .cornerRadius(12)
                        .overlay(
                            ServerIconView(icon: currentIcon, name: currentName, size: 56)
                                .padding(8),
                            alignment: .bottomLeading
                        )
                    HStack(spacing: 8) {
                        PhotosPicker(selection: $iconPick, matching: .images) {
                            Text("Change server picture")
                                .font(.system(size: 13, weight: .semibold))
                                .foregroundColor(.white)
                                .padding(.horizontal, 12)
                                .frame(height: 36)
                                .background(state.accent)
                                .cornerRadius(8)
                        }
                        .buttonStyle(.plain)
                        if currentIcon != nil {
                            Button("Remove picture") {
                                Task { await saveIcon(NSNull()) }
                            }
                            .font(.system(size: 13, weight: .semibold))
                            .foregroundColor(Oc.muted)
                        }
                    }
                    Text("SERVER NAME")
                        .font(.system(size: 11, weight: .bold))
                        .foregroundColor(Oc.muted)
                    OcField(label: "", text: $name, placeholder: "Server name")
                    Text(serverId == nil ? "WELCOME MESSAGE" : "DESCRIPTION")
                        .font(.system(size: 11, weight: .bold))
                        .foregroundColor(Oc.muted)
                    OcField(label: "", text: $description, placeholder: "Description")
                    PrimaryButton(title: "Save server", busy: saving) { save() }

                    if let srv = server, srv.isOwner || state.me?.isOwner == true {
                        Text("INVITE")
                            .font(.system(size: 11, weight: .bold))
                            .foregroundColor(Oc.muted)
                        HStack(spacing: 8) {
                            TextField("Invite code", text: $inviteCode)
                                .foregroundColor(Oc.text)
                                .padding(.horizontal, 10)
                                .frame(height: 40)
                                .background(Oc.input)
                                .cornerRadius(8)
                            Button("Create invite") {
                                Task {
                                    let res = await state.api.createInvite(serverId: serverId ?? "main")
                                    if res.success {
                                        let code = str(dictV(res.json["invite"])?["code"]) ?? ""
                                        let final = code.isEmpty ? str(res.json["code"]) : code
                                        inviteCode = final
                                        UIPasteboard.general.string = final
                                        state.showToast("Invite code copied")
                                    } else {
                                        error = res.message
                                    }
                                }
                            }
                            .font(.system(size: 13, weight: .semibold))
                            .foregroundColor(.white)
                            .padding(.horizontal, 10)
                            .frame(height: 40)
                            .background(Oc.blurple)
                            .cornerRadius(8)
                        }
                    }
                    if let srv = server {
                        if srv.isOwner {
                            Button(role: .destructive) {
                                Task {
                                    await state.deleteServer(id: srv.id)
                                    dismiss()
                                }
                            } label: {
                                Text("Delete server")
                                    .font(.system(size: 14, weight: .semibold))
                                    .foregroundColor(Oc.red)
                                    .frame(maxWidth: .infinity)
                                    .frame(height: 42)
                                    .background(Oc.red.opacity(0.12))
                                    .cornerRadius(10)
                            }
                            .buttonStyle(.plain)
                        } else {
                            Button {
                                Task {
                                    await state.leaveServer(id: srv.id)
                                    dismiss()
                                }
                            } label: {
                                Text("Leave server")
                                    .font(.system(size: 14, weight: .semibold))
                                    .foregroundColor(Oc.red)
                                    .frame(maxWidth: .infinity)
                                    .frame(height: 42)
                                    .background(Oc.red.opacity(0.12))
                                    .cornerRadius(10)
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
                .padding(14)
            }
            .background(Oc.bg.ignoresSafeArea())
            .navigationTitle("Server settings")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close") { dismiss() }
                        .foregroundColor(Oc.muted)
                }
            }
        }
        .onAppear {
            if !loaded {
                if let srv = server {
                    name = srv.name
                    description = srv.description
                } else {
                    name = state.serverConfig.name
                    description = state.serverConfig.description
                }
                loaded = true
            }
        }
        .onChange(of: iconPick) { item in
            guard let item = item else { return }
            Task {
                if let data = try? await item.loadTransferable(type: Data.self), let img = UIImage(data: data) {
                    cropImage = img
                    cropToken += 1
                    showCrop = true
                }
                iconPick = nil
            }
        }
        .sheet(isPresented: $showCrop) {
            if let img = cropImage {
                CropView(image: img, outSize: CGSize(width: 256, height: 256), format: "png") { dataUrl in
                    Task { await saveIcon(dataUrl) }
                }
                .id(cropToken)
            }
        }
    }

    private func save() {
        if saving { return }
        saving = true
        error = nil
        let n = name.trimmingCharacters(in: .whitespacesAndNewlines)
        let d = description.trimmingCharacters(in: .whitespacesAndNewlines)
        Task {
            let err: String?
            if let sid = serverId {
                err = await state.updateServer(id: sid, body: ["name": n, "description": d])
            } else {
                let res = await state.api.patchServerConfig(["name": n, "description": d, "welcomeMessage": d])
                if res.success {
                    await state.loadServerConfig()
                    state.showToast("Server saved")
                    err = nil
                } else {
                    err = res.message
                }
            }
            saving = false
            error = err
            if err == nil {
                dismiss()
            }
        }
    }

    private func saveIcon(_ value: Any) async {
        if let sid = serverId {
            let err = await state.updateServer(id: sid, body: ["icon": value])
            if let err = err {
                error = err
                return
            }
        } else {
            let res = await state.api.patchServerConfig(["icon": value])
            if res.success {
                await state.loadServerConfig()
            } else {
                error = res.message
                return
            }
        }
        state.showToast(value is NSNull ? "Server picture removed" : "Server picture updated")
    }
}
