package app.openchat.mobile.ui

import android.graphics.BitmapFactory
import android.util.Base64
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ChevronRight
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.openchat.mobile.AppState
import app.openchat.mobile.User
import coil.compose.SubcomposeAsyncImage
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

// ---------- small utilities ----------
fun Color.toHexString(): String = String.format("#%06X", 0xFFFFFF and android.graphics.Color.rgb((red * 255).toInt(), (green * 255).toInt(), (blue * 255).toInt()))

fun parseHexColor(value: String?): Color? {
    if (value.isNullOrBlank() || !value.startsWith("#")) return null
    return runCatching { Color(android.graphics.Color.parseColor(value)) }.getOrNull()
}

fun decodeDataImage(dataUrl: String?): ImageBitmap? {
    if (dataUrl.isNullOrBlank()) return null
    return runCatching {
        val comma = dataUrl.indexOf(',')
        if (comma < 0) return null
        val bytes = Base64.decode(dataUrl.substring(comma + 1), Base64.DEFAULT)
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap()
    }.getOrNull()
}

fun avatarColor(seed: String): Color {
    val palette = listOf(
        Color(0xFF5865F2), Color(0xFF3BA55D), Color(0xFFFAA81A), Color(0xFFED4245),
        Color(0xFFEB459E), Color(0xFF9B59B6), Color(0xFF1ABC9C), Color(0xFFE67E22),
        Color(0xFF3498DB), Color(0xFF7C5CFF),
    )
    var hash = 0
    for (ch in seed) hash = hash * 31 + ch.code
    return palette[(hash and 0x7fffffff) % palette.size]
}

fun ringBrush(style: String, accent: Color): Brush? {
    val parsed = parseHexColor(style)
    if (parsed != null) return Brush.sweepGradient(listOf(parsed, parsed.copy(alpha = 0.75f), parsed))
    return when (style) {
        "none", "" -> null
        "rainbow", "aurora" -> Brush.sweepGradient(listOf(Color(0xFFFF5A5F), Color(0xFFFFB400), Color(0xFF3DDC97), Color(0xFF4F8CFF), Color(0xFFB06BFF), Color(0xFFFF5A5F)))
        "gold" -> Brush.sweepGradient(listOf(Color(0xFFFFE082), Color(0xFFFFB300), Color(0xFFFFF3C4), Color(0xFFFFA000), Color(0xFFFFE082)))
        "rose" -> Brush.sweepGradient(listOf(Color(0xFFFF8FB1), Color(0xFFEB459E), Color(0xFFFFC2D6), Color(0xFFEB459E)))
        "ocean" -> Brush.sweepGradient(listOf(Color(0xFF56CCF2), Color(0xFF2F80ED), Color(0xFF8BE9FD), Color(0xFF2F80ED)))
        "neon-pink" -> Brush.sweepGradient(listOf(Color(0xFFFF2DFF), Color(0xFFFF8AF0), Color(0xFFFF2DFF)))
        "neon-green" -> Brush.sweepGradient(listOf(Color(0xFF39FF14), Color(0xFFB6FF9E), Color(0xFF39FF14)))
        "fire" -> Brush.sweepGradient(listOf(Color(0xFFFF3D00), Color(0xFFFFC400), Color(0xFFFF6D00), Color(0xFFFFEA00), Color(0xFFFF3D00)))
        "ice" -> Brush.sweepGradient(listOf(Color(0xFFE0F7FF), Color(0xFF4FC3F7), Color(0xFFB3E5FC), Color(0xFF0288D1), Color(0xFFE0F7FF)))
        "galaxy" -> Brush.sweepGradient(listOf(Color(0xFF7C5CFF), Color(0xFF00D4FF), Color(0xFFFF5CE1), Color(0xFF7C5CFF)))
        "pulse", "dashed" -> Brush.sweepGradient(listOf(accent, accent.copy(alpha = 0.45f), accent))
        else -> null
    }
}

