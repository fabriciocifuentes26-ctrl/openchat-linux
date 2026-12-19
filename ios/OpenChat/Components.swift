import SwiftUI
import UIKit

struct LogoView: View {
    var size: CGFloat = 68

    var body: some View {
        RoundedRectangle(cornerRadius: size * 0.28)
            .fill(LinearGradient(colors: [Oc.blurple, Color(hex: 0x7C5CFF)], startPoint: .topLeading, endPoint: .bottomTrailing))
            .frame(width: size, height: size)
            .overlay(
                Text("OC")
                    .font(.system(size: size * 0.38, weight: .black, design: .rounded))
                    .foregroundColor(.white)
            )
            .shadow(color: Oc.blurple.opacity(0.45), radius: size * 0.18, x: 0, y: size * 0.08)
    }
}

struct AvatarView: View {
    let name: String
    var avatarUrl: String? = nil
    var size: CGFloat = 36
    var ring: String = "none"

    var body: some View {
        ZStack {
            if let url = ApiClient.assetURL(avatarUrl) {
                AsyncImage(url: url) { phase in
                    if let image = phase.image {
                        image.resizable().scaledToFill()
                    } else {
                        fallback
                    }
                }
                .frame(width: size, height: size)
                .clipShape(Circle())
            } else {
                fallback
            }
        }
        .frame(width: size, height: size)
        .overlay(
            Circle().stroke(ringColor, lineWidth: ring == "none" ? 0 : 2.5)
        )
    }

    private var fallback: some View {
        Circle()
            .fill(avatarColor(name))
            .frame(width: size, height: size)
            .overlay(
                Text(initialOf(name))
                    .font(.system(size: size * 0.4, weight: .bold))
                    .foregroundColor(.white)
            )
    }

    private var ringColor: Color {
        if ring == "none" { return .clear }
        if ring.hasPrefix("#") { return Color(hexString: ring) }
        switch ring {
        case "rainbow", "aurora": return Color(hex: 0x7C5CFF)
        case "gold": return Color(hex: 0xF0B232)
        case "rose": return Color(hex: 0xEB459E)
        case "ocean": return Color(hex: 0x4F8CFF)
        case "neon-pink": return Color(hex: 0xFF5FD2)
        case "neon-green": return Color(hex: 0x3DDC97)
        case "fire": return Color(hex: 0xFF7A18)
        case "ice": return Color(hex: 0x9BE7FF)
        case "galaxy": return Color(hex: 0x8B5CF6)
        case "pulse", "dashed": return Color(hex: 0x5865F2)
        default: return .clear
        }
    }
}

struct UserAvatar: View {
    let user: User
    var size: CGFloat = 36
    var body: some View {
        AvatarView(name: user.name, avatarUrl: user.avatar, size: size, ring: user.avatarOutline)
    }
}

struct BadgesRow: View {
    let user: User
    var body: some View {
        HStack(spacing: 4) {
            ForEach(badgeLabels(user), id: \.self) { label in
                Text(label)
                    .font(.system(size: 9, weight: .heavy))
                    .foregroundColor(.white)
                    .padding(.horizontal, 5)
                    .padding(.vertical, 2)
                    .background(badgeColor(label))
                    .cornerRadius(4)
            }
        }
    }

    private func badgeColor(_ label: String) -> Color {
        switch label {
        case "OWNER": return Color(hex: 0x1685E8)
        case "ADMIN": return Color(hex: 0x7C5CFF)
        case "BUG HUNTER": return Color(hex: 0x3DDC97)
        case "BOT": return Color(hex: 0x5865F2)
        case "BRAND": return Color(hex: 0xEB459E)
        default: return Color(hex: 0x2B3245)
        }
    }
}

struct ProfileBannerView: View {
    let imageUrl: String?
    let colorHex: String?
    var height: CGFloat = 110

