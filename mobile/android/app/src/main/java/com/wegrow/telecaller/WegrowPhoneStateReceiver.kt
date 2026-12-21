package com.wegrow.telecaller

import android.app.ActivityOptions
import android.app.KeyguardManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.CallLog
import android.provider.Settings
import android.telephony.TelephonyManager
import android.util.Log
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.app.NotificationCompat
import com.facebook.react.bridge.Arguments

class WegrowPhoneStateReceiver : BroadcastReceiver() {
    companion object {
        private const val TAG = "WegrowPhoneReceiver"
        private const val POPUP_CHANNEL_ID = "wegrow_office_call_channel_v2"
        private const val POPUP_NOTIF_ID = 9005
        @Volatile
        var lastState = TelephonyManager.EXTRA_STATE_IDLE
        @Volatile
        var lastProcessedTimestamp = 0L
        val processedTimestamps = java.util.Collections.synchronizedSet(mutableSetOf<Long>())
        @Volatile
        var activeOverlayView: View? = null
        private const val CALLER_INFO_NOTIF_ID = 9006

        fun fetchAndShowCallerInfoOverlay(context: Context, rawPhone: String?, isIncoming: Boolean) {
            val digits = (rawPhone ?: "").replace(Regex("\\D"), "")
            val phone10 = if (digits.length > 10) digits.takeLast(10) else digits
            if (phone10.length < 7) return

            Thread {
                try {
                    val url = java.net.URL("https://wegrowjobz.vercel.app/api/mobile/caller-info?phone=$phone10")
                    val conn = (url.openConnection() as java.net.HttpURLConnection).apply {
                        requestMethod = "GET"
                        connectTimeout = 4000
                        readTimeout = 4000
                    }
                    if (conn.responseCode != 200) {
                        conn.disconnect()
                        return@Thread
                    }
                    val body = conn.inputStream.bufferedReader().use { it.readText() }
                    conn.disconnect()

                    val obj = org.json.JSONObject(body)
                    if (!obj.optBoolean("found", false)) return@Thread

                    val name = obj.optString("name", phone10)
                    val profileType = obj.optString("profileType", "Candidate")
                    val status = obj.optString("status", "New")
                    val role = obj.optString("role", "")
                    val remarks = obj.optString("remarks", "")

                    val badge = if (profileType.contains("Company", true)) "🏢 Company / HR" else "👤 Candidate"
                    val dirLabel = if (isIncoming) "📲 Incoming Call" else "📞 Calling"

                    // Safe Android Heads-up Notification (no SystemUI overlay crash)
                    val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        val ch = NotificationChannel(
                            POPUP_CHANNEL_ID,
                            "Candidate Call Registration",
                            NotificationManager.IMPORTANCE_HIGH
                        )
                        nm.createNotificationChannel(ch)
                    }
                    val summary = buildString {
                        append("$badge • Status: $status")
                        if (role.isNotEmpty()) append(" • Role: $role")
                    }
                    val notif = NotificationCompat.Builder(context, POPUP_CHANNEL_ID)
                        .setSmallIcon(R.mipmap.ic_launcher)
                        .setContentTitle("$dirLabel: $name ($phone10)")
                        .setContentText(summary)
                        .setStyle(NotificationCompat.BigTextStyle().bigText(
                            if (remarks.isNotEmpty()) "$summary\nNote: $remarks" else summary
                        ))
                        .setPriority(NotificationCompat.PRIORITY_MAX)
                        .setCategory(NotificationCompat.CATEGORY_CALL)
                        .setAutoCancel(true)
                        .build()
                    nm.notify(CALLER_INFO_NOTIF_ID, notif)
                } catch (e: Exception) {
                    Log.w(TAG, "fetchAndShowCallerInfoOverlay error: ${e.message}")
                }
            }.start()
        }

