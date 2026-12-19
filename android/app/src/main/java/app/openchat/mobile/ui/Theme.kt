package app.openchat.mobile.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.ui.graphics.Color

// Discord-reference dark palette for the phone interface.
val OcBg = Color(0xFF313338)
val OcBgDeep = Color(0xFF2B2D31)
val OcRail = Color(0xFF1E1F22)
val OcRailDark = Color(0xFF111214)
val OcSidebar = Color(0xFF2B2D31)
val OcPanel = Color(0xFF232428)
val OcInput = Color(0xFF383A40)
val OcInputDark = Color(0xFF1E1F22)
val OcLine = Color(0xFF3F4147)
val OcLineSoft = Color(0xFF2E3035)
val OcText = Color(0xFFF2F3F5)
val OcTextSoft = Color(0xFFDBDEE1)
val OcMuted = Color(0xFF949BA4)
val OcMutedDark = Color(0xFF80848E)
val OcBlurple = Color(0xFF5865F2)
val OcBlurpleDark = Color(0xFF4752C4)
val OcGreen = Color(0xFF23A55A)
val OcYellow = Color(0xFFF0B232)
val OcRed = Color(0xFFF23F43)
val OcOrange = Color(0xFFF97316)
val OcLink = Color(0xFF00A8FC)
val OcMention = Color(0xFF3C4270)

val AccentPalette = listOf(
    "Blurple" to Color(0xFF5865F2),
    "OpenChat" to Color(0xFF7C5CFF),
    "Ocean" to Color(0xFF4F8CFF),
    "Green" to Color(0xFF23A55A),
    "Crimson" to Color(0xFFF23F43),
    "Gold" to Color(0xFFF0B232),
    "Rose" to Color(0xFFEB459E),
    "Orange" to Color(0xFFF97316),
)

val LocalAccent = compositionLocalOf { OcBlurple }
val LocalAnimations = compositionLocalOf { true }

private val OcColorScheme = darkColorScheme(
    primary = OcBlurple,
    onPrimary = Color.White,
    secondary = OcBlurple,
    onSecondary = Color.White,
    background = OcBg,
    onBackground = OcText,
    surface = OcSidebar,
    onSurface = OcText,
    surfaceVariant = OcPanel,
    onSurfaceVariant = OcTextSoft,
    outline = OcLine,
    error = OcRed,
    onError = Color.White,
)

@Composable
fun OpenChatTheme(accent: Color = OcBlurple, animations: Boolean = true, content: @Composable () -> Unit) {
    androidx.compose.runtime.CompositionLocalProvider(
        LocalAccent provides accent,
        LocalAnimations provides animations,
    ) {
        MaterialTheme(colorScheme = OcColorScheme.copy(primary = accent), content = content)
    }
}
