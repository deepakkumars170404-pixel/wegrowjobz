package com.wegrow.telecaller

import android.app.role.RoleManager
import android.app.DownloadManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.MediaRecorder
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.telecom.PhoneAccountHandle
import android.telecom.TelecomManager
import android.telephony.SubscriptionInfo
import android.telephony.SubscriptionManager
import android.util.Log
import androidx.core.content.FileProvider
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.io.File

class WegrowTelephonyModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext), WegrowInCallService.Companion.CallStateListener, LifecycleEventListener {

    companion object {
        private const val TAG = "WegrowTelephony"
        var reactContextInstance: ReactApplicationContext? = null
        var pendingOfficeCall: WritableMap? = null

        fun sendEvent(eventName: String, params: Any?) {
            try {
                if (eventName == "onOfficeCallLogged" && params is WritableMap) {
                    val copy = Arguments.createMap()
                    copy.merge(params)
                    pendingOfficeCall = copy
                }
                reactContextInstance
                    ?.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                    ?.emit(eventName, params)
            } catch (e: Exception) {
                Log.w(TAG, "sendEvent failed: ${e.message}")
            }
        }
    }

    init {
        reactContextInstance = reactContext
        WegrowInCallService.listener = this
        reactContext.addLifecycleEventListener(this)
        // Register dynamic PHONE_STATE receiver & CallLog observer so Oppo/ColorOS never misses call end
        try {
            val receiver = WegrowPhoneStateReceiver()
            val filter = IntentFilter(android.telephony.TelephonyManager.ACTION_PHONE_STATE_CHANGED)
            if (Build.VERSION.SDK_INT >= 33) {
                reactContext.registerReceiver(receiver, filter, Context.RECEIVER_EXPORTED)
            } else {
                reactContext.registerReceiver(receiver, filter)
            }
        } catch (e: Exception) {
            Log.w(TAG, "Dynamic phone receiver reg failed: ${e.message}")
        }
        try {
            val observer = object : android.database.ContentObserver(Handler(Looper.getMainLooper())) {
                override fun onChange(selfChange: Boolean) {
                    super.onChange(selfChange)
                    Handler(Looper.getMainLooper()).postDelayed({
                        WegrowPhoneStateReceiver.checkAndNotifyOfficeCall(reactContext)
                    }, 500)
                }
            }
            reactContext.contentResolver.registerContentObserver(
                android.provider.CallLog.Calls.CONTENT_URI,
                true,
                observer
            )
        } catch (e: Exception) {
            Log.w(TAG, "CallLog ContentObserver reg failed: ${e.message}")
        }
    }

    override fun getName(): String = "WegrowTelephony"

    override fun onHostResume() {
        Handler(Looper.getMainLooper()).postDelayed({
            WegrowPhoneStateReceiver.checkAndNotifyOfficeCall(reactContext)
        }, 400)
    }

    override fun onHostPause() {}

    override fun onHostDestroy() {}

    @ReactMethod
    fun setActiveCallerName(name: String) {
        try {
            val prefs = reactContext.getSharedPreferences("wegrow_sim_prefs", Context.MODE_PRIVATE)
            prefs.edit().putString("active_caller_name", name.trim()).apply()
        } catch (_: Exception) {}
    }

    override fun onCallStateUpdate(
        state: String,
        rawState: Int,
        phoneNumber: String,
        contactName: String,
        isIncoming: Boolean,
        durationSeconds: Int,
        activeTimeMs: Long,
        isSpeaker: Boolean,
        isMuted: Boolean,
        hasHeldCall: Boolean,
        heldPhoneNumber: String,
        heldContactName: String,
        isConference: Boolean,
        isOfficeSim: Boolean
    ) {
        try {
            val params = Arguments.createMap().apply {
                putString("state", state)
                putInt("rawState", rawState)
                putString("phoneNumber", phoneNumber)
                putString("contactName", contactName)
                putBoolean("isIncoming", isIncoming)
                putInt("durationSeconds", durationSeconds)
                putDouble("activeTimeMs", activeTimeMs.toDouble())
                putBoolean("isAttended", activeTimeMs > 0L)
                putBoolean("isSpeaker", isSpeaker)
                putBoolean("isMuted", isMuted)
                putBoolean("hasHeldCall", hasHeldCall)
                putString("heldPhoneNumber", heldPhoneNumber)
                putString("heldContactName", heldContactName)
                putBoolean("isConference", isConference)
                putBoolean("isOfficeSim", isOfficeSim)
            }
            reactContext
                .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                .emit("onCallStateChanged", params)
        } catch (e: Exception) {}
    }

    @ReactMethod
    fun addListener(eventName: String) {
        // Required for React Native NativeEventEmitter
    }

    @ReactMethod
    fun removeListeners(count: Int) {
        // Required for React Native NativeEventEmitter
    }

    @ReactMethod
    fun getCurrentCallState(promise: Promise) {
        try {
            val state = WegrowInCallService.currentState
            val activeTime = WegrowInCallService.callActiveTimeMs
            val durSecs = if (activeTime > 0) {
                if (state == "DISCONNECTED") {
                    Math.max(0, ((WegrowInCallService.callEndTimeMs - activeTime) / 1000).toInt())
                } else {
                    Math.max(0, ((System.currentTimeMillis() - activeTime) / 1000).toInt())
                }
            } else 0

            val map = Arguments.createMap().apply {
                putString("state", state)
                putString("phoneNumber", WegrowInCallService.currentPhoneNumber)
                putString("contactName", WegrowInCallService.contactName)
                putBoolean("isIncoming", WegrowInCallService.isIncomingCall)
                putInt("durationSeconds", durSecs)
                putDouble("activeTimeMs", activeTime.toDouble())
                putBoolean("isAttended", activeTime > 0L)
                putBoolean("isSpeaker", WegrowInCallService.isSpeakerOn)
                putBoolean("isMuted", WegrowInCallService.isMuted)
            }
            promise.resolve(map)
        } catch (e: Exception) {
            promise.reject("CALL_STATE_ERROR", e.message)
        }
    }

    private fun getOfficeSimPrefs() = reactContext.getSharedPreferences("wegrow_sim_prefs", Context.MODE_PRIVATE)

