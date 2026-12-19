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
    var size: CGFloat = 36

    var body: some View {
        Circle()
            .fill(avatarColor(name))
            .frame(width: size, height: size)
            .overlay(
                Text(initialOf(name))
                    .font(.system(size: size * 0.4, weight: .bold))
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
