package com.wegrow.telecaller

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.ContactsContract
import android.telecom.Call
import android.telecom.CallAudioState
import android.telecom.InCallService
import android.telecom.VideoProfile
import android.util.Log
import androidx.core.app.NotificationCompat

class WegrowInCallService : InCallService() {

    companion object {
        private const val TAG = "WegrowInCallService"
        private const val CHANNEL_ID = "wegrow_incoming_calls"
        private const val NOTIFICATION_ID = 9001

        var instance: WegrowInCallService? = null
        var currentCall: Call? = null
        var currentState: String = "IDLE"
        var currentPhoneNumber: String = ""
        var contactName: String = ""
        var isIncomingCall: Boolean = false
        var isOfficeSim: Boolean = true
        var isSpeakerOn: Boolean = false
        var isMuted: Boolean = false
        var callDialStartTimeMs: Long = 0L
        var callActiveTimeMs: Long = 0L
        var callEndTimeMs: Long = 0L

        interface CallStateListener {
            fun onCallStateUpdate(
                state: String,
                rawState: Int,
                phoneNumber: String,
                contactName: String,
                isIncoming: Boolean,
                durationSeconds: Int,
                activeTimeMs: Long,
                isSpeaker: Boolean,
                isMuted: Boolean,
                hasHeldCall: Boolean = false,
                heldPhoneNumber: String = "",
                heldContactName: String = "",
                isConference: Boolean = false,
                isOfficeSim: Boolean = true
            )
        }

        var listener: CallStateListener? = null

        fun answerCurrentCall(): Boolean {
            currentCall?.let {
                try {
                    it.answer(VideoProfile.STATE_AUDIO_ONLY)
                    return true
                } catch (e: Exception) {
                    Log.e(TAG, "Failed to answer call", e)
                }
            }
            return false
        }

        fun disconnectCurrentCall(): Boolean {
            val callToDisconnect = currentCall ?: instance?.calls?.firstOrNull { it.state != Call.STATE_DISCONNECTED }
            callToDisconnect?.let {
                try {
                    if (it.state == Call.STATE_RINGING) {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                            it.reject(Call.REJECT_REASON_DECLINED)
                        } else {
                            @Suppress("DEPRECATION")
                            it.reject(false, null)
                        }
                    } else {
                        it.disconnect()
                    }
                    return true
                } catch (e: Exception) {
                    Log.e(TAG, "Failed to disconnect call", e)
                }
            }
            return false
        }

        fun setSpeakerRoute(enabled: Boolean): Boolean {
            instance?.let { service ->
                try {
                    val route = if (enabled) CallAudioState.ROUTE_SPEAKER else CallAudioState.ROUTE_EARPIECE
                    service.setAudioRoute(route)
                    isSpeakerOn = enabled
                    notifyUpdate(currentState, currentCall?.state ?: 0)
                    return true
                } catch (e: Exception) {
                    Log.e(TAG, "Failed to set audio route", e)
                }
            }
            return false
        }

        fun setMuteState(enabled: Boolean): Boolean {
            instance?.let { service ->
                try {
                    service.setMuted(enabled)
                    isMuted = enabled
                    notifyUpdate(currentState, currentCall?.state ?: 0)
                    return true
                } catch (e: Exception) {
                    Log.e(TAG, "Failed to set mute", e)
                }
            }
            return false
        }

        fun playDtmfTone(c: Char): Boolean {
            currentCall?.let {
                try {
                    it.playDtmfTone(c)
                    it.stopDtmfTone()
                    return true
                } catch (e: Exception) {
                    Log.e(TAG, "Failed to play DTMF", e)
                }
            }
            return false
        }

        fun holdCurrentCall(): Boolean {
            currentCall?.let {
                try {
                    it.hold()
                    return true
                } catch (e: Exception) {
                    Log.e(TAG, "Failed to hold call", e)
                }
            }
            return false
        }

        fun unholdCurrentCall(): Boolean {
            currentCall?.let {
                try {
                    it.unhold()
                    return true
                } catch (e: Exception) {
                    Log.e(TAG, "Failed to unhold call", e)
                }
            }
            return false
        }

        fun swapCalls(): Boolean {
            val service = instance ?: return false
            val active = service.calls.firstOrNull { it.state == Call.STATE_ACTIVE }
            val held = service.calls.firstOrNull { it.state == Call.STATE_HOLDING }
            if (active != null && held != null) {
                try {
                    active.hold()
                    held.unhold()
                    currentCall = held
                    val handleUri = held.details?.handle
                    if (handleUri != null) {
                        currentPhoneNumber = handleUri.schemeSpecificPart ?: ""
                    }
                    contactName = resolveContactName(service, currentPhoneNumber)
                    notifyUpdate("ACTIVE", Call.STATE_ACTIVE)
                    return true
                } catch (e: Exception) {
                    Log.e(TAG, "Failed to swap calls", e)
                }
            } else if (held != null) {
                try {
                    held.unhold()
                    currentCall = held
                    val handleUri = held.details?.handle
                    if (handleUri != null) {
                        currentPhoneNumber = handleUri.schemeSpecificPart ?: ""
                    }
                    contactName = resolveContactName(service, currentPhoneNumber)
                    notifyUpdate("ACTIVE", Call.STATE_ACTIVE)
                    return true
                } catch (e: Exception) {
                    Log.e(TAG, "Failed to unhold held call", e)
                }
            }
            return false
        }

