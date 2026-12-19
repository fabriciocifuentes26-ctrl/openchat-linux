import SwiftUI

@main
struct OpenChatApp: App {
    var body: some Scene {
        WindowGroup {
            RootView()
        }
    }
}

struct RootView: View {
    @StateObject private var state = AppState()

    var body: some View {
        ZStack {
            Oc.bg.ignoresSafeArea()
            if state.booting {
                SplashView().environmentObject(state)
            } else if state.me == nil {
                AuthView().environmentObject(state)
            } else {
                MainView().environmentObject(state)
            }
            VStack {
                Spacer()
                if let toast = state.toast {
                    ToastBanner(text: toast)
                        .padding(.bottom, 92)
                }
            }
            .allowsHitTesting(false)
            .animation(.easeInOut(duration: 0.2), value: state.toast)
        }
        .preferredColorScheme(.dark)
    }
}

struct SplashView: View {
    @EnvironmentObject var state: AppState

    var body: some View {
        VStack(spacing: 18) {
            LogoView(size: 78)
            ProgressView()
                .tint(state.accent)
            Text("Connecting to OpenChat…")
                .foregroundColor(Oc.muted)
                .font(.system(size: 13, weight: .medium))
        }
    }
}
