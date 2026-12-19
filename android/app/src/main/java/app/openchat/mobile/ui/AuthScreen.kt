package app.openchat.mobile.ui

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.filled.VisibilityOff
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.openchat.mobile.AppState
import app.openchat.mobile.b
import app.openchat.mobile.s
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.util.Calendar

private enum class AuthMode { LOGIN, REGISTER, VERIFY }

@Composable
fun AuthScreen(state: AppState) {
    var mode by remember { mutableStateOf(AuthMode.LOGIN) }
    var challengeId by remember { mutableStateOf("") }
    var maskedEmail by remember { mutableStateOf("") }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Brush.linearGradient(listOf(Color(0xFF14162B), OcBg, Color(0xFF1C1F3F))))
            .imePadding(),
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 18.dp, vertical = 28.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
        ) {
            Column(
                modifier = Modifier.widthIn(max = 440.dp).fillMaxWidth(),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                OpenChatLogo(size = 68.dp)
                Spacer(Modifier.height(22.dp))
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clipCard()
                        .background(OcBgDeep)
                        .border(1.dp, OcLineSoft, RoundedCornerShape(16.dp))
                        .padding(horizontal = 22.dp, vertical = 24.dp),
                ) {
                    when (mode) {
                        AuthMode.LOGIN -> LoginForm(
                            state = state,
                            onRegister = { mode = AuthMode.REGISTER; challengeId = "" },
                        )
                        AuthMode.REGISTER -> RegisterForm(
                            state = state,
                            onLogin = { mode = AuthMode.LOGIN },
                            onVerify = { id, masked ->
                                challengeId = id
                                maskedEmail = masked
                                mode = AuthMode.VERIFY
                            },
                        )
                        AuthMode.VERIFY -> VerifyForm(
                            state = state,
                            challengeId = challengeId,
                            maskedEmail = maskedEmail,
                            onCancel = { mode = AuthMode.LOGIN },
                        )
                    }
                }
                Spacer(Modifier.height(18.dp))
                Text(
                    "OpenChat for Android · Connects directly to the OpenChat API",
                    color = OcMutedDark,
                    fontSize = 11.sp,
                    textAlign = TextAlign.Center,
                )
            }
        }
    }
}

private fun Modifier.clipCard(): Modifier = this.then(Modifier.clip(RoundedCornerShape(16.dp)))

@Composable
private fun AuthNote(text: String?, error: Boolean = true) {
    AnimatedVisibility(
        visible = !text.isNullOrBlank(),
        enter = fadeIn() + expandVertically(),
        exit = fadeOut() + shrinkVertically(),
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = 12.dp)
                .clip(RoundedCornerShape(8.dp))
                .background(if (error) OcRed.copy(alpha = 0.14f) else OcGreen.copy(alpha = 0.14f))
                .padding(horizontal = 12.dp, vertical = 10.dp),
        ) {
            Text(text.orEmpty(), color = if (error) Color(0xFFFFB4B8) else Color(0xFF9BE8BC), fontSize = 13.sp, lineHeight = 18.sp)
        }
    }
}

@Composable
private fun DiscordLink(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, color: Color = LocalAccent.current) {
    Text(
        text = text,
        color = color,
        fontSize = 13.sp,
        fontWeight = FontWeight.SemiBold,
        modifier = modifier.clickable(onClick = onClick).padding(vertical = 4.dp),
    )
}

