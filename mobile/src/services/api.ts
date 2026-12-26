import AsyncStorage from "@react-native-async-storage/async-storage";
import { CallRecord, CallDisposition, Lead } from "../types";
import { StorageService } from "./storage";
import { TelephonyService } from "./telephony";
import { getISTDate, formatISTTimeSec } from "../utils/ist";

const fetchWithTimeout = async (url: string, options: RequestInit = {}, timeoutMs = 8000): Promise<Response> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
};

export const ApiService = {
  async getBaseUrl(): Promise<string> {
    const activeMode = await StorageService.getAppMode();
    const settings = await StorageService.getSettings();
    if (activeMode === "jobz") {
      const url = settings.jobzServerUrl || "https://crm-jobz-backend.vercel.app";
      if (
        !url ||
        url.includes("wegrowjobz.vercel.app") ||
        url.includes("wegrowcrm.vercel.app") ||
        url.includes("192.168.1.41") ||
        url.includes("192.168.29.60")
      ) {
        return "https://crm-jobz-backend.vercel.app";
      }
      return url.endsWith("/") ? url.slice(0, -1) : url;
    }
    let url = settings.admissionServerUrl || "https://wegrowcrm.vercel.app";
    if (!url || url.includes("192.168.1.41")) {
      url = "https://wegrowcrm.vercel.app";
    }
    if (url.endsWith("/")) url = url.slice(0, -1);
    return url;
  },

  async getTodayStaffMetrics(callerName: string): Promise<{ totalCalls: number; spokenSeconds: number }> {
    const today = getISTDate();
    try {
      const baseUrl = await this.getBaseUrl();
      const res = await fetchWithTimeout(
        `${baseUrl}/api/mobile/metrics?callerName=${encodeURIComponent(callerName || "")}&date=${encodeURIComponent(today)}`,
        { method: "GET", headers: { "Cache-Control": "no-cache" } },
        6000
      );
      if (res.ok) {
        const json = await res.json();
        if (json?.success) {
          return {
            totalCalls: Number(json.totalCalls) || 0,
            spokenSeconds: Number(json.spokenSeconds) || 0,
          };
        }
      }
    } catch {}

    // Offline fallback: check local storage
    try {
      const history = await StorageService.getCallHistory();
      const todayCalls = history.filter(
        (c) =>
          c.callDate === today &&
          (!c.callerName || c.callerName.toLowerCase().includes(callerName.toLowerCase()))
      );
      const attended = todayCalls.filter(
        (c) => (c.durationSeconds || 0) > 0 || c.outcome === "Attended Call"
      );
      return {
        totalCalls: attended.length,
        spokenSeconds: todayCalls.reduce((sum, c) => sum + (c.durationSeconds || 0), 0),
      };
    } catch {
      return { totalCalls: 0, spokenSeconds: 0 };
    }
  },

  async fetchTodayQueue(): Promise<{ success: boolean; leads: Lead[]; error?: string }> {
    const activeMode = await StorageService.getAppMode();

    try {
      const baseUrl = await this.getBaseUrl();
      const res = await fetchWithTimeout(
        `${baseUrl}/api/mobile/queue?mode=${encodeURIComponent(activeMode)}`,
        { method: "GET", headers: { "Content-Type": "application/json", "Cache-Control": "no-cache" } },
        10000
      );

      if (res.ok) {
        const data = await res.json();
        if (data?.success && Array.isArray(data.leads)) {
          const leads: Lead[] = data.leads;
          await StorageService.saveCachedLeads(leads);
          const callersInLeads = Array.from(
            new Set(
              leads
                .map((l) => (l.assignedCaller || "").trim())
                .filter((c) => Boolean(c) && c.toLowerCase() !== "unassigned")
            )
          );
          for (const c of callersInLeads) {
            await StorageService.addStaffMember(c);
          }
          return { success: true, leads };
        }
      }
    } catch (err) {
      console.warn("Backend fetchTodayQueue error:", err);
    }

    const cached = await StorageService.getCachedLeads();
    return {
      success: false,
      leads: cached,
      error: "Loaded offline cache.",
    };
  },

  async fetchAllCalls(): Promise<{ success: boolean; calls: CallRecord[]; error?: string }> {
    const collectedCalls: CallRecord[] = [];
    const seenIds = new Set<string>();
    const seenSignatures = new Set<string>();
    const rawPool: CallRecord[] = [];

    const isAutoCall = (c: CallRecord) =>
      String(c.id || "").startsWith("CR-AUTO-") ||
      String(c.remarks || c.notes || "").includes("Auto-recorded from Office SIM");

    const makeCallSig = (phone?: string, date?: string, time?: string) => {
      const cleanPhone = String(phone || "").replace(/\D/g, "").slice(-10);
      const cleanDate = String(date || "").trim();
      const m = String(time || "").match(/(\d+):(\d+)(?::(\d+))?\s*(AM|PM)?/i);
      if (cleanPhone && cleanDate && m) {
        let h = parseInt(m[1], 10);
        const min = parseInt(m[2], 10);
        const sec = parseInt(m[3] || "0", 10);
        const ap = (m[4] || "").toUpperCase();
        if (ap === "PM" && h < 12) h += 12;
        if (ap === "AM" && h === 12) h = 0;
        return `${cleanPhone}_${cleanDate}_s${h * 3600 + min * 60 + sec}`;
      }
      const cleanTime = String(time || "").replace(/[^0-9a-zA-Z]/g, "").toLowerCase();
      return cleanPhone && cleanDate && cleanTime ? `${cleanPhone}_${cleanDate}_${cleanTime}` : "";
    };

    const addUniqueCall = (c: CallRecord) => {
      const sig = makeCallSig(
        c.phone || c.studentPhone,
        c.callDate,
        c.callTime || c.fromTime || c.callStartTime
      );
      const idKey = c.id || sig;
      if (idKey && seenIds.has(idKey)) return;
      if (sig && seenSignatures.has(sig)) return;
      if (idKey) seenIds.add(idKey);
      if (sig) seenSignatures.add(sig);
      collectedCalls.push(c);
    };

    let fetchedCloudOk = false;
    try {
      const activeMode = await StorageService.getAppMode();
      const baseUrl = await this.getBaseUrl();
      const res = await fetchWithTimeout(
        `${baseUrl}/api/mobile/calls?mode=${encodeURIComponent(activeMode)}&days=21&limit=400`,
        { method: "GET", headers: { "Cache-Control": "no-cache" } },
        10000
      );

      if (res.ok) {
        const json = await res.json();
        if (json?.success && Array.isArray(json.calls)) {
          fetchedCloudOk = true;
          json.calls.forEach((c: CallRecord) => rawPool.push(c));
        }
      }
    } catch (err) {
      console.warn("Backend fetchAllCalls error:", err);
    }

    // Merge pending offline calls + unsynced local callHistory calls (so offline forms NEVER vanish!)
    try {
      const [pendingCalls, localHistory] = await Promise.all([
        StorageService.getPendingCalls(),
        StorageService.getCallHistory(),
      ]);
      pendingCalls.forEach((local) => {
        rawPool.push({ ...local, syncedToCrm: false });
      });
      localHistory.forEach((local) => {
        if (!fetchedCloudOk || local.syncedToCrm === false) {
          rawPool.push(local);
        }
      });
    } catch {}

    // Prefer manual CR-* form saves over CR-AUTO-* duplicates when deduplicating
    rawPool.sort((a, b) => {
      const aAuto = isAutoCall(a) ? 1 : 0;
      const bAuto = isAutoCall(b) ? 1 : 0;
      if (aAuto !== bAuto) return aAuto - bAuto;
      return (b.timestamp || 0) - (a.timestamp || 0);
    });
    rawPool.forEach(addUniqueCall);
    collectedCalls.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

    if (collectedCalls.length > 0) {
      await StorageService.saveCallHistory(collectedCalls);
      return {
        success: fetchedCloudOk,
        calls: collectedCalls,
        ...(fetchedCloudOk ? {} : { error: "Offline mode. Showing cached calls." }),
      };
    }

    const cachedHistory = await StorageService.getCallHistory();
    return { success: false, calls: cachedHistory, error: "Offline mode. Showing cached calls." };
  },

  async fetchCallStatus(): Promise<{ success: boolean; data?: any }> {
    try {
      const baseUrl = await this.getBaseUrl();
      const res = await fetchWithTimeout(
        `${baseUrl}/api/mobile/status`,
        { method: "GET", headers: { "Content-Type": "application/json" } },
        5000
      );
      if (res.ok) {
        const data = await res.json();
        return { success: true, data };
      }
      return { success: false };
    } catch {
      return { success: false };
    }
  },

  async logCallOutcome(
    record: CallRecord,
    skipRequeueOnFail = false
  ): Promise<{ success: boolean; cloudSynced: boolean; error?: string }> {
    let cloudSynced = false;
    const activeMode = await StorageService.getAppMode();

    const cleanDigits = (record.phone || "").replace(/\D/g, "");
    const last10 = cleanDigits.slice(-10);
    const callId = record.id || `cr-mob-${Date.now()}`;
    record.id = callId;
    if (!record.leadId || record.leadId.startsWith("inq-")) {
      record.leadId = `LD-MOB-${Date.now()}`;
    }

    const dateStr = record.callDate || getISTDate(record.timestamp || Date.now());
    const endMs = record.timestamp || Date.now();
    const durSec = typeof record.durationSeconds === "number" ? record.durationSeconds : 0;
    const startMs = endMs - durSec * 1000;

    const validStartTime =
      record.callStartTime &&
      record.callStartTime !== "11:59 AM" &&
      (durSec === 0 || record.callStartTime !== record.callEndTime)
        ? record.callStartTime
        : formatISTTimeSec(new Date(startMs));

    const validEndTime =
      record.callEndTime && record.callEndTime !== "11:59 AM"
        ? record.callEndTime
        : formatISTTimeSec(new Date(endMs));

    record.callDate = dateStr;
    record.callStartTime = validStartTime;
    record.callEndTime = validEndTime;
    record.callTime = record.callTime || validStartTime;
    record.fromTime = record.fromTime || validStartTime;
    record.endTime = record.endTime || validEndTime;

    try {
      const baseUrl = await this.getBaseUrl();
      if (baseUrl && baseUrl.startsWith("http")) {
        const res = await fetchWithTimeout(
          `${baseUrl}/api/mobile/calls`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              mode: activeMode,
              record: {
                ...record,
                phone: record.phone || last10,
                callDate: dateStr,
                callStartTime: validStartTime,
                callEndTime: validEndTime,
              },
            }),
          },
          8000
        );
        if (res.ok) {
          const json = await res.json();
          if (json?.cloudSynced || json?.success) {
            cloudSynced = true;
            if (json.leadId) record.leadId = json.leadId;
          }
        }
      }
    } catch {}

    record.syncedToCrm = cloudSynced;
    await StorageService.addCallRecord(record);

    if (cloudSynced) {
      return { success: true, cloudSynced: true };
    }

    if (!skipRequeueOnFail) {
      await StorageService.addPendingCall(record);
    }
    return { success: true, cloudSynced: false, error: "Saved locally. Auto-syncing to cloud." };
  },

  async autoLogOfficeCall(data: {
    phone: string;
    durationSeconds: number;
    callType: string;
    isMissed: boolean;
    isIncoming: boolean;
    timestamp: number;
    callerName: string;
  }): Promise<{ success: boolean; leadId?: string; isNewCandidate?: boolean }> {
    const cleanDigits = (data.phone || "").replace(/\D/g, "").slice(-10);
    if (!cleanDigits || cleanDigits.length < 7) return { success: false };

    try {
      const startMs = data.timestamp || Date.now();
      const dur = data.isMissed ? 0 : data.durationSeconds || 0;
      const endMs = startMs + dur * 1000;
      const startDate = new Date(startMs);
      const localDateStr = getISTDate(startDate);
      const startTimeStr = formatISTTimeSec(startDate);
      const endTimeStr = formatISTTimeSec(new Date(endMs));
      const formattedDur = `${Math.floor(dur / 60)}m ${dur % 60}s`;
      const disposition: CallDisposition =
        data.isMissed || dur === 0 ? "Not Answered" : ("" as CallDisposition);

      let existingLeadId: string | undefined;
      let existingName = data.isIncoming ? "Incoming Candidate" : "Job Candidate";
      let isNewCandidate = false;
      let autoSynced = false;

      try {
        const baseUrl = await this.getBaseUrl();
        const res = await fetchWithTimeout(
          `${baseUrl}/api/mobile/calls/auto`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(data),
          },
          6000
        );
        if (res.ok) {
          const json = await res.json();
          if (json?.ignored) return { success: true };
          if (json?.success) {
            autoSynced = true;
            existingLeadId = json.leadId;
            if (json.studentName) existingName = json.studentName;
            isNewCandidate = Boolean(json.isNewCandidate);
          }
        }
      } catch {}

      const normalizedCallType: CallRecord["callType"] =
        data.callType === "INCOMING" || data.callType === "OUTGOING" || data.callType === "MISSED"
          ? data.callType
          : data.isMissed
          ? "MISSED"
          : data.isIncoming
          ? "INCOMING"
          : "OUTGOING";

      const callRecord: CallRecord = {
        id: `CR-AUTO-${startMs}`,
        leadId: existingLeadId || `inq-${cleanDigits}`,
        studentName: existingName,
        phone: cleanDigits,
        callerName: data.callerName || "Muthumeena",
        callDate: localDateStr,
        callType: normalizedCallType,
        outcome: data.isMissed ? "Not Attended Call" : dur > 0 ? "Attended Call" : "Not Attended Call",
        disposition,
        durationSeconds: dur,
        formattedDuration: formattedDur,
        callStartTime: startTimeStr,
        callEndTime: endTimeStr,
        notes: `Auto-recorded from Office SIM (${data.callType}). Spoke for ${formattedDur} (${startTimeStr} - ${endTimeStr}).`,
        remarks: `Auto-recorded from Office SIM (${data.callType}). Spoke for ${formattedDur} (${startTimeStr} - ${endTimeStr}).`,
        timestamp: startMs,
        syncedToCrm: autoSynced,
      };

      await StorageService.addCallRecord(callRecord);
      if (!autoSynced) {
        await StorageService.addPendingCall(callRecord);
      }
      return { success: true, leadId: existingLeadId, isNewCandidate };
    } catch (e) {
      console.warn("autoLogOfficeCall error:", e);
      return { success: false };
    }
  },

  async syncPendingCalls(): Promise<{ syncedCount: number; pendingCount: number }> {
    const [pending, history] = await Promise.all([
      StorageService.getPendingCalls(),
      StorageService.getCallHistory(),
    ]);

    const cutoffDate = getISTDate(Date.now(), -7);
    const queueMap = new Map<string, CallRecord>();
    for (const r of pending) {
      if (r?.id) queueMap.set(r.id, r);
    }
    for (const h of history) {
      if (h?.id && h.syncedToCrm === false) {
        const d = String(h.callDate || "").slice(0, 10);
        if (!d || d >= cutoffDate) {
          if (!queueMap.has(h.id)) {
            queueMap.set(h.id, h);
          }
        }
      }
    }

    const toSync = Array.from(queueMap.values());
    if (toSync.length === 0) return { syncedCount: 0, pendingCount: 0 };

    let successCount = 0;
    const remaining: CallRecord[] = [];

    for (const record of toSync) {
      const res = await this.logCallOutcome(record, true);
      if (res.cloudSynced) {
        successCount++;
      } else {
        remaining.push({ ...record, syncedToCrm: false });
      }
    }

    if (remaining.length === 0) {
      await StorageService.clearPendingCalls();
    } else {
      await StorageService.savePendingCalls(remaining);
    }
    return { syncedCount: successCount, pendingCount: remaining.length };
  },

  async backfillTodayOfficeCallsFromDevice(callerName: string): Promise<{ uploadedCount: number }> {
    try {
      const deviceLogs = await TelephonyService.getTodayOfficeCallLogs();
      if (!deviceLogs || deviceLogs.length === 0) return { uploadedCount: 0 };

      const baseUrl = await this.getBaseUrl();
      const res = await fetchWithTimeout(
        `${baseUrl}/api/mobile/calls/backfill`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            callerName: callerName || "Muthumeena",
            deviceLogs,
          }),
        },
        12000
      );
      if (res.ok) {
        const json = await res.json();
        return { uploadedCount: Number(json?.uploadedCount) || 0 };
      }
      return { uploadedCount: 0 };
    } catch (e) {
      console.warn("backfillTodayOfficeCallsFromDevice error:", e);
      return { uploadedCount: 0 };
    }
  },

  async toggleVacancyTick(payload: {
    callId: string;
    phone?: string;
    studentName?: string;
    courseInterested?: string;
    callerName?: string;
    qualification?: string;
    callDate?: string;
    nextTicked: boolean;
    updatedRemarks: string;
    nextMindset: string;
  }): Promise<boolean> {
    try {
      const baseUrl = await this.getBaseUrl();
      const res = await fetchWithTimeout(
        `${baseUrl}/api/mobile/calls/vacancy-tick`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
        6000
      );
      return res.ok;
    } catch {
      return false;
    }
  },

  async syncAttendanceRecord(att: any): Promise<boolean> {
    try {
      const payload: any = {
        id: att.id || `att-${att.date}-${att.callerName}`,
        caller_name: att.callerName,
        date: att.date,
        login_time: att.loginTime,
        logout_time: att.logoutTime || null,
        punch_in_timestamp: att.punchInTimestamp || null,
        punch_out_timestamp: att.punchOutTimestamp || null,
        total_calls_today: att.totalCallsToday || 0,
        spoken_seconds: att.spokenSeconds || 0,
        working_hours_formatted: att.workingHoursFormatted || null,
        status: att.status || "Punched In",
        updated_at: new Date().toISOString(),
      };

      const baseUrl = await ApiService.getBaseUrl();
      const targetUrl = baseUrl ? `${baseUrl}/api/attendance` : "https://crm-jobz-backend.vercel.app/api/attendance";
      const res = await fetchWithTimeout(
        targetUrl,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
        8000
      );
      return res.ok;
    } catch {
      return false;
    }
  },

  async lookupLeadFromCloudUnified(rawPhone: string): Promise<Lead | null> {
    if (!rawPhone) return null;
    try {
      const baseUrl = await this.getBaseUrl();
      const res = await fetchWithTimeout(
        `${baseUrl}/api/mobile/lookup?phone=${encodeURIComponent(rawPhone)}`,
        { method: "GET", headers: { "Cache-Control": "no-cache" } },
        4000
      );
      if (res.ok) {
        const json = await res.json();
        if (json?.success && json?.lead) {
          return json.lead as Lead;
        }
      }
    } catch {}
    return null;
  },

  async checkAppUpdate(): Promise<{
    hasUpdate: boolean;
    latestVersion?: string;
    latestVersionCode?: number;
    currentVersion?: string;
    currentVersionCode?: number;
    releaseNotes?: string[];
    apkUrl?: string;
    forceUpdate?: boolean;
  }> {
    try {
      const baseUrl = await this.getBaseUrl();
      const current = await TelephonyService.getAppVersionInfo();
      const currentCode = current?.versionCode || 1;
      const currentName = current?.versionName || "1.0.0";

      const res = await fetchWithTimeout(
        `${baseUrl}/api/app-version`,
        { headers: { "Cache-Control": "no-cache" } },
        4000
      );

      if (!res.ok) return { hasUpdate: false, currentVersion: currentName, currentVersionCode: currentCode };

      const data = await res.json();
      const latestCode = Number(data.versionCode || 1);
      const hasUpdate = latestCode > currentCode;

      return {
        hasUpdate,
        latestVersion: data.versionName || "1.0.1",
        latestVersionCode: latestCode,
        currentVersion: currentName,
        currentVersionCode: currentCode,
        releaseNotes: data.releaseNotes || [],
        apkUrl: data.apkUrl || data.fallbackApkUrl || `${baseUrl}/api/download-apk`,
        forceUpdate: !!data.forceUpdate,
      };
    } catch {
      return { hasUpdate: false };
    }
  },

  async syncStaffMembers(): Promise<string[]> {
    const cached = await StorageService.getStaffMembers();
    const staffSet = new Set<string>(cached);
    const deletedStaffSet = new Set<string>();

    try {
      const previouslyDeleted = await StorageService.getDeletedStaff();
      previouslyDeleted.forEach((d) => deletedStaffSet.add(d.toLowerCase().trim()));
    } catch {}

    const applyTelecallerMetadata = async (t: any) => {
      const cleanName = (t?.name || "").trim();
      if (!cleanName || cleanName.toLowerCase() === "unassigned") return;
      if (deletedStaffSet.has(cleanName.toLowerCase())) return;
      staffSet.add(cleanName);
      await StorageService.saveStaffPassword(cleanName, (t.password && String(t.password).trim()) || "1234");
      if (t.avatar) {
        await StorageService.saveStaffAvatar(cleanName, t.avatar);
      }
      await StorageService.saveStaffStatus(cleanName, {
        isFrozen: Boolean(t.isFrozen || t.status === "Inactive"),
        status: t.status || "Active",
        role: t.role || "Telecalling Executive",
      });
    };

    try {
      const baseUrl = await this.getBaseUrl();
      if (baseUrl) {
        const res = await fetchWithTimeout(
          `${baseUrl}/api/staff`,
          { headers: { "Cache-Control": "no-cache" } },
          5000
        );
        if (res.ok) {
          const data = await res.json();
          if (data && Array.isArray(data.deletedStaffNames)) {
            data.deletedStaffNames.forEach((d: string) => {
              if (d) deletedStaffSet.add(d.toLowerCase().trim());
            });
          }
          if (data && Array.isArray(data.telecallers) && data.telecallers.length > 0) {
            staffSet.clear();
            for (const t of data.telecallers) {
              await applyTelecallerMetadata(t);
            }
          } else if (data && Array.isArray(data.staffNames) && data.staffNames.length > 0) {
            staffSet.clear();
            data.staffNames.forEach((n: string) => {
              if (n && typeof n === "string" && n.trim().toLowerCase() !== "unassigned") {
                const trimmed = n.trim();
                if (!deletedStaffSet.has(trimmed.toLowerCase())) {
                  staffSet.add(trimmed);
                }
              }
            });
          }
        }
      }
    } catch {}

    for (const member of Array.from(staffSet)) {
      if (deletedStaffSet.has(member.toLowerCase().trim())) {
        staffSet.delete(member);
      }
    }

    if (!deletedStaffSet.has("muthumeena")) {
      staffSet.add("Muthumeena");
    }

    await StorageService.saveDeletedStaff(Array.from(deletedStaffSet));
    const merged = Array.from(staffSet);
    await StorageService.saveStaffMembers(merged);
    return merged;
  },

  async getCachedFormConfig(): Promise<{
    candidateDispositions?: string[];
    hrDispositions?: string[];
    jobRoles?: string[];
    customFields?: Array<{
      id: string;
      label: string;
      type: "text" | "number" | "chips";
      category: "both" | "candidate" | "hr";
      placeholder?: string;
      options?: string[];
      enabled: boolean;
    }>;
  } | null> {
    try {
      const raw = await AsyncStorage.getItem("@wegrow_mobile_form_config");
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },

  async fetchMobileFormConfig(): Promise<any | null> {
    try {
      const baseUrl = await ApiService.getBaseUrl();
      const res = await fetchWithTimeout(
        `${baseUrl}/api/form-config`,
        { headers: { "Cache-Control": "no-cache" } },
        5000
      );
      if (res.ok) {
        const json = await res.json();
        if (json?.success && json?.config) {
          await AsyncStorage.setItem("@wegrow_mobile_form_config", JSON.stringify(json.config));
          return json.config;
        }
      }
    } catch {}
    return await ApiService.getCachedFormConfig();
  },
};
