package com.fftour.smssync

import android.Manifest
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.BatteryChargingFull
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.CloudDone
import androidx.compose.material.icons.rounded.CloudQueue
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.Key
import androidx.compose.material.icons.rounded.Logout
import androidx.compose.material.icons.rounded.NotificationsActive
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Security
import androidx.compose.material.icons.rounded.Sms
import androidx.compose.material.icons.rounded.Visibility
import androidx.compose.material.icons.rounded.VisibilityOff
import androidx.compose.material.icons.rounded.WarningAmber
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

private val BgObsidian = Color(0xFF040907)
private val CardGlass = Color(0xFF0A1612)
private val CardGlassSoft = Color(0xFF0F201A)
private val EmeraldPrimary = Color(0xFF10B981)
private val EmeraldBright = Color(0xFF34D399)
private val CyanAccent = Color(0xFF22D3EE)
private val GoldAccent = Color(0xFFFBBF24)
private val BkashPink = Color(0xFFE2136E)
private val NagadOrange = Color(0xFFF97316)
private val RocketPurple = Color(0xFFA855F7)
private val DangerRed = Color(0xFFEF4444)
private val TextMuted = Color(0xFF8FB5A6)
private val BorderSubtle = Color(0xFF1B3A2F)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        FirebaseProvider.ensureInitialized(this)
        LocalSyncStore.ensureLoaded(this)

        setContent {
            MaterialTheme(
                colorScheme = darkColorScheme(
                    primary = EmeraldPrimary,
                    background = BgObsidian,
                    surface = CardGlass,
                    onPrimary = BgObsidian,
                    onBackground = Color.White,
                    onSurface = Color.White
                )
            ) {
                Surface(modifier = Modifier.fillMaxSize(), color = BgObsidian) {
                    SmsSyncRootScreen()
                }
            }
        }
    }
}