        fun mergeConference(): Boolean {
            val service = instance ?: return false
            val active = currentCall ?: service.calls.firstOrNull { it.state == Call.STATE_ACTIVE } ?: return false
            try {
                val conf = active.conferenceableCalls
                if (conf != null && conf.isNotEmpty()) {
                    active.conference(conf[0])
                    notifyUpdate("ACTIVE", Call.STATE_ACTIVE)
                    return true
                }
                val other = service.calls.firstOrNull { it != active && (it.state == Call.STATE_HOLDING || it.state == Call.STATE_ACTIVE) }
                if (other != null) {
                    active.conference(other)
                    notifyUpdate("ACTIVE", Call.STATE_ACTIVE)
                    return true
                }
            } catch (e: Exception) {
                Log.e(TAG, "Failed to conference calls", e)
            }
            return false
        }

        fun resolveContactName(context: Context, phoneNumber: String): String {
            if (phoneNumber.isBlank()) return ""
            var name = ""
            try {
                val uri = Uri.withAppendedPath(
                    ContactsContract.PhoneLookup.CONTENT_FILTER_URI,
                    Uri.encode(phoneNumber)
                )
                val projection = arrayOf(ContactsContract.PhoneLookup.DISPLAY_NAME)
                context.contentResolver.query(uri, projection, null, null, null)?.use { cursor ->
                    if (cursor.moveToFirst()) {
                        val idx = cursor.getColumnIndex(ContactsContract.PhoneLookup.DISPLAY_NAME)
                        if (idx != -1) {
                            name = cursor.getString(idx) ?: ""
                        }
                    }
                }
            } catch (e: Exception) {
                Log.w(TAG, "Could not resolve contact name: ${e.message}")
            }
            return name
        }