        fun dismissActiveOverlay(context: Context) {
            Handler(Looper.getMainLooper()).post {
                try {
                    val v = activeOverlayView
                    if (v != null) {
                        val wm = context.applicationContext.getSystemService(Context.WINDOW_SERVICE) as? WindowManager
                        wm?.removeView(v)
                        activeOverlayView = null
                    }
                } catch (_: Exception) {
                    activeOverlayView = null
                }
            }
        }

        @Synchronized
        fun checkAndNotifyOfficeCall(context: Context) {
            try {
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

                val minDate = System.currentTimeMillis() - 600000L
                val cursor = context.contentResolver.query(
                    uri,
                    projection,
                    "${CallLog.Calls.DATE} > ?",
                    arrayOf(minDate.toString()),
                    "${CallLog.Calls.DATE} DESC"
                )

                cursor?.use {
                    val recentList = mutableListOf<Map<String, Any>>()
                    var scanned = 0
                    while (it.moveToNext() && scanned < 30) {
                        scanned++
                        val numIdx = it.getColumnIndex(CallLog.Calls.NUMBER)
                        val durIdx = it.getColumnIndex(CallLog.Calls.DURATION)
                        val dateIdx = it.getColumnIndex(CallLog.Calls.DATE)
                        val typeIdx = it.getColumnIndex(CallLog.Calls.TYPE)
                        val accountIdIdx = it.getColumnIndex(CallLog.Calls.PHONE_ACCOUNT_ID)

                        val timestamp = if (dateIdx != -1) it.getLong(dateIdx) else System.currentTimeMillis()
                        if (processedTimestamps.contains(timestamp)) continue

                        val phoneAccountId = if (accountIdIdx != -1) it.getString(accountIdIdx) ?: "" else ""

                        val matchesHandle = officeHandleId.isNotEmpty() && (phoneAccountId == officeHandleId || phoneAccountId.contains(officeHandleId, ignoreCase = true) || officeHandleId.contains(phoneAccountId, ignoreCase = true))
                        val matchesIcc = officeIccId.isNotEmpty() && (phoneAccountId == officeIccId || phoneAccountId.contains(officeIccId, ignoreCase = true) || officeIccId.contains(phoneAccountId, ignoreCase = true))
                        val matchesSub = officeSubId != -1 && (phoneAccountId == "$officeSubId" || phoneAccountId.endsWith("$officeSubId"))
                        val matchesSlot = officeSlot != -1 && (phoneAccountId == "$officeSlot" || (phoneAccountId.isEmpty() && officeSlot == 0))

                        if ((phoneAccountId.isNotEmpty() && (matchesHandle || matchesIcc || matchesSub || matchesSlot)) || (phoneAccountId.isEmpty() && officeSlot == 0)) {
                            processedTimestamps.add(timestamp)
                            lastProcessedTimestamp = maxOf(lastProcessedTimestamp, timestamp)
                            val rawNum = if (numIdx != -1) it.getString(numIdx) ?: "" else ""
                            val durationSecs = if (durIdx != -1) it.getInt(durIdx) else 0
                            val callType = if (typeIdx != -1) it.getInt(typeIdx) else 0
                            recentList.add(mapOf(
                                "timestamp" to timestamp,
                                "rawNum" to rawNum,
                                "durationSecs" to durationSecs,
                                "callType" to callType
                            ))
                        }
                    }

                    // Process oldest first (Call 1, then Call 2) so Call 1 form opens first and Call 2 queues behind it
                    recentList.reverse()
                    for (entry in recentList) {
                        val timestamp = entry["timestamp"] as Long
                        val rawNum = entry["rawNum"] as String
                        val durationSecs = entry["durationSecs"] as Int
                        val callType = entry["callType"] as Int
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

                        Log.i(TAG, "Office SIM Call detected: $rawNum ($callType, ${durationSecs}s)")
                        WegrowTelephonyModule.sendEvent("onOfficeCallLogged", map)

                        if (WegrowTelephonyModule.reactContextInstance == null) {
                            syncNativeCallFallback(context, rawNum, durationSecs, timestamp, isIncoming, isMissed, callType)
                        }

                        // Only launch activity/popup for spoken calls (or if this is the only call in the batch)
                        val hasOtherSpoken = recentList.any { (it["durationSecs"] as Int) > 0 }
                        if (durationSecs > 0 || !hasOtherSpoken) {

                            try {
                                val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
                                @Suppress("DEPRECATION")
                                val wl = pm?.newWakeLock(
                                    PowerManager.SCREEN_BRIGHT_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP or PowerManager.ON_AFTER_RELEASE,
                                    "wegrow:post_call_wakeup"
                                )
                                wl?.acquire(3000)
                            } catch (_: Exception) {}

                            val launchIntent = Intent(context, MainActivity::class.java).apply {
                                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                                putExtra("TRIGGER_OFFICE_POPUP", true)
                                putExtra("PHONE_NUMBER", rawNum)
                                putExtra("DURATION_SECONDS", durationSecs)
                            }
                            var directLaunched = false
                            try {
                                if (Build.VERSION.SDK_INT >= 34) {
                                    val opts = ActivityOptions.makeBasic()
                                    opts.setPendingIntentBackgroundActivityStartMode(
                                        ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED
                                    )
                                    val directPi = PendingIntent.getActivity(
                                        context,
                                        POPUP_NOTIF_ID + 1,
                                        launchIntent,
                                        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                                    )
                                    directPi.send(context, 0, null, null, null, null, opts.toBundle())
                                    directLaunched = true
                                } else {
                                    context.startActivity(launchIntent)
                                    directLaunched = true
                                }
                            } catch (_: Exception) {
                                try {
                                    context.startActivity(launchIntent)
                                    directLaunched = true
                                } catch (_: Exception) {}
                            }

                            // Show floating overlay fallback on Home screen / Google Dialer if OS blocks direct Activity launch
                            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(context)) {
                                showFloatingPostCallOverlay(context, rawNum, durationSecs, isMissed, launchIntent)
                            }

                            // Post FullScreenIntent notification (dismissed in MainActivity.onResume() when form opens)
                            try {
                                val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
                                if (nm != null) {
                                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                                        val ch = NotificationChannel(
                                            POPUP_CHANNEL_ID,
                                            "Candidate Call Registration",
                                            NotificationManager.IMPORTANCE_HIGH
                                        ).apply {
                                            description = "Opens candidate form when calls end"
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
                                        .setContentTitle("Candidate Call: $rawNum")
                                        .setContentText(if (isMissed) "Missed Call • Tap to open form" else "Call Ended (${durationSecs}s) • Tap to open form")
                                        .setPriority(NotificationCompat.PRIORITY_MAX)
                                        .setCategory(NotificationCompat.CATEGORY_CALL)
                                        .setFullScreenIntent(pendingIntent, true)
                                        .setContentIntent(pendingIntent)
                                        .setAutoCancel(true)
                                        .build()

                                    nm.notify(POPUP_NOTIF_ID, notif)
                                }
                            } catch (_: Exception) {}
                        }
                    }
                }
            } catch (e: Exception) {
                Log.w(TAG, "checkAndNotifyOfficeCall error: ${e.message}")
            }
        }

