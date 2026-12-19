import SwiftUI
import PhotosUI
import UIKit

func decodeDataURLImage(_ raw: String?) -> UIImage? {
    guard let raw = raw, raw.hasPrefix("data:"), let comma = raw.firstIndex(of: ",") else { return nil }
    let b64 = String(raw[raw.index(after: comma)...])
    guard let data = Data(base64Encoded: b64) else { return nil }
    return UIImage(data: data)
}

func imageDataURL(_ image: UIImage, format: String, quality: CGFloat = 0.86) -> String? {
    let data: Data?
    if format == "jpeg" {
        data = image.jpegData(compressionQuality: quality)
    } else {
        data = image.pngData()
    }
    guard let d = data else { return nil }
    let mime = format == "jpeg" ? "jpeg" : "png"
    return "data:image/\(mime);base64,\(d.base64EncodedString())"
}

func formattedDate(_ ms: Int64) -> String {
    guard ms > 0 else { return "" }
    let date = Date(timeIntervalSince1970: Double(ms) / 1000.0)
    let f = DateFormatter()
    f.dateFormat = "MMMM d, yyyy"
    return f.string(from: date)
}

// Drag + zoom crop window. Renders the chosen square/banner crop as a data URL.
struct CropView: View {
    let image: UIImage
    let outSize: CGSize
    let format: String
    let onDone: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var zoom: CGFloat = 1
    @State private var offset: CGSize = .zero
    @State private var dragStart: CGSize = .zero
    @State private var ready = false

    private var aspect: CGFloat { outSize.width / outSize.height }

    var body: some View {
        NavigationView {
            VStack(spacing: 14) {
                GeometryReader { geo in
                    let size = geo.size
                    ZStack(alignment: .topLeading) {
                        Color.black
                        Image(uiImage: image)
                            .resizable()
                            .frame(width: displayedWidth(size: size), height: displayedHeight(size: size))
                            .offset(x: offset.width, y: offset.height)
                    }
                    .frame(width: size.width, height: size.height)
                    .clipped()
                    .overlay(RoundedRectangle(cornerRadius: 12).stroke(Color(hex: 0x7C5CFF), lineWidth: 2))
                    .cornerRadius(12)
                    .contentShape(Rectangle())
                    .gesture(
                        DragGesture()
                            .onChanged { value in
                                let proposed = CGSize(width: dragStart.width + value.translation.width, height: dragStart.height + value.translation.height)
                                offset = clamp(proposed, size: size)
                            }
                            .onEnded { _ in dragStart = offset }
                    )
                    .onAppear {
                        if !ready {
                            offset = centered(size: size)
                            dragStart = offset
                            ready = true
                        }
                    }
                }
                .aspectRatio(aspect, contentMode: .fit)
                .padding(.horizontal, 14)

                VStack(alignment: .leading, spacing: 4) {
                    Text("Zoom")
                        .font(.system(size: 11, weight: .bold))
                        .foregroundColor(Oc.muted)
                    Slider(value: $zoom, in: 1...3)
                        .tint(Color(hex: 0x7C5CFF))
                        .onChange(of: zoom) { _ in
                            if let size = lastSize {
                                offset = clamp(offset, size: size)
                                dragStart = offset
                            }
                        }
                }
                .padding(.horizontal, 16)

                Text("Drag the picture to move it. Use the slider to zoom.")
                    .font(.system(size: 12))
                    .foregroundColor(Oc.muted)

                HStack(spacing: 10) {
                    Button("Reset") {
                        zoom = 1
                        if let size = lastSize {
                            offset = centered(size: size)
                            dragStart = offset
                        }
                    }
                    .foregroundColor(Oc.text)
                    .padding(.horizontal, 14)
                    .frame(height: 42)
                    .background(Oc.input)
                    .cornerRadius(10)

                    Spacer()

                    Button("Use picture") { confirm() }
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundColor(.white)
                        .padding(.horizontal, 18)
                        .frame(height: 42)
                        .background(Color(hex: 0x7C5CFF))
                        .cornerRadius(10)
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 10)
            }
            .background(Oc.bg.ignoresSafeArea())
            .navigationTitle("Crop picture")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                        .foregroundColor(Oc.muted)
                }
            }
        }
    }

    @State private var lastSize: CGSize? = nil

    private func baseScale(_ size: CGSize) -> CGFloat {
        guard image.size.width > 0, image.size.height > 0 else { return 1 }
        return max(size.width / image.size.width, size.height / image.size.height)
    }

    private func displayedWidth(size: CGSize) -> CGFloat {
        image.size.width * baseScale(size) * zoom
    }

    private func displayedHeight(size: CGSize) -> CGFloat {
        image.size.height * baseScale(size) * zoom
    }

    private func centered(size: CGSize) -> CGSize {
        CGSize(width: (size.width - displayedWidth(size: size)) / 2, height: (size.height - displayedHeight(size: size)) / 2)
    }

    private func clamp(_ proposed: CGSize, size: CGSize) -> CGSize {
        lastSize = size
        let dw = displayedWidth(size: size)
        let dh = displayedHeight(size: size)
        var ox = proposed.width
        var oy = proposed.height
        if dw <= size.width {
            ox = (size.width - dw) / 2
        } else {
            ox = min(0, max(size.width - dw, ox))
        }
        if dh <= size.height {
            oy = (size.height - dh) / 2
        } else {
            oy = min(0, max(size.height - dh, oy))
        }
        return CGSize(width: ox, height: oy)
    }

    private func confirm() {
        guard let size = lastSize, image.size.width > 0 else {
            dismiss()
            return
        }
        let s = baseScale(size) * zoom
        let crop = CGRect(x: -offset.width / s, y: -offset.height / s, width: size.width / s, height: size.height / s)
        let fmt = UIGraphicsImageRendererFormat()
        fmt.scale = 1
        let renderer = UIGraphicsImageRenderer(size: outSize, format: fmt)
        let out = renderer.image { _ in
            let scale = outSize.width / crop.width
            image.draw(in: CGRect(x: -crop.origin.x * scale, y: -crop.origin.y * scale, width: image.size.width * scale, height: image.size.height * scale))
        }
        if let url = imageDataURL(out, format: format) {
            onDone(url)
        }
        dismiss()
    }
}