        fun notifyUpdate(state: String, rawState: Int) {
            currentState = state
            val durSecs = if (callActiveTimeMs > 0) {
                if (state == "DISCONNECTED") {
                    Math.max(0, ((callEndTimeMs - callActiveTimeMs) / 1000).toInt())
                } else {
                    Math.max(0, ((System.currentTimeMillis() - callActiveTimeMs) / 1000).toInt())
                }
            } else 0

            val held = instance?.calls?.firstOrNull { it.state == Call.STATE_HOLDING }
            val hasHeld = held != null
            var heldPhone = ""
            var heldName = ""
            if (held != null) {
                try {
                    heldPhone = held.details?.handle?.schemeSpecificPart ?: ""
                    instance?.let { heldName = resolveContactName(it, heldPhone) }
                } catch (e: Exception) {}
            }

            val isConf = (currentCall?.conferenceableCalls != null && currentCall?.conferenceableCalls?.isNotEmpty() == true) ||
                         (instance?.calls?.any { it.details?.hasProperty(Call.Details.PROPERTY_CONFERENCE) == true } == true)

            listener?.onCallStateUpdate(
                state = state,
                rawState = rawState,
                phoneNumber = currentPhoneNumber,
                contactName = contactName,
                isIncoming = isIncomingCall,
                durationSeconds = durSecs,
                activeTimeMs = callActiveTimeMs,
                isSpeaker = isSpeakerOn,
                isMuted = isMuted,
                hasHeldCall = hasHeld,
                heldPhoneNumber = heldPhone,
                heldContactName = heldName,
                isConference = isConf,
                isOfficeSim = isOfficeSim
            )
        }
    }

    override fun onCreate() {
        super.onCreate()
        instance = this
        createNotificationChannel()
    }

    override fun onDestroy() {
        super.onDestroy()
        if (instance == this) instance = null
        cancelNotification()
    }

    override fun onCallAudioStateChanged(audioState: CallAudioState?) {
        super.onCallAudioStateChanged(audioState)
        audioState?.let {
            isSpeakerOn = (it.route == CallAudioState.ROUTE_SPEAKER)
            isMuted = it.isMuted
            notifyUpdate(currentState, currentCall?.state ?: 0)
        }
    }

    override fun onCallAdded(call: Call) {
        super.onCallAdded(call)

        val prefs = getSharedPreferences("wegrow_sim_prefs", Context.MODE_PRIVATE)
        val isConfigured = prefs.getBoolean("office_sim_configured", false)
        val officeSubId = prefs.getInt("office_sim_sub_id", -1)
        val officeHandleId = prefs.getString("office_sim_handle_id", "") ?: ""
        val officeIccId = prefs.getString("office_sim_iccid", "") ?: ""

        val callAccountHandle = call.details?.accountHandle
        var isOffice = true
        if (isConfigured && callAccountHandle != null) {
            val handleId = callAccountHandle.id ?: ""
            val matchesHandle = officeHandleId.isNotEmpty() && handleId == officeHandleId
            val matchesSub = officeSubId != -1 && handleId.contains("$officeSubId")
            val matchesIcc = officeIccId.isNotEmpty() && handleId.contains(officeIccId)
            isOffice = matchesHandle || matchesSub || matchesIcc
        }
        isOfficeSim = isOffice

        // STRICT PRIVACY PROTECTION: If incoming call arrived on Personal SIM, ignore completely in Wegrow CRM
        if (call.state == Call.STATE_RINGING && isConfigured && !isOffice) {
            Log.d(TAG, "Incoming call arrived on Personal SIM (handle: ${callAccountHandle?.id}) - ignoring in Wegrow CRM.")
            return
        }

        // If there's an existing active call, place it on hold to make room for this new call
        val prevCall = currentCall
        if (prevCall != null && prevCall != call && prevCall.state == Call.STATE_ACTIVE) {
            try {
                prevCall.hold()
            } catch (e: Exception) {
                Log.w(TAG, "Failed to put previous call on hold", e)
            }
        }

        currentCall = call
        if (callActiveTimeMs == 0L || prevCall == null) {
            callDialStartTimeMs = System.currentTimeMillis()
            callActiveTimeMs = 0L
            callEndTimeMs = 0L
        }
        isSpeakerOn = false
        isMuted = false

        try {
            val handleUri = call.details?.handle
            if (handleUri != null) {
                currentPhoneNumber = handleUri.schemeSpecificPart ?: ""
            }
        } catch (e: Exception) {
            Log.w(TAG, "Could not extract call handle", e)
        }

        isIncomingCall = (call.state == Call.STATE_RINGING)
        contactName = resolveContactName(this, currentPhoneNumber)

        val initialState = mapCallState(call.state)
        notifyUpdate(initialState, call.state)

        // Wake screen and bring In-Call activity forward
        wakeUpScreenAndLaunchUI()
        if (isIncomingCall) {
            showIncomingCallNotification()
        }

        call.registerCallback(object : Call.Callback() {
            override fun onStateChanged(c: Call, state: Int) {
                super.onStateChanged(c, state)
                handleStateChange(c, state)
            }
        })
    }

    private fun handleStateChange(c: Call, state: Int) {
        when (state) {
            Call.STATE_ACTIVE -> {
                // Remote party answered! Talk timer starts now!
                if (callActiveTimeMs == 0L) {
                    callActiveTimeMs = System.currentTimeMillis()
                }
                cancelNotification()
                notifyUpdate("ACTIVE", state)
            }
            Call.STATE_DIALING -> {
                notifyUpdate("DIALING", state)
            }
            Call.STATE_RINGING, Call.STATE_CONNECTING -> {
                notifyUpdate("RINGING", state)
            }
            Call.STATE_DISCONNECTED, Call.STATE_DISCONNECTING -> {
                // Check if another call is still alive (e.g. Call 1 that was placed on hold)
                val remainingLiveCalls = calls.filter { 
                    it != c && it.state != Call.STATE_DISCONNECTED && it.state != Call.STATE_DISCONNECTING 
                }

                if (remainingLiveCalls.isNotEmpty()) {
                    // Switch back to the remaining live call!
                    val remaining = remainingLiveCalls.first()
                    currentCall = remaining

                    // Automatically unhold Call 1 so student and telecaller can continue talking immediately!
                    try {
                        if (remaining.state == Call.STATE_HOLDING) {
                            remaining.unhold()
                        }
                    } catch (e: Exception) {
                        Log.e(TAG, "Failed to auto-unhold remaining call", e)
                    }

                    try {
                        val handleUri = remaining.details?.handle
                        if (handleUri != null) {
                            currentPhoneNumber = handleUri.schemeSpecificPart ?: ""
                        }
                    } catch (e: Exception) {}
                    contactName = resolveContactName(this, currentPhoneNumber)

                    notifyUpdate(if (remaining.state == Call.STATE_HOLDING) "HOLDING" else "ACTIVE", remaining.state)
                } else {
                    // All calls have ended!
                    callEndTimeMs = System.currentTimeMillis()
                    cancelNotification()
                    notifyUpdate("DISCONNECTED", state)
                    bringMainActivityToForeground()
                    if (currentCall == c) {
                        currentCall = null
                    }
                }
            }
            else -> {
                notifyUpdate(mapCallState(state), state)
            }
        }
    }

    override fun onCallRemoved(call: Call) {
        super.onCallRemoved(call)
        val remainingLiveCalls = calls.filter { 
            it != call && it.state != Call.STATE_DISCONNECTED && it.state != Call.STATE_DISCONNECTING 
        }

        if (remainingLiveCalls.isNotEmpty()) {
            val remaining = remainingLiveCalls.first()
            currentCall = remaining
            try {
                if (remaining.state == Call.STATE_HOLDING) {
                    remaining.unhold()
                }
            } catch (e: Exception) {}
            try {
                val handleUri = remaining.details?.handle
                if (handleUri != null) {
                    currentPhoneNumber = handleUri.schemeSpecificPart ?: ""
                }
            } catch (e: Exception) {}
            contactName = resolveContactName(this, currentPhoneNumber)
            notifyUpdate("ACTIVE", remaining.state)
        } else {
            if (currentCall == call) {
                if (currentState != "DISCONNECTED") {
                    callEndTimeMs = System.currentTimeMillis()
                    notifyUpdate("DISCONNECTED", Call.STATE_DISCONNECTED)
                    bringMainActivityToForeground()
                }
                currentCall = null
            }
            cancelNotification()
        }
    }

    private fun wakeUpScreenAndLaunchUI() {
        try {
            val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager
            val wakeLock = pm?.newWakeLock(
                @Suppress("DEPRECATION")
                PowerManager.SCREEN_BRIGHT_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP,
                "wegrow:incoming_call_wake"
            )
            wakeLock?.acquire(15000)
        } catch (e: Exception) {
            Log.w(TAG, "WakeLock error", e)
        }

        try {
            val launchIntent = Intent(this, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                        Intent.FLAG_ACTIVITY_REORDER_TO_FRONT or
                        Intent.FLAG_ACTIVITY_SINGLE_TOP
                putExtra("call_action", if (isIncomingCall) "INCOMING_CALL" else "ACTIVE_CALL")
                putExtra("phone_number", currentPhoneNumber)
                putExtra("contact_name", contactName)
            }
            startActivity(launchIntent)
        } catch (e: Exception) {
            Log.e(TAG, "Failed to launch MainActivity on call", e)
        }
    }

    private fun bringMainActivityToForeground() {
        try {
            val launchIntent = Intent(this, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                        Intent.FLAG_ACTIVITY_REORDER_TO_FRONT or
                        Intent.FLAG_ACTIVITY_SINGLE_TOP
                putExtra("call_action", "CALL_ENDED")
                putExtra("phone_number", currentPhoneNumber)
                putExtra("contact_name", contactName)
            }
            startActivity(launchIntent)
        } catch (e: Exception) {
            Log.e(TAG, "Failed to bring MainActivity to foreground on disconnect", e)
        }
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Incoming Calls",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "Wegrow Telecaller incoming call alert"
                setSound(null, null)
                enableVibration(true)
            }
            val nm = getSystemService(NotificationManager::class.java)
            nm?.createNotificationChannel(channel)
        }
    }

    private fun showIncomingCallNotification() {
        try {
            val fullScreenIntent = Intent(this, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
                putExtra("call_action", "INCOMING_CALL")
                putExtra("phone_number", currentPhoneNumber)
                putExtra("contact_name", contactName)
            }
            val fullScreenPendingIntent = PendingIntent.getActivity(
                this,
                100,
                fullScreenIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )

            val title = if (contactName.isNotBlank()) contactName else "Student Inquiry"
            val subtitle = "📞 Incoming Call: $currentPhoneNumber"

            val notification = NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle(title)
                .setContentText(subtitle)
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setCategory(NotificationCompat.CATEGORY_CALL)
                .setAutoCancel(true)
                .setOngoing(true)
                .setFullScreenIntent(fullScreenPendingIntent, true)
                .build()

            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
            nm?.notify(NOTIFICATION_ID, notification)
        } catch (e: Exception) {
            Log.e(TAG, "Failed to show incoming notification", e)
        }
    }

    private fun cancelNotification() {
        try {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
            nm?.cancel(NOTIFICATION_ID)
        } catch (e: Exception) {}
    }

    private fun mapCallState(state: Int): String {
        return when (state) {
            Call.STATE_DIALING -> "DIALING"
            Call.STATE_RINGING -> "RINGING"
            Call.STATE_CONNECTING -> "CONNECTING"
            Call.STATE_ACTIVE -> "ACTIVE"
            Call.STATE_HOLDING -> "HOLDING"
            Call.STATE_DISCONNECTING -> "DISCONNECTING"
            Call.STATE_DISCONNECTED -> "DISCONNECTED"
            else -> "UNKNOWN"
        }
    }
}