    private fun getActiveOfficeAccountHandle(
        officeSubId: Int,
        officeHandleId: String,
        officeIccId: String,
        officeSlot: Int
    ): PhoneAccountHandle? {
        val telecomManager = reactContext.getSystemService(Context.TELECOM_SERVICE) as? TelecomManager ?: return null
        val phoneAccounts = telecomManager.callCapablePhoneAccounts ?: emptyList()
        Log.i(TAG, "getActiveOfficeAccountHandle: total accounts = ${phoneAccounts.size}, slot = $officeSlot, subId = $officeSubId, iccId = $officeIccId, handleId = $officeHandleId")

        // 1. ABSOLUTE TOP PRIORITY: Direct Slot Index (Android Telecom OS registers SIM slot 0 at index 0, SIM slot 1 at index 1)
        if (officeSlot >= 0 && phoneAccounts.size > officeSlot) {
            val slotHandle = phoneAccounts[officeSlot]
            Log.i(TAG, "MATCHED PhoneAccount by exact slot index $officeSlot: $slotHandle (id: ${slotHandle.id})")
            return slotHandle
        }

        // 2. Priority: Match by exact handleId
        if (officeHandleId.isNotEmpty()) {
            for (h in phoneAccounts) {
                val id = h.id ?: ""
                if (id == officeHandleId) {
                    Log.i(TAG, "MATCHED PhoneAccount by exact handleId: $id -> $h")
                    return h
                }
            }
        }

        // 3. Match PhoneAccount SORT_ORDER
        if (officeSlot >= 0) {
            for (h in phoneAccounts) {
                try {
                    val account = telecomManager.getPhoneAccount(h)
                    val sortOrder = account?.extras?.getInt("android.telecom.extra.SORT_ORDER", -1) ?: -1
                    if (sortOrder == officeSlot) {
                        Log.i(TAG, "MATCHED PhoneAccount by SORT_ORDER $sortOrder: $h")
                        return h
                    }
                } catch (e: Exception) {}
            }
        }

        // 4. Fallback: First account
        return phoneAccounts.firstOrNull()
    }

    @ReactMethod
    fun getAvailableSimCards(promise: Promise) {
        try {
            val list = Arguments.createArray()
            val subManager = reactContext.getSystemService(Context.TELEPHONY_SUBSCRIPTION_SERVICE) as? SubscriptionManager
            val telecomManager = reactContext.getSystemService(Context.TELECOM_SERVICE) as? TelecomManager

            if (androidx.core.content.ContextCompat.checkSelfPermission(
                    reactContext,
                    android.Manifest.permission.READ_PHONE_STATE
                ) != android.content.pm.PackageManager.PERMISSION_GRANTED
            ) {
                promise.resolve(list)
                return
            }

            val activeSubs = subManager?.activeSubscriptionInfoList ?: emptyList()
            val phoneAccounts = telecomManager?.callCapablePhoneAccounts ?: emptyList()

            for (sub in activeSubs) {
                val map = Arguments.createMap()
                val slotIndex = sub.simSlotIndex
                val subId = sub.subscriptionId
                val carrier = sub.carrierName?.toString() ?: "Cellular"
                val displayName = sub.displayName?.toString() ?: "SIM ${slotIndex + 1}"
                val iccId = sub.iccId ?: ""

                // SIM slot 0 maps to phoneAccounts[0], SIM slot 1 maps to phoneAccounts[1]
                var matchedHandleId = ""
                if (phoneAccounts.size > slotIndex && slotIndex >= 0) {
                    matchedHandleId = phoneAccounts[slotIndex].id ?: ""
                }
                if (matchedHandleId.isEmpty() && telecomManager != null) {
                    for (handle in phoneAccounts) {
                        try {
                            val account = telecomManager.getPhoneAccount(handle)
                            val sortOrder = account?.extras?.getInt("android.telecom.extra.SORT_ORDER", -1) ?: -1
                            if (sortOrder == slotIndex) {
                                matchedHandleId = handle.id ?: ""
                                break
                            }
                        } catch (e: Exception) {}
                    }
                }

                map.putInt("slotIndex", slotIndex)
                map.putInt("subscriptionId", subId)
                map.putString("carrierName", carrier)
                map.putString("displayName", displayName)
                map.putString("iccId", iccId)
                map.putString("phoneAccountHandleId", matchedHandleId)
                list.pushMap(map)
            }
            promise.resolve(list)
        } catch (e: Exception) {
            Log.e(TAG, "getAvailableSimCards error: ${e.message}", e)
            promise.reject("SIM_ERROR", e.message)
        }
    }

    @ReactMethod
    fun setOfficeSim(simMap: ReadableMap, promise: Promise) {
        try {
            val slotIndex = if (simMap.hasKey("slotIndex")) simMap.getInt("slotIndex") else 0
            val subId = if (simMap.hasKey("subscriptionId")) simMap.getInt("subscriptionId") else -1
            val iccId = if (simMap.hasKey("iccId")) simMap.getString("iccId") ?: "" else ""
            val handleId = if (simMap.hasKey("phoneAccountHandleId")) simMap.getString("phoneAccountHandleId") ?: "" else ""
            val carrier = if (simMap.hasKey("carrierName")) simMap.getString("carrierName") ?: "Office SIM" else "Office SIM"
            val displayName = if (simMap.hasKey("displayName")) simMap.getString("displayName") ?: "SIM ${slotIndex + 1}" else "SIM ${slotIndex + 1}"

            getOfficeSimPrefs().edit()
                .putBoolean("office_sim_configured", true)
                .putInt("office_sim_slot", slotIndex)
                .putInt("office_sim_sub_id", subId)
                .putString("office_sim_iccid", iccId)
                .putString("office_sim_handle_id", handleId)
                .putString("office_sim_carrier", carrier)
                .putString("office_sim_display_name", displayName)
                .commit()

            Log.i(TAG, "Office SIM configured synchronously: Slot $slotIndex, SubId $subId, Carrier $carrier, Handle $handleId")
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("SET_SIM_ERROR", e.message)
        }
    }

    @ReactMethod
    fun getOfficeSim(promise: Promise) {
        try {
            val prefs = getOfficeSimPrefs()
            if (!prefs.getBoolean("office_sim_configured", false)) {
                promise.resolve(null)
                return
            }

            val map = Arguments.createMap().apply {
                putInt("slotIndex", prefs.getInt("office_sim_slot", 0))
                putInt("subscriptionId", prefs.getInt("office_sim_sub_id", -1))
                putString("iccId", prefs.getString("office_sim_iccid", "") ?: "")
                putString("phoneAccountHandleId", prefs.getString("office_sim_handle_id", "") ?: "")
                putString("carrierName", prefs.getString("office_sim_carrier", "") ?: "")
                putString("displayName", prefs.getString("office_sim_display_name", "") ?: "")
                putBoolean("isConfigured", true)
            }
            promise.resolve(map)
        } catch (e: Exception) {
            promise.reject("GET_SIM_ERROR", e.message)
        }
    }

