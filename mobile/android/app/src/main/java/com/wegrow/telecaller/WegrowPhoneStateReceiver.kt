package com.wegrow.telecaller

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.provider.CallLog
import android.telephony.TelephonyManager
import android.util.Log
import com.facebook.react.bridge.Arguments

class WegrowPhoneStateReceiver : BroadcastReceiver() {
    companion object {
        private const val TAG = "WegrowPhoneReceiver"
        private var lastState = TelephonyManager.EXTRA_STATE_IDLE
        private var lastProcessedTimestamp = 0L
    }

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != TelephonyManager.ACTION_PHONE_STATE_CHANGED) return

        val stateStr = intent.getStringExtra(TelephonyManager.EXTRA_STATE) ?: return
        if (stateStr == lastState) return

        if (stateStr == TelephonyManager.EXTRA_STATE_IDLE) {
            // Call has ended or was missed - wait 1.2s for Android CallLog to flush
            Handler(Looper.getMainLooper()).postDelayed({
                try {
                    checkAndNotifyOfficeCall(context)
                } catch (e: Exception) {
                    Log.w(TAG, "checkAndNotifyOfficeCall error: ${e.message}")
                }
            }, 1200)
        }
        lastState = stateStr
    }

    private fun checkAndNotifyOfficeCall(context: Context) {
        val prefs = context.getSharedPreferences("wegrow_sim_prefs", Context.MODE_PRIVATE)
        val isConfigured = prefs.getBoolean("office_sim_configured", false)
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
                val matchesSub = officeSubId != -1 && phoneAccountId.contains("$officeSubId")
                val matchesIcc = officeIccId.isNotEmpty() && phoneAccountId.contains(officeIccId)

                if (matchesHandle || matchesSub || matchesIcc) {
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

                    Log.i(TAG, "Office SIM Call detected: $rawNum ($callType, ${durationSecs}s) - emitting to React Native")
                    WegrowTelephonyModule.sendEvent("onOfficeCallLogged", map)
                } else {
                    Log.d(TAG, "Personal SIM call detected (accountId: $phoneAccountId) - ignored for privacy.")
                }
            }
        }
    }
}
