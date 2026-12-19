import SwiftUI

extension Color {
    init(hex: UInt) {
        self.init(
            .sRGB,
            red: Double((hex >> 16) & 0xFF) / 255.0,
            green: Double((hex >> 8) & 0xFF) / 255.0,
            blue: Double(hex & 0xFF) / 255.0,
            opacity: 1.0
        )
    }

    init(hexString: String) {
        let cleaned = hexString.replacingOccurrences(of: "#", with: "")
        let value = UInt(cleaned, radix: 16) ?? 0x5865F2
        self.init(hex: value)
    }
}

// Discord-reference dark palette for the phone interface.
enum Oc {
    static let bg = Color(hex: 0x313338)
    static let bgDeep = Color(hex: 0x2B2D31)
    static let rail = Color(hex: 0x1E1F22)
    static let railDark = Color(hex: 0x111214)
    static let sidebar = Color(hex: 0x2B2D31)
    static let panel = Color(hex: 0x232428)
    static let input = Color(hex: 0x383A40)
    static let inputDark = Color(hex: 0x1E1F22)
    static let line = Color(hex: 0x3F4147)
    static let lineSoft = Color(hex: 0x2E3035)
    static let text = Color(hex: 0xF2F3F5)
    static let textSoft = Color(hex: 0xDBDEE1)
    static let muted = Color(hex: 0x949BA4)
    static let mutedDark = Color(hex: 0x80848E)
    static let blurple = Color(hex: 0x5865F2)
    static let green = Color(hex: 0x23A55A)
    static let yellow = Color(hex: 0xF0B232)
    static let red = Color(hex: 0xF23F43)
    static let link = Color(hex: 0x00A8FC)
}

let accentPalette: [(name: String, hex: String)] = [
    ("Blurple", "#5865F2"),
    ("OpenChat", "#7C5CFF"),
    ("Ocean", "#4F8CFF"),
    ("Green", "#23A55A"),
    ("Crimson", "#F23F43"),
    ("Gold", "#F0B232"),
    ("Rose", "#EB459E"),
    ("Orange", "#F97316"),
]

private let avatarPalette: [UInt] = [
    0x5865F2, 0x7C5CFF, 0x4F8CFF, 0x23A55A, 0xEB459E, 0xF0B232, 0xF97316, 0xED4245, 0x3BA55C, 0x9B59B6,
]

/// Stable color from a name or id (no random hashing).
func avatarColor(_ seed: String) -> Color {
    var sum = 0
    for scalar in seed.unicodeScalars {
        sum = (sum &* 31 &+ Int(scalar.value)) & 0xFFFF
    }
    return Color(hex: avatarPalette[abs(sum) % avatarPalette.count])
}

func initialOf(_ name: String) -> String {
    let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
    guard let first = trimmed.first else { return "?" }
    return String(first).uppercased()
}

func formatTime(_ milliseconds: Int64) -> String {
    guard milliseconds > 0 else { return "" }
    let date = Date(timeIntervalSince1970: Double(milliseconds) / 1000.0)
    let formatter = DateFormatter()
    formatter.dateFormat = Calendar.current.isDateInToday(date) ? "h:mm a" : "MMM d, h:mm a"
    return formatter.string(from: date)
}