    @ReactMethod
    fun clearOfficeSim(promise: Promise) {
        try {
            getOfficeSimPrefs().edit().clear().apply()
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("CLEAR_SIM_ERROR", e.message)
        }
    }

    @ReactMethod
    fun consumePendingOfficeCall(promise: Promise) {
        try {
            val pending = pendingOfficeCall
            pendingOfficeCall = null
            promise.resolve(pending)
        } catch (e: Exception) {
            promise.resolve(null)
        }
    }

    @ReactMethod
    fun checkOverlayPermission(promise: Promise) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                promise.resolve(android.provider.Settings.canDrawOverlays(reactContext))
            } else {
                promise.resolve(true)
            }
        } catch (e: Exception) {
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun requestOverlayPermission(promise: Promise) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !android.provider.Settings.canDrawOverlays(reactContext)) {
                val intent = Intent(
                    android.provider.Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:${reactContext.packageName}")
                ).apply {
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK
                }
                reactContext.startActivity(intent)
                promise.resolve(true)
            } else {
                promise.resolve(true)
            }
        } catch (e: Exception) {
            promise.reject("OVERLAY_ERROR", e.message)
        }
    }

    @ReactMethod
    fun directPhoneCall(phoneNumber: String, promise: Promise) {
        try {
            val cleanDigits = phoneNumber.replace(Regex("[^0-9+]"), "")
            if (cleanDigits.contains("9952337331")) {
                promise.reject("BLOCKED", "Calling 9952337331 is permanently blocked")
                return
            }
            if (cleanDigits.isEmpty()) {
                promise.reject("INVALID_NUMBER", "Phone number is empty")
                return
            }

            val prefs = getOfficeSimPrefs()
            val isOfficeConfigured = prefs.getBoolean("office_sim_configured", false)
            val officeSlot = prefs.getInt("office_sim_slot", -1)
            val officeSubId = prefs.getInt("office_sim_sub_id", -1)
            val officeHandleId = prefs.getString("office_sim_handle_id", "") ?: ""
            val officeIccId = prefs.getString("office_sim_iccid", "") ?: ""
            val officeCarrier = prefs.getString("office_sim_carrier", "Office SIM") ?: "Office SIM"

            if (isOfficeConfigured) {
                val subManager = reactContext.getSystemService(Context.TELEPHONY_SUBSCRIPTION_SERVICE) as? SubscriptionManager
                val activeSubs = if (androidx.core.content.ContextCompat.checkSelfPermission(
                        reactContext,
                        android.Manifest.permission.READ_PHONE_STATE
                    ) == android.content.pm.PackageManager.PERMISSION_GRANTED) {
                    subManager?.activeSubscriptionInfoList ?: emptyList()
                } else emptyList()

                // Check that the office SIM is physically detected
                if (activeSubs.isNotEmpty()) {
                    val simPresent = activeSubs.any { sub ->
                        sub.subscriptionId == officeSubId ||
                        (officeIccId.isNotEmpty() && sub.iccId == officeIccId) ||
                        sub.simSlotIndex == officeSlot
                    }
                    if (!simPresent) {
                        promise.reject("OFFICE_SIM_NOT_FOUND", "Office SIM ($officeCarrier) is not detected in your phone! Please insert the Office SIM before making calls.")
                        return
                    }
                }
            }

            val telecomManager = reactContext.getSystemService(Context.TELECOM_SERVICE) as? TelecomManager
            val callUri = Uri.fromParts("tel", cleanDigits, null)
            val targetHandle = if (isOfficeConfigured) {
                getActiveOfficeAccountHandle(officeSubId, officeHandleId, officeIccId, officeSlot)
            } else null

            Log.i(TAG, "directPhoneCall: dialing $cleanDigits with targetHandle: $targetHandle (slot: $officeSlot, carrier: $officeCarrier)")

            // PRIMARY METHOD: TelecomManager.placeCall() forces Android Telecom to route through targetHandle (SIM 2)
            var placedViaTelecom = false
            if (telecomManager != null && androidx.core.content.ContextCompat.checkSelfPermission(
                    reactContext,
                    android.Manifest.permission.CALL_PHONE
                ) == android.content.pm.PackageManager.PERMISSION_GRANTED
            ) {
                try {
                    val extras = Bundle().apply {
                        putBoolean(TelecomManager.EXTRA_START_CALL_WITH_SPEAKERPHONE, false)
                        if (targetHandle != null) {
                            putParcelable(TelecomManager.EXTRA_PHONE_ACCOUNT_HANDLE, targetHandle)
                            putParcelable("android.telecom.extra.PHONE_ACCOUNT_HANDLE", targetHandle)
                        }
                        if (officeSubId >= 0) {
                            putInt("subscription", officeSubId)
                            putInt("subscription_id", officeSubId)
                            putInt("android.telecom.extra.SUBSCRIPTION_ID", officeSubId)
                        }
                        if (officeSlot >= 0) {
                            putInt("android.telecom.extra.SLOT_INDEX", officeSlot)
                            putInt("com.android.phone.extra.slot", officeSlot)
                            putInt("simSlot", officeSlot)
                            putInt("slot", officeSlot)
                            putInt("slot_id", officeSlot)
                            putInt("sim_slot", officeSlot)
                            putInt("simId", officeSlot)
                            putInt("com.android.phone.force.slot", 1)
                        }
                    }
                    telecomManager.placeCall(callUri, extras)
                    placedViaTelecom = true
                    Log.i(TAG, "directPhoneCall placed successfully via TelecomManager on targetHandle: $targetHandle")
                } catch (e: Exception) {
                    Log.w(TAG, "directPhoneCall telecomManager.placeCall fallback to Intent: ${e.message}")
                }
            }

            // FALLBACK METHOD: Intent.ACTION_CALL with all vendor slot extras
            if (!placedViaTelecom) {
                val callIntent = Intent(Intent.ACTION_CALL).apply {
                    data = Uri.parse("tel:$cleanDigits")
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK
                    if (targetHandle != null) {
                        putExtra(TelecomManager.EXTRA_PHONE_ACCOUNT_HANDLE, targetHandle)
                        putExtra("android.telecom.extra.PHONE_ACCOUNT_HANDLE", targetHandle)
                    }
                    if (officeSlot >= 0) {
                        putExtra("com.android.phone.extra.slot", officeSlot)
                        putExtra("simSlot", officeSlot)
                        putExtra("slot", officeSlot)
                        putExtra("slot_id", officeSlot)
                        putExtra("sim_slot", officeSlot)
                        putExtra("Cdma_info_key", officeSlot)
                    }
                    if (officeSubId >= 0) {
                        putExtra("subscription", officeSubId)
                        putExtra("subscription_id", officeSubId)
                    }
                    putExtra("com.android.phone.force.slot", true)
                }

                if (androidx.core.content.ContextCompat.checkSelfPermission(
                        reactContext,
                        android.Manifest.permission.CALL_PHONE
                    ) == android.content.pm.PackageManager.PERMISSION_GRANTED
                ) {
                    reactContext.startActivity(callIntent)
                } else {
                    val dialIntent = Intent(Intent.ACTION_DIAL).apply {
                        data = Uri.parse("tel:$cleanDigits")
                        flags = Intent.FLAG_ACTIVITY_NEW_TASK
                    }
                    reactContext.startActivity(dialIntent)
                }
            }

            promise.resolve(true)
        } catch (e: Exception) {
            Log.e(TAG, "directPhoneCall error: ${e.message}", e)
            try {
                val dialIntent = Intent(Intent.ACTION_DIAL).apply {
                    data = Uri.parse("tel:${phoneNumber.replace(Regex("[^0-9+]"), "")}")
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK
                }
                reactContext.startActivity(dialIntent)
                promise.resolve(true)
            } catch (err: Exception) {
                promise.reject("CALL_FAILED", err.message)
            }
        }
    }

    @ReactMethod
    fun directCall(phoneNumber: String, promise: Promise) {
        try {
            val cleanDigits = phoneNumber.replace(Regex("[^0-9+]"), "")
            if (cleanDigits.contains("9952337331")) {
                promise.reject("BLOCKED", "Calling 9952337331 is permanently blocked")
                return
            }

            val prefs = getOfficeSimPrefs()
            val isOfficeConfigured = prefs.getBoolean("office_sim_configured", false)
            val officeSlot = prefs.getInt("office_sim_slot", -1)
            val officeSubId = prefs.getInt("office_sim_sub_id", -1)
            val officeHandleId = prefs.getString("office_sim_handle_id", "") ?: ""
            val officeIccId = prefs.getString("office_sim_iccid", "") ?: ""
            val officeCarrier = prefs.getString("office_sim_carrier", "Office SIM") ?: "Office SIM"

            if (isOfficeConfigured) {
                val subManager = reactContext.getSystemService(Context.TELEPHONY_SUBSCRIPTION_SERVICE) as? SubscriptionManager
                val activeSubs = if (androidx.core.content.ContextCompat.checkSelfPermission(
                        reactContext,
                        android.Manifest.permission.READ_PHONE_STATE
                    ) == android.content.pm.PackageManager.PERMISSION_GRANTED) {
                    subManager?.activeSubscriptionInfoList ?: emptyList()
                } else emptyList()

                if (activeSubs.isNotEmpty()) {
                    val simPresent = activeSubs.any { sub ->
                        sub.subscriptionId == officeSubId ||
                        (officeIccId.isNotEmpty() && sub.iccId == officeIccId) ||
                        sub.simSlotIndex == officeSlot
                    }
                    if (!simPresent) {
                        promise.reject("OFFICE_SIM_NOT_FOUND", "Office SIM ($officeCarrier) is not detected in your phone! Please insert the Office SIM before making calls.")
                        return
                    }
                }
            }

            WegrowInCallService.currentPhoneNumber = cleanDigits
            WegrowInCallService.isIncomingCall = false
            WegrowInCallService.contactName = WegrowInCallService.resolveContactName(reactContext, cleanDigits)
            WegrowInCallService.callDialStartTimeMs = System.currentTimeMillis()
            WegrowInCallService.callActiveTimeMs = 0L
            WegrowInCallService.callEndTimeMs = 0L
            WegrowInCallService.notifyUpdate("DIALING", 1)

            val telecomManager = reactContext.getSystemService(Context.TELECOM_SERVICE) as? TelecomManager
            val callUri = Uri.fromParts("tel", cleanDigits, null)
            val extras = Bundle().apply {
                putBoolean(TelecomManager.EXTRA_START_CALL_WITH_SPEAKERPHONE, false)
                if (isOfficeConfigured) {
                    val targetHandle = getActiveOfficeAccountHandle(officeSubId, officeHandleId, officeIccId, officeSlot)
                    if (targetHandle != null) {
                        putParcelable(TelecomManager.EXTRA_PHONE_ACCOUNT_HANDLE, targetHandle)
                    }
                    if (officeSubId >= 0) {
                        putInt("subscription", officeSubId)
                    }
                    if (officeSlot >= 0) {
                        putInt("android.telecom.extra.SLOT_INDEX", officeSlot)
                        putInt("com.android.phone.extra.slot", officeSlot)
                        putInt("simSlot", officeSlot)
                        putInt("slot", officeSlot)
                        putInt("slot_id", officeSlot)
                        putInt("sim_slot", officeSlot)
                    }
                }
            }

            var placed = false
            if (telecomManager != null &&
                androidx.core.content.ContextCompat.checkSelfPermission(reactContext, android.Manifest.permission.CALL_PHONE) == android.content.pm.PackageManager.PERMISSION_GRANTED) {
                try {
                    telecomManager.placeCall(callUri, extras)
                    placed = true
                } catch (e: Exception) {
                    Log.w(TAG, "telecomManager.placeCall fallback to ACTION_CALL: ${e.message}")
                }
            }

            if (!placed) {
                val intent = Intent(Intent.ACTION_CALL).apply {
                    data = callUri
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK
                    if (isOfficeConfigured) {
                        val targetHandle = getActiveOfficeAccountHandle(officeSubId, officeHandleId, officeIccId, officeSlot)
                        if (targetHandle != null) {
                            putExtra(TelecomManager.EXTRA_PHONE_ACCOUNT_HANDLE, targetHandle)
                            putExtra("android.telecom.extra.PHONE_ACCOUNT_HANDLE", targetHandle)
                        }
                        if (officeSlot >= 0) {
                            putExtra("com.android.phone.extra.slot", officeSlot)
                            putExtra("simSlot", officeSlot)
                            putExtra("slot", officeSlot)
                            putExtra("slot_id", officeSlot)
                        }
                        if (officeSubId >= 0) {
                            putExtra("subscription", officeSubId)
                        }
                    }
                }
                reactContext.startActivity(intent)
            }

            // Re-assert Wegrow Telecaller to foreground so dialer UI is immediately visible
            val bringBackIntent = Intent(reactContext, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT or Intent.FLAG_ACTIVITY_SINGLE_TOP
                putExtra("call_action", "ACTIVE_CALL")
                putExtra("phone_number", cleanDigits)
                putExtra("contact_name", WegrowInCallService.contactName)
            }
            Handler(Looper.getMainLooper()).postDelayed({
                try {
                    reactContext.startActivity(bringBackIntent)
                } catch (e: Exception) {}
            }, 500)

            promise.resolve(true)
        } catch (e: Exception) {
            // Fallback to ACTION_DIAL if ACTION_CALL encounters any issue
            try {
                val cleanDigits = phoneNumber.replace(Regex("[^0-9+]"), "")
                val dialIntent = Intent(Intent.ACTION_DIAL).apply {
                    data = Uri.parse("tel:$cleanDigits")
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK
                }
                reactContext.startActivity(dialIntent)
                promise.resolve(true)
            } catch (err: Exception) {
                promise.reject("CALL_FAILED", err.message)
            }
        }
    }

    @ReactMethod
    fun answerCall(promise: Promise) {
        try {
            val success = WegrowInCallService.answerCurrentCall()
            promise.resolve(success)
        } catch (e: Exception) {
            promise.reject("ANSWER_FAILED", e.message)
        }
    }

    @ReactMethod
    fun endCall(promise: Promise) {
        try {
            val disconnected = WegrowInCallService.disconnectCurrentCall()
            if (disconnected) {
                promise.resolve(true)
                return
            }
            val telecomManager = reactContext.getSystemService(Context.TELECOM_SERVICE) as? TelecomManager
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                val ended = telecomManager?.endCall() ?: false
                promise.resolve(ended)
                return
            }
            Runtime.getRuntime().exec("input keyevent 6") // KEYCODE_ENDCALL
            promise.resolve(true)
        } catch (e: Exception) {
            try {
                Runtime.getRuntime().exec("input keyevent 6")
                promise.resolve(true)
            } catch (err: Exception) {
                promise.reject("END_CALL_FAILED", e.message)
            }
        }
    }

    @ReactMethod
    fun setSpeaker(enabled: Boolean, promise: Promise) {
        try {
            val res = WegrowInCallService.setSpeakerRoute(enabled)
            promise.resolve(res)
        } catch (e: Exception) {
            promise.reject("SPEAKER_FAILED", e.message)
        }
    }

    @ReactMethod
    fun setMute(enabled: Boolean, promise: Promise) {
        try {
            val res = WegrowInCallService.setMuteState(enabled)
            promise.resolve(res)
        } catch (e: Exception) {
            promise.reject("MUTE_FAILED", e.message)
        }
    }

    @ReactMethod
    fun sendDtmf(digit: String, promise: Promise) {
        try {
            if (digit.isNotEmpty()) {
                val res = WegrowInCallService.playDtmfTone(digit[0])
                promise.resolve(res)
            } else {
                promise.resolve(false)
            }
        } catch (e: Exception) {
            promise.reject("DTMF_FAILED", e.message)
        }
    }

    @ReactMethod
    fun holdCall(promise: Promise) {
        try {
            val res = WegrowInCallService.holdCurrentCall()
            promise.resolve(res)
        } catch (e: Exception) {
            promise.reject("HOLD_FAILED", e.message)
        }
    }

    @ReactMethod
    fun unholdCall(promise: Promise) {
        try {
            val res = WegrowInCallService.unholdCurrentCall()
            promise.resolve(res)
        } catch (e: Exception) {
            promise.reject("UNHOLD_FAILED", e.message)
        }
    }

    @ReactMethod
    fun mergeCalls(promise: Promise) {
        try {
            val res = WegrowInCallService.mergeConference()
            promise.resolve(res)
        } catch (e: Exception) {
            promise.reject("MERGE_FAILED", e.message)
        }
    }

    @ReactMethod
    fun swapCalls(promise: Promise) {
        try {
            val res = WegrowInCallService.swapCalls()
            promise.resolve(res)
        } catch (e: Exception) {
            promise.reject("SWAP_FAILED", e.message)
        }
    }

    @ReactMethod
    fun getContactName(phoneNumber: String, promise: Promise) {
        try {
            val name = WegrowInCallService.resolveContactName(reactContext, phoneNumber)
            promise.resolve(name)
        } catch (e: Exception) {
            promise.resolve("")
        }
    }

    @ReactMethod
    fun isDefaultDialer(promise: Promise) {
        try {
            val telecomManager = reactContext.getSystemService(Context.TELECOM_SERVICE) as? TelecomManager
            val defaultDialer = telecomManager?.defaultDialerPackage
            val isDefault = defaultDialer == reactContext.packageName
            promise.resolve(isDefault)
        } catch (e: Exception) {
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun requestDefaultDialer(promise: Promise) {
        try {
            val currentActivity = reactContext.currentActivity
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val roleManager = reactContext.getSystemService(RoleManager::class.java)
                if (roleManager != null && roleManager.isRoleAvailable(RoleManager.ROLE_DIALER)) {
                    val intent = roleManager.createRequestRoleIntent(RoleManager.ROLE_DIALER)
                    if (currentActivity != null) {
                        currentActivity.startActivityForResult(intent, 1001)
                        promise.resolve("PROMPT_SHOWN")
                        return
                    } else {
                        intent.flags = Intent.FLAG_ACTIVITY_NEW_TASK
                        reactContext.startActivity(intent)
                        promise.resolve("PROMPT_SHOWN")
                        return
                    }
                }
            }

            // Fallback 1: Open Default Apps Settings directly
            val intent = Intent(android.provider.Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK
            }
            reactContext.startActivity(intent)
            promise.resolve("SETTINGS_OPENED")
        } catch (e: Exception) {
            try {
                // Fallback 2: Open App Info Settings
                val appInfoIntent = Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                    data = Uri.parse("package:" + reactContext.packageName)
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK
                }
                reactContext.startActivity(appInfoIntent)
                promise.resolve("APP_SETTINGS_OPENED")
            } catch (err: Exception) {
                promise.reject("ROLE_REQUEST_FAILED", err.message)
            }
        }
    }

    @ReactMethod
    fun getLastCallLog(phoneNumber: String?, promise: Promise) {
        try {
            if (androidx.core.content.ContextCompat.checkSelfPermission(
                    reactContext,
                    android.Manifest.permission.READ_CALL_LOG
                ) != android.content.pm.PackageManager.PERMISSION_GRANTED
            ) {
                promise.resolve(null)
                return
            }

            val prefs = getOfficeSimPrefs()
            val isConfigured = prefs.getBoolean("office_sim_configured", false)
            val officeSubId = prefs.getInt("office_sim_sub_id", -1)
            val officeHandleId = prefs.getString("office_sim_handle_id", "") ?: ""
            val officeIccId = prefs.getString("office_sim_iccid", "") ?: ""

            val uri = android.provider.CallLog.Calls.CONTENT_URI
            val projection = arrayOf(
                android.provider.CallLog.Calls.NUMBER,
                android.provider.CallLog.Calls.DURATION,
                android.provider.CallLog.Calls.DATE,
                android.provider.CallLog.Calls.TYPE,
                android.provider.CallLog.Calls.PHONE_ACCOUNT_ID
            )

            val cursor = reactContext.contentResolver.query(
                uri,
                projection,
                null,
                null,
                "${android.provider.CallLog.Calls.DATE} DESC"
            )

            cursor?.use {
                val numIdx = it.getColumnIndex(android.provider.CallLog.Calls.NUMBER)
                val durIdx = it.getColumnIndex(android.provider.CallLog.Calls.DURATION)
                val dateIdx = it.getColumnIndex(android.provider.CallLog.Calls.DATE)
                val typeIdx = it.getColumnIndex(android.provider.CallLog.Calls.TYPE)
                val accountIdIdx = it.getColumnIndex(android.provider.CallLog.Calls.PHONE_ACCOUNT_ID)

                val cleanTarget = (phoneNumber ?: "").filter { c -> c.isDigit() }.takeLast(7)

                // Check up to top 10 recent call logs to find match for dialed number on the Office SIM
                var count = 0
                while (it.moveToNext() && count < 10) {
                    count++
                    val phoneAccountId = if (accountIdIdx != -1) it.getString(accountIdIdx) ?: "" else ""

                    // Strict check: if office SIM is configured, verify this call log belongs to Office SIM
                    if (isConfigured) {
                        val officeSlot = prefs.getInt("office_sim_slot", -1)
                        val matchesHandle = officeHandleId.isNotEmpty() && phoneAccountId == officeHandleId
                        val matchesIcc = officeIccId.isNotEmpty() && (phoneAccountId == officeIccId || phoneAccountId.startsWith(officeIccId) || officeIccId.startsWith(phoneAccountId))
                        val matchesSub = officeSubId != -1 && phoneAccountId == "$officeSubId"
                        val matchesSlot = officeSlot != -1 && phoneAccountId == "$officeSlot"
                        if (!matchesHandle && !matchesSub && !matchesIcc && !matchesSlot) {
                            continue // Skip personal SIM calls!
                        }
                    }

                    val rawNum = if (numIdx != -1) it.getString(numIdx) ?: "" else ""
                    val cleanNum = rawNum.filter { c -> c.isDigit() }.takeLast(7)

                    if (cleanTarget.isEmpty() || cleanNum == cleanTarget || (cleanTarget.length >= 7 && (cleanNum.endsWith(cleanTarget) || cleanTarget.endsWith(cleanNum)))) {
                        val durationSecs = if (durIdx != -1) it.getInt(durIdx) else 0
                        val timestamp = if (dateIdx != -1) it.getLong(dateIdx) else 0L
                        val callType = if (typeIdx != -1) it.getInt(typeIdx) else 0

                        val map = Arguments.createMap().apply {
                            putString("number", rawNum)
                            putInt("durationSeconds", durationSecs)
                            putDouble("timestamp", timestamp.toDouble())
                            putInt("callType", callType)
                            putBoolean("isOfficeSim", true)
                        }
                        promise.resolve(map)
                        return
                    }
                }
            }
            promise.resolve(null)
        } catch (e: Exception) {
            promise.resolve(null)
        }
    }

    @ReactMethod
    fun getTodayOfficeCallLogs(promise: Promise) {
        try {
            val arr = Arguments.createArray()
            if (androidx.core.content.ContextCompat.checkSelfPermission(
                    reactContext,
                    android.Manifest.permission.READ_CALL_LOG
                ) != android.content.pm.PackageManager.PERMISSION_GRANTED
            ) {
                promise.resolve(arr)
                return
            }

            val prefs = getOfficeSimPrefs()
            val isConfigured = prefs.getBoolean("office_sim_configured", false)
            val officeSlot = prefs.getInt("office_sim_slot", -1)
            val officeSubId = prefs.getInt("office_sim_sub_id", -1)
            val officeHandleId = prefs.getString("office_sim_handle_id", "") ?: ""
            val officeIccId = prefs.getString("office_sim_iccid", "") ?: ""

            // Start of today in IST (Asia/Kolkata)
            val cal = java.util.Calendar.getInstance(java.util.TimeZone.getTimeZone("Asia/Kolkata")).apply {
                set(java.util.Calendar.HOUR_OF_DAY, 0)
                set(java.util.Calendar.MINUTE, 0)
                set(java.util.Calendar.SECOND, 0)
                set(java.util.Calendar.MILLISECOND, 0)
            }
            val startOfTodayMs = cal.timeInMillis

            val uri = android.provider.CallLog.Calls.CONTENT_URI
            val projection = arrayOf(
                android.provider.CallLog.Calls.NUMBER,
                android.provider.CallLog.Calls.DURATION,
                android.provider.CallLog.Calls.DATE,
                android.provider.CallLog.Calls.TYPE,
                android.provider.CallLog.Calls.PHONE_ACCOUNT_ID
            )

            val cursor = reactContext.contentResolver.query(
                uri,
                projection,
                "${android.provider.CallLog.Calls.DATE} >= ?",
                arrayOf(startOfTodayMs.toString()),
                "${android.provider.CallLog.Calls.DATE} DESC"
            )

            cursor?.use {
                val numIdx = it.getColumnIndex(android.provider.CallLog.Calls.NUMBER)
                val durIdx = it.getColumnIndex(android.provider.CallLog.Calls.DURATION)
                val dateIdx = it.getColumnIndex(android.provider.CallLog.Calls.DATE)
                val typeIdx = it.getColumnIndex(android.provider.CallLog.Calls.TYPE)
                val accountIdIdx = it.getColumnIndex(android.provider.CallLog.Calls.PHONE_ACCOUNT_ID)

                var count = 0
                while (it.moveToNext() && count < 500) {
                    count++
                    val phoneAccountId = if (accountIdIdx != -1) it.getString(accountIdIdx) ?: "" else ""

                    if (isConfigured) {
                        val matchesHandle = officeHandleId.isNotEmpty() && (
                            phoneAccountId == officeHandleId ||
                            phoneAccountId.contains(officeHandleId, ignoreCase = true) ||
                            officeHandleId.contains(phoneAccountId, ignoreCase = true)
                        )
                        val matchesIcc = officeIccId.isNotEmpty() && (
                            phoneAccountId == officeIccId ||
                            phoneAccountId.contains(officeIccId, ignoreCase = true) ||
                            officeIccId.contains(phoneAccountId, ignoreCase = true)
                        )
                        val matchesSub = officeSubId != -1 && (
                            phoneAccountId == "$officeSubId" ||
                            phoneAccountId.endsWith("$officeSubId")
                        )
                        val matchesSlot = officeSlot != -1 && (
                            phoneAccountId == "$officeSlot" ||
                            (phoneAccountId.isEmpty() && officeSlot == 0)
                        )
                        if (!matchesHandle && !matchesSub && !matchesIcc && !matchesSlot) {
                            continue
                        }
                    }

                    val rawNum = if (numIdx != -1) it.getString(numIdx) ?: "" else ""
                    val durationSecs = if (durIdx != -1) it.getInt(durIdx) else 0
                    val timestamp = if (dateIdx != -1) it.getLong(dateIdx) else 0L
                    val callType = if (typeIdx != -1) it.getInt(typeIdx) else 0

                    val map = Arguments.createMap().apply {
                        putString("number", rawNum)
                        putInt("durationSeconds", durationSecs)
                        putDouble("timestamp", timestamp.toDouble())
                        putInt("rawCallType", callType)
                        putString("callType", when (callType) {
                            android.provider.CallLog.Calls.INCOMING_TYPE -> "INCOMING"
                            android.provider.CallLog.Calls.MISSED_TYPE -> "MISSED"
                            android.provider.CallLog.Calls.REJECTED_TYPE -> "REJECTED"
                            android.provider.CallLog.Calls.OUTGOING_TYPE -> "OUTGOING"
                            else -> "UNKNOWN"
                        })
                        putString("phoneAccountId", phoneAccountId)
                    }
                    arr.pushMap(map)
                }
            }
            promise.resolve(arr)
        } catch (e: Exception) {
            Log.w(TAG, "getTodayOfficeCallLogs error: ${e.message}")
            promise.resolve(Arguments.createArray())
        }
    }

    @ReactMethod
    fun getAppVersionInfo(promise: Promise) {
        try {
            val pInfo = reactContext.packageManager.getPackageInfo(reactContext.packageName, 0)
            val versionCode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                pInfo.longVersionCode
            } else {
                @Suppress("DEPRECATION")
                pInfo.versionCode.toLong()
            }
            val map = Arguments.createMap().apply {
                putDouble("versionCode", versionCode.toDouble())
                putString("versionName", pInfo.versionName ?: "1.0.0")
                putString("packageName", reactContext.packageName)
            }
            promise.resolve(map)
        } catch (e: Exception) {
            promise.reject("VERSION_ERROR", e.message)
        }
    }

    @ReactMethod
    fun downloadAndInstallApk(apkUrl: String, promise: Promise) {
        try {
            val fileName = "WegrowTelecaller_Update_${System.currentTimeMillis()}.apk"
            val downloadsDir = reactContext.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)
            
            // Clean up old update APKs
            downloadsDir?.listFiles()?.forEach { file ->
                if (file.name.startsWith("WegrowTelecaller_Update") && file.name.endsWith(".apk")) {
                    file.delete()
                }
            }

            val destinationFile = File(downloadsDir, fileName)

            val request = DownloadManager.Request(Uri.parse(apkUrl)).apply {
                setTitle("WeGrow Telecaller Update")
                setDescription("Downloading latest update...")
                setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                setDestinationUri(Uri.fromFile(destinationFile))
                setMimeType("application/vnd.android.package-archive")
            }

            val downloadManager = reactContext.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
            val downloadId = downloadManager.enqueue(request)

            val onComplete = object : BroadcastReceiver() {
                override fun onReceive(context: Context?, intent: Intent?) {
                    try {
                        reactContext.unregisterReceiver(this)
                    } catch (_: Exception) {}

                    val id = intent?.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1) ?: -1
                    if (id == downloadId && destinationFile.exists()) {
                        triggerApkInstall(destinationFile)
                    }
                }
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                reactContext.registerReceiver(
                    onComplete,
                    IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE),
                    Context.RECEIVER_NOT_EXPORTED
                )
            } else {
                reactContext.registerReceiver(
                    onComplete,
                    IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE)
                )
            }

            promise.resolve(true)
        } catch (e: Exception) {
            Log.e(TAG, "Error in downloadAndInstallApk: ${e.message}", e)
            promise.reject("DOWNLOAD_ERROR", e.message)
        }
    }

    private fun triggerApkInstall(file: File) {
        try {
            val context = reactContext
            val contentUri = FileProvider.getUriForFile(
                context,
                "${context.packageName}.provider",
                file
            )

            val intent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(contentUri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }

            context.startActivity(intent)
        } catch (e: Exception) {
            Log.e(TAG, "Error launching package installer: ${e.message}", e)
        }
    }

    // ─────────────────────────────────────────────────────────────────────────
    // CALL RECORDING FINDER — Locates the latest recording saved by System Phone
    // Works with: Xiaomi, Samsung, Realme, Oppo, Vivo, OnePlus built-in auto-recorders
    // ─────────────────────────────────────────────────────────────────────────
    @ReactMethod
    fun getLatestCallRecording(afterTimestampMs: Double, promise: Promise) {
        try {
            val afterMs = afterTimestampMs.toLong()

            // All known recording folder paths across different Android manufacturers
            val searchDirs = mutableListOf<File>()

            // 1. Standard MediaStore query first (most reliable across Android 10+)
            val mediaStoreFile = findViaMediaStore(afterMs)
            if (mediaStoreFile != null) {
                promise.resolve(mediaStoreFile)
                return
            }

            // 2. Manufacturer-specific folders
            val externalStorage = Environment.getExternalStorageDirectory()
            val candidates = listOf(
                // Xiaomi / MIUI
                File(externalStorage, "MIUI/sound_recorder/call_rec"),
                File(externalStorage, "Recordings/Call"),
                File(externalStorage, "recordings/call"),
                // Samsung
                File(externalStorage, "Call"),
                File(externalStorage, "PhoneRecord"),
                // Realme / Oppo / ColorOS
                File(externalStorage, "ColorOS/PhoneRecord"),
                File(externalStorage, "ColorOS/Recording/CallRecord"),
                File(externalStorage, "Recorder/PhoneRecord"),
                // Vivo / FuntouchOS
                File(externalStorage, "Record/PhoneRecord"),
                File(externalStorage, "BBKRecorder/PhoneRecord"),
                // OnePlus / OxygenOS
                File(externalStorage, "CallRecordings"),
                File(externalStorage, "OnePlus/CallRecordings"),
                // Generic
                File(externalStorage, "PhoneRecordings"),
                File(externalStorage, "CallRecord"),
                File(externalStorage, "Sounds"),
                // App-specific internal storage
                File(reactContext.getExternalFilesDir(null), "CallRecordings"),
                File(reactContext.filesDir, "CallRecordings")
            )

            var latestFile: File? = null
            var latestModified = afterMs

            for (dir in candidates) {
                if (!dir.exists() || !dir.isDirectory) continue
                try {
                    dir.listFiles()?.forEach { f ->
                        val ext = f.extension.lowercase()
                        if ((ext == "mp3" || ext == "m4a" || ext == "aac" || ext == "amr" || ext == "wav" || ext == "3gp") &&
                            f.lastModified() > latestModified
                        ) {
                            latestModified = f.lastModified()
                            latestFile = f
                        }
                    }
                } catch (e: Exception) {
                    Log.w(TAG, "Cannot read dir ${dir.absolutePath}: ${e.message}")
                }
            }

            if (latestFile != null) {
                val map = Arguments.createMap().apply {
                    putString("path", latestFile!!.absolutePath)
                    putString("name", latestFile!!.name)
                    putDouble("size", latestFile!!.length().toDouble())
                    putDouble("lastModified", latestFile!!.lastModified().toDouble())
                }
                promise.resolve(map)
            } else {
                promise.resolve(null)
            }
        } catch (e: Exception) {
            Log.e(TAG, "getLatestCallRecording error: ${e.message}", e)
            promise.resolve(null)
        }
    }

    @ReactMethod
    fun shareReportFile(csvContent: String, fileName: String, title: String, promise: Promise) {
        try {
            val cacheDir = reactContext.cacheDir
            val reportsDir = File(cacheDir, "reports")
            if (!reportsDir.exists()) reportsDir.mkdirs()

            val file = File(reportsDir, fileName)
            file.writeText(csvContent, Charsets.UTF_8)

            val uri = androidx.core.content.FileProvider.getUriForFile(
                reactContext,
                "${reactContext.packageName}.provider",
                file
            )

            val mimeType = when {
                fileName.endsWith(".xls") -> "application/vnd.ms-excel"
                fileName.endsWith(".xlsx") -> "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                fileName.endsWith(".html") -> "text/html"
                else -> "text/csv"
            }

            val shareIntent = Intent(Intent.ACTION_SEND).apply {
                type = mimeType
                putExtra(Intent.EXTRA_STREAM, uri)
                putExtra(Intent.EXTRA_SUBJECT, title)
                flags = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK
            }

            val chooser = Intent.createChooser(shareIntent, title).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK
            }
            reactContext.startActivity(chooser)
            promise.resolve(true)
        } catch (e: Exception) {
            Log.e(TAG, "shareReportFile error: ${e.message}", e)
            promise.reject("SHARE_ERROR", e.message)
        }
    }

    private fun findViaMediaStore(afterMs: Long): com.facebook.react.bridge.WritableMap? {
        return try {
            val uri = android.provider.MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
            val projection = arrayOf(
                android.provider.MediaStore.Audio.Media.DATA,
                android.provider.MediaStore.Audio.Media.DISPLAY_NAME,
                android.provider.MediaStore.Audio.Media.SIZE,
                android.provider.MediaStore.Audio.Media.DATE_MODIFIED
            )
            // Look for audio files modified after the call started
            val afterSecs = afterMs / 1000
            val selection = "${android.provider.MediaStore.Audio.Media.DATE_MODIFIED} > ?"
            val selectionArgs = arrayOf(afterSecs.toString())
            val sortOrder = "${android.provider.MediaStore.Audio.Media.DATE_MODIFIED} DESC"

            var resultMap: com.facebook.react.bridge.WritableMap? = null

            reactContext.contentResolver.query(uri, projection, selection, selectionArgs, sortOrder)?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val pathIdx = cursor.getColumnIndex(android.provider.MediaStore.Audio.Media.DATA)
                    val nameIdx = cursor.getColumnIndex(android.provider.MediaStore.Audio.Media.DISPLAY_NAME)
                    val sizeIdx = cursor.getColumnIndex(android.provider.MediaStore.Audio.Media.SIZE)
                    val dateIdx = cursor.getColumnIndex(android.provider.MediaStore.Audio.Media.DATE_MODIFIED)

                    val path = if (pathIdx != -1) cursor.getString(pathIdx) ?: "" else ""
                    val name = if (nameIdx != -1) cursor.getString(nameIdx) ?: "" else path.substringAfterLast("/")

                    // Heuristic: file name usually contains "call", "record", "phone" etc.
                    val lowerName = name.lowercase()
                    val isLikelyCallRecording = lowerName.contains("call") ||
                        lowerName.contains("record") ||
                        lowerName.contains("phone") ||
                        lowerName.contains("rec_") ||
                        path.lowercase().contains("call") ||
                        path.lowercase().contains("record")

                    if (path.isNotEmpty() && isLikelyCallRecording) {
                        val size = if (sizeIdx != -1) cursor.getLong(sizeIdx) else 0L
                        val dateModified = if (dateIdx != -1) cursor.getLong(dateIdx) * 1000L else 0L

                        resultMap = Arguments.createMap().apply {
                            putString("path", path)
                            putString("name", name)
                            putDouble("size", size.toDouble())
                            putDouble("lastModified", dateModified.toDouble())
                        }
                    }
                }
            }
            resultMap
        } catch (e: Exception) {
            Log.w(TAG, "MediaStore query failed: ${e.message}")
            null
        }
    }
}
