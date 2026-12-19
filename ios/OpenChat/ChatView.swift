import SwiftUI
import PhotosUI
import UIKit

struct ChatView: View {
    @EnvironmentObject var state: AppState
    let target: ChatTarget
    @State private var text = ""
    @State private var replyTo: ChatMessage? = nil
    @State private var profileUser: User? = nil
    @State private var showGif = false
    @State private var showMembers = false
    @State private var photoPick: PhotosPickerItem? = nil
    @State private var uploading = false
    @State private var showEdit = false
    @State private var editText = ""
    @State private var editTarget: ChatMessage? = nil

    private var allMessages: [ChatMessage] {
        state.messages + state.pendingMessages
    }

    var body: some View {
        VStack(spacing: 0) {
            header
            Rectangle().fill(Oc.lineSoft).frame(height: 1)
            messagesArea
            if state.dmNeedsRequest {
                Text("Send a message to request a DM with \(target.title).")
                    .font(.system(size: 12))
                    .foregroundColor(Oc.muted)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 6)
                    .background(Oc.panel)
            }
            if let r = replyTo {
                replyBar(r)
            }
            inputBar
        }
        .background(Oc.bg)
        .sheet(item: $profileUser) { user in
            ProfileSheet(user: user).environmentObject(state)
        }
        .sheet(isPresented: $showGif) {
            GifSheet().environmentObject(state)
        }
        .sheet(isPresented: $showMembers) {
            MembersSheet(serverId: state.activeServerId, onProfile: { profileUser = $0 })
                .environmentObject(state)
        }
        .alert("Edit message", isPresented: $showEdit) {
            TextField("Message", text: $editText)
            Button("Save") {
                if let m = editTarget, !editText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    let newText = editText
                    Task { await state.editMessage(m, newContent: newText) }
                }
            }
            Button("Cancel", role: .cancel) {}
        }
        .onChange(of: photoPick) { item in
            guard let item = item else { return }
            Task { await sendPickedPhoto(item) }
        }
        .onAppear {
            Task { await state.loadMembers(serverId: state.activeServerId) }
        }
    }

    private var header: some View {
        HStack(spacing: 10) {
            Button {
                state.closeChat()
            } label: {
                Image(systemName: "chevron.left")
                    .font(.system(size: 18, weight: .semibold))
                    .foregroundColor(Oc.textSoft)
                    .frame(width: 34, height: 34)
            }
            .buttonStyle(.plain)

            if target.dm {
                let user = state.knownUser(target.id)
                Button {
                    profileUser = user
                } label: {
                    HStack(spacing: 8) {
                        UserAvatar(user: user, size: 28)
                        Text(target.title)
                            .font(.system(size: 16, weight: .bold))
                            .foregroundColor(Oc.text)
                            .lineLimit(1)
                    }
                }
                .buttonStyle(.plain)
                Spacer()
                Text("DM")
                    .font(.system(size: 11, weight: .bold))
                    .foregroundColor(Oc.muted)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 3)
                    .background(Oc.panel)
                    .cornerRadius(6)
            } else {
                Text("#")
                    .font(.system(size: 18, weight: .semibold))
                    .foregroundColor(Oc.muted)
                Text(target.title)
                    .font(.system(size: 16, weight: .bold))
                    .foregroundColor(Oc.text)
                    .lineLimit(1)
                Spacer()
                Button {
                    showMembers = true
                } label: {
                    Image(systemName: "person.2.fill")
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundColor(Oc.muted)
                        .frame(width: 34, height: 34)
                }
                .buttonStyle(.plain)
            }
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 8)
        .background(Oc.bgDeep)
    }

    private func replyBar(_ m: ChatMessage) -> some View {
        HStack(spacing: 8) {
            Rectangle().fill(state.accent).frame(width: 3, height: 28)
            VStack(alignment: .leading, spacing: 0) {
                Text("Replying to \(m.author.name)")
                    .font(.system(size: 11, weight: .bold))
                    .foregroundColor(state.accent)
                Text(m.content.isEmpty ? (m.attachment?.name ?? "Attachment") : m.content)
                    .font(.system(size: 11))
                    .foregroundColor(Oc.muted)
                    .lineLimit(1)
            }
            Spacer()
            Button {
                replyTo = nil
            } label: {
                Image(systemName: "xmark")
                    .font(.system(size: 12, weight: .bold))
                    .foregroundColor(Oc.muted)
            }
            .buttonStyle(.plain)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 6)
        .background(Oc.bgDeep)
    }

    @ViewBuilder
    private var messagesArea: some View {
        if state.messagesLoading && allMessages.isEmpty {
            Spacer()
            ProgressView().tint(state.accent)
            Spacer()
        } else if let err = state.messagesError, allMessages.isEmpty {
            Spacer()
            VStack(spacing: 10) {
                Text(err)
                    .font(.system(size: 13))
                    .foregroundColor(Oc.muted)
                    .multilineTextAlignment(.center)
                Button {
                    Task { await state.loadMessages(reset: true) }
                } label: {
                    Text("Try again")
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundColor(state.accent)
                }
                .buttonStyle(.plain)
            }
            .padding(20)
            Spacer()
        } else {
            ScrollViewReader { proxy in
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: state.compactChat ? 1 : 4) {
                        if allMessages.isEmpty {
                            Text("No messages yet. Say hello!")
                                .font(.system(size: 13))
                                .foregroundColor(Oc.muted)
                                .padding(.top, 30)
                                .frame(maxWidth: .infinity)
                        }
                        ForEach(allMessages) { message in
                            MessageRow(
                                message: message,
                                compact: state.compactChat,
                                onProfile: { profileUser = message.author },
                                onReply: { replyTo = message }
                            )
                            .id(message.id)
                        }
                    }
                    .padding(.horizontal, 12)
                    .padding(.vertical, 12)
                }
                .scrollDismissesKeyboard(.interactively)
                .onChange(of: allMessages.count) { _ in
                    if let last = allMessages.last {
                        withAnimation(state.animationsEnabled ? .easeOut(duration: 0.15) : nil) {
                            proxy.scrollTo(last.id, anchor: .bottom)
                        }
                    }
                }
                .onAppear {
                    if let last = allMessages.last {
                        proxy.scrollTo(last.id, anchor: .bottom)
                    }
                }
            }
        }
    }

    private var inputBar: some View {
        HStack(alignment: .bottom, spacing: 8) {
            PhotosPicker(selection: $photoPick, matching: .images) {
                Image(systemName: uploading ? "arrow.up.circle" : "photo.on.rectangle")
                    .font(.system(size: 20, weight: .semibold))
                    .foregroundColor(Oc.muted)
                    .frame(width: 34, height: 42)
            }
            .buttonStyle(.plain)
            Button {
                showGif = true
            } label: {
                Text("GIF")
                    .font(.system(size: 12, weight: .heavy))
                    .foregroundColor(Oc.muted)
                    .frame(width: 34, height: 42)
            }
            .buttonStyle(.plain)
            TextField(target.dm ? "Message @\(target.title)" : "Message #\(target.title)", text: $text, axis: .vertical)
                .lineLimit(1...5)
                .foregroundColor(Oc.text)
                .padding(.horizontal, 12)
                .padding(.vertical, 10)
                .background(Oc.input)
                .cornerRadius(10)
            Button {
                send()
            } label: {
                Image(systemName: "arrow.up")
                    .font(.system(size: 17, weight: .bold))
                    .foregroundColor(.white)
                    .frame(width: 42, height: 42)
                    .background(canSend ? state.accent : Oc.input)
                    .clipShape(Circle())
            }
            .buttonStyle(.plain)
            .disabled(!canSend)
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 8)
        .background(Oc.panel)
    }

    private var canSend: Bool {
        !state.sending && !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    private func send() {
        guard canSend else { return }
        let content = text
        let reply = replyTo
        text = ""
        replyTo = nil
        Task {
            let ok = await state.sendMessage(content, attachment: nil, replyTo: reply)
            if !ok && text.isEmpty {
                text = content
            }
        }
    }

    private func sendPickedPhoto(_ item: PhotosPickerItem) async {
        uploading = true
        defer {
            uploading = false
            photoPick = nil
        }
        guard let data = try? await item.loadTransferable(type: Data.self) else { return }
        let att = await state.uploadAttachment(name: "photo.jpg", mime: "image/jpeg", data: data)
        guard let attachment = att else { return }
        let body = text
        let reply = replyTo
        text = ""
        replyTo = nil
        _ = await state.sendMessage(body, attachment: attachment, replyTo: reply)
    }
}