// ---------- login ----------
@Composable
private fun LoginForm(state: AppState, onRegister: () -> Unit) {
    val scope = rememberCoroutineScope()
    var username by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var showPassword by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var info by remember { mutableStateOf<String?>(null) }
    var showForgot by remember { mutableStateOf(false) }
    var forgotIdent by remember { mutableStateOf("") }
    var forgotChallenge by remember { mutableStateOf("") }
    var forgotCode by remember { mutableStateOf("") }
    var forgotPass by remember { mutableStateOf("") }
    var forgotStage by remember { mutableStateOf(1) }
    var forgotBusy by remember { mutableStateOf(false) }
    var showAppeal by remember { mutableStateOf(false) }
    var appealUser by remember { mutableStateOf("") }
    var appealMessage by remember { mutableStateOf("") }
    var appealBusy by remember { mutableStateOf(false) }

    fun submit() {
        if (busy) return
        val name = username.trim().trimStart('@')
        if (name.isEmpty() || password.isEmpty()) {
            error = "Enter your username and password."
            return
        }
        error = null; info = null; busy = true
        scope.launch {
            val res = state.login(name, password)
            busy = false
            if (!res.success) {
                error = res.message.ifBlank { "Invalid username or password." }
            } else if (state.me == null) {
                error = "Sign in did not complete. Try again."
            }
        }
    }

    Column {
        Text("Welcome back!", color = OcText, fontSize = 24.sp, fontWeight = FontWeight.ExtraBold)
        Spacer(Modifier.height(4.dp))
        Text("We're so excited to see you again!", color = OcMuted, fontSize = 14.sp)
        AuthNote(state.authNotice?.takeIf { !showForgot }, error = false)
        Spacer(Modifier.height(18.dp))

        FieldLabel("Email or Username", required = true)
        OcTextField(
            value = username,
            onValueChange = { username = it; error = null },
            placeholder = "Username",
            singleLine = true,
            maxLength = 254,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Text, imeAction = ImeAction.Next),
        )
        Spacer(Modifier.height(14.dp))
        FieldLabel("Password", required = true)
        OcTextField(
            value = password,
            onValueChange = { password = it; error = null },
            placeholder = "Password",
            singleLine = true,
            maxLength = 128,
            visualTransformation = if (showPassword) VisualTransformation.None else PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
            keyboardActions = KeyboardActions(onDone = { submit() }),
            trailingIcon = {
                Box(modifier = Modifier.clickable { showPassword = !showPassword }.padding(8.dp)) {
                    Icon(
                        if (showPassword) Icons.Filled.VisibilityOff else Icons.Filled.Visibility,
                        contentDescription = if (showPassword) "Hide password" else "Show password",
                        tint = OcMuted,
                        modifier = Modifier.size(20.dp),
                    )
                }
            },
        )
        DiscordLink("Forgot your password?", onClick = { showForgot = !showForgot; error = null; info = null }, modifier = Modifier.padding(top = 8.dp))

        AnimatedVisibility(visible = showForgot, enter = fadeIn() + expandVertically(), exit = fadeOut() + shrinkVertically()) {
            Column(Modifier.padding(top = 8.dp)) {
                OcCard(background = OcPanel, padding = 12.dp) {
                    if (forgotStage == 1) {
                        FieldLabel("Username or account email")
                        OcTextField(
                            value = forgotIdent, onValueChange = { forgotIdent = it },
                            placeholder = "username or email", container = OcInput, maxLength = 254,
                        )
                        Spacer(Modifier.height(10.dp))
                        OcButton(
                            text = "Send reset code", onClick = {
                                if (forgotBusy) return@OcButton
                                if (forgotIdent.isBlank()) { error = "Enter your username or email."; return@OcButton }
                                error = null; info = null; forgotBusy = true
                                scope.launch {
                                    val res = state.forgot(forgotIdent.trim())
                                    forgotBusy = false
                                    if (res.success) {
                                        forgotChallenge = res.body.s("challengeId")
                                        info = "Check your email (${res.body.s("maskedEmail", "your inbox")}) for a 6-digit reset code."
                                        forgotStage = 2
                                    } else error = res.message
                                }
                            },
                            loading = forgotBusy, modifier = Modifier.fillMaxWidth(),
                        )
                    } else {
                        FieldLabel("6-digit code from your email")
                        OcTextField(
                            value = forgotCode, onValueChange = { forgotCode = it.filter(Char::isDigit).take(6) },
                            placeholder = "000000", container = OcInput, maxLength = 6,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword, imeAction = ImeAction.Next),
                        )
                        Spacer(Modifier.height(10.dp))
                        FieldLabel("New password (12+ characters)")
                        OcTextField(
                            value = forgotPass, onValueChange = { forgotPass = it },
                            placeholder = "New password", container = OcInput, maxLength = 128,
                            visualTransformation = PasswordVisualTransformation(),
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
                            keyboardActions = KeyboardActions(onDone = {
                                if (!forgotBusy) {
                                    error = null; info = null; forgotBusy = true
                                    scope.launch {
                                        val res = state.resetPassword(forgotChallenge, forgotCode, forgotPass)
                                        forgotBusy = false
                                        if (!res.success) error = res.message
                                    }
                                }
                            }),
                        )
                        Spacer(Modifier.height(10.dp))
                        OcButton(
                            text = "Reset password", onClick = {
                                if (forgotBusy) return@OcButton
                                if (forgotCode.length != 6) { error = "Enter the 6-digit code from your email."; return@OcButton }
                                if (forgotPass.length < 12) { error = "New password must be 12–128 characters."; return@OcButton }
                                error = null; info = null; forgotBusy = true
                                scope.launch {
                                    val res = state.resetPassword(forgotChallenge, forgotCode, forgotPass)
                                    forgotBusy = false
                                    if (!res.success) error = res.message
                                }
                            },
                            loading = forgotBusy, modifier = Modifier.fillMaxWidth(),
                        )
                    }
                }
            }
        }

        AuthNote(info, error = false)
        AuthNote(error)
        Spacer(Modifier.height(16.dp))
        OcButton(text = "Log In", onClick = { submit() }, loading = busy, enabled = !busy, modifier = Modifier.fillMaxWidth(), height = 46.dp)
        Spacer(Modifier.height(14.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Need an account? ", color = OcMuted, fontSize = 13.sp)
            DiscordLink("Register", onClick = onRegister)
        }
        Spacer(Modifier.height(8.dp))
        DiscordLink("Appeal a ban", onClick = { showAppeal = !showAppeal; error = null; info = null }, color = OcMuted, modifier = Modifier.padding(top = 2.dp))
        AnimatedVisibility(visible = showAppeal, enter = fadeIn() + expandVertically(), exit = fadeOut() + shrinkVertically()) {
            OcCard(background = OcPanel, padding = 12.dp, modifier = Modifier.padding(top = 6.dp)) {
                FieldLabel("Banned username")
                OcTextField(value = appealUser, onValueChange = { appealUser = it }, placeholder = "Username", container = OcInput, maxLength = 32)
                Spacer(Modifier.height(8.dp))
                FieldLabel("Why should the owner review your ban?")
                OcTextField(value = appealMessage, onValueChange = { appealMessage = it }, placeholder = "Your message", container = OcInput, maxLength = 1200, singleLine = false, minLines = 3)
                Spacer(Modifier.height(8.dp))
                OcButton(
                    text = "Send appeal", onClick = {
                        if (appealBusy) return@OcButton
                        if (appealUser.isBlank() || appealMessage.isBlank()) { error = "Enter the username and a short message."; return@OcButton }
                        error = null; info = null; appealBusy = true
                        scope.launch {
                            val res = state.appeal(appealUser.trim(), appealMessage.trim())
                            appealBusy = false
                            if (res.success) { info = res.body.s("message", "Your appeal was sent for owner review."); appealMessage = "" }
                            else error = res.message
                        }
                    },
                    loading = appealBusy, modifier = Modifier.fillMaxWidth(),
                )
            }
        }
        Spacer(Modifier.height(10.dp))
        Text(
            "Fast sign-in tip: use Login on my phone in Settings on your other device and scan the QR code to open OpenChat.",
            color = OcMutedDark, fontSize = 11.sp, lineHeight = 16.sp,
        )
    }
}