@Composable
private fun SmsSyncRootScreen() {
    val context = LocalContext.current
    val settings by LocalSyncStore.settingsFlow.collectAsState()
    var loggedInUser by remember { mutableStateOf(FirebaseProvider.auth(context).currentUser) }
    var activeUsername by remember { mutableStateOf(settings.cachedUsername) }

    LaunchedEffect(loggedInUser?.uid) {
        if (loggedInUser != null) {
            if (LocalSyncStore.getSettings(context).syncEnabled) {
                runCatching { SyncForegroundService.start(context) }
            }
            FirestoreSyncRepository.flushQueue(context)
        } else {
            runCatching { SyncForegroundService.stop(context) }
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(
                Brush.verticalGradient(
                    colors = listOf(Color(0xFF071A13), BgObsidian, Color(0xFF030706))
                )
            )
    ) {
        if (loggedInUser == null) {
            LoginScreen(
                onSignedIn = { username ->
                    activeUsername = username
                    loggedInUser = FirebaseProvider.auth(context).currentUser
                }
            )
        } else {
            DashboardScreen(
                username = activeUsername.ifBlank { loggedInUser?.email ?: "Agent" },
                onSignOut = {
                    FirestoreSyncRepository.signOut(context)
                    loggedInUser = null
                }
            )
        }
    }
}

@Composable
private fun LoginScreen(onSignedIn: (String) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var username by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var showPassword by remember { mutableStateOf(false) }
    var loading by remember { mutableStateOf(false) }
    var errorMsg by remember { mutableStateOf<String?>(null) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 24.dp, vertical = 32.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center
    ) {
        // Crest Badge
        Box(
            modifier = Modifier
                .size(84.dp)
                .clip(RoundedCornerShape(24.dp))
                .background(
                    Brush.linearGradient(
                        listOf(Color(0xFF0D2E22), Color(0xFF061610))
                    )
                )
                .border(1.5.dp, EmeraldPrimary.copy(alpha = 0.65f), RoundedCornerShape(24.dp)),
            contentAlignment = Alignment.Center
        ) {
            Icon(
                imageVector = Icons.Rounded.Security,
                contentDescription = "FF TOUR SMS Sync",
                tint = EmeraldBright,
                modifier = Modifier.size(42.dp)
            )
        }

        Spacer(modifier = Modifier.height(18.dp))

        Text(
            text = "FF TOUR SMS SYNC",
            color = Color.White,
            fontSize = 24.sp,
            fontWeight = FontWeight.Black,
            letterSpacing = 1.5.sp
        )
        Spacer(modifier = Modifier.height(4.dp))
        Text(
            text = "Admin Payment Bridge · Direct Firebase Sync",
            color = TextMuted,
            fontSize = 12.sp,
            fontWeight = FontWeight.Medium
        )

        Spacer(modifier = Modifier.height(28.dp))

        // Glass Login Card
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(26.dp))
                .background(CardGlass.copy(alpha = 0.94f))
                .border(1.dp, EmeraldPrimary.copy(alpha = 0.30f), RoundedCornerShape(26.dp))
                .padding(22.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            Text(
                text = "Authorized Login",
                color = EmeraldBright,
                fontSize = 15.sp,
                fontWeight = FontWeight.ExtraBold
            )
            Text(
                text = "FF TOUR Admin Panel-এ তৈরি করা আপনার Sync Username ও Password দিয়ে লগইন করুন।",
                color = TextMuted,
                fontSize = 12.sp,
                lineHeight = 18.sp
            )

            OutlinedTextField(
                value = username,
                onValueChange = {
                    username = it.trim().lowercase()
                    errorMsg = null
                },
                label = { Text("Username") },
                placeholder = { Text("7xsaiful") },
                leadingIcon = {
                    Icon(Icons.Rounded.Person, contentDescription = null, tint = EmeraldBright)
                },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(14.dp),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = EmeraldPrimary,
                    unfocusedBorderColor = BorderSubtle,
                    focusedLabelColor = EmeraldBright,
                    cursorColor = EmeraldBright,
                    focusedContainerColor = BgObsidian,
                    unfocusedContainerColor = BgObsidian
                )
            )

            OutlinedTextField(
                value = password,
                onValueChange = {
                    password = it
                    errorMsg = null
                },
                label = { Text("Password") },
                placeholder = { Text("Enter password") },
                leadingIcon = {
                    Icon(Icons.Rounded.Key, contentDescription = null, tint = GoldAccent)
                },
                trailingIcon = {
                    IconButton(onClick = { showPassword = !showPassword }) {
                        Icon(
                            imageVector = if (showPassword) Icons.Rounded.VisibilityOff else Icons.Rounded.Visibility,
                            contentDescription = "Toggle password",
                            tint = TextMuted
                        )
                    }
                },
                singleLine = true,
                visualTransformation = if (showPassword) VisualTransformation.None else PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(14.dp),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = EmeraldPrimary,
                    unfocusedBorderColor = BorderSubtle,
                    focusedLabelColor = EmeraldBright,
                    cursorColor = EmeraldBright,
                    focusedContainerColor = BgObsidian,
                    unfocusedContainerColor = BgObsidian
                )
            )

            if (errorMsg != null) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(DangerRed.copy(alpha = 0.14f))
                        .border(1.dp, DangerRed.copy(alpha = 0.4f), RoundedCornerShape(12.dp))
                        .padding(horizontal = 12.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Icon(
                        Icons.Rounded.WarningAmber,
                        contentDescription = null,
                        tint = DangerRed,
                        modifier = Modifier.size(18.dp)
                    )
                    Text(text = errorMsg!!, color = Color(0xFFFCA5A5), fontSize = 12.sp)
                }
            }

            Button(
                onClick = {
                    loading = true
                    errorMsg = null
                    scope.launch {
                        when (val out = FirestoreSyncRepository.signInWithUsername(context, username, password)) {
                            is SignInOutcome.Success -> onSignedIn(out.username)
                            is SignInOutcome.Failure -> errorMsg = out.message
                        }
                        loading = false
                    }
                },
                enabled = !loading && username.isNotBlank() && password.isNotBlank(),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(52.dp),
                shape = RoundedCornerShape(14.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = EmeraldPrimary,
                    contentColor = BgObsidian
                )
            ) {
                if (loading) {
                    CircularProgressIndicator(
                        color = BgObsidian,
                        strokeWidth = 2.5.dp,
                        modifier = Modifier.size(20.dp)
                    )
                } else {
                    Text(
                        text = "SECURE LOGIN",
                        fontWeight = FontWeight.Black,
                        fontSize = 14.sp,
                        letterSpacing = 0.8.sp
                    )
                }
            }
        }

        Spacer(modifier = Modifier.height(18.dp))
        Text(
            text = "Only authorized SMS Sync accounts can push payment receipts.",
            color = TextMuted.copy(alpha = 0.7f),
            fontSize = 11.sp
        )
    }
}