// Full profile card, opened from avatars, messages, members and friends.
struct ProfileSheet: View {
    @EnvironmentObject var state: AppState
    let user: User
    @Environment(\.dismiss) private var dismiss

    private var isSelf: Bool { state.me?.id == user.id }
    private var isFriend: Bool { state.friends.contains(where: { $0.id == user.id }) }
    private var isIncoming: Bool { state.incoming.contains(where: { $0.id == user.id }) }
    private var isOutgoing: Bool { state.outgoing.contains(where: { $0.id == user.id }) }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                ProfileBannerView(imageUrl: user.bannerImage, colorHex: user.banner, height: 120)
                    .cornerRadius(14)
                HStack(alignment: .top, spacing: 12) {
                    AvatarView(name: user.name, avatarUrl: user.avatar, size: 74, ring: user.avatarOutline)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(user.name)
                            .font(.system(size: 21, weight: .heavy))
                            .foregroundColor(Oc.text)
                        BadgesRow(user: user)
                        Text(user.handle)
                            .font(.system(size: 13))
                            .foregroundColor(Oc.muted)
                        HStack(spacing: 5) {
                            Circle()
                                .fill(user.isOnline ? Oc.green : Oc.muted)
                                .frame(width: 9, height: 9)
                            Text(statusLabel(user.status))
                                .font(.system(size: 12, weight: .medium))
                                .foregroundColor(Oc.textSoft)
                            if !user.customStatus.isEmpty {
                                Text("· \(user.customStatus)")
                                    .font(.system(size: 12))
                                    .foregroundColor(Oc.muted)
                                    .lineLimit(2)
                            }
                        }
                    }
                    Spacer(minLength: 0)
                }
                if let game = user.playingGame, !game.isEmpty {
                    HStack(spacing: 6) {
                        Image(systemName: "gamecontroller.fill")
                            .foregroundColor(Oc.green)
                        Text("Playing \(game)")
                            .font(.system(size: 13, weight: .medium))
                            .foregroundColor(Oc.textSoft)
                    }
                    .padding(.horizontal, 10)
                    .padding(.vertical, 7)
                    .background(Oc.panel)
                    .cornerRadius(8)
                }
                if !user.bio.isEmpty {
                    Text("ABOUT ME")
                        .font(.system(size: 11, weight: .bold))
                        .foregroundColor(Oc.muted)
                    Text(user.bio)
                        .font(.system(size: 14))
                        .foregroundColor(Oc.textSoft)
                }
                Text("MEMBER SINCE")
                    .font(.system(size: 11, weight: .bold))
                    .foregroundColor(Oc.muted)
                Text(formattedDate(user.createdAt))
                    .font(.system(size: 13))
                    .foregroundColor(Oc.textSoft)
                actionButtons
                    .padding(.top, 6)
            }
            .padding(16)
        }
        .background(Oc.bg.ignoresSafeArea())
    }

    @ViewBuilder
    private var actionButtons: some View {
        if isSelf {
            Button {
                dismiss()
                state.tab = .settings
            } label: {
                Text("Edit profile")
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundColor(.white)
                    .frame(maxWidth: .infinity)
                    .frame(height: 44)
                    .background(state.accent)
                    .cornerRadius(10)
            }
            .buttonStyle(.plain)
        } else {
            HStack(spacing: 10) {
                Button {
                    dismiss()
                    state.openDm(user)
                } label: {
                    Text("Message")
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundColor(.white)
                        .frame(maxWidth: .infinity)
                        .frame(height: 44)
                        .background(state.accent)
                        .cornerRadius(10)
                }
                .buttonStyle(.plain)

                if isFriend {
                    Button {
                        Task { await state.removeFriend(user.id) }
                        dismiss()
                    } label: {
                        Text("Remove friend")
                            .font(.system(size: 14, weight: .semibold))
                            .foregroundColor(Oc.red)
                            .frame(maxWidth: .infinity)
                            .frame(height: 44)
                            .background(Oc.red.opacity(0.12))
                            .cornerRadius(10)
                    }
                    .buttonStyle(.plain)
                } else if isIncoming {
                    Button {
                        Task { await state.acceptFriend(user.id) }
                        dismiss()
                    } label: {
                        Text("Accept request")
                            .font(.system(size: 14, weight: .semibold))
                            .foregroundColor(.white)
                            .frame(maxWidth: .infinity)
                            .frame(height: 44)
                            .background(Oc.green)
                            .cornerRadius(10)
                    }
                    .buttonStyle(.plain)
                } else if isOutgoing {
                    Text("Request sent")
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundColor(Oc.muted)
                        .frame(maxWidth: .infinity)
                        .frame(height: 44)
                        .background(Oc.input)
                        .cornerRadius(10)
                } else {
                    Button {
                        Task {
                            if let err = await state.addFriend(user.username) {
                                state.showToast(err)
                            } else {
                                state.showToast("Friend request sent")
                            }
                        }
                        dismiss()
                    } label: {
                        Text("Add friend")
                            .font(.system(size: 14, weight: .semibold))
                            .foregroundColor(.white)
                            .frame(maxWidth: .infinity)
                            .frame(height: 44)
                            .background(Oc.blurple)
                            .cornerRadius(10)
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }
}

// Edit profile: picture + banner upload with crop, username, bio, status, banner color and avatar ring.
struct ProfileEditorView: View {
    @EnvironmentObject var state: AppState
    @State private var displayName = ""
    @State private var username = ""
    @State private var bio = ""
    @State private var customStatus = ""
    @State private var status = "online"
    @State private var bannerColor = ""
    @State private var ring = "none"
    @State private var loaded = false
    @State private var saving = false
    @State private var error: String? = nil
    @State private var avatarPick: PhotosPickerItem? = nil
    @State private var bannerPick: PhotosPickerItem? = nil
    @State private var cropImage: UIImage? = nil
    @State private var cropIsBanner = false
    @State private var cropToken = 0
    @State private var showCrop = false

    private let rings = ["none", "rainbow", "gold", "rose", "ocean", "neon-pink", "neon-green", "aurora", "fire", "ice", "galaxy", "pulse", "dashed"]
    private let bannerPresets = ["#7c5cff", "#4f8cff", "#3ddc97", "#ff5d73", "#ff9f43", "#eb459e", "#f0b232"]

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if let err = error {
                    NoticeBanner(text: err)
                }
                // pictures
                ProfileBannerView(imageUrl: state.me?.bannerImage, colorHex: bannerColor.isEmpty ? state.me?.banner : bannerColor, height: 110)
                    .cornerRadius(12)
                HStack(spacing: 12) {
                    PhotosPicker(selection: $avatarPick, matching: .images) {
                        VStack(spacing: 4) {
                            AvatarView(name: state.me?.name ?? "?", avatarUrl: state.me?.avatar, size: 64, ring: ring)
                            Text("Change picture").font(.system(size: 11, weight: .semibold)).foregroundColor(state.accent)
                        }
                    }
                    .buttonStyle(.plain)
                    VStack(alignment: .leading, spacing: 6) {
                        PhotosPicker(selection: $bannerPick, matching: .images) {
                            Text("Change banner")
                                .font(.system(size: 13, weight: .semibold))
                                .foregroundColor(.white)
                                .padding(.horizontal, 12)
                                .frame(height: 34)
                                .background(Oc.blurple)
                                .cornerRadius(8)
                        }
                        .buttonStyle(.plain)
                        Button("Remove banner") {
                            Task {
                                if let err = await state.uploadBanner(nil) { error = err }
                            }
                        }
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundColor(Oc.muted)
                    }
                    Spacer()
                }

                Text("PROFILE")
                    .font(.system(size: 11, weight: .bold))
                    .foregroundColor(Oc.muted)
                OcField(label: "Display name", text: $displayName, placeholder: "How others see you", caps: .words)
                OcField(label: "Username", text: $username, placeholder: "username")
                OcField(label: "Bio", text: $bio, placeholder: "A short bio", caps: .sentences)
                OcField(label: "Custom status", text: $customStatus, placeholder: "What are you doing?", caps: .sentences)

                Text("STATUS")
                    .font(.system(size: 11, weight: .bold))
                    .foregroundColor(Oc.muted)
                Picker("Status", selection: $status) {
                    Text("Online").tag("online")
                    Text("Idle").tag("idle")
                    Text("DND").tag("dnd")
                    Text("Invisible").tag("invisible")
                }
                .pickerStyle(.segmented)

                Text("BANNER COLOR")
                    .font(.system(size: 11, weight: .bold))
                    .foregroundColor(Oc.muted)
                HStack(spacing: 8) {
                    ForEach(bannerPresets, id: \.self) { hex in
                        Button {
                            bannerColor = hex
                        } label: {
                            Circle()
                                .fill(Color(hexString: hex))
                                .frame(width: 30, height: 30)
                                .overlay(Circle().stroke(Color.white, lineWidth: bannerColor == hex ? 2.5 : 0))
                        }
                        .buttonStyle(.plain)
                    }
                    Button("Clear") { bannerColor = "" }
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundColor(Oc.muted)
                }
                OcField(label: "Or type a hex color", text: $bannerColor, placeholder: "#7c5cff")

                Text("AVATAR RING")
                    .font(.system(size: 11, weight: .bold))
                    .foregroundColor(Oc.muted)
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(rings, id: \.self) { item in
                            Button {
                                ring = item
                            } label: {
                                Text(item)
                                    .font(.system(size: 12, weight: .semibold))
                                    .foregroundColor(ring == item ? .white : Oc.textSoft)
                                    .padding(.horizontal, 10)
                                    .padding(.vertical, 6)
                                    .background(ring == item ? state.accent : Oc.input)
                                    .cornerRadius(8)
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }

                PrimaryButton(title: "Save changes", busy: saving) { save() }
            }
            .padding(14)
        }
        .onAppear {
            if !loaded, let me = state.me {
                displayName = me.displayName
                username = me.username
                bio = me.bio
                customStatus = me.customStatus
                status = me.status
                bannerColor = me.banner ?? ""
                ring = me.avatarOutline
                loaded = true
            }
        }
        .onChange(of: avatarPick) { item in
            guard let item = item else { return }
            Task {
                if let data = try? await item.loadTransferable(type: Data.self), let img = UIImage(data: data) {
                    cropImage = img
                    cropIsBanner = false
                    cropToken += 1
                    showCrop = true
                }
                avatarPick = nil
            }
        }
        .onChange(of: bannerPick) { item in
            guard let item = item else { return }
            Task {
                if let data = try? await item.loadTransferable(type: Data.self), let img = UIImage(data: data) {
                    cropImage = img
                    cropIsBanner = true
                    cropToken += 1
                    showCrop = true
                }
                bannerPick = nil
            }
        }
        .sheet(isPresented: $showCrop) {
            if let img = cropImage {
                CropView(
                    image: img,
                    outSize: cropIsBanner ? CGSize(width: 960, height: 320) : CGSize(width: 256, height: 256),
                    format: cropIsBanner ? "jpeg" : "png"
                ) { dataUrl in
                    Task {
                        error = nil
                        if cropIsBanner {
                            if let err = await state.uploadBanner(dataUrl) { error = err }
                        } else {
                            if let err = await state.uploadAvatar(dataUrl) { error = err }
                        }
                    }
                }
                .id(cropToken)
            }
        }
    }

    private func save() {
        if saving { return }
        error = nil
        saving = true
        let name = displayName
        let uname = username
        let about = bio
        let custom = customStatus
        let st = status
        let banner = bannerColor.trimmingCharacters(in: .whitespacesAndNewlines)
        let chosenRing = ring
        Task {
            let err = await state.updateProfileFull(displayName: name, username: uname, bio: about, customStatus: custom, status: st, banner: banner, avatarOutline: chosenRing)
            saving = false
            error = err
        }
    }
}