    var body: some View {
        ZStack {
            if let url = ApiClient.assetURL(imageUrl) {
                AsyncImage(url: url) { phase in
                    if let image = phase.image {
                        image.resizable().scaledToFill()
                    } else {
                        gradient
                    }
                }
            } else {
                gradient
            }
        }
        .frame(maxWidth: .infinity)
        .frame(height: height)
        .clipped()
    }

    private var gradient: some View {
        LinearGradient(
            colors: [Color(hexString: colorHex ?? "#7C5CFF"), Color(hex: 0x232470)],
            startPoint: .topLeading,
            endPoint: .bottomTrailing
        )
    }
}

struct ServerIconView: View {
    let icon: String?
    let name: String
    var size: CGFloat = 40

    var body: some View {
        Group {
            if let url = ApiClient.assetURL(icon) {
                AsyncImage(url: url) { phase in
                    if let image = phase.image {
                        image.resizable().scaledToFill()
                    } else {
                        fallback
                    }
                }
                .frame(width: size, height: size)
                .clipShape(RoundedRectangle(cornerRadius: size * 0.28))
            } else {
                fallback
            }
        }
        .frame(width: size, height: size)
    }

    private var fallback: some View {
        RoundedRectangle(cornerRadius: size * 0.28)
            .fill(avatarColor(name))
            .frame(width: size, height: size)
            .overlay(
                Text(initialOf(name))
                    .font(.system(size: size * 0.42, weight: .heavy))
                    .foregroundColor(.white)
            )
    }
}

struct NoticeBanner: View {
    let text: String
    var error: Bool = true

    var body: some View {
        Text(text)
            .font(.system(size: 13))
            .foregroundColor(error ? Color(hex: 0xFFB4B8) : Color(hex: 0x9BE8BC))
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .background(error ? Oc.red.opacity(0.14) : Oc.green.opacity(0.14))
            .cornerRadius(8)
    }
}

struct PrimaryButton: View {
    let title: String
    var busy: Bool = false
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            ZStack {
                if busy {
                    ProgressView().tint(.white)
                } else {
                    Text(title)
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundColor(.white)
                }
            }
            .frame(maxWidth: .infinity)
            .frame(height: 44)
            .background(Oc.blurple)
            .cornerRadius(8)
        }
        .buttonStyle(.plain)
        .disabled(busy)
    }
}

struct ToastBanner: View {
    let text: String

    var body: some View {
        Text(text)
            .font(.system(size: 13, weight: .medium))
            .foregroundColor(.white)
            .multilineTextAlignment(.center)
            .padding(.horizontal, 14)
            .padding(.vertical, 10)
            .background(Oc.railDark)
            .cornerRadius(10)
            .shadow(color: Color.black.opacity(0.35), radius: 10, x: 0, y: 4)
            .padding(.horizontal, 24)
    }
}

struct OcField: View {
    let label: String
    @Binding var text: String
    let placeholder: String
    var secure: Bool = false
    var keyboard: UIKeyboardType = .default
    var caps: TextInputAutocapitalization = .never

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if !label.isEmpty {
                Text(label.uppercased())
                    .font(.system(size: 11, weight: .bold))
                    .foregroundColor(Oc.muted)
            }
            Group {
                if secure {
                    SecureField(placeholder, text: $text)
                } else {
                    TextField(placeholder, text: $text)
                }
            }
            .textInputAutocapitalization(caps)
            .autocorrectionDisabled()
            .keyboardType(keyboard)
            .foregroundColor(Oc.text)
            .padding(.horizontal, 12)
            .frame(height: 44)
            .background(Oc.inputDark)
            .cornerRadius(8)
            .overlay(RoundedRectangle(cornerRadius: 8).stroke(Oc.lineSoft, lineWidth: 1))
        }
    }
}

func statusLabel(_ status: String) -> String {
    switch status {
    case "online": return "Online"
    case "idle": return "Idle"
    case "dnd": return "Do Not Disturb"
    case "invisible", "offline": return "Offline"
    default: return status
    }
}