@Composable
private fun DashboardScreen(username: String, onSignOut: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    val settings by LocalSyncStore.settingsFlow.collectAsState()
    val history by LocalSyncStore.historyFlow.collectAsState()
    val queueCount by LocalSyncStore.queueCountFlow.collectAsState()

    var hasSmsPerm by remember { mutableStateOf(checkSmsPermission(context)) }
    var hasNotifAccess by remember { mutableStateOf(checkNotificationListenerEnabled(context)) }
    var hasBatteryUnrestricted by remember { mutableStateOf(checkBatteryOptimizationIgnored(context)) }
    var showTestDialog by remember { mutableStateOf(false) }
    var syncingQueue by remember { mutableStateOf(false) }
    var toastMsg by remember { mutableStateOf<String?>(null) }

    val smsPermLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) {
        hasSmsPerm = checkSmsPermission(context)
    }

    val notifPermLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { }

    LaunchedEffect(Unit) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                notifPermLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
        }
    }

    val syncedToday = remember(history) { LocalSyncStore.countSyncedToday(history) }

    val pulseTransition = rememberInfiniteTransition(label = "live_pulse")
    val pulseScale by pulseTransition.animateFloat(
        initialValue = 0.85f,
        targetValue = 1.2f,
        animationSpec = infiniteRepeatable(
            animation = tween(900, easing = FastOutSlowInEasing),
            repeatMode = RepeatMode.Reverse
        ),
        label = "scale"
    )

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            Spacer(modifier = Modifier.height(14.dp))
            // Top Header
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column {
                    Text(
                        text = "FF TOUR SMS SYNC",
                        color = Color.White,
                        fontSize = 19.sp,
                        fontWeight = FontWeight.Black,
                        letterSpacing = 0.8.sp
                    )
                    Text(
                        text = "Signed in as @$username",
                        color = EmeraldBright,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    IconButton(
                        onClick = {
                            hasSmsPerm = checkSmsPermission(context)
                            hasNotifAccess = checkNotificationListenerEnabled(context)
                            hasBatteryUnrestricted = checkBatteryOptimizationIgnored(context)
                            syncingQueue = true
                            scope.launch {
                                val count = FirestoreSyncRepository.flushQueue(context)
                                toastMsg = if (count > 0) "$count টি কিউ পেমেন্ট সিঙ্ক হয়েছে!" else "সব কিছু আপ-টু-ডেট আছে।"
                                syncingQueue = false
                            }
                        },
                        modifier = Modifier
                            .size(40.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .background(CardGlassSoft)
                            .border(1.dp, BorderSubtle, RoundedCornerShape(12.dp))
                    ) {
                        if (syncingQueue) {
                            CircularProgressIndicator(
                                color = EmeraldBright,
                                strokeWidth = 2.dp,
                                modifier = Modifier.size(18.dp)
                            )
                        } else {
                            Icon(Icons.Rounded.Refresh, contentDescription = "Refresh", tint = EmeraldBright)
                        }
                    }

                    IconButton(
                        onClick = onSignOut,
                        modifier = Modifier
                            .size(40.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .background(DangerRed.copy(alpha = 0.12f))
                            .border(1.dp, DangerRed.copy(alpha = 0.35f), RoundedCornerShape(12.dp))
                    ) {
                        Icon(Icons.Rounded.Logout, contentDescription = "Logout", tint = DangerRed)
                    }
                }
            }
        }

        if (toastMsg != null) {
            item {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(EmeraldPrimary.copy(alpha = 0.16f))
                        .border(1.dp, EmeraldPrimary.copy(alpha = 0.45f), RoundedCornerShape(12.dp))
                        .padding(horizontal = 12.dp, vertical = 8.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(toastMsg!!, color = EmeraldBright, fontSize = 12.sp, modifier = Modifier.weight(1f))
                    IconButton(onClick = { toastMsg = null }, modifier = Modifier.size(24.dp)) {
                        Icon(Icons.Rounded.Close, contentDescription = "Close", tint = EmeraldBright, modifier = Modifier.size(16.dp))
                    }
                }
            }
        }

        // Live Hero Status Card
        item {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(22.dp))
                    .background(
                        Brush.linearGradient(
                            if (settings.syncEnabled) {
                                listOf(Color(0xFF0E3325), Color(0xFF091B15))
                            } else {
                                listOf(Color(0xFF2B2110), Color(0xFF14110A))
                            }
                        )
                    )
                    .border(
                        1.2.dp,
                        if (settings.syncEnabled) EmeraldPrimary.copy(alpha = 0.5f) else GoldAccent.copy(alpha = 0.45f),
                        RoundedCornerShape(22.dp)
                    )
                    .padding(18.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Box(
                            modifier = Modifier
                                .size(12.dp)
                                .scale(if (settings.syncEnabled) pulseScale else 1f)
                                .clip(CircleShape)
                                .background(if (settings.syncEnabled) EmeraldBright else GoldAccent)
                        )
                        Text(
                            text = if (settings.syncEnabled) "AUTO-SYNC ACTIVE" else "SYNC PAUSED",
                            color = if (settings.syncEnabled) EmeraldBright else GoldAccent,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Black,
                            letterSpacing = 1.sp
                        )
                    }
                    Switch(
                        checked = settings.syncEnabled,
                        onCheckedChange = { enabled ->
                            LocalSyncStore.updateSettings(context) { it.copy(syncEnabled = enabled) }
                            if (enabled) {
                                runCatching { SyncForegroundService.start(context) }
                            } else {
                                runCatching { SyncForegroundService.stop(context) }
                            }
                        },
                        colors = SwitchDefaults.colors(
                            checkedThumbColor = BgObsidian,
                            checkedTrackColor = EmeraldBright,
                            uncheckedThumbColor = Color.White,
                            uncheckedTrackColor = Color(0xFF334155)
                        )
                    )
                }

                Text(
                    text = if (settings.syncEnabled) {
                        "পেমেন্ট SMS আসা মাত্রই সরাসরি Firebase Firestore-এ সেভ হয়ে প্লেয়ারের ডিপোজিট অটো-ভেরিফাই হবে।"
                    } else {
                        "সিঙ্ক সাময়িকভাবে বন্ধ আছে। নতুন SMS পাঠাতে উপরের সুইচটি চালু করুন।"
                    },
                    color = Color.White.copy(alpha = 0.85f),
                    fontSize = 12.sp,
                    lineHeight = 18.sp
                )

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(
                        onClick = { showTestDialog = true },
                        shape = RoundedCornerShape(12.dp),
                        border = BorderStroke(1.dp, CyanAccent.copy(alpha = 0.55f)),
                        modifier = Modifier.weight(1f)
                    ) {
                        Text("Test SMS", color = CyanAccent, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                    }
                    Button(
                        onClick = {
                            syncingQueue = true
                            scope.launch {
                                val count = FirestoreSyncRepository.flushQueue(context)
                                toastMsg = if (count > 0) "$count টি পেন্ডিং পেমেন্ট সিঙ্ক হয়েছে!" else "কোনো পেন্ডিং কিউ নেই।"
                                syncingQueue = false
                            }
                        },
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = GoldAccent,
                            contentColor = BgObsidian
                        ),
                        modifier = Modifier.weight(1f)
                    ) {
                        Text(
                            if (queueCount > 0) "Retry Queue ($queueCount)" else "Queue Clear",
                            fontWeight = FontWeight.ExtraBold,
                            fontSize = 12.sp
                        )
                    }
                }
            }
        }

        // KPI Stats Row
        item {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                StatCard("TODAY", syncedToday.toString(), EmeraldBright, Modifier.weight(1f))
                StatCard("TOTAL", settings.totalSyncedCount.toString(), CyanAccent, Modifier.weight(1f))
                StatCard("QUEUE", queueCount.toString(), if (queueCount > 0) GoldAccent else TextMuted, Modifier.weight(1f))
            }
        }

        // Channel Filter Toggles
        item {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                ChannelPill("bKash", settings.allowBkash, BkashPink, Modifier.weight(1f)) {
                    LocalSyncStore.updateSettings(context) { it.copy(allowBkash = !it.allowBkash) }
                }
                ChannelPill("Nagad", settings.allowNagad, NagadOrange, Modifier.weight(1f)) {
                    LocalSyncStore.updateSettings(context) { it.copy(allowNagad = !it.allowNagad) }
                }
                ChannelPill("Rocket", settings.allowRocket, RocketPurple, Modifier.weight(1f)) {
                    LocalSyncStore.updateSettings(context) { it.copy(allowRocket = !it.allowRocket) }
                }
            }
        }

        // Permissions Checklist
        item {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(18.dp))
                    .background(CardGlass)
                    .border(1.dp, BorderSubtle, RoundedCornerShape(18.dp))
                    .padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Text("Device Permissions", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 13.sp)

                PermissionRow(
                    icon = Icons.Rounded.Sms,
                    title = "SMS Read & Receive",
                    subtitle = "ইনকামিং bKash/Nagad/Rocket SMS ধরার জন্য",
                    granted = hasSmsPerm,
                    onClick = {
                        smsPermLauncher.launch(
                            arrayOf(Manifest.permission.RECEIVE_SMS, Manifest.permission.READ_SMS)
                        )
                    }
                )
                PermissionRow(
                    icon = Icons.Rounded.NotificationsActive,
                    title = "Notification Listener (Backup)",
                    subtitle = "SMS ব্লক হলে নোটিফিকেশন থেকে ব্যাকআপ সিঙ্ক",
                    granted = hasNotifAccess,
                    onClick = {
                        runCatching {
                            context.startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
                        }
                    }
                )
                PermissionRow(
                    icon = Icons.Rounded.BatteryChargingFull,
                    title = "Unrestricted Battery",
                    subtitle = "স্ক্রিন লক থাকলেও ২৪/৭ ব্যাকগ্রাউন্ডে চালু থাকবে",
                    granted = hasBatteryUnrestricted,
                    onClick = {
                        runCatching {
                            val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                                data = Uri.parse("package:${context.packageName}")
                            }
                            context.startActivity(intent)
                        }
                    }
                )
            }
        }

        // History Section Header
        item {
            Row(
                modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = "Live Sync History (${history.size})",
                    color = Color.White,
                    fontWeight = FontWeight.Bold,
                    fontSize = 14.sp
                )
                if (history.isNotEmpty()) {
                    TextButton(onClick = { LocalSyncStore.clearHistory(context) }) {
                        Icon(
                            Icons.Rounded.DeleteOutline,
                            contentDescription = "Clear",
                            tint = TextMuted,
                            modifier = Modifier.size(16.dp)
                        )
                        Spacer(modifier = Modifier.width(4.dp))
                        Text("Clear", color = TextMuted, fontSize = 12.sp)
                    }
                }
            }
        }

        if (history.isEmpty()) {
            item {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(18.dp))
                        .background(CardGlass)
                        .border(1.dp, BorderSubtle, RoundedCornerShape(18.dp))
                        .padding(28.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        text = "এখনো কোনো পেমেন্ট SMS সিঙ্ক হয়নি।\nটেস্ট করতে উপরে 'Test SMS' চাপুন।",
                        color = TextMuted,
                        fontSize = 12.sp
                    )
                }
            }
        } else {
            items(history, key = { "${it.trxKey}_${it.timestampMs}" }) { entry ->
                HistoryCard(entry)
            }
        }

        item { Spacer(modifier = Modifier.height(24.dp)) }
    }

    if (showTestDialog) {
        TestSmsDialog(
            onDismiss = { showTestDialog = false },
            onSubmit = { raw ->
                showTestDialog = false
                val parsed = PaymentSmsParser.parse(raw, "bKash")
                if (parsed is ParseResult.Ignored) {
                    toastMsg = "Skipped: ${parsed.reason}"
                } else if (parsed is ParseResult.Success) {
                    scope.launch {
                        val out = FirestoreSyncRepository.pushPayment(context, parsed.payment)
                        toastMsg = when (out) {
                            is PushOutcome.Synced -> "সিঙ্ক সফল! TrxID: ${out.trxKey}"
                            is PushOutcome.Duplicate -> "আগেই সিঙ্ক আছে: ${out.trxKey}"
                            is PushOutcome.Queued -> "কিউতে সেভ হয়েছে (${out.reason})"
                        }
                    }
                }
            }
        )
    }
}