// ---------- register ----------
@Composable
private fun RegisterForm(state: AppState, onLogin: () -> Unit, onVerify: (String, String) -> Unit) {
    val scope = rememberCoroutineScope()
    var displayName by remember { mutableStateOf("") }
    var username by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var showPassword by remember { mutableStateOf(false) }
    var month by remember { mutableStateOf("") }
    var day by remember { mutableStateOf("") }
    var year by remember { mutableStateOf("") }
    var agree by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    fun submit() {
        if (busy) return
        error = null
        val clean = username.trim()
        if (clean.length < 2 || clean.length > 32) { error = "Username must be 2–32 characters."; return }
        if (!Regex("^[a-zA-Z0-9_.-]+$").matches(clean)) { error = "Username: letters, numbers, dots, dashes, underscores only."; return }
        if (password.length < 12) { error = "Password must be 12–128 characters."; return }
        val m = month.toIntOrNull(); val d = day.toIntOrNull(); val y = year.toIntOrNull()
        if (m == null || d == null || y == null || m !in 1..12 || d !in 1..31 || y !in 1900..Calendar.getInstance().get(Calendar.YEAR)) {
            error = "Enter your date of birth (month, day, year)."; return
        }
        val cal = Calendar.getInstance().apply { set(y, m - 1, d, 0, 0, 0); set(Calendar.MILLISECOND, 0) }
        if (cal.get(Calendar.YEAR) != y || cal.get(Calendar.MONTH) != m - 1 || cal.get(Calendar.DAY_OF_MONTH) != d) {
            error = "Enter a valid date of birth."; return
        }
        val now = Calendar.getInstance()
        var age = now.get(Calendar.YEAR) - y
        if (now.get(Calendar.MONTH) < m - 1 || (now.get(Calendar.MONTH) == m - 1 && now.get(Calendar.DAY_OF_MONTH) < d)) age--
        if (age < 13) { error = "You must be at least 13 years old to use OpenChat."; return }
        if (!agree) { error = "Confirm that you are at least 13 and accept the Terms of Service and Privacy Policy."; return }
        val dob = String.format(java.util.Locale.US, "%04d-%02d-%02d", y, m, d)
        busy = true
        scope.launch {
            val res = state.register(clean, password, email.trim(), displayName.trim(), dob, true)
            busy = false
            if (res.success) {
                if (res.body.b("verificationRequired")) {
                    onVerify(res.body.s("challengeId"), res.body.s("maskedEmail", "your email"))
                } else if (state.me == null) {
                    error = res.message.ifBlank { "Could not create the account." }
                }
            } else {
                error = res.message.ifBlank { "Could not create the account." }
            }
        }
    }

    Column {
        Text("Create an account", color = OcText, fontSize = 24.sp, fontWeight = FontWeight.ExtraBold)
        Spacer(Modifier.height(4.dp))
        Text("It's free and easy — join in seconds.", color = OcMuted, fontSize = 14.sp)
        Spacer(Modifier.height(18.dp))

        FieldLabel("Display Name")
        OcTextField(value = displayName, onValueChange = { displayName = it }, placeholder = "How others see you", maxLength = 32, keyboardOptions = KeyboardOptions(imeAction = ImeAction.Next))
        Spacer(Modifier.height(12.dp))
        FieldLabel("Username", required = true)
        OcTextField(value = username, onValueChange = { username = it; error = null }, placeholder = "Username", maxLength = 32, keyboardOptions = KeyboardOptions(imeAction = ImeAction.Next))
        Spacer(Modifier.height(12.dp))
        FieldLabel("Email (optional)")
        OcTextField(value = email, onValueChange = { email = it; error = null }, placeholder = "you@example.com", maxLength = 254, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next))
        Spacer(Modifier.height(12.dp))
        FieldLabel("Password (12+ characters)", required = true)
        OcTextField(
            value = password, onValueChange = { password = it; error = null }, placeholder = "Password", maxLength = 128,
            visualTransformation = if (showPassword) VisualTransformation.None else PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Next),
            trailingIcon = {
                Box(modifier = Modifier.clickable { showPassword = !showPassword }.padding(8.dp)) {
                    Icon(if (showPassword) Icons.Filled.VisibilityOff else Icons.Filled.Visibility, contentDescription = "Toggle password", tint = OcMuted, modifier = Modifier.size(20.dp))
                }
            },
        )
        Spacer(Modifier.height(12.dp))
        FieldLabel("Date of Birth", required = true)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OcTextField(value = month, onValueChange = { month = it.filter(Char::isDigit).take(2) }, placeholder = "MM", maxLength = 2, modifier = Modifier.weight(1f), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Next))
            OcTextField(value = day, onValueChange = { day = it.filter(Char::isDigit).take(2) }, placeholder = "DD", maxLength = 2, modifier = Modifier.weight(1f), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Next))
            OcTextField(value = year, onValueChange = { year = it.filter(Char::isDigit).take(4) }, placeholder = "YYYY", maxLength = 4, modifier = Modifier.weight(1.3f), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Done))
        }
        Spacer(Modifier.height(12.dp))
        Row(verticalAlignment = Alignment.Top, modifier = Modifier.clickable { agree = !agree }.padding(vertical = 2.dp)) {
            Checkbox(
                checked = agree,
                onCheckedChange = { agree = it; error = null },
                colors = CheckboxDefaults.colors(checkedColor = LocalAccent.current, uncheckedColor = OcMuted, checkmarkColor = Color.White),
                modifier = Modifier.size(30.dp),
            )
            Spacer(Modifier.width(6.dp))
            Text(
                "I am at least 13 years old and I agree to OpenChat's Terms of Service and Privacy Policy.",
                color = OcTextSoft, fontSize = 12.sp, lineHeight = 17.sp, modifier = Modifier.padding(top = 5.dp),
            )
        }
        AuthNote(error)
        Spacer(Modifier.height(14.dp))
        OcButton(text = "Create Account", onClick = { submit() }, loading = busy, enabled = !busy, modifier = Modifier.fillMaxWidth(), height = 46.dp)
        Spacer(Modifier.height(14.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Already have an account? ", color = OcMuted, fontSize = 13.sp)
            DiscordLink("Log in", onClick = onLogin)
        }
    }
}