fun statusColor(status: String): Color = when (status) {
    "online" -> OcGreen
    "idle" -> OcYellow
    "dnd" -> OcRed
    else -> OcMutedDark
}

fun formatClock(ts: Long): String = SimpleDateFormat("h:mm a", Locale.getDefault()).format(Date(ts))

fun formatMessageTime(ts: Long): String {
    if (ts <= 0L) return ""
    val now = Calendar.getInstance()
    val then = Calendar.getInstance().apply { timeInMillis = ts }
    val sameYear = now.get(Calendar.YEAR) == then.get(Calendar.YEAR)
    val sameDay = sameYear && now.get(Calendar.DAY_OF_YEAR) == then.get(Calendar.DAY_OF_YEAR)
    val yesterday = sameYear && now.get(Calendar.DAY_OF_YEAR) - then.get(Calendar.DAY_OF_YEAR) == 1
    return when {
        sameDay -> "Today at ${formatClock(ts)}"
        yesterday -> "Yesterday at ${formatClock(ts)}"
        sameYear -> SimpleDateFormat("MMM d 'at' h:mm a", Locale.getDefault()).format(Date(ts))
        else -> SimpleDateFormat("MMM d, yyyy 'at' h:mm a", Locale.getDefault()).format(Date(ts))
    }
}

fun shortTime(ts: Long): String = formatClock(ts)

fun relativeTime(ts: Long): String {
    val diff = System.currentTimeMillis() - ts
    if (diff < 60_000) return "just now"
    if (diff < 3_600_000) return "${diff / 60_000}m ago"
    if (diff < 86_400_000) return "${diff / 3_600_000}h ago"
    if (diff < 604_800_000) return "${diff / 86_400_000}d ago"
    return SimpleDateFormat("MMM d", Locale.getDefault()).format(Date(ts))
}

fun formatDateLong(ts: Long): String {
    if (ts <= 0L) return "Unknown"
    return SimpleDateFormat("MMMM d, yyyy", Locale.getDefault()).format(Date(ts))
}

// ---------- avatar ----------
@Composable
fun Avatar(
    user: User,
    size: Dp = 40.dp,
    showStatus: Boolean = false,
    api: app.openchat.mobile.ApiClient? = null,
    ringStyle: String = user.avatarOutline,
    modifier: Modifier = Modifier,
) {
    val accent = LocalAccent.current
    val brush = ringBrush(ringStyle, accent)
    val outerSize = if (brush != null) size + 8.dp else size
    val url = api?.absoluteUrl(user.avatar)
    Box(modifier = modifier.size(outerSize), contentAlignment = Alignment.Center) {
        Box(
            modifier = Modifier
                .size(outerSize)
                .then(if (brush != null) Modifier.border(2.5.dp, brush, CircleShape) else Modifier)
                .padding(if (brush != null) 4.dp else 0.dp)
                .clip(CircleShape)
                .background(avatarColor(user.username.ifBlank { user.id })),
            contentAlignment = Alignment.Center,
        ) {
            val initial = (user.name.trim().firstOrNull() ?: '?').uppercaseChar().toString()
            if (url != null) {
                SubcomposeAsyncImage(
                    model = url,
                    contentDescription = "${user.name} avatar",
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.matchParentSize(),
                    loading = { Box(Modifier.matchParentSize(), contentAlignment = Alignment.Center) { InitialLetter(initial, size) } },
                    error = { Box(Modifier.matchParentSize(), contentAlignment = Alignment.Center) { InitialLetter(initial, size) } },
                )
            } else {
                InitialLetter(initial, size)
            }
        }
        if (showStatus) {
            Box(
                modifier = Modifier
                    .align(Alignment.BottomEnd)
                    .size((size * 0.34f).coerceAtLeast(12.dp))
                    .clip(CircleShape)
                    .background(OcSidebar)
                    .padding(2.dp)
                    .clip(CircleShape)
                    .background(statusColor(user.status)),
            )
        }
    }
}

