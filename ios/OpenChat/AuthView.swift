import SwiftUI
import UIKit
import Foundation

private enum AuthMode {
    case login, register, verify
}

struct AuthView: View {
    @EnvironmentObject var state: AppState

    @State private var mode: AuthMode = .login

    // login
    @State private var username = ""
    @State private var password = ""
    @State private var loginBusy = false
    @State private var loginError: String? = nil

    // register
    @State private var regDisplayName = ""
    @State private var regUsername = ""
    @State private var regEmail = ""
    @State private var regPassword = ""
    @State private var regMonth = ""
    @State private var regDay = ""
    @State private var regYear = ""
    @State private var regAgree = false
    @State private var regBusy = false
    @State private var regError: String? = nil

    // verify
    @State private var challengeId = ""
    @State private var maskedEmail = ""
    @State private var verifyText = ""
    @State private var verifyBusy = false
    @State private var verifyError: String? = nil

    var body: some View {
        ZStack {
            LinearGradient(
                colors: [Color(hex: 0x14162B), Oc.bg, Color(hex: 0x1C1F3F)],
                startPoint: .top,
                endPoint: .bottom
            )
            .ignoresSafeArea()

            ScrollView {
                VStack(spacing: 18) {
                    LogoView(size: 68)
                    card
                    Text("OpenChat for iOS · Connects directly to the OpenChat API")
                        .font(.system(size: 11))
                        .foregroundColor(Oc.mutedDark)
                        .multilineTextAlignment(.center)
                }
                .padding(.horizontal, 18)
                .padding(.vertical, 28)
                .frame(maxWidth: 460)
                .frame(maxWidth: .infinity)
            }
            .scrollDismissesKeyboard(.interactively)
        }
    }