// ---------- email verification ----------
@Composable
private fun VerifyForm(state: AppState, challengeId: String, maskedEmail: String, onCancel: () -> Unit) {
    val scope = rememberCoroutineScope()
    var code by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var info by remember { mutableStateOf<String?>(null) }
    var currentChallenge by remember { mutableStateOf(challengeId) }
    var currentMasked by remember { mutableStateOf(maskedEmail) }

    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        OpenChatLogo(size = 52.dp, showWordmark = false)
        Spacer(Modifier.height(12.dp))
        Text("Verify your email", color = OcText, fontSize = 22.sp, fontWeight = FontWeight.ExtraBold)
        Spacer(Modifier.height(6.dp))
        Text("Enter the 6-digit code sent to $currentMasked. It expires in 10 minutes.", color = OcMuted, fontSize = 13.sp, textAlign = TextAlign.Center, lineHeight = 19.sp)
        Spacer(Modifier.height(18.dp))
        OcTextField(
            value = code, onValueChange = { code = it.filter(Char::isDigit).take(6); error = null },
            placeholder = "000000", maxLength = 6,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword, imeAction = ImeAction.Done),
            keyboardActions = KeyboardActions(onDone = {
                if (!busy && code.length == 6) {
                    error = null; info = null; busy = true
                    scope.launch {
                        val res = state.verifyCode(currentChallenge, code)
                        busy = false
                        if (!res.success) error = res.message
                    }
                }
            }),
            modifier = Modifier.fillMaxWidth(),
        )
        AuthNote(error)
        AuthNote(info, error = false)
        Spacer(Modifier.height(14.dp))
        OcButton(
            text = "Verify and continue", onClick = {
                if (busy) return@OcButton
                if (!Regex("^\\d{6}$").matches(code)) { error = "Enter the 6-digit code from your email."; return@OcButton }
                error = null; info = null; busy = true
                scope.launch {
                    val res = state.verifyCode(currentChallenge, code)
                    busy = false
                    if (!res.success) error = res.message
                }
            },
            loading = busy, modifier = Modifier.fillMaxWidth(), height = 46.dp,
        )
        Spacer(Modifier.height(10.dp))
        DiscordLink("Continue to OpenChat without code", onClick = {
            if (busy) return@DiscordLink
            error = null; info = null; busy = true
            scope.launch {
                val res = state.skipVerification(currentChallenge)
                busy = false
                if (!res.success) error = res.message
            }
        }, color = OcTextSoft)
        Spacer(Modifier.height(6.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            DiscordLink("Resend code", onClick = {
                if (busy) return@DiscordLink
                error = null; info = null; busy = true
                scope.launch {
                    val res = state.resendCode(currentChallenge)
                    busy = false
                    if (res.success) {
                        val newId = res.body.s("challengeId")
                        if (newId.isNotBlank()) currentChallenge = newId
                        val masked = res.body.s("maskedEmail")
                        if (masked.isNotBlank()) currentMasked = masked
                        info = res.body.s("message", "A new code was sent to $currentMasked.")
                    } else error = res.message
                }
            })
            Text("  ·  ", color = OcMutedDark, fontSize = 13.sp)
            DiscordLink("Cancel", onClick = onCancel, color = OcMuted)
        }
    }
}