@Composable
private fun InitialLetter(letter: String, size: Dp) {
    Text(
        text = letter,
        color = Color.White,
        fontWeight = FontWeight.Bold,
        fontSize = (size.value * 0.42f).sp,
    )
}

// ---------- logo ----------
@Composable
fun OpenChatLogo(size: Dp = 72.dp, showWordmark: Boolean = true) {
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        Box(
            modifier = Modifier
                .size(size)
                .clip(RoundedCornerShape(size * 0.30f))
                .background(Brush.linearGradient(listOf(Color(0xFF7C5CFF), Color(0xFF5865F2), Color(0xFF3B82F6)))),
            contentAlignment = Alignment.Center,
        ) {
            Text("O", color = Color.White, fontWeight = FontWeight.Black, fontSize = (size.value * 0.56f).sp)
        }
        if (showWordmark) {
            Spacer(Modifier.height(14.dp))
            Text("OpenChat", color = OcText, fontWeight = FontWeight.ExtraBold, fontSize = 28.sp, letterSpacing = (-0.5).sp)
        }
    }
}

// ---------- buttons ----------
enum class OcButtonKind { PRIMARY, SECONDARY, GHOST, DANGER, SUCCESS }

@Composable
fun OcButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    loading: Boolean = false,
    kind: OcButtonKind = OcButtonKind.PRIMARY,
    icon: ImageVector? = null,
    height: Dp = 44.dp,
) {
    val accent = LocalAccent.current
    val container = when (kind) {
        OcButtonKind.PRIMARY -> accent
        OcButtonKind.SECONDARY -> OcInput
        OcButtonKind.GHOST -> Color.Transparent
        OcButtonKind.DANGER -> OcRed
        OcButtonKind.SUCCESS -> OcGreen
    }
    val content = when (kind) {
        OcButtonKind.GHOST -> accent
        else -> Color.White
    }
    Button(
        onClick = onClick,
        enabled = enabled && !loading,
        modifier = modifier.height(height),
        shape = RoundedCornerShape(9.dp),
        colors = ButtonDefaults.buttonColors(
            containerColor = container,
            contentColor = content,
            disabledContainerColor = if (kind == OcButtonKind.PRIMARY) accent.copy(alpha = 0.45f) else OcInput.copy(alpha = 0.6f),
            disabledContentColor = content.copy(alpha = 0.6f),
        ),
        contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 16.dp, vertical = 0.dp),
    ) {
        if (loading) {
            CircularProgressIndicator(color = content, strokeWidth = 2.dp, modifier = Modifier.size(18.dp))
            Spacer(Modifier.width(8.dp))
        } else if (icon != null) {
            Icon(icon, contentDescription = null, modifier = Modifier.size(18.dp))
            Spacer(Modifier.width(7.dp))
        }
        Text(text, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
fun IconAction(
    icon: ImageVector,
    contentDescription: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    tint: Color = OcMuted,
    size: Dp = 40.dp,
    iconSize: Dp = 22.dp,
    background: Color = Color.Transparent,
    badge: Int = 0,
) {
    Box(modifier = modifier.size(size), contentAlignment = Alignment.Center) {
        Box(
            modifier = Modifier
                .size(size)
                .clip(CircleShape)
                .background(background)
                .clickable(onClick = onClick),
            contentAlignment = Alignment.Center,
        ) {
            Icon(icon, contentDescription = contentDescription, tint = tint, modifier = Modifier.size(iconSize))
        }
        if (badge > 0) {
            Box(
                modifier = Modifier
                    .align(Alignment.TopEnd)
                    .clip(RoundedCornerShape(8.dp))
                    .background(OcRed)
                    .padding(horizontal = 4.dp, vertical = 1.dp),
            ) {
                Text(if (badge > 99) "99+" else badge.toString(), color = Color.White, fontSize = 9.sp, fontWeight = FontWeight.Bold)
            }
        }
    }
}

@Composable
fun Pill(text: String, modifier: Modifier = Modifier, background: Color = OcInput, color: Color = OcTextSoft) {
    Box(
        modifier = modifier
            .clip(RoundedCornerShape(6.dp))
            .background(background)
            .padding(horizontal = 8.dp, vertical = 3.dp),
    ) {
        Text(text, color = color, fontSize = 10.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.3.sp)
    }
}

@Composable
fun BadgeCount(count: Int, modifier: Modifier = Modifier) {
    if (count <= 0) return
    Box(
        modifier = modifier
            .clip(CircleShape)
            .background(OcRed)
            .padding(horizontal = 5.dp, vertical = 1.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(if (count > 99) "99+" else count.toString(), color = Color.White, fontSize = 10.sp, fontWeight = FontWeight.Bold)
    }
}

// ---------- text fields ----------
@Composable
fun FieldLabel(text: String, required: Boolean = false, modifier: Modifier = Modifier) {
    Row(modifier = modifier.padding(bottom = 6.dp)) {
        Text(text.uppercase(), color = OcMuted, fontSize = 11.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.6.sp)
        if (required) Text(" *", color = OcRed, fontSize = 11.sp, fontWeight = FontWeight.Bold)
    }
}

@Composable
fun OcTextField(
    value: String,
    onValueChange: (String) -> Unit,
    placeholder: String = "",
    modifier: Modifier = Modifier,
    singleLine: Boolean = true,
    maxLength: Int = Int.MAX_VALUE,
    visualTransformation: VisualTransformation = VisualTransformation.None,
    keyboardOptions: KeyboardOptions = KeyboardOptions.Default,
    keyboardActions: KeyboardActions = KeyboardActions.Default,
    leadingIcon: ImageVector? = null,
    trailingIcon: (@Composable () -> Unit)? = null,
    container: Color = OcInputDark,
    minLines: Int = 1,
    textSize: TextUnit = 15.sp,
    enabled: Boolean = true,
) {
    val accent = LocalAccent.current
    OutlinedTextField(
        value = value,
        onValueChange = { if (it.length <= maxLength) onValueChange(it) },
        modifier = modifier.fillMaxWidth(),
        enabled = enabled,
        placeholder = { Text(placeholder, color = OcMutedDark, fontSize = textSize) },
        singleLine = singleLine,
        minLines = minLines,
        textStyle = TextStyle(color = OcText, fontSize = textSize, lineHeight = (textSize.value * 1.35f).sp),
        visualTransformation = visualTransformation,
        keyboardOptions = keyboardOptions,
        keyboardActions = keyboardActions,
        leadingIcon = leadingIcon?.let { { Icon(it, contentDescription = null, tint = OcMuted, modifier = Modifier.size(20.dp)) } },
        trailingIcon = trailingIcon,
        shape = RoundedCornerShape(8.dp),
        colors = OutlinedTextFieldDefaults.colors(
            focusedTextColor = OcText,
            unfocusedTextColor = OcText,
            disabledTextColor = OcMuted,
            cursorColor = OcText,
            focusedContainerColor = container,
            unfocusedContainerColor = container,
            disabledContainerColor = container.copy(alpha = 0.6f),
            focusedBorderColor = accent,
            unfocusedBorderColor = Color.Transparent,
            disabledBorderColor = Color.Transparent,
            focusedPlaceholderColor = OcMutedDark,
            unfocusedPlaceholderColor = OcMutedDark,
        ),
    )
}

// ---------- surfaces ----------
@Composable
fun OcCard(
    modifier: Modifier = Modifier,
    background: Color = OcBgDeep,
    border: Color = OcLineSoft,
    padding: Dp = 16.dp,
    content: @Composable () -> Unit,
) {
    Column(
        modifier = modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(background)
            .border(BorderStroke(1.dp, border), RoundedCornerShape(12.dp))
            .padding(padding),
    ) { content() }
}

@Composable
fun SettingsRow(
    icon: ImageVector,
    title: String,
    subtitle: String? = null,
    onClick: () -> Unit,
    tint: Color = OcTextSoft,
    trailing: (@Composable () -> Unit)? = null,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            modifier = Modifier
                .size(38.dp)
                .clip(RoundedCornerShape(10.dp))
                .background(OcInput),
            contentAlignment = Alignment.Center,
        ) { Icon(icon, contentDescription = null, tint = tint, modifier = Modifier.size(20.dp)) }
        Spacer(Modifier.width(13.dp))
        Column(Modifier.weight(1f)) {
            Text(title, color = OcText, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
            if (!subtitle.isNullOrBlank()) {
                Text(subtitle, color = OcMuted, fontSize = 12.sp, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 1.dp))
            }
        }
        if (trailing != null) trailing() else Icon(Icons.Filled.ChevronRight, contentDescription = null, tint = OcMutedDark)
    }
}

@Composable
fun DividerLine(modifier: Modifier = Modifier, color: Color = OcLineSoft) {
    Box(modifier.fillMaxWidth().height(1.dp).background(color))
}

// ---------- toast ----------
@Composable
fun ToastHost(state: AppState) {
    val message = state.toast
    Box(modifier = Modifier.fillMaxWidth(), contentAlignment = Alignment.BottomCenter) {
        AnimatedVisibility(
            visible = message != null,
            enter = fadeIn() + slideInVertically { it / 2 },
            exit = fadeOut() + slideOutVertically { it / 2 },
        ) {
            Box(
                modifier = Modifier
                    .padding(horizontal = 18.dp, vertical = 86.dp)
                    .clip(RoundedCornerShape(10.dp))
                    .background(Color(0xFF111214))
                    .border(1.dp, OcLine, RoundedCornerShape(10.dp))
                    .clickable(
                        interactionSource = remember { MutableInteractionSource() },
                        indication = null,
                    ) { state.dismissToast() }
                    .padding(horizontal = 16.dp, vertical = 12.dp),
            ) {
                Text(message.orEmpty(), color = OcText, fontSize = 13.sp, fontWeight = FontWeight.Medium)
            }
        }
    }
}

// ---------- empty state ----------
@Composable
fun EmptyState(icon: ImageVector, title: String, copy: String, modifier: Modifier = Modifier) {
    Column(
        modifier = modifier.fillMaxWidth().padding(32.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Icon(icon, contentDescription = null, tint = OcMutedDark, modifier = Modifier.size(52.dp))
        Spacer(Modifier.height(14.dp))
        Text(title, color = OcText, fontSize = 17.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(6.dp))
        Text(copy, color = OcMuted, fontSize = 13.sp, textAlign = androidx.compose.ui.text.style.TextAlign.Center, lineHeight = 19.sp)
    }
}

@Composable
fun LoadingRow(text: String = "Loading…") {
    Row(
        modifier = Modifier.fillMaxWidth().padding(24.dp),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        CircularProgressIndicator(color = LocalAccent.current, strokeWidth = 2.dp, modifier = Modifier.size(20.dp))
        Spacer(Modifier.width(10.dp))
        Text(text, color = OcMuted, fontSize = 13.sp)
    }
}

@Composable
fun SoftIconButton(icon: ImageVector, contentDescription: String, onClick: () -> Unit, tint: Color = OcMuted, background: Color = Color.Transparent) {
    Box(
        modifier = Modifier
            .size(38.dp)
            .clip(CircleShape)
            .background(background)
            .clickable(onClick = onClick),
        contentAlignment = Alignment.Center,
    ) { Icon(icon, contentDescription = contentDescription, tint = tint, modifier = Modifier.size(21.dp)) }
}

@Composable
fun AlphaBox(alpha: Float, modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    val animated by animateFloatAsState(targetValue = alpha, label = "alpha")
    Box(modifier.alpha(animated)) { content() }
}
