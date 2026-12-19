package app.openchat.mobile

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.openchat.mobile.ui.AuthScreen
import app.openchat.mobile.ui.ForcePasswordChangeScreen
import app.openchat.mobile.ui.LocalAccent
import app.openchat.mobile.ui.MainScreen
import app.openchat.mobile.ui.OcBg
import app.openchat.mobile.ui.OpenChatLogo
import app.openchat.mobile.ui.OpenChatTheme
import app.openchat.mobile.ui.ToastHost

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
        )
        setContent {
            val context = LocalContext.current
            val state = remember { AppState(context.applicationContext) }
            OpenChatTheme(accent = state.accentColor, animations = state.animationsEnabled) {
                Box(modifier = Modifier.fillMaxSize().background(OcBg)) {
                    val screen = when {
                        state.booting -> "boot"
                        state.me == null -> "auth"
                        state.needsPasswordChange -> "password"
                        else -> "main"
                    }
                    AnimatedContent(
                        targetState = screen,
                        transitionSpec = { fadeIn(tween(220)) togetherWith fadeOut(tween(150)) },
                        label = "root-screen",
                    ) { current ->
                        when (current) {
                            "boot" -> SplashScreen()
                            "auth" -> AuthScreen(state)
                            "password" -> ForcePasswordChangeScreen(state)
                            else -> MainScreen(state)
                        }
                    }
                    ToastHost(state)
                }
            }
        }
    }
}

@Composable
private fun SplashScreen() {
    Column(
        modifier = Modifier.fillMaxSize().background(OcBg),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        OpenChatLogo(size = 78.dp)
        Spacer(Modifier.height(22.dp))
        CircularProgressIndicator(color = LocalAccent.current, strokeWidth = 2.5.dp, modifier = Modifier.size(24.dp))
        Spacer(Modifier.height(12.dp))
        Text("Connecting to OpenChat…", color = app.openchat.mobile.ui.OcMuted, fontSize = 13.sp, fontWeight = FontWeight.Medium)
    }
}
