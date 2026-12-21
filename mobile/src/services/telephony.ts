import * as Linking from "expo-linking";
import { Alert, NativeEventEmitter, NativeModules, Platform, PermissionsAndroid } from "react-native";
import { StorageService } from "./storage";

const { WegrowTelephony } = NativeModules;
const telephonyEmitter = WegrowTelephony ? new NativeEventEmitter(WegrowTelephony) : null;

export interface NativeCallStateEvent {
  state: "DIALING" | "RINGING" | "CONNECTING" | "ACTIVE" | "DISCONNECTED" | "HOLDING" | "UNKNOWN";
  rawState?: number;
  phoneNumber?: string;
  contactName?: string;
  isIncoming?: boolean;
  durationSeconds?: number;
  activeTimeMs?: number;
  isAttended?: boolean;
  isSpeaker?: boolean;
  isMuted?: boolean;
  hasHeldCall?: boolean;
  heldPhoneNumber?: string;
  heldContactName?: string;
  isConference?: boolean;
  isOfficeSim?: boolean;
}

export interface SimCardInfo {
  slotIndex: number;
  subscriptionId: number;
  carrierName: string;
  displayName: string;
  iccId: string;
  phoneAccountHandleId: string;
}

export interface OfficeSimPreference {
  slotIndex: number;
  subscriptionId: number;
  carrierName: string;
  displayName: string;
  iccId: string;
  phoneAccountHandleId: string;
  isConfigured: boolean;
}

export interface OfficeCallLoggedEvent {
  phoneNumber: string;
  durationSeconds: number;
  timestamp: number;
  callType: "INCOMING" | "MISSED" | "REJECTED" | "OUTGOING" | "UNKNOWN";
  rawCallType: number;
  isIncoming: boolean;
  isMissed: boolean;
  isOfficeSim: boolean;
}

let activeSimDialSession: {
  phone: string;
  name: string;
  startTime: number;
} | null = null;