    private var card: some View {
        VStack(alignment: .leading, spacing: 12) {
            cardContent
        }
        .padding(.horizontal, 20)
        .padding(.vertical, 22)
        .background(Oc.bgDeep)
        .cornerRadius(16)
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(Oc.lineSoft, lineWidth: 1))
    }

    @ViewBuilder
    private var cardContent: some View {
        switch mode {
        case .login:
            loginForm
        case .register:
            registerForm
        case .verify:
            verifyForm
        }
    }

    // ---------- login ----------
    @ViewBuilder
    private var loginForm: some View {
        Text("Welcome back!")
            .font(.system(size: 24, weight: .heavy))
            .foregroundColor(Oc.text)
        Text("We're so excited to see you again!")
            .font(.system(size: 14))
            .foregroundColor(Oc.muted)
        if let err = loginError {
            NoticeBanner(text: err)
        }
        OcField(label: "Username", text: $username, placeholder: "Username")
        OcField(label: "Password", text: $password, placeholder: "Password", secure: true)
        PrimaryButton(title: "Log In", busy: loginBusy) { submitLogin() }
        HStack(spacing: 4) {
            Text("Need an account?")
                .font(.system(size: 13))
                .foregroundColor(Oc.muted)
            Button("Register") {
                loginError = nil
                regError = nil
                mode = .register
            }
            .font(.system(size: 13, weight: .semibold))
            .foregroundColor(state.accent)
            .buttonStyle(.plain)
        }
        .padding(.top, 2)
    }

    private func submitLogin() {
        if loginBusy { return }
        var clean = username.trimmingCharacters(in: .whitespacesAndNewlines)
        if clean.hasPrefix("@") { clean.removeFirst() }
        if clean.isEmpty || password.isEmpty {
            loginError = "Enter your username and password."
            return
        }
        loginError = nil
        loginBusy = true
        let pass = password
        Task {
            let err = await state.login(username: clean, password: pass)
            loginBusy = false
            if let err = err { loginError = err }
        }
    }

    // ---------- register ----------
    @ViewBuilder
    private var registerForm: some View {
        Text("Create an account")
            .font(.system(size: 24, weight: .heavy))
            .foregroundColor(Oc.text)
        Text("It's free and easy — join in seconds.")
            .font(.system(size: 14))
            .foregroundColor(Oc.muted)
        if let err = regError {
            NoticeBanner(text: err)
        }
        OcField(label: "Display Name", text: $regDisplayName, placeholder: "How others see you", caps: .words)
        OcField(label: "Username", text: $regUsername, placeholder: "Username")
        OcField(label: "Email (optional)", text: $regEmail, placeholder: "you@example.com", keyboard: .emailAddress)
        OcField(label: "Password (12+ characters)", text: $regPassword, placeholder: "Password", secure: true)
        Text("DATE OF BIRTH")
            .font(.system(size: 11, weight: .bold))
            .foregroundColor(Oc.muted)
            .padding(.bottom, -4)
        HStack(spacing: 8) {
            OcField(label: "", text: $regMonth, placeholder: "MM", keyboard: .numberPad)
            OcField(label: "", text: $regDay, placeholder: "DD", keyboard: .numberPad)
            OcField(label: "", text: $regYear, placeholder: "YYYY", keyboard: .numberPad)
        }
        Toggle(isOn: $regAgree) {
            Text("I am at least 13 and accept the Terms of Service and Privacy Policy.")
                .font(.system(size: 12))
                .foregroundColor(Oc.muted)
        }
        .toggleStyle(SwitchToggleStyle(tint: state.accent))
        PrimaryButton(title: "Create Account", busy: regBusy) { submitRegister() }
        HStack(spacing: 4) {
            Text("Already have an account?")
                .font(.system(size: 13))
                .foregroundColor(Oc.muted)
            Button("Log In") {
                regError = nil
                loginError = nil
                mode = .login
            }
            .font(.system(size: 13, weight: .semibold))
            .foregroundColor(state.accent)
            .buttonStyle(.plain)
        }
        .padding(.top, 2)
    }

    private func submitRegister() {
        if regBusy { return }
        regError = nil
        let clean = regUsername.trimmingCharacters(in: .whitespacesAndNewlines)
        if clean.count < 2 || clean.count > 32 {
            regError = "Username must be 2–32 characters."
            return
        }
        if clean.range(of: "^[a-zA-Z0-9_.-]+$", options: .regularExpression) == nil {
            regError = "Username: letters, numbers, dots, dashes, underscores only."
            return
        }
        if regPassword.count < 12 || regPassword.count > 128 {
            regError = "Password must be 12–128 characters."
            return
        }
        guard let m = Int(regMonth), let d = Int(regDay), let y = Int(regYear) else {
            regError = "Enter your date of birth (month, day, year)."
            return
        }
        if m < 1 || m > 12 || d < 1 || d > 31 || y < 1900 || y > 2100 {
            regError = "Enter your date of birth (month, day, year)."
            return
        }
        var comps = DateComponents()
        comps.year = y
        comps.month = m
        comps.day = d
        guard let dobDate = Calendar.current.date(from: comps) else {
            regError = "Enter a valid date of birth."
            return
        }
        let back = Calendar.current.dateComponents([.year, .month, .day], from: dobDate)
        if back.year != y || back.month != m || back.day != d {
            regError = "Enter a valid date of birth."
            return
        }
        let now = Calendar.current.dateComponents([.year, .month, .day], from: Date())
        var age = (now.year ?? y) - y
        if (now.month ?? m) < m || ((now.month ?? m) == m && (now.day ?? d) < d) {
            age -= 1
        }
        if age < 13 {
            regError = "You must be at least 13 years old to use OpenChat."
            return
        }
        if !regAgree {
            regError = "Confirm that you are at least 13 and accept the Terms of Service and Privacy Policy."
            return
        }
        let dob = String(format: "%04d-%02d-%02d", y, m, d)
        let pass = regPassword
        let email = regEmail.trimmingCharacters(in: .whitespacesAndNewlines)
        let display = regDisplayName.trimmingCharacters(in: .whitespacesAndNewlines)
        regBusy = true
        Task {
            let out = await state.register(
                username: clean,
                password: pass,
                email: email,
                displayName: display,
                dob: dob,
                acceptTerms: true
            )
            regBusy = false
            if let err = out.error {
                regError = err
                return
            }
            if let cid = out.challengeId, !cid.isEmpty {
                challengeId = cid
                maskedEmail = out.maskedEmail.isEmpty ? "your email" : out.maskedEmail
                verifyText = ""
                verifyError = nil
                verifyBusy = false
                mode = .verify
            }
        }
    }

    // ---------- verify ----------
    @ViewBuilder
    private var verifyForm: some View {
        Text("Verify your email")
            .font(.system(size: 24, weight: .heavy))
            .foregroundColor(Oc.text)
        Text("Enter the code we sent to \(maskedEmail.isEmpty ? "your email" : maskedEmail).")
            .font(.system(size: 14))
            .foregroundColor(Oc.muted)
        if let err = verifyError {
            NoticeBanner(text: err)
        }
        OcField(label: "Code", text: $verifyText, placeholder: "Verification code", keyboard: .numberPad)
        PrimaryButton(title: "Verify", busy: verifyBusy) { submitVerify() }
        Button {
            submitSkip()
        } label: {
            Text("Verify later")
                .font(.system(size: 13, weight: .semibold))
                .foregroundColor(state.accent)
                .frame(maxWidth: .infinity)
                .padding(.vertical, 4)
        }
        .buttonStyle(.plain)
        .disabled(verifyBusy)
        Button {
            verifyError = nil
            mode = .login
        } label: {
            Text("Back to log in")
                .font(.system(size: 13))
                .foregroundColor(Oc.muted)
                .frame(maxWidth: .infinity)
        }
        .buttonStyle(.plain)
    }

    private func submitVerify() {
        if verifyBusy { return }
        let code = verifyText.trimmingCharacters(in: .whitespacesAndNewlines)
        if code.isEmpty {
            verifyError = "Enter the code from your email."
            return
        }
        verifyError = nil
        verifyBusy = true
        let cid = challengeId
        Task {
            let err = await state.verifyCode(challengeId: cid, code: code)
            verifyBusy = false
            if let err = err { verifyError = err }
        }
    }

    private func submitSkip() {
        if verifyBusy { return }
        verifyError = nil
        verifyBusy = true
        let cid = challengeId
        Task {
            let err = await state.skipVerification(challengeId: cid)
            verifyBusy = false
            if let err = err { verifyError = err }
        }
    }
}
