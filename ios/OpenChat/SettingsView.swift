import SwiftUI

struct SettingsView: View {
    @EnvironmentObject var state: AppState

    @State private var displayName = ""
    @State private var bio = ""
    @State private var customStatus = ""
    @State private var status = "online"
    @State private var saving = false
    @State private var error: String? = nil
    @State private var loaded = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text("You")
                    .font(.system(size: 22, weight: .heavy))
                    .foregroundColor(Oc.text)

                profileCard

                sectionTitle("PROFILE")
                VStack(alignment: .leading, spacing: 10) {
                    OcField(label: "Display Name", text: $displayName, placeholder: "How others see you", caps: .words)
                    OcField(label: "Bio", text: $bio, placeholder: "A short bio", caps: .sentences)
                    OcField(label: "Custom Status", text: $customStatus, placeholder: "What are you doing?", caps: .sentences)
                    VStack(alignment: .leading, spacing: 6) {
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
                    }
                    if let err = error {
                        NoticeBanner(text: err)
                    }
                    PrimaryButton(title: "Save Profile", busy: saving) { save() }
                }

                sectionTitle("APPEARANCE")
                VStack(alignment: .leading, spacing: 8) {
                    Text("Accent color")
                        .font(.system(size: 13))
                        .foregroundColor(Oc.muted)
                    HStack(spacing: 10) {
                        ForEach(accentPalette.indices, id: \.self) { index in
                            accentDot(accentPalette[index])
                        }
                    }
                }

                sectionTitle("ACCOUNT")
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

                sectionTitle("ABOUT")
                VStack(alignment: .leading, spacing: 4) {
                    Text("OpenChat for iOS 1.0.0")
                        .font(.system(size: 13))
                        .foregroundColor(Oc.textSoft)
                    Text("Connects directly to the OpenChat REST API. No browser view.")
                        .font(.system(size: 12))
                        .foregroundColor(Oc.muted)
                }
                .padding(.bottom, 12)
            }
            .padding(14)
        }
        .onAppear {
            if !loaded, let me = state.me {
                displayName = me.displayName
                bio = me.bio
                customStatus = me.customStatus
                status = me.status
                loaded = true
            }
        }
    }

    private var profileCard: some View {
        HStack(spacing: 14) {
            AvatarView(name: state.me?.name ?? "?", size: 64)
            VStack(alignment: .leading, spacing: 3) {
                Text(state.me?.name ?? "")
                    .font(.system(size: 19, weight: .bold))
                    .foregroundColor(Oc.text)
                Text("@\(state.me?.handle ?? "")")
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

    private func save() {
        if saving { return }
        error = nil
        saving = true
        let name = displayName
        let about = bio
        let custom = customStatus
        let st = status
        Task {
            let err = await state.updateProfile(displayName: name, bio: about, customStatus: custom, status: st)
            saving = false
            error = err
        }
    }
}