export const TelephonyService = {
  getActiveDialSession(): { phone: string; name: string; startTime: number } | null {
    return activeSimDialSession;
  },

  clearActiveDialSession() {
    activeSimDialSession = null;
  },

  // STRICT PERMANENT SAFETY GUARD
  isBlockedNumber(phone: string): boolean {
    const rawDigits = String(phone || "").replace(/\D/g, "");
    return rawDigits.includes("9952337331");
  },

  formatIndianPhoneNumber(rawPhone: string): string {
    const clean = String(rawPhone || "").replace(/\D/g, "");
    if (clean.length === 10) return clean;
    if (clean.length === 12 && clean.startsWith("91")) return clean.substring(2);
    if (clean.length === 11 && clean.startsWith("0")) return clean.substring(1);
    return clean;
  },

  onCallStateChanged(callback: (event: NativeCallStateEvent) => void) {
    if (!telephonyEmitter) return { remove: () => {} };
    return telephonyEmitter.addListener("onCallStateChanged", callback);
  },

  onOfficeCallLogged(callback: (event: OfficeCallLoggedEvent) => void) {
    if (!telephonyEmitter) return { remove: () => {} };
    return telephonyEmitter.addListener("onOfficeCallLogged", callback);
  },

  async getAvailableSimCards(): Promise<SimCardInfo[]> {
    if (Platform.OS === "android" && WegrowTelephony?.getAvailableSimCards) {
      try {
        return await WegrowTelephony.getAvailableSimCards();
      } catch (e) {
        console.warn("getAvailableSimCards error:", e);
        return [];
      }
    }
    return [];
  },

  async setOfficeSim(sim: SimCardInfo): Promise<boolean> {
    if (Platform.OS === "android" && WegrowTelephony?.setOfficeSim) {
      try {
        const res = await WegrowTelephony.setOfficeSim(sim);
        // Also mirror in AsyncStorage for fast JS access
        await StorageService.setOfficeSimInfo(sim);
        return res;
      } catch (e) {
        console.warn("setOfficeSim error:", e);
        return false;
      }
    }
    return false;
  },

  async getOfficeSim(): Promise<OfficeSimPreference | null> {
    if (Platform.OS === "android" && WegrowTelephony?.getOfficeSim) {
      try {
        return await WegrowTelephony.getOfficeSim();
      } catch (e) {
        console.warn("getOfficeSim error:", e);
        return null;
      }
    }
    return null;
  },

  async clearOfficeSim(): Promise<boolean> {
    if (Platform.OS === "android" && WegrowTelephony?.clearOfficeSim) {
      try {
        const res = await WegrowTelephony.clearOfficeSim();
        await StorageService.clearOfficeSimInfo();
        return res;
      } catch (e) {
        return false;
      }
    }
    return false;
  },

  async checkOverlayPermission(): Promise<boolean> {
    if (Platform.OS === "android" && WegrowTelephony?.checkOverlayPermission) {
      try {
        return await WegrowTelephony.checkOverlayPermission();
      } catch {
        return false;
      }
    }
    return true;
  },

  async requestOverlayPermission(): Promise<boolean> {
    if (Platform.OS === "android" && WegrowTelephony?.requestOverlayPermission) {
      try {
        return await WegrowTelephony.requestOverlayPermission();
      } catch {
        return false;
      }
    }
    return true;
  },

  async consumePendingOfficeCall(): Promise<OfficeCallLoggedEvent | null> {
    if (Platform.OS === "android" && WegrowTelephony?.consumePendingOfficeCall) {
      try {
        return await WegrowTelephony.consumePendingOfficeCall();
      } catch {
        return null;
      }
    }
    return null;
  },

  async getCurrentCallState(): Promise<NativeCallStateEvent | null> {
    if (Platform.OS === "android" && WegrowTelephony?.getCurrentCallState) {
      try {
        return await WegrowTelephony.getCurrentCallState();
      } catch {
        return null;
      }
    }
    return null;
  },

  async requestTelephonyPermissions(): Promise<boolean> {
    if (Platform.OS !== "android") return true;
    try {
      const permissions = [
        PermissionsAndroid.PERMISSIONS.CALL_PHONE,
        PermissionsAndroid.PERMISSIONS.READ_CALL_LOG,
        PermissionsAndroid.PERMISSIONS.READ_PHONE_STATE,
      ];
      const results = await PermissionsAndroid.requestMultiple(permissions);
      const callPhoneOk =
        results[PermissionsAndroid.PERMISSIONS.CALL_PHONE] === PermissionsAndroid.RESULTS.GRANTED;
      const callLogOk =
        results[PermissionsAndroid.PERMISSIONS.READ_CALL_LOG] === PermissionsAndroid.RESULTS.GRANTED;
      return callPhoneOk && callLogOk;
    } catch {
      return false;
    }
  },

  async hasTelephonyPermissions(): Promise<boolean> {
    if (Platform.OS !== "android") return true;
    try {
      const callPhone = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.CALL_PHONE);
      const callLog = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.READ_CALL_LOG);
      return callPhone && callLog;
    } catch {
      return false;
    }
  },

  async getTodayOfficeCallLogs(): Promise<
    Array<{
      number: string;
      durationSeconds: number;
      timestamp: number;
      rawCallType: number;
      callType: string;
      phoneAccountId?: string;
    }>
  > {
    if (Platform.OS === "android" && WegrowTelephony?.getTodayOfficeCallLogs) {
      try {
        const res = await WegrowTelephony.getTodayOfficeCallLogs();
        return Array.isArray(res) ? res : [];
      } catch (e) {
        console.warn("getTodayOfficeCallLogs error:", e);
      }
    }
    return [];
  },

  async getLastCallLog(phoneNumber?: string): Promise<{
    number: string;
    durationSeconds: number;
    timestamp: number;
    startTimestamp?: number;
    endTimestamp?: number;
    callType: number;
  } | null> {
    if (Platform.OS === "android" && WegrowTelephony?.getLastCallLog) {
      try {
        return await WegrowTelephony.getLastCallLog(phoneNumber || null);
      } catch {
        return null;
      }
    }
    return null;
  },

  async dialViaSIM(
    phoneNumber: string,
    studentName?: string,
    appModeParam?: "jobz" | "admission"
  ): Promise<{ success: boolean; error?: string }> {
    if (!phoneNumber) {
      Alert.alert("Invalid Number", "Please provide a valid phone number.");
      return { success: false, error: "Empty phone number" };
    }

    // STRICT SAFETY CHECK
    if (this.isBlockedNumber(phoneNumber)) {
      Alert.alert(
        "Call Blocked",
        "Calling 9952337331 is strictly and permanently blocked on Wegrow CRM."
      );
      return { success: false, error: "Number strictly blocked" };
    }

    const clean10Digits = this.formatIndianPhoneNumber(phoneNumber);
    if (clean10Digits.length < 7) {
      Alert.alert("Invalid Number", "Phone number must have at least 7 to 10 digits.");
      return { success: false, error: "Number too short" };
    }

    // Check runtime permissions on Android before dialing
    if (Platform.OS === "android") {
      const hasPerms = await this.hasTelephonyPermissions();
      if (!hasPerms) {
        const granted = await this.requestTelephonyPermissions();
        if (!granted) {
          Alert.alert(
            "Phone Permissions Required",
            "Please grant Call Phone and Call Log permissions so the app can place direct calls and automatically verify call duration."
          );
          return { success: false, error: "Permissions not granted" };
        }
      }
    }

    // Auto-detect active mode from storage if not passed directly
    const activeAppMode = appModeParam || (await StorageService.getAppMode());

    // Track dial session so Post-Call form automatically pops up upon call end
    activeSimDialSession = {
      phone: clean10Digits,
      name: studentName || (activeAppMode === "jobz" ? "Job Candidate" : "Student"),
      startTime: Date.now(),
    };

    // 1. IN ADMISSION CRM MODE: ALWAYS USE WEGROW IN-APP DIALER!
    if (activeAppMode === "admission") {
      if (Platform.OS === "android" && WegrowTelephony?.directCall) {
        try {
          await WegrowTelephony.directCall(clean10Digits);
          return { success: true };
        } catch (e: any) {
          console.warn("WegrowTelephony directCall error:", e);
        }
      }
    }

    // 2. IN JOBZ CRM MODE: 1-CLICK DIRECT CALL VIA GOOGLE DIALER!
    // Directly places the cellular call without requiring telecaller to press call again in Google Dialer!
    if (activeAppMode === "jobz" || !activeAppMode) {
      if (Platform.OS === "android" && WegrowTelephony?.directPhoneCall) {
        try {
          await WegrowTelephony.directPhoneCall(clean10Digits);
          return { success: true };
        } catch (e: any) {
          const errMsg = String(e?.message || e || "");
          if (errMsg.includes("OFFICE_SIM_NOT_FOUND") || errMsg.includes("Office SIM")) {
            Alert.alert(
              "Office SIM Missing",
              "Office SIM is not detected in your phone! To protect your personal privacy, calling using your personal SIM is blocked."
            );
            return { success: false, error: "Office SIM not detected" };
          }
          console.warn("directPhoneCall error, checking office SIM config:", e);
        }
      }

      // If office SIM is configured, strictly avoid generic Linking.openURL (which might dial personal SIM)
      const officeSim = await this.getOfficeSim();
      if (officeSim?.isConfigured) {
        Alert.alert("Dialing Error", "Could not route call through Office SIM. Please check phone permissions.");
        return { success: false, error: "Could not route via Office SIM" };
      }

      try {
        const telUrl = `tel:${clean10Digits}`;
        await Linking.openURL(telUrl);
        return { success: true };
      } catch (err: any) {
        Alert.alert("Dialing Error", err.message || "Failed to launch phone dialer");
        return { success: false, error: err.message };
      }
    }

    // Fallback to standard Linking intent
    try {
      const telUrl = `tel:${clean10Digits}`;
      await Linking.openURL(telUrl);
      return { success: true };
    } catch (err: any) {
      Alert.alert("Dialing Error", err.message || "Failed to launch phone dialer");
      return { success: false, error: err.message };
    }
  },

  async answerCall(): Promise<boolean> {
    if (Platform.OS === "android" && WegrowTelephony?.answerCall) {
      try {
        return await WegrowTelephony.answerCall();
      } catch (err) {
        console.warn("WegrowTelephony answerCall error:", err);
      }
    }
    return false;
  },

  async endCall(): Promise<boolean> {
    if (Platform.OS === "android" && WegrowTelephony?.endCall) {
      try {
        return await WegrowTelephony.endCall();
      } catch (err) {
        console.warn("WegrowTelephony endCall error:", err);
      }
    }
    return false;
  },

  async setSpeaker(enabled: boolean): Promise<boolean> {
    if (Platform.OS === "android" && WegrowTelephony?.setSpeaker) {
      try {
        return await WegrowTelephony.setSpeaker(enabled);
      } catch (err) {
        console.warn("WegrowTelephony setSpeaker error:", err);
      }
    }
    return false;
  },

  async setMute(enabled: boolean): Promise<boolean> {
    if (Platform.OS === "android" && WegrowTelephony?.setMute) {
      try {
        return await WegrowTelephony.setMute(enabled);
      } catch (err) {
        console.warn("WegrowTelephony setMute error:", err);
      }
    }
    return false;
  },

  async sendDtmf(digit: string): Promise<boolean> {
    if (Platform.OS === "android" && WegrowTelephony?.sendDtmf) {
      try {
        return await WegrowTelephony.sendDtmf(digit);
      } catch (err) {
        console.warn("WegrowTelephony sendDtmf error:", err);
      }
    }
    return false;
  },

  async holdCall(): Promise<boolean> {
    if (Platform.OS === "android" && WegrowTelephony?.holdCall) {
      try {
        return await WegrowTelephony.holdCall();
      } catch (err) {
        console.warn("WegrowTelephony holdCall error:", err);
      }
    }
    return false;
  },

  async unholdCall(): Promise<boolean> {
    if (Platform.OS === "android" && WegrowTelephony?.unholdCall) {
      try {
        return await WegrowTelephony.unholdCall();
      } catch (err) {
        console.warn("WegrowTelephony unholdCall error:", err);
      }
    }
    return false;
  },

  async mergeCalls(): Promise<boolean> {
    if (Platform.OS === "android" && WegrowTelephony?.mergeCalls) {
      try {
        return await WegrowTelephony.mergeCalls();
      } catch (err) {
        console.warn("WegrowTelephony mergeCalls error:", err);
      }
    }
    return false;
  },

  async swapCalls(): Promise<boolean> {
    if (Platform.OS === "android" && WegrowTelephony?.swapCalls) {
      try {
        return await WegrowTelephony.swapCalls();
      } catch (err) {
        console.warn("WegrowTelephony swapCalls error:", err);
      }
    }
    return false;
  },

  async getContactName(phoneNumber: string): Promise<string> {
    if (Platform.OS === "android" && WegrowTelephony?.getContactName) {
      try {
        return await WegrowTelephony.getContactName(phoneNumber);
      } catch {
        return "";
      }
    }
    return "";
  },

  async checkIsDefaultDialer(): Promise<boolean> {
    if (Platform.OS === "android" && WegrowTelephony?.isDefaultDialer) {
      try {
        return await WegrowTelephony.isDefaultDialer();
      } catch {
        return false;
      }
    }
    return false;
  },

  async promptSetAsDefaultDialer(): Promise<boolean> {
    if (Platform.OS === "android" && WegrowTelephony?.requestDefaultDialer) {
      try {
        await WegrowTelephony.requestDefaultDialer();
        return true;
      } catch (err: any) {
        Alert.alert("Default Dialer", "Please select Wegrow Telecaller in Settings -> Default Apps -> Phone app.");
        return false;
      }
    }
    return false;
  },

  openWhatsAppChat(phone: string, studentName?: string, courseName?: string) {
    const cleanDigits = phone.replace(/\D/g, "");
    const formatted = cleanDigits.length === 10 ? `91${cleanDigits}` : cleanDigits;
    const namePart = studentName ? `Hello ${studentName}! ` : "Vanakkam! ";
    const coursePart = courseName ? ` regarding the ${courseName} program.` : ".";
    const msg = encodeURIComponent(
      `${namePart}This is WeGrow Skill Campus${coursePart} How can we help you regarding career training and admissions?`
    );
    Linking.openURL(`https://wa.me/${formatted}?text=${msg}`).catch(() => {
      Alert.alert("Error", "WhatsApp is not installed on this device.");
    });
  },

  async getAppVersionInfo(): Promise<{ versionCode: number; versionName: string; packageName: string } | null> {
    if (Platform.OS === "android" && WegrowTelephony?.getAppVersionInfo) {
      try {
        return await WegrowTelephony.getAppVersionInfo();
      } catch (e) {
        console.warn("getAppVersionInfo error:", e);
      }
    }
    return { versionCode: 1, versionName: "1.0.0", packageName: "com.wegrow.telecaller" };
  },

  async downloadAndInstallApk(apkUrl: string): Promise<boolean> {
    if (Platform.OS === "android" && WegrowTelephony?.downloadAndInstallApk) {
      try {
        await WegrowTelephony.downloadAndInstallApk(apkUrl);
        return true;
      } catch (err: any) {
        console.warn("downloadAndInstallApk error:", err);
        // Fallback to browser download
        Linking.openURL(apkUrl).catch(() => {});
        return false;
      }
    }
    Linking.openURL(apkUrl).catch(() => {});
    return true;
  },

  /**
   * CALL RECORDING FINDER
   * Finds the latest call recording saved by the phone's built-in auto-recorder
   * (Xiaomi/Samsung/Realme/Oppo/Vivo/OnePlus) after a given timestamp.
   * Returns file path, name, size, lastModified — or null if not found.
   */
  async getLatestCallRecording(afterTimestampMs: number): Promise<{
    path: string;
    name: string;
    size: number;
    lastModified: number;
  } | null> {
    if (Platform.OS === "android" && WegrowTelephony?.getLatestCallRecording) {
      try {
        const result = await WegrowTelephony.getLatestCallRecording(afterTimestampMs);
        return result || null;
      } catch (e) {
        console.warn("getLatestCallRecording error:", e);
      }
    }
    return null;
  },

  /**
   * Shares a CSV report as a real file attachment (.csv) via Android FileProvider
   */
  async shareReportFile(csvContent: string, fileName: string, title: string): Promise<boolean> {
    if (Platform.OS === "android" && WegrowTelephony?.shareReportFile) {
      try {
        await WegrowTelephony.shareReportFile(csvContent, fileName, title);
        return true;
      } catch (err) {
        console.warn("WegrowTelephony shareReportFile error:", err);
      }
    }
    return false;
  },
};