        private fun showFloatingPostCallOverlay(
            context: Context,
            phone: String,
            durationSecs: Int,
            isMissed: Boolean,
            launchIntent: Intent
        ) {
            Handler(Looper.getMainLooper()).post {
                try {
                    val appCtx = context.applicationContext
                    val wm = appCtx.getSystemService(Context.WINDOW_SERVICE) as? WindowManager ?: return@post
                    try {
                        activeOverlayView?.let { wm.removeView(it) }
                    } catch (_: Exception) {}
                    activeOverlayView = null

                    val layoutType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                    } else {
                        @Suppress("DEPRECATION")
                        WindowManager.LayoutParams.TYPE_PHONE
                    }
                    val params = WindowManager.LayoutParams(
                        WindowManager.LayoutParams.MATCH_PARENT,
                        WindowManager.LayoutParams.WRAP_CONTENT,
                        layoutType,
                        WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                        PixelFormat.TRANSLUCENT
                    ).apply { gravity = Gravity.CENTER }

                    val density = appCtx.resources.displayMetrics.density
                    val dp = { v: Int -> (v * density).toInt() }
                    val wrapper = LinearLayout(appCtx).apply {
                        orientation = LinearLayout.VERTICAL
                        setPadding(dp(18), dp(16), dp(18), dp(16))
                        background = GradientDrawable().apply {
                            setColor(Color.WHITE)
                            cornerRadius = dp(16).toFloat()
                            setStroke(dp(2), Color.parseColor("#2563EB"))
                        }
                        elevation = dp(12).toFloat()
                    }
                    val outer = LinearLayout(appCtx).apply {
                        orientation = LinearLayout.VERTICAL
                        setPadding(dp(18), dp(10), dp(18), dp(10))
                        addView(wrapper)
                    }
                    val title = TextView(appCtx).apply {
                        text = if (isMissed) "Missed Call ($phone)" else "Call Ended (${durationSecs}s)"
                        textSize = 16f
                        setTextColor(Color.parseColor("#0F172A"))
                        setTypeface(null, android.graphics.Typeface.BOLD)
                    }
                    val sub = TextView(appCtx).apply {
                        text = "Number: $phone • Tap to fill WeGrow Jobz form"
                        textSize = 13f
                        setTextColor(Color.parseColor("#475569"))
                        setPadding(0, dp(4), 0, dp(12))
                    }
                    val btnRow = LinearLayout(appCtx).apply {
                        orientation = LinearLayout.HORIZONTAL
                        gravity = Gravity.END
                    }
                    val closeBtn = Button(appCtx).apply {
                        text = "Later"
                        textSize = 12f
                        setTextColor(Color.parseColor("#475569"))
                        background = GradientDrawable().apply {
                            setColor(Color.parseColor("#F1F5F9"))
                            cornerRadius = dp(10).toFloat()
                        }
                        setPadding(dp(12), dp(8), dp(12), dp(8))
                        setOnClickListener { dismissActiveOverlay(appCtx) }
                    }
                    val openBtn = Button(appCtx).apply {
                        text = "Open Form →"
                        textSize = 13f
                        setTextColor(Color.WHITE)
                        setTypeface(null, android.graphics.Typeface.BOLD)
                        background = GradientDrawable().apply {
                            setColor(Color.parseColor("#2563EB"))
                            cornerRadius = dp(10).toFloat()
                        }
                        setPadding(dp(16), dp(8), dp(16), dp(8))
                        setOnClickListener {
                            dismissActiveOverlay(appCtx)
                            try { appCtx.startActivity(launchIntent) } catch (_: Exception) {}
                        }
                    }
                    val spacer = View(appCtx).apply {
                        layoutParams = LinearLayout.LayoutParams(dp(8), 1)
                    }
                    btnRow.addView(closeBtn)
                    btnRow.addView(spacer)
                    btnRow.addView(openBtn)
                    wrapper.addView(title)
                    wrapper.addView(sub)
                    wrapper.addView(btnRow)
                    wm.addView(outer, params)
                    activeOverlayView = outer
                } catch (e: Exception) {
                    Log.w(TAG, "Floating overlay failed: ${e.message}")
                }
            }
        }

        private fun syncNativeCallFallback(
            context: Context,
            rawNum: String,
            durationSecs: Int,
            timestamp: Long,
            isIncoming: Boolean,
            isMissed: Boolean,
            callType: Int
        ) {
            Thread {
                try {
                    val effectiveDur = if (isMissed) 0 else durationSecs
                    val clean = rawNum.replace(Regex("\\D"), "")
                    val phone10 = if (clean.length > 10) clean.takeLast(10) else clean
                    if (phone10.length < 7) return@Thread

                    val istZone = java.util.TimeZone.getTimeZone("Asia/Kolkata")
                    val sdf = java.text.SimpleDateFormat("h:mm:ss a", java.util.Locale.US).apply {
                        timeZone = istZone
                    }
                    val dateSdf = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US).apply {
                        timeZone = istZone
                    }
                    val callDateStr = dateSdf.format(java.util.Date(timestamp))
                    val startStr = sdf.format(java.util.Date(timestamp))
                    val endStr = sdf.format(java.util.Date(timestamp + effectiveDur * 1000L))
                    val typeLabel = when (callType) {
                        CallLog.Calls.INCOMING_TYPE -> "INCOMING"
                        CallLog.Calls.MISSED_TYPE -> "MISSED"
                        CallLog.Calls.REJECTED_TYPE -> "REJECTED"
                        CallLog.Calls.OUTGOING_TYPE -> "OUTGOING"
                        else -> "CALL"
                    }

                    val prefs = context.getSharedPreferences("wegrow_sim_prefs", Context.MODE_PRIVATE)
                    val savedStaff = prefs.getString("active_caller_name", "Staff") ?: "Staff"

                    val json = org.json.JSONObject().apply {
                        put("id", "CR-AUTO-$timestamp")
                        put("studentName", if (isIncoming) "Incoming: $phone10" else "Job Candidate")
                        put("phone", phone10)
                        put("callerName", savedStaff)
                        put("callDate", callDateStr)
                        put("disposition", if (isMissed || effectiveDur == 0) "Not Answered" else "")
                        put("courseInterested", "Office SIM Call")
                        put("durationSeconds", effectiveDur)
                        put("callStartTime", startStr)
                        put("callEndTime", endStr)
                        put("notes", "Auto-recorded from Office SIM ($typeLabel). Spoke for ${effectiveDur}s.")
                    }

                    val url = java.net.URL("https://wegrowjobz.vercel.app/api/calls/log")
                    val conn = (url.openConnection() as java.net.HttpURLConnection).apply {
                        requestMethod = "POST"
                        setRequestProperty("Content-Type", "application/json")
                        doOutput = true
                        connectTimeout = 8000
                        readTimeout = 8000
                    }
                    conn.outputStream.use { os ->
                        os.write(json.toString().toByteArray(Charsets.UTF_8))
                    }
                    val code = conn.responseCode
                    Log.i(TAG, "Native fallback sync HTTP $code for $phone10")
                    conn.disconnect()
                } catch (e: Exception) {
                    Log.w(TAG, "Native fallback sync failed: ${e.message}")
                }
            }.start()
        }
    }

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != TelephonyManager.ACTION_PHONE_STATE_CHANGED) return

        val stateStr = intent.getStringExtra(TelephonyManager.EXTRA_STATE) ?: return
        if (stateStr == lastState) return

        if (stateStr == TelephonyManager.EXTRA_STATE_RINGING) {
            @Suppress("DEPRECATION")
            val incomingNum = intent.getStringExtra(TelephonyManager.EXTRA_INCOMING_NUMBER)
            if (!incomingNum.isNullOrBlank()) {
                fetchAndShowCallerInfoOverlay(context, incomingNum, true)
            }
        } else if (stateStr == TelephonyManager.EXTRA_STATE_OFFHOOK) {
            @Suppress("DEPRECATION")
            val num = intent.getStringExtra(TelephonyManager.EXTRA_INCOMING_NUMBER)
            if (!num.isNullOrBlank()) {
                fetchAndShowCallerInfoOverlay(context, num, false)
            }
        } else if (stateStr == TelephonyManager.EXTRA_STATE_IDLE) {
            Handler(Looper.getMainLooper()).postDelayed({ checkAndNotifyOfficeCall(context) }, 900)
            Handler(Looper.getMainLooper()).postDelayed({ checkAndNotifyOfficeCall(context) }, 2200)
            Handler(Looper.getMainLooper()).postDelayed({ checkAndNotifyOfficeCall(context) }, 4500)
        }
        lastState = stateStr
    }
}