// ---------- required password change ----------
@Composable
fun ForcePasswordChangeScreen(state: AppState) {
    val scope = rememberCoroutineScope()
    var current by remember { mutableStateOf("") }
    var next by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(OcBg)
            .imePadding(),
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
                .verticalScroll(rememberScrollState())
                .padding(20.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
        ) {
            Column(Modifier.widthIn(max = 440.dp).fillMaxWidth()) {
                OpenChatLogo(size = 62.dp)
                Spacer(Modifier.height(20.dp))
                OcCard(background = OcBgDeep, padding = 20.dp) {
                    Text("Set a new password", color = OcText, fontSize = 22.sp, fontWeight = FontWeight.ExtraBold)
                    Spacer(Modifier.height(6.dp))
                    Text("Your account needs a new password before you can use OpenChat.", color = OcMuted, fontSize = 13.sp, lineHeight = 19.sp)
                    Spacer(Modifier.height(16.dp))
                    FieldLabel("Current password")
                    OcTextField(value = current, onValueChange = { current = it; error = null }, placeholder = "Current password", visualTransformation = PasswordVisualTransformation(), maxLength = 128)
                    Spacer(Modifier.height(12.dp))
                    FieldLabel("New password (12+ characters)")
                    OcTextField(value = next, onValueChange = { next = it; error = null }, placeholder = "New password", visualTransformation = PasswordVisualTransformation(), maxLength = 128)
                    Spacer(Modifier.height(12.dp))
                    FieldLabel("Confirm new password")
                    OcTextField(value = confirm, onValueChange = { confirm = it; error = null }, placeholder = "Confirm new password", visualTransformation = PasswordVisualTransformation(), maxLength = 128)
                    AuthNote(error)
                    Spacer(Modifier.height(14.dp))
                    OcButton(
                        text = "Save new password", onClick = {
                            if (busy) return@OcButton
                            if (next.length < 12) { error = "New password must be 12–128 characters."; return@OcButton }
                            if (next != confirm) { error = "The new passwords do not match."; return@OcButton }
                            error = null; busy = true
                            scope.launch {
                                val res = state.changePassword(current, next)
                                busy = false
                                if (!res.success) error = res.message.ifBlank { "Could not change your password." }
                            }
                        },
                        loading = busy, modifier = Modifier.fillMaxWidth(), height = 46.dp,
                    )
                    Spacer(Modifier.height(10.dp))
                    OcButton(text = "Log out", onClick = { state.forceLocalLogout() }, kind = OcButtonKind.GHOST, modifier = Modifier.fillMaxWidth())
                }
            }
        }
    }
}