@Composable
private fun StatCard(label: String, value: String, accent: Color, modifier: Modifier = Modifier) {
    Column(
        modifier = modifier
            .clip(RoundedCornerShape(16.dp))
            .background(CardGlass)
            .border(1.dp, accent.copy(alpha = 0.25f), RoundedCornerShape(16.dp))
            .padding(vertical = 12.dp, horizontal = 10.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Text(text = value, color = accent, fontSize = 20.sp, fontWeight = FontWeight.Black)
        Spacer(modifier = Modifier.height(2.dp))
        Text(text = label, color = TextMuted, fontSize = 10.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.8.sp)
    }
}

@Composable
private fun ChannelPill(
    label: String,
    active: Boolean,
    accent: Color,
    modifier: Modifier = Modifier,
    onClick: () -> Unit
) {
    Row(
        modifier = modifier
            .clip(RoundedCornerShape(12.dp))
            .background(if (active) accent.copy(alpha = 0.16f) else CardGlass)
            .border(1.dp, if (active) accent.copy(alpha = 0.65f) else BorderSubtle, RoundedCornerShape(12.dp))
            .clickable { onClick() }
            .padding(vertical = 10.dp, horizontal = 8.dp),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Box(
            modifier = Modifier
                .size(8.dp)
                .clip(CircleShape)
                .background(if (active) accent else Color(0xFF475569))
        )
        Spacer(modifier = Modifier.width(6.dp))
        Text(
            text = label,
            color = if (active) Color.White else TextMuted,
            fontSize = 12.sp,
            fontWeight = FontWeight.Bold
        )
    }
}

@Composable
private fun PermissionRow(
    icon: ImageVector,
    title: String,
    subtitle: String,
    granted: Boolean,
    onClick: () -> Unit
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(CardGlassSoft)
            .border(
                1.dp,
                if (granted) EmeraldPrimary.copy(alpha = 0.35f) else GoldAccent.copy(alpha = 0.35f),
                RoundedCornerShape(12.dp)
            )
            .clickable { onClick() }
            .padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            tint = if (granted) EmeraldBright else GoldAccent,
            modifier = Modifier.size(20.dp)
        )
        Column(modifier = Modifier.weight(1f)) {
            Text(title, color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold)
            Text(subtitle, color = TextMuted, fontSize = 10.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Icon(
            imageVector = if (granted) Icons.Rounded.CheckCircle else Icons.Rounded.WarningAmber,
            contentDescription = null,
            tint = if (granted) EmeraldBright else GoldAccent,
            modifier = Modifier.size(18.dp)
        )
    }
}

@Composable
private fun HistoryCard(entry: SyncHistoryItem) {
    val methodColor = when (entry.method.lowercase(Locale.US)) {
        "bkash" -> BkashPink
        "nagad" -> NagadOrange
        "rocket" -> RocketPurple
        else -> CyanAccent
    }
    val statusColor = when (entry.status) {
        SyncEntryStatus.SYNCED -> EmeraldBright
        SyncEntryStatus.DUPLICATE -> CyanAccent
        SyncEntryStatus.QUEUED -> GoldAccent
        SyncEntryStatus.FAILED -> DangerRed
    }
    val timeStr = remember(entry.timestampMs) {
        SimpleDateFormat("dd MMM, hh:mm a", Locale.US).format(Date(entry.timestampMs))
    }

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(CardGlass)
            .border(1.dp, BorderSubtle, RoundedCornerShape(16.dp))
            .padding(14.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Box(
            modifier = Modifier
                .size(40.dp)
                .clip(RoundedCornerShape(12.dp))
                .background(methodColor.copy(alpha = 0.16f))
                .border(1.dp, methodColor.copy(alpha = 0.5f), RoundedCornerShape(12.dp)),
            contentAlignment = Alignment.Center
        ) {
            Icon(
                imageVector = if (entry.status == SyncEntryStatus.QUEUED) Icons.Rounded.CloudQueue else Icons.Rounded.CloudDone,
                contentDescription = null,
                tint = methodColor,
                modifier = Modifier.size(20.dp)
            )
        }
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(entry.trxKey, color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.ExtraBold)
                Text(
                    entry.method.uppercase(Locale.US),
                    color = methodColor,
                    fontSize = 10.sp,
                    fontWeight = FontWeight.Black
                )
            }
            Text(
                text = if (entry.senderNumber.isNotBlank()) "From ${entry.senderNumber} · $timeStr" else timeStr,
                color = TextMuted,
                fontSize = 11.sp
            )
            if (entry.note.isNotBlank()) {
                Text(entry.note, color = statusColor.copy(alpha = 0.85f), fontSize = 10.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        Column(horizontalAlignment = Alignment.End) {
            Text("৳${entry.amount}", color = EmeraldBright, fontSize = 15.sp, fontWeight = FontWeight.Black)
            Text(entry.status.name, color = statusColor, fontSize = 9.sp, fontWeight = FontWeight.Bold)
        }
    }
}

@Composable
private fun TestSmsDialog(onDismiss: () -> Unit, onSubmit: (String) -> Unit) {
    var smsText by remember {
        mutableStateOf("")
    }
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = CardGlass,
        title = { Text("Paste Payment SMS to Test", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 16.sp) },
        text = {
            OutlinedTextField(
                value = smsText,
                onValueChange = { smsText = it },
                placeholder = { Text("You have received Tk 50.00 from 017... TrxID ABC123XYZ") },
                minLines = 3,
                maxLines = 6,
                modifier = Modifier.fillMaxWidth(),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = EmeraldPrimary,
                    unfocusedBorderColor = BorderSubtle,
                    focusedContainerColor = BgObsidian,
                    unfocusedContainerColor = BgObsidian
                )
            )
        },
        confirmButton = {
            Button(
                onClick = { onSubmit(smsText) },
                enabled = smsText.isNotBlank(),
                colors = ButtonDefaults.buttonColors(containerColor = EmeraldPrimary, contentColor = BgObsidian)
            ) {
                Text("Parse & Push", fontWeight = FontWeight.Bold)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("Cancel", color = TextMuted)
            }
        }
    )
}

private fun checkSmsPermission(context: Context): Boolean =
    ContextCompat.checkSelfPermission(context, Manifest.permission.RECEIVE_SMS) == PackageManager.PERMISSION_GRANTED &&
        ContextCompat.checkSelfPermission(context, Manifest.permission.READ_SMS) == PackageManager.PERMISSION_GRANTED

private fun checkNotificationListenerEnabled(context: Context): Boolean {
    val flat = Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners") ?: return false
    val cn = ComponentName(context, PaymentNotificationListener::class.java)
    return flat.contains(cn.flattenToString()) || flat.contains(context.packageName)
}

private fun checkBatteryOptimizationIgnored(context: Context): Boolean {
    val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
    return pm.isIgnoringBatteryOptimizations(context.packageName)
}