struct MessageRow: View {
    @EnvironmentObject var state: AppState
    let message: ChatMessage
    var compact: Bool = false
    let onProfile: () -> Void
    let onReply: () -> Void
    @State private var showEdit = false
    @State private var editText = ""

    private var mine: Bool { state.me?.id == message.author.id }
    private var isOwner: Bool { state.me?.isOwner == true }

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            Button(action: onProfile) {
                UserAvatar(user: message.author, size: 36)
            }
            .buttonStyle(.plain)
            VStack(alignment: .leading, spacing: 2) {
                if !message.replyToUser.isEmpty {
                    HStack(spacing: 4) {
                        Rectangle().fill(Oc.muted).frame(width: 2, height: 14)
                        Text("\(message.replyToUser): \(message.replyToContent)")
                            .font(.system(size: 11))
                            .foregroundColor(Oc.muted)
                            .lineLimit(1)
                    }
                }
                HStack(spacing: 6) {
                    Button(action: onProfile) {
                        Text(message.author.name)
                            .font(.system(size: 14, weight: .semibold))
                            .foregroundColor(Color(hex: 0xB5BAFF))
                    }
                    .buttonStyle(.plain)
                    BadgesRow(user: message.author)
                    Text(formatTime(message.ts))
                        .font(.system(size: 10))
                        .foregroundColor(Oc.muted)
                    if message.editedAt > 0 {
                        Text("(edited)")
                            .font(.system(size: 10))
                            .foregroundColor(Oc.muted)
                    }
                    if message.pinned {
                        Image(systemName: "pin.fill")
                            .font(.system(size: 9))
                            .foregroundColor(Oc.muted)
                    }
                    Spacer(minLength: 0)
                    if !message.pending {
                        Menu {
                            messageMenu
                        } label: {
                            Image(systemName: "ellipsis")
                                .font(.system(size: 12, weight: .bold))
                                .foregroundColor(Oc.muted)
                                .frame(width: 26, height: 22)
                        }
                    }
                }
                if !message.content.isEmpty {
                    Text(message.content)
                        .font(.system(size: 14))
                        .foregroundColor(Oc.textSoft)
                        .fixedSize(horizontal: false, vertical: true)
                        .multilineTextAlignment(.leading)
                }
                if let attachment = message.attachment {
                    attachmentView(attachment)
                }
                if !message.reactions.isEmpty {
                    HStack(spacing: 6) {
                        ForEach(Array(message.reactions.keys).sorted(), id: \.self) { emoji in
                            let users = message.reactions[emoji] ?? []
                            let picked = state.me.map { m in users.contains(m.id) } ?? false
                            Button {
                                Task { await state.react(message, emoji: emoji) }
                            } label: {
                                Text("\(emoji) \(users.count)")
                                    .font(.system(size: 12, weight: .semibold))
                                    .foregroundColor(picked ? .white : Oc.textSoft)
                                    .padding(.horizontal, 7)
                                    .padding(.vertical, 3)
                                    .background(picked ? state.accent : Oc.panel)
                                    .cornerRadius(8)
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .padding(.top, 2)
                }
            }
            Spacer(minLength: 0)
        }
        .padding(.vertical, compact ? 1 : 3)
        .opacity(message.pending ? 0.55 : 1)
        .contextMenu {
            messageMenu
        }
        .alert("Edit message", isPresented: $showEdit) {
            TextField("Message", text: $editText)
            Button("Save") {
                let newText = editText
                Task { await state.editMessage(message, newContent: newText) }
            }
            Button("Cancel", role: .cancel) {}
        }
    }

    @ViewBuilder
    private func attachmentView(_ attachment: Attachment) -> some View {
        if attachment.isImage, let url = ApiClient.assetURL(attachment.url) {
            AsyncImage(url: url) { phase in
                if let image = phase.image {
                    image.resizable().scaledToFit()
                } else {
                    ProgressView().tint(state.accent)
                }
            }
            .frame(maxWidth: 260, maxHeight: 220)
            .cornerRadius(10)
            .padding(.top, 2)
        } else if let url = ApiClient.assetURL(attachment.url) {
            Link(destination: url) {
                HStack(spacing: 6) {
                    Image(systemName: "paperclip")
                    Text(attachment.name).lineLimit(1)
                }
                .font(.system(size: 12, weight: .medium))
                .foregroundColor(Oc.link)
                .padding(.horizontal, 8)
                .padding(.vertical, 5)
                .background(Oc.panel)
                .cornerRadius(8)
            }
        }
    }

    @ViewBuilder
    private var messageMenu: some View {
        Button {
            onReply()
        } label: {
            Label("Reply", systemImage: "arrowshape.turn.up.left")
        }
        ForEach(["👍", "❤️", "😂"], id: \.self) { emoji in
            Button {
                Task { await state.react(message, emoji: emoji) }
            } label: {
                Text("\(emoji) React")
            }
        }
        Button {
            Task { await state.saveMessage(message) }
        } label: {
            Label("Save message", systemImage: "bookmark")
        }
        Button {
            UIPasteboard.general.string = message.content
            state.showToast("Copied")
        } label: {
            Label("Copy text", systemImage: "doc.on.doc")
        }
        if mine {
            Button {
                editText = message.content
                showEdit = true
            } label: {
                Label("Edit message", systemImage: "pencil")
            }
            Button {
                Task { await state.pinMessage(message) }
            } label: {
                Label(message.pinned ? "Unpin message" : "Pin message", systemImage: "pin")
            }
            Button(role: .destructive) {
                Task { await state.deleteMessage(message) }
            } label: {
                Label("Delete message", systemImage: "trash")
            }
        } else if isOwner {
            Button {
                Task { await state.pinMessage(message) }
            } label: {
                Label("Pin message", systemImage: "pin")
            }
        }
        Button(role: .destructive) {
            Task { await state.reportMessage(message) }
        } label: {
            Label("Report message", systemImage: "flag")
        }
        Button(action: onProfile) {
            Label("View profile", systemImage: "person.circle")
        }
    }
}

struct MembersSheet: View {
    @EnvironmentObject var state: AppState
    let serverId: String?
    let onProfile: (User) -> Void
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationView {
            List {
                ForEach(state.members) { member in
                    Button {
                        dismiss()
                        onProfile(member)
                    } label: {
                        HStack(spacing: 10) {
                            UserAvatar(user: member, size: 36)
                            VStack(alignment: .leading, spacing: 1) {
                                HStack(spacing: 6) {
                                    Text(member.name)
                                        .font(.system(size: 14, weight: .semibold))
                                        .foregroundColor(Oc.text)
                                    BadgesRow(user: member)
                                }
                                Text(member.handle)
                                    .font(.system(size: 11))
                                    .foregroundColor(Oc.muted)
                            }
                            Spacer()
                            Circle()
                                .fill(member.isOnline ? Oc.green : Oc.muted)
                                .frame(width: 9, height: 9)
                        }
                        .padding(.vertical, 2)
                    }
                    .buttonStyle(.plain)
                    .listRowBackground(Oc.sidebar)
                }
            }
            .scrollContentBackground(.hidden)
            .background(Oc.bg)
            .navigationTitle("Members (\(state.members.count))")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close") { dismiss() }
                        .foregroundColor(Oc.muted)
                }
            }
        }
        .onAppear {
            Task { await state.loadMembers(serverId: serverId) }
        }
    }
}

