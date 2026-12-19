import SwiftUI

struct ChatView: View {
    @EnvironmentObject var state: AppState
    let target: ChatTarget
    @State private var text = ""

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
            inputBar
        }
        .background(Oc.bg)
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
                AvatarView(name: target.title, size: 28)
                Text(target.title)
                    .font(.system(size: 16, weight: .bold))
                    .foregroundColor(Oc.text)
                    .lineLimit(1)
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
            }
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 8)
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
                    LazyVStack(alignment: .leading, spacing: 4) {
                        if allMessages.isEmpty {
                            Text("No messages yet. Say hello!")
                                .font(.system(size: 13))
                                .foregroundColor(Oc.muted)
                                .padding(.top, 30)
                                .frame(maxWidth: .infinity)
                        }
                        ForEach(allMessages) { message in
                            MessageRow(message: message)
                                .id(message.id)
                        }
                    }
                    .padding(.horizontal, 12)
                    .padding(.vertical, 12)
                }
                .scrollDismissesKeyboard(.interactively)
                .onChange(of: allMessages.count) { _ in
                    if let last = allMessages.last {
                        withAnimation(.easeOut(duration: 0.15)) {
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
        .padding(.horizontal, 10)
        .padding(.vertical, 8)
        .background(Oc.panel)
    }

    private var canSend: Bool {
        !state.sending && !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    private func send() {
        guard canSend else { return }
        let content = text
        text = ""
        Task {
            let ok = await state.sendMessage(content)
            if !ok && text.isEmpty {
                text = content
            }
        }
    }
}

struct MessageRow: View {
    let message: ChatMessage

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            Circle()
                .fill(avatarColor(message.author.name))
                .frame(width: 36, height: 36)
                .overlay(
                    Text(initialOf(message.author.name))
                        .font(.system(size: 15, weight: .bold))
                        .foregroundColor(.white)
                )
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    Text(message.author.name)
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundColor(Color(hex: 0xB5BAFF))
                    Text(formatTime(message.ts))
                        .font(.system(size: 10))
                        .foregroundColor(Oc.muted)
                    if message.pinned {
                        Image(systemName: "pin.fill")
                            .font(.system(size: 9))
                            .foregroundColor(Oc.muted)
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
                    Text("Attachment: \(attachment.name)")
                        .font(.system(size: 12, weight: .medium))
                        .foregroundColor(Oc.link)
                        .padding(.top, 2)
                }
            }
            Spacer(minLength: 0)
        }
        .padding(.vertical, 3)
        .opacity(message.pending ? 0.55 : 1)
    }
}
