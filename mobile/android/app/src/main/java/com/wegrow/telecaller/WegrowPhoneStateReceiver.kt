package com.wegrow.telecaller

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.CallLog
import android.telephony.TelephonyManager
import android.util.Log
import androidx.core.app.NotificationCompat
import com.facebook.react.bridge.Arguments

class WegrowPhoneStateReceiver : BroadcastReceiver() {
    companion object {
        private const val TAG = "WegrowPhoneReceiver"
        private const val POPUP_CHANNEL_ID = "wegrow_office_call_channel"
        private const val POPUP_NOTIF_ID = 9005
        private var lastState = TelephonyManager.EXTRA_STATE_IDLE
        private var lastProcessedTimestamp = 0L
    }

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != TelephonyManager.ACTION_PHONE_STATE_CHANGED) return

        val stateStr = intent.getStringExtra(TelephonyManager.EXTRA_STATE) ?: return
        if (stateStr == lastState) return

        if (stateStr == TelephonyManager.EXTRA_STATE_IDLE) {
            // Call ended or missed - check at 1.0s and fallback at 2.2s
            Handler(Looper.getMainLooper()).postDelayed({
                try {
                    checkAndNotifyOfficeCall(context)
                } catch (e: Exception) {
                    Log.w(TAG, "checkAndNotifyOfficeCall error: ${e.message}")
                }
            }, 1000)

            Handler(Looper.getMainLooper()).postDelayed({
                try {
                    checkAndNotifyOfficeCall(context)
                } catch (e: Exception) {}
            }, 2200)
        }
        lastState = stateStr
    }

    private fun checkAndNotifyOfficeCall(context: Context) {
        val prefs = context.getSharedPreferences("wegrow_sim_prefs", Context.MODE_PRIVATE)
        val isConfigured = prefs.getBoolean("office_sim_configured", false)
        val officeSlot = prefs.getInt("office_sim_slot", -1)
        val officeSubId = prefs.getInt("office_sim_sub_id", -1)
        val officeHandleId = prefs.getString("office_sim_handle_id", "") ?: ""
        val officeIccId = prefs.getString("office_sim_iccid", "") ?: ""

        if (!isConfigured) return

        if (androidx.core.content.ContextCompat.checkSelfPermission(
                context,
                android.Manifest.permission.READ_CALL_LOG
            ) != android.content.pm.PackageManager.PERMISSION_GRANTED
        ) return

        val uri = CallLog.Calls.CONTENT_URI
        val projection = arrayOf(
            CallLog.Calls.NUMBER,
            CallLog.Calls.DURATION,
            CallLog.Calls.DATE,
            CallLog.Calls.TYPE,
            CallLog.Calls.PHONE_ACCOUNT_ID
        )

        // Only query the most recent call within the last 2 minutes
        val minDate = System.currentTimeMillis() - 120000L
        val cursor = context.contentResolver.query(
            uri,
            projection,
            "${CallLog.Calls.DATE} > ?",
            arrayOf(minDate.toString()),
            "${CallLog.Calls.DATE} DESC"
        )

        cursor?.use {
            if (it.moveToFirst()) {
                val numIdx = it.getColumnIndex(CallLog.Calls.NUMBER)
                val durIdx = it.getColumnIndex(CallLog.Calls.DURATION)
                val dateIdx = it.getColumnIndex(CallLog.Calls.DATE)
                val typeIdx = it.getColumnIndex(CallLog.Calls.TYPE)
                val accountIdIdx = it.getColumnIndex(CallLog.Calls.PHONE_ACCOUNT_ID)

                val timestamp = if (dateIdx != -1) it.getLong(dateIdx) else System.currentTimeMillis()
                // Avoid re-processing the same call log twice
                if (timestamp <= lastProcessedTimestamp) return

                val phoneAccountId = if (accountIdIdx != -1) it.getString(accountIdIdx) ?: "" else ""

                // STRICT PRIVACY FILTER: Check if this call arrived on the Office SIM
                val matchesHandle = officeHandleId.isNotEmpty() && phoneAccountId == officeHandleId
                val matchesIcc = officeIccId.isNotEmpty() && (phoneAccountId == officeIccId || phoneAccountId.startsWith(officeIccId) || officeIccId.startsWith(phoneAccountId))
                val matchesSub = officeSubId != -1 && phoneAccountId == "$officeSubId"
                val matchesSlot = officeSlot != -1 && phoneAccountId == "$officeSlot"

                if (matchesHandle || matchesIcc || matchesSub || matchesSlot) {
                    lastProcessedTimestamp = timestamp
                    val rawNum = if (numIdx != -1) it.getString(numIdx) ?: "" else ""
                    val durationSecs = if (durIdx != -1) it.getInt(durIdx) else 0
                    val callType = if (typeIdx != -1) it.getInt(typeIdx) else 0

                    val isIncoming = (callType == CallLog.Calls.INCOMING_TYPE || callType == CallLog.Calls.MISSED_TYPE || callType == CallLog.Calls.REJECTED_TYPE)
                    val isMissed = (callType == CallLog.Calls.MISSED_TYPE || callType == CallLog.Calls.REJECTED_TYPE)

                    val map = Arguments.createMap().apply {
                        putString("phoneNumber", rawNum)
                        putInt("durationSeconds", durationSecs)
                        putDouble("timestamp", timestamp.toDouble())
                        putInt("rawCallType", callType)
                        putString("callType", when (callType) {
                            CallLog.Calls.INCOMING_TYPE -> "INCOMING"
                            CallLog.Calls.MISSED_TYPE -> "MISSED"
                            CallLog.Calls.REJECTED_TYPE -> "REJECTED"
                            CallLog.Calls.OUTGOING_TYPE -> "OUTGOING"
                            else -> "UNKNOWN"
                        })
                        putBoolean("isIncoming", isIncoming)
                        putBoolean("isMissed", isMissed)
                        putBoolean("isOfficeSim", true)
                    }

                    Log.i(TAG, "Office SIM Call detected: $rawNum ($callType, ${durationSecs}s) - emitting and bringing form to front")
                    WegrowTelephonyModule.sendEvent("onOfficeCallLogged", map)

                    // 1. Wake up screen if dimmed or sleeping
                    try {
                        val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
                        @Suppress("DEPRECATION")
                        val wl = pm?.newWakeLock(
                            PowerManager.SCREEN_BRIGHT_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP or PowerManager.ON_AFTER_RELEASE,
                            "wegrow:post_call_wakeup"
                        )
                        wl?.acquire(3000)
                    } catch (e: Exception) {}

                    // 2. Bring WeGrow Jobz MainActivity directly to foreground over home screen / Google dialer
                    val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)?.apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)
                        putExtra("TRIGGER_OFFICE_POPUP", true)
                        putExtra("PHONE_NUMBER", rawNum)
                        putExtra("DURATION_SECONDS", durationSecs)
                    }
                    if (launchIntent != null) {
                        try {
                            context.startActivity(launchIntent)
                            Log.i(TAG, "Started MainActivity to foreground for call form: $rawNum")
                        } catch (e: Exception) {
                            Log.w(TAG, "Could not start MainActivity directly: ${e.message}")
                        }
                    }

                    // 3. Post High-Priority FullScreen Heads-up Notification for instant visual pop-up
                    try {
                        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
                        if (nm != null) {
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                                val ch = NotificationChannel(
                                    POPUP_CHANNEL_ID,
                                    "Candidate Call Registration",
                                    NotificationManager.IMPORTANCE_HIGH
                                ).apply {
                                    description = "Pops up candidate registration form when calls end"
                                    enableVibration(true)
                                    lockscreenVisibility = Notification.VISIBILITY_PUBLIC
                                }
                                nm.createNotificationChannel(ch)
                            }

                            val pendingIntent = PendingIntent.getActivity(
                                context,
                                POPUP_NOTIF_ID,
                                launchIntent,
                                PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0)
                            )

                            val notif = NotificationCompat.Builder(context, POPUP_CHANNEL_ID)
                                .setSmallIcon(R.mipmap.ic_launcher)
                                .setContentTitle("📥 Candidate Call: $rawNum")
                                .setContentText(if (isMissed) "Missed Office SIM Call • Tap to register candidate" else "Call Ended (${durationSecs}s) • Tap to save registration")
                                .setPriority(NotificationCompat.PRIORITY_MAX)
                                .setCategory(NotificationCompat.CATEGORY_CALL)
                                .setFullScreenIntent(pendingIntent, true)
                                .setContentIntent(pendingIntent)
                                .setAutoCancel(true)
                                .build()

                            nm.notify(POPUP_NOTIF_ID, notif)
                        }
                    } catch (e: Exception) {
                        Log.w(TAG, "Notification popup failed: ${e.message}")
                    }
                } else {
                    Log.d(TAG, "Personal SIM call detected (accountId: $phoneAccountId) - ignored for privacy.")
                }
            }
        }
    }
}