struct GifSheet: View {
    @EnvironmentObject var state: AppState
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""
    @State private var gifs: [(id: String, label: String)] = []
    @State private var loading = false

    var body: some View {
        NavigationView {
            VStack(spacing: 10) {
                HStack(spacing: 8) {
                    TextField("Search Giphy GIFs", text: $query)
                        .foregroundColor(Oc.text)
                        .padding(.horizontal, 12)
                        .frame(height: 40)
                        .background(Oc.input)
                        .cornerRadius(8)
                        .onSubmit { Task { await search() } }
                    Button("Search") {
                        Task { await search() }
                    }
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundColor(.white)
                    .padding(.horizontal, 12)
                    .frame(height: 40)
                    .background(state.accent)
                    .cornerRadius(8)
                }
                .padding(.horizontal, 12)
                if loading {
                    ProgressView().tint(state.accent)
                }
                ScrollView {
                    LazyVStack(spacing: 6) {
                        ForEach(gifs, id: \.id) { gif in
                            Button {
                                dismiss()
                                Task { await state.sendGiphy(id: gif.id) }
                            } label: {
                                HStack {
                                    Image(systemName: "photo.stack")
                                    Text(gif.label)
                                        .lineLimit(1)
                                    Spacer()
                                    Text(gif.id)
                                        .font(.system(size: 10))
                                        .foregroundColor(Oc.muted)
                                }
                                .font(.system(size: 13, weight: .semibold))
                                .foregroundColor(Oc.text)
                                .padding(.horizontal, 12)
                                .padding(.vertical, 10)
                                .background(Oc.sidebar)
                                .cornerRadius(10)
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .padding(.horizontal, 12)
                }
            }
            .background(Oc.bg)
            .navigationTitle("GIFs")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close") { dismiss() }
                        .foregroundColor(Oc.muted)
                }
            }
        }
        .task { await loadPremade() }
    }

    private func loadPremade() async {
        loading = true
        let res = await state.api.giphyPremade()
        loading = false
        if res.success {
            gifs = arrDict(res.json["gifs"]).map { (str($0["id"]), str($0["label"])) }
        }
    }

    private func search() async {
        let q = query.trimmingCharacters(in: .whitespacesAndNewlines)
        if q.isEmpty {
            await loadPremade()
            return
        }
        loading = true
        let res = await state.api.giphySearch(query: q)
        loading = false
        if res.success {
            gifs = arrDict(res.json["gifs"]).map { (str($0["id"]), str($0["label"])) }
        }
    }
}
