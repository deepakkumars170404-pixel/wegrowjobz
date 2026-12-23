import AsyncStorage from "@react-native-async-storage/async-storage";
import { CallRecord, CallDisposition, Lead } from "../types";
import { StorageService } from "./storage";
import { supabaseMobile, isSupabaseReady } from "./supabase";
import { TelephonyService } from "./telephony";
import { getISTDate, formatISTTimeSec } from "../utils/ist";

export const ApiService = {
  async getBaseUrl(): Promise<string> {
    const activeMode = await StorageService.getAppMode();
    const settings = await StorageService.getSettings();
    if (activeMode === "jobz") {
      const url = settings.jobzServerUrl || "https://wegrowjobz.vercel.app";
      if (!url || url.includes("wegrowcrm.vercel.app") || url.includes("192.168.1.41")) {
        return "https://wegrowjobz.vercel.app";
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
    let totalCalls = 0;
    let spokenSeconds = 0;

    if (isSupabaseReady() && supabaseMobile) {
      try {
        const { data, error } = await supabaseMobile
          .from("jobz_calls")
          .select("duration_seconds, outcome")
          .eq("call_date", today)
          .ilike("caller_name", `%${callerName}%`);

        if (!error && data && data.length > 0) {
          const attended = data.filter(
            (c: any) => (c.duration_seconds || 0) > 0 || c.outcome === "Attended Call"
          );
          totalCalls = attended.length;
          spokenSeconds = data.reduce((sum: number, c: any) => sum + (c.duration_seconds || 0), 0);
          return { totalCalls, spokenSeconds };
        }
      } catch (err) {
        console.warn("Supabase getTodayStaffMetrics error:", err);
      }
    }

    // Fallback: check local storage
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
      totalCalls = attended.length;
      spokenSeconds = todayCalls.reduce((sum, c) => sum + (c.durationSeconds || 0), 0);
    } catch {}

    return { totalCalls, spokenSeconds };
  },

  async fetchTodayQueue(): Promise<{ success: boolean; leads: Lead[]; error?: string }> {
    const activeMode = await StorageService.getAppMode();
    const isJobz = activeMode === "jobz";
    const leadsTable = isJobz ? "jobz_leads" : "leads";
    const followUpsTable = isJobz ? "jobz_follow_ups" : "follow_ups";
    const callsRelation = isJobz ? "jobz_calls(*)" : "calls(*)";

    // 1. First try Supabase Cloud (Works from ANYWHERE on 4G/5G mobile data or Wi-Fi)
    if (isSupabaseReady() && supabaseMobile) {
      try {
        let dbLeads: any[] | null = null;
        let dbFollowUps: any[] = [];

        // Fetch from target table (flat query — NO slow nested jobz_calls(*) embed!)
        const { data, error } = await supabaseMobile
          .from(leadsTable)
          .select("*")
          .order("created_at", { ascending: false })
          .limit(800);

        if (!error && data) {
          dbLeads = data;
        }

        // Fetch follow ups & recent calls (>= 2026-12-16)
        const callsTable = isJobz ? "jobz_calls" : "calls";
        let spokenPhones = new Set<string>();
        let missedCountByPhone = new Map<string, number>();
        let lastMissedDateByPhone = new Map<string, string>();
        let lastSpokenDateByPhone = new Map<string, string>();
        try {
          const [{ data: fuData, error: fuErr }, { data: scData }] = await Promise.all([
            supabaseMobile.from(followUpsTable).select("*").neq("status", "Completed"),
            supabaseMobile
              .from(callsTable)
              .select("phone, duration_seconds, call_date")
              .gte("call_date", "2026-12-16"),
          ]);
          if (!fuErr && fuData) {
            dbFollowUps = fuData;
          }
          if (Array.isArray(scData)) {
            scData.forEach((sc: any) => {
              const p10 = String(sc.phone || "").replace(/\D/g, "").slice(-10);
              if (p10.length < 7) return;
              const cDate = String(sc.call_date || "").slice(0, 10);
              if ((sc.duration_seconds || 0) > 0) {
                spokenPhones.add(p10);
                const prevSp = lastSpokenDateByPhone.get(p10) || "";
                if (cDate > prevSp) lastSpokenDateByPhone.set(p10, cDate);
              } else {
                missedCountByPhone.set(p10, (missedCountByPhone.get(p10) || 0) + 1);
                const prev = lastMissedDateByPhone.get(p10) || "";
                if (cDate > prev) lastMissedDateByPhone.set(p10, cDate);
              }
            });
          }
        } catch {}

        if (dbLeads && dbLeads.length > 0) {
          const leads: Lead[] = dbLeads.map((l: any) => {
            const clean = (l.phone || "").replace(/\D/g, "").slice(-10);
            const matchingFu = dbFollowUps.find(
              (fu: any) =>
                fu.lead_id === l.id ||
                (fu.phone && String(fu.phone).replace(/\D/g, "").endsWith(clean))
            );

            const fuDate = l.next_follow_up_date || (matchingFu ? matchingFu.scheduled_date || matchingFu.follow_up_date : "") || "";
            const fuTime = l.next_follow_up_time || (matchingFu ? matchingFu.scheduled_time || matchingFu.follow_up_time : "") || "";

            const hasPhoneSpoken = clean.length >= 7 && spokenPhones.has(clean);
            const missedCnt = clean.length >= 7 ? (missedCountByPhone.get(clean) || 0) : 0;
            const lastMissedDate = clean.length >= 7 ? (lastMissedDateByPhone.get(clean) || "") : "";
            const lastSpokenDate = clean.length >= 7 ? (lastSpokenDateByPhone.get(clean) || "") : "";
            const latestCallDate =
              [String(l.last_call_date || "").slice(0, 10), lastMissedDate, lastSpokenDate]
                .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
                .sort()
                .pop() || "";

            return {
              id: l.id,
              studentName: l.student_name,
              phone: l.phone,
              email: l.email || "",
              courseInterested: l.course_interested || l.preferred_domain || "",
              preferredDomain: l.preferred_domain || l.course_interested || "",
              experienceYears: l.experience_years || "",
              currentCompany: l.current_company || "",
              expectedSalary: l.expected_salary || "",
              noticePeriod: l.notice_period || "",
              leadSource: l.lead_source || (isJobz ? "Job Portal" : "Phone"),
              enquiryDate: l.enquiry_date || "",
              nextFollowUpDate: fuDate,
              nextFollowUpTime: fuTime,
              assignedCaller: l.assigned_caller || (matchingFu ? matchingFu.caller_name : "") || "",
              status: l.status || (fuDate ? "Follow-up" : "New"),
              priority: l.priority || "Warm",
              stage: l.stage || (fuDate ? "Call Scheduled" : "New Enquiry"),
              callCount: hasPhoneSpoken
                ? Math.max(1, l.call_count || 1)
                : missedCnt > 0
                ? Math.max(missedCnt, l.call_count || 0)
                : (l.call_count || (l.calls ? l.calls.length : 0)),
              lastCallDate: latestCallDate || l.last_call_date || "",
              lastCallOutcome: hasPhoneSpoken
                ? "Attended Call"
                : missedCnt > 0
                ? "Not Answered"
                : (l.last_call_outcome || ""),
              qualification: l.qualification || "",
              passedOutYear: l.passed_out_year || "",
              collegeName: l.college_name || "",
              currentCity: l.city || "",
              notes: [],
              appMode: activeMode,
              callRecordingUri: l.call_recording_uri || "",
            };
          });

          const seenPhones = new Set<string>();
          const dedupedLeads: Lead[] = [];
          for (const l of leads) {
            const cleanPhone = (l.phone || "").replace(/\D/g, "").slice(-10);
            const lowerName = (l.studentName || "").toLowerCase().trim();
            // Filter out system staff registry row, dummy test numbers, and test names
            if (
              l.id === "SYS-STAFF-REGISTRY" ||
              cleanPhone === "1234567890" ||
              cleanPhone === "9876543210" ||
              lowerName === "test" ||
              lowerName === "dummy"
            ) {
              continue;
            }

            const key = cleanPhone || l.id;
            if (!seenPhones.has(key)) {
              seenPhones.add(key);
              dedupedLeads.push(l);
            }
          }

          await StorageService.saveCachedLeads(dedupedLeads);
          // Auto-register callers present in downloaded leads (ignore "Unassigned")
          const callersInLeads = Array.from(
            new Set(
              dedupedLeads
                .map((l) => (l.assignedCaller || "").trim())
                .filter((c) => Boolean(c) && c.toLowerCase() !== "unassigned")
            )
          );
          for (const c of callersInLeads) {
            await StorageService.addStaffMember(c);
          }
          return { success: true, leads: dedupedLeads };
        } else if (dbLeads && dbLeads.length === 0) {
          // Table exists but has 0 leads
          return { success: true, leads: [] };
        }
      } catch (sbErr) {
        console.warn("Supabase fetch queue error:", sbErr);
      }
    }

    // 2. Try Local CRM Server Wi-Fi (Only if baseUrl configured, with 2-second timeout)
    try {
      const baseUrl = await this.getBaseUrl();
      if (baseUrl && baseUrl.startsWith("http")) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 2000);
        const res = await fetch(`${baseUrl}/api/leads`, {
          method: "GET",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
        });
        clearTimeout(timeoutId);

        if (res.ok) {
          const data = await res.json();
          const rawLeads: any[] = Array.isArray(data) ? data : data.leads || [];
          const rawFu: any[] = Array.isArray(data.followUps) ? data.followUps : [];

          const seenPhones = new Set<string>();
          const dedupedLeads: Lead[] = [];
          for (const l of rawLeads) {
            const cleanPhone = (l.phone || "").replace(/\D/g, "").slice(-10);
            const matchingFu = rawFu.find(
              (fu: any) =>
                fu.leadId === l.id ||
                (fu.phone && String(fu.phone).replace(/\D/g, "").endsWith(cleanPhone))
            );

            const fuDate = l.nextFollowUpDate || (matchingFu ? matchingFu.followUpDate || matchingFu.scheduled_date : "") || "";
            const fuTime = l.nextFollowUpTime || (matchingFu ? matchingFu.followUpTime || matchingFu.scheduled_time : "") || "";

            const formattedLead: Lead = {
              ...l,
              nextFollowUpDate: fuDate,
              nextFollowUpTime: fuTime,
              stage: l.stage || (fuDate ? "Call Scheduled" : "Interested"),
            };

            const key = cleanPhone || l.id;
            if (!seenPhones.has(key)) {
              seenPhones.add(key);
              dedupedLeads.push(formattedLead);
            }
          }
          if (dedupedLeads.length > 0) {
            await StorageService.saveCachedLeads(dedupedLeads);
            const callersInLeads = Array.from(new Set(dedupedLeads.map(l => (l.assignedCaller || '').trim()).filter(Boolean)));
            for (const c of callersInLeads) {
              await StorageService.addStaffMember(c);
            }
          }
          return { success: true, leads: dedupedLeads };
        }
      }
    } catch {}

    // 3. Fallback to offline cached leads on phone storage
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
    // 1. Fetch directly from Supabase Cloud (jobz_calls)
    if (isSupabaseReady() && supabaseMobile) {
      try {
        const activeMode = await StorageService.getAppMode();
        const callsTable = activeMode === "jobz" ? "jobz_calls" : "calls";

        const callsSince = getISTDate(Date.now(), -21);
        const { data: dbCalls, error: cErr } = await supabaseMobile
          .from(callsTable)
          .select("*")
          .gte("call_date", callsSince)
          .order("created_at", { ascending: false })
          .limit(400);

        if (!cErr && Array.isArray(dbCalls)) {
          fetchedCloudOk = true;
          dbCalls.forEach((c: any) => {
            const rawDur = c.duration_seconds ?? c.durationSeconds;
            const parsedDur =
              typeof rawDur === "number"
                ? rawDur
                : typeof c.duration === "string" && c.duration.includes(":")
                ? c.duration.split(":").reduce((acc: number, time: string) => 60 * acc + +time, 0)
                : 0;
            const formatted =
              c.duration ||
              `${Math.floor(parsedDur / 60)
                .toString()
                .padStart(2, "0")}:${(parsedDur % 60).toString().padStart(2, "0")}`;
            const timeVal = c.call_time || c.from_time || "";
            const dateVal = c.call_date || "";

            rawPool.push({
              id: c.id,
              leadId: c.lead_id || "",
              studentName: c.student_name || "Candidate",
              phone: c.phone || "",
              studentPhone: c.phone || "",
              callerName: c.caller_name || "Staff",
              disposition: c.mindset || c.outcome || "",
              outcome: c.outcome || (parsedDur > 0 ? "Attended Call" : "Not Attended Call"),
              mindset: c.mindset || "",
              durationSeconds: parsedDur,
              duration_seconds: parsedDur,
              formattedDuration: formatted,
              duration: formatted,
              durationFormatted: c.duration_formatted || `${parsedDur} seconds`,
              qualification: c.qualification || "",
              passedOutYear: c.passed_out_year || "",
              collegeName: c.college_name || "",
              courseInterested: c.course_interested || c.preferred_domain || "",
              preferredDomain: c.preferred_domain || c.course_interested || "",
              experienceYears: c.experience_years || "",
              studentCourse: c.course_interested || "",
              callStartTime: c.from_time || timeVal,
              callEndTime: c.end_time || timeVal,
              callDate: dateVal,
              callTime: timeVal,
              fromTime: c.from_time || timeVal,
              endTime: c.end_time || timeVal,
              notes: c.remarks || "",
              remarks: c.remarks || "",
              timestamp: c.created_at ? new Date(c.created_at).getTime() : Date.now(),
              syncedToCrm: true,
              callRecordingUri: c.call_recording_uri || "",
            });
          });
        }
      } catch (sbCallsErr) {
        console.warn("Supabase fetch calls error:", sbCallsErr);
      }
    }

    // 2. Merge pending offline calls + unsynced local callHistory calls (so local forms NEVER vanish!)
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

    // Final sort: newest first
    collectedCalls.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

    if (collectedCalls.length > 0) {
      await StorageService.saveCallHistory(collectedCalls);
      return { success: fetchedCloudOk, calls: collectedCalls, ...(fetchedCloudOk ? {} : { error: "Offline mode. Showing cached calls." }) };
    }

    const cachedHistory = await StorageService.getCallHistory();
    return { success: false, calls: cachedHistory, error: "Offline mode. Showing cached calls." };
  },

  async fetchCallStatus(): Promise<{ success: boolean; data?: any }> {
    try {
      const baseUrl = await this.getBaseUrl();
      const res = await fetch(`${baseUrl}/api/mobile/status`, {
        method: "GET",
        headers: { "Content-Type": "application/json" },
      });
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
    const isJobz = activeMode === "jobz";
    const leadsTable = isJobz ? "jobz_leads" : "leads";
    const callsTable = isJobz ? "jobz_calls" : "calls";
    const followUpsTable = isJobz ? "jobz_follow_ups" : "follow_ups";

    let safeLeadId = record.leadId;
    const cleanDigits = (record.phone || "").replace(/\D/g, "");
    const last10 = cleanDigits.slice(-10);

    // If Supabase is ready, check if this phone already exists in leadsTable to use existing lead ID
    if (isSupabaseReady() && supabaseMobile && last10) {
      try {
        const { data: existingLeads } = await supabaseMobile
          .from(leadsTable)
          .select("id")
          .like("phone", `%${last10}`)
          .limit(1);
        if (existingLeads && existingLeads.length > 0 && existingLeads[0].id) {
          safeLeadId = existingLeads[0].id;
        }
      } catch {}
    }
    if (!safeLeadId || safeLeadId.startsWith("inq-")) {
      safeLeadId = `LD-MOB-${Date.now()}`;
    }
    record.leadId = safeLeadId;
    const callId = record.id || `cr-mob-${Date.now()}`;

    const mappedStatus =
      record.disposition === "Not Interested"
        ? "Lost"
        : record.disposition === "Visit to Institute"
        ? "Counselling Scheduled"
        : record.disposition === "Joined"
        ? "Admitted"
        : record.disposition || (record.nextFollowUpDate ? "Follow-up" : "");

    const dateStr = record.callDate || getISTDate(record.timestamp || Date.now());
    const endMs = record.timestamp || Date.now();
    const durSec = typeof record.durationSeconds === "number" ? record.durationSeconds : 0;
    const startMs = endMs - durSec * 1000;
    const formatTimeWithSec = (d: Date) => formatISTTimeSec(d);

    const validStartTime =
      record.callStartTime &&
      record.callStartTime !== "11:59 AM" &&
      (durSec === 0 || record.callStartTime !== record.callEndTime)
        ? record.callStartTime
        : formatTimeWithSec(new Date(startMs));

    const validEndTime =
      record.callEndTime && record.callEndTime !== "11:59 AM"
        ? record.callEndTime
        : formatTimeWithSec(new Date(endMs));

    // 1. DIRECT SYNC TO SUPABASE CLOUD (Zero dependency on same Wi-Fi!)
    // Works wherever phone is connected: Jio/Airtel 4G/5G, Hotspot, or any Wi-Fi!
    if (isSupabaseReady() && supabaseMobile) {
      try {
        // Build composite course/domain & remarks info
        const targetDomain = record.preferredDomain || record.courseInterested || "General Enquiry";
        const academicInfo = [
          record.qualification ? `Qual: ${record.qualification}` : "",
          record.passedOutYear ? `Year: ${record.passedOutYear}` : "",
          record.collegeName ? `College: ${record.collegeName}` : "",
          record.experienceYears ? `Exp: ${record.experienceYears}` : "",
          record.expectedSalary ? `Salary: ${record.expectedSalary}` : "",
        ]
          .filter(Boolean)
          .join(" • ");

        const combinedRemarks = record.notes
          ? `${record.notes}${academicInfo ? ` [${academicInfo}]` : ""}`
          : `Inquiry handled by ${record.callerName}. Spoke for ${record.formattedDuration} (${validStartTime} - ${validEndTime}). Mindset: ${record.disposition}${academicInfo ? ` [${academicInfo}]` : ""}`;

        const isFinalDisposition = /not interested|lost|placed|closed|not hiring|admitted/i.test(String(record.disposition || ""));
        const keepFollowUpDate = !isFinalDisposition && record.nextFollowUpDate ? record.nextFollowUpDate : null;
        const keepFollowUpTime = keepFollowUpDate ? (record.nextFollowUpTime || "10:30 AM") : null;

        // STEP 1: UPSERT LEAD FIRST (CRITICAL: Satisfies foreign key constraint in calls table!)
        const leadPayload: any = {
          id: safeLeadId,
          student_name: record.studentName || "Candidate",
          phone: record.phone,
          course_interested: targetDomain,
          status: mappedStatus,
          stage: mappedStatus,
          assigned_caller: record.callerName || "Staff",
          last_call_date: dateStr,
          last_call_outcome: record.disposition,
          qualification: record.qualification || null,
          passed_out_year: record.passedOutYear || null,
          college_name: record.collegeName || null,
          ...((record as any).city ? { city: (record as any).city } : {}),
          next_follow_up_date: keepFollowUpDate,
          next_follow_up_time: keepFollowUpTime,
          updated_at: new Date().toISOString(),
        };

        const { error: lErr } = await supabaseMobile.from(leadsTable).upsert(
          leadPayload,
          { onConflict: "id" }
        );

        if (lErr) {
          console.warn(`Mobile Supabase ${leadsTable} upsert error:`, lErr);
        }

        // STEP 2: UPSERT CALL SECOND (with valid lead_id)
        const callPayload: any = {
          id: callId,
          lead_id: safeLeadId,
          student_name: record.studentName || "Candidate",
          phone: record.phone,
          caller_name: record.callerName || "Staff",
          call_date: dateStr,
          call_time: validStartTime,
          duration: record.formattedDuration,
          duration_formatted: `${record.durationSeconds} seconds`,
          duration_seconds: record.durationSeconds,
          from_time: validStartTime,
          end_time: validEndTime,
          outcome: record.durationSeconds > 0 ? "Attended Call" : "Not Attended Call",
          mindset: record.disposition,
          course_interested: targetDomain,
          qualification: record.qualification || null,
          passed_out_year: record.passedOutYear || null,
          college_name: record.collegeName || null,
          remarks: combinedRemarks,
        };

        const { error: cErr } = await supabaseMobile.from(callsTable).upsert(
          callPayload,
          { onConflict: "id" }
        );

        if (cErr) {
          console.warn(`Mobile Supabase ${callsTable} call upsert error:`, cErr);
        }

        // STEP 3: Auto-complete all previous Pending follow-ups for this lead when a manual call is saved
        // (prevents duplicate Pending rows and removes called follow-ups immediately!)
        const isManualCall = !String(callId).startsWith("CR-AUTO-") && !String(record.notes || "").includes("Auto-recorded from Office SIM");
        if (isManualCall) {
          try {
            await supabaseMobile
              .from(followUpsTable)
              .update({ status: "Completed" })
              .eq("lead_id", safeLeadId)
              .neq("status", "Completed");
            if (last10 && last10.length >= 7) {
              await supabaseMobile
                .from(followUpsTable)
                .update({ status: "Completed" })
                .ilike("phone", `%${last10}%`)
                .neq("status", "Completed");
            }
          } catch {}
        }

        // Insert ONE deterministic follow-up row per 10-digit phone (guarantees 1 row per number in DB forever)
        if (keepFollowUpDate) {
          const deterministicFuId = last10 && last10.length >= 7 ? `fu-${last10}` : `fu-${safeLeadId}`;
          const fuPayload: any = {
            id: deterministicFuId,
            lead_id: safeLeadId,
            student_name: record.studentName,
            phone: record.phone,
            caller_name: record.callerName,
            course: targetDomain,
            scheduled_date: keepFollowUpDate,
            scheduled_time: keepFollowUpTime || "10:30 AM",
            status: "Pending",
            remarks: combinedRemarks,
          };
          await supabaseMobile.from(followUpsTable).upsert(
            fuPayload,
            { onConflict: "id" }
          );
        }

        if (!cErr) {
          cloudSynced = true;
        }
      } catch (sbErr) {
        console.warn("Mobile Supabase direct sync error:", sbErr);
      }
    }

    // 2. Secondary CRM Server sync:
    // If already synced via Supabase direct, run secondary notification in background without blocking (<200ms save time)
    if (cloudSynced) {
      this.getBaseUrl().then((baseUrl) => {
        if (baseUrl && baseUrl.startsWith("http")) {
          fetch(`${baseUrl}/api/calls/log`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              id: callId,
              leadId: safeLeadId,
              studentName: record.studentName,
              phone: record.phone,
              callerName: record.callerName,
              disposition: record.disposition,
              durationSeconds: record.durationSeconds,
              courseInterested: record.courseInterested,
              preferredDomain: record.preferredDomain || record.courseInterested,
              experienceYears: record.experienceYears,
              expectedSalary: record.expectedSalary,
              callStartTime: validStartTime,
              callEndTime: validEndTime,
              qualification: record.qualification,
              passedOutYear: record.passedOutYear,
              collegeName: record.collegeName,
              notes: record.notes,
              nextFollowUpDate: record.nextFollowUpDate,
              nextFollowUpTime: record.nextFollowUpTime,
              channel: "Mobile SIM Dialer",
            }),
          }).catch(() => {});
        }
      }).catch(() => {});
    } else {
      // If Supabase failed (or offline), try baseUrl synchronously with a fast 1500ms timeout
      try {
        const baseUrl = await this.getBaseUrl();
        if (baseUrl && baseUrl.startsWith("http")) {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 1500);

          const res = await fetch(`${baseUrl}/api/calls/log`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: controller.signal,
            body: JSON.stringify({
              id: callId,
              leadId: safeLeadId,
              studentName: record.studentName,
              phone: record.phone,
              callerName: record.callerName,
              disposition: record.disposition,
              durationSeconds: record.durationSeconds,
              courseInterested: record.courseInterested,
              preferredDomain: record.preferredDomain || record.courseInterested,
              experienceYears: record.experienceYears,
              expectedSalary: record.expectedSalary,
              callStartTime: validStartTime,
              callEndTime: validEndTime,
              qualification: record.qualification,
              passedOutYear: record.passedOutYear,
              collegeName: record.collegeName,
              notes: record.notes,
              nextFollowUpDate: record.nextFollowUpDate,
              nextFollowUpTime: record.nextFollowUpTime,
              channel: "Mobile SIM Dialer",
            }),
          });
          clearTimeout(timeoutId);

          if (res.ok) {
            cloudSynced = true;
          }
        }
      } catch {}
    }

    record.syncedToCrm = cloudSynced;
    await StorageService.addCallRecord(record);

    if (cloudSynced) {
      return { success: true, cloudSynced: true };
    } else {
      // Offline fallback: save into pending queue so it auto-syncs when online (NEVER lose calls!)
      if (!skipRequeueOnFail) {
        await StorageService.addPendingCall(record);
      }
      return { success: true, cloudSynced: false, error: "Saved locally. Auto-syncing to cloud." };
    }
  },

  /**
   * Auto-captures calls detected on the Office SIM (Incoming answered, Missed, or Outgoing).
   * Ensures every call to/from the Office SIM is immediately persisted in Supabase jobz_leads.
   */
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
      const dur = data.isMissed ? 0 : (data.durationSeconds || 0);
      const endMs = startMs + (dur * 1000);
      const startDate = new Date(startMs);
      const localDateStr = getISTDate(startDate);
      const formatTime = (d: Date) => formatISTTimeSec(d);
      const startTimeStr = formatTime(startDate);
      const endTimeStr = formatTime(new Date(endMs));
      const formattedDur = `${Math.floor(dur / 60)}m ${dur % 60}s`;

      const disposition: CallDisposition =
        data.isMissed || dur === 0
          ? "Not Answered"
          : ("" as CallDisposition);

      let existingLeadId: string | null = null;
      let existingName: string = data.isIncoming ? "Incoming Candidate" : "Job Candidate";
      let isNewCandidate = false;

      let autoSynced = false;
      // 1. Direct Supabase query to see if candidate is already in database
      if (isSupabaseReady() && supabaseMobile) {
        try {
          const { data: found } = await supabaseMobile
            .from("jobz_leads")
            .select("id, student_name, phone, status, assigned_caller")
            .ilike("phone", `%${cleanDigits}%`)
            .limit(1)
            .maybeSingle();

          if (found?.id) {
            existingLeadId = found.id;
            if (found.student_name) existingName = found.student_name;
          } else {
            // Brand new candidate: create an entry so this number is NEVER lost in CRM!
            isNewCandidate = true;
            const newLeadId = `lead-inc-${startMs}`;
            existingLeadId = newLeadId;
            await supabaseMobile.from("jobz_leads").insert([
              {
                id: newLeadId,
                student_name: data.isIncoming ? `Incoming: ${cleanDigits}` : `Call: ${cleanDigits}`,
                phone: cleanDigits,
                lead_source: data.isIncoming ? "Office SIM Incoming" : "Office SIM Outgoing",
                assigned_caller: data.callerName || "Muthumeena",
                status: "New",
                priority: "Warm",
                stage: "New Enquiry",
                enquiry_date: localDateStr,
                created_at: new Date(startMs).toISOString(),
              },
            ]);
          }

          // 2. Direct insert into Supabase jobz_calls so every call is recorded immediately
          const autoCallId = `CR-AUTO-${startMs}`;
          const autoCallPayload: any = {
            id: autoCallId,
            lead_id: existingLeadId,
            student_name: existingName,
            phone: cleanDigits,
            caller_name: data.callerName || "Muthumeena",
            call_date: localDateStr,
            call_time: startTimeStr,
            duration: formattedDur,
            duration_formatted: `${dur} seconds`,
            duration_seconds: dur,
            from_time: startTimeStr,
            end_time: endTimeStr,
            outcome: data.isMissed ? "Not Attended Call" : dur > 0 ? "Attended Call" : "Not Attended Call",
            mindset: disposition,
            course_interested: "Office SIM Call",
            remarks: `Auto-recorded from Office SIM (${data.callType}). Spoke for ${formattedDur} (${startTimeStr} - ${endTimeStr}).`,
          };
          const { error: acErr } = await supabaseMobile.from("jobz_calls").upsert(autoCallPayload, { onConflict: "id" });
          if (!acErr) autoSynced = true;
        } catch {}
      }

      const normalizedCallType: CallRecord["callType"] =
        data.callType === "INCOMING" || data.callType === "OUTGOING" || data.callType === "MISSED"
          ? data.callType
          : data.isMissed
          ? "MISSED"
          : data.isIncoming
          ? "INCOMING"
          : "OUTGOING";

      // 3. Also log into local call records (and queue in pendingCalls if offline so auto-sync uploads it later!)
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
      return { success: true, leadId: existingLeadId || undefined, isNewCandidate };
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

    // Rescue any unsynced call from local history (last 7 days) even if pending queue was cleared previously!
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
    if (!isSupabaseReady() || !supabaseMobile) return { uploadedCount: 0 };
    try {
      const deviceLogs = await TelephonyService.getTodayOfficeCallLogs();
      if (!deviceLogs || deviceLogs.length === 0) return { uploadedCount: 0 };

      const today = getISTDate();
      // Fetch existing today's call IDs & (phone + call_time) signatures to avoid duplicates
      const { data: existingRows } = await supabaseMobile
        .from("jobz_calls")
        .select("id, phone, call_time")
        .eq("call_date", today);

      const existingIds = new Set<string>();
      const existingSigs = new Set<string>();
      if (Array.isArray(existingRows)) {
        for (const r of existingRows) {
          if (r.id) existingIds.add(String(r.id));
          const p10 = String(r.phone || "").replace(/\D/g, "").slice(-10);
          const tKey = String(r.call_time || "").replace(/[^0-9a-zA-Z]/g, "").toLowerCase();
          if (p10 && tKey) existingSigs.add(`${p10}_${tKey}`);
        }
      }

      // Fetch lead name map for today's missing phone numbers
      const missingLogs = deviceLogs.filter((dl) => {
        const p10 = String(dl.number || "").replace(/\D/g, "").slice(-10);
        if (p10.length < 7) return false;
        const ts = Math.round(dl.timestamp || 0);
        const startTimeStr = formatISTTimeSec(new Date(ts));
        const tKey = startTimeStr.replace(/[^0-9a-zA-Z]/g, "").toLowerCase();
        const autoId = `CR-AUTO-${ts}`;
        return !existingIds.has(autoId) && !existingSigs.has(`${p10}_${tKey}`);
      });

      if (missingLogs.length === 0) return { uploadedCount: 0 };

      const phoneSet = Array.from(
        new Set(missingLogs.map((l) => String(l.number || "").replace(/\D/g, "").slice(-10)).filter((p) => p.length >= 7))
      );

      const leadMap = new Map<string, { id: string; name: string }>();
      try {
        const { data: leadsData } = await supabaseMobile
          .from("jobz_leads")
          .select("id, student_name, phone")
          .in("phone", phoneSet);
        if (Array.isArray(leadsData)) {
          for (const ld of leadsData) {
            const p10 = String(ld.phone || "").replace(/\D/g, "").slice(-10);
            if (p10 && !leadMap.has(p10)) {
              leadMap.set(p10, { id: ld.id, name: ld.student_name || "Job Candidate" });
            }
          }
        }
      } catch {}

      let uploaded = 0;
      const payloads: any[] = [];
      for (const dl of missingLogs) {
        const ts = Math.round(dl.timestamp || 0);
        if (ts <= 0) continue;
        const p10 = String(dl.number || "").replace(/\D/g, "").slice(-10);
        if (p10.length < 7) continue;

        const isMissed = dl.callType === "MISSED" || dl.callType === "REJECTED";
        const isIncoming = dl.callType === "INCOMING" || isMissed;
        const dur = isMissed ? 0 : Math.max(0, dl.durationSeconds || 0);
        const startDate = new Date(ts);
        const callDateStr = getISTDate(startDate);
        const startTimeStr = formatISTTimeSec(startDate);
        const endTimeStr = formatISTTimeSec(new Date(ts + dur * 1000));
        const formattedDur = `${Math.floor(dur / 60)}m ${dur % 60}s`;

        let matched = leadMap.get(p10);
        let leadId = matched?.id || `lead-inc-${ts}`;
        let studentName = matched?.name || (isIncoming ? `Incoming: ${p10}` : `Call: ${p10}`);

        if (!matched) {
          try {
            await supabaseMobile.from("jobz_leads").upsert(
              {
                id: leadId,
                student_name: studentName,
                phone: p10,
                lead_source: isIncoming ? "Office SIM Incoming" : "Office SIM Outgoing",
                assigned_caller: callerName || "Muthumeena",
                status: "New",
                priority: "Warm",
                stage: "New Enquiry",
                enquiry_date: callDateStr,
                created_at: new Date(ts).toISOString(),
              },
              { onConflict: "id" }
            );
            leadMap.set(p10, { id: leadId, name: studentName });
          } catch {}
        }

        payloads.push({
          id: `CR-AUTO-${ts}`,
          lead_id: leadId,
          student_name: studentName,
          phone: p10,
          caller_name: callerName || "Muthumeena",
          call_date: callDateStr,
          call_time: startTimeStr,
          duration: formattedDur,
          duration_formatted: `${dur} seconds`,
          duration_seconds: dur,
          from_time: startTimeStr,
          end_time: endTimeStr,
          outcome: dur > 0 ? "Attended Call" : "Not Attended Call",
          mindset: isMissed || dur === 0 ? "Not Answered" : "",
          course_interested: "Office SIM Call",
          remarks: `Auto-recorded from Office SIM (${dl.callType}). Spoke for ${formattedDur} (${startTimeStr} - ${endTimeStr}).`,
        });
      }

      if (payloads.length > 0) {
        // Upload in chunks of 25
        for (let i = 0; i < payloads.length; i += 25) {
          const chunk = payloads.slice(i, i + 25);
          const { error } = await supabaseMobile.from("jobz_calls").upsert(chunk, { onConflict: "id" });
          if (!error) uploaded += chunk.length;
        }
      }

      return { uploadedCount: uploaded };
    } catch (e) {
      console.warn("backfillTodayOfficeCallsFromDevice error:", e);
      return { uploadedCount: 0 };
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

      let synced = false;
      if (isSupabaseReady() && supabaseMobile) {
        const { error } = await supabaseMobile.from("jobz_attendance").upsert(payload, { onConflict: "id" });
        if (!error) synced = true;
      }

      // Also sync via server API route so Website Team & Reports stay 100% live
      const baseUrl = await ApiService.getBaseUrl();
      const targetUrl = baseUrl ? `${baseUrl}/api/attendance` : "https://wegrowjobz.vercel.app/api/attendance";
      try {
        const res = await fetch(targetUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (res.ok) synced = true;
      } catch {}

      return synced;
    } catch {
      return false;
    }
  },

  // Instant Cloud Search across BOTH Jobz & Admission databases for incoming caller ID
  async lookupLeadFromCloudUnified(rawPhone: string): Promise<Lead | null> {
    if (!rawPhone || !isSupabaseReady() || !supabaseMobile) return null;
    const cleanDigits = rawPhone.replace(/\D/g, "");
    const last10 = cleanDigits.slice(-10);
    if (!last10) return null;

    try {
      // 1. Search Supabase Jobz Leads
      const { data: jobzData } = await supabaseMobile
        .from("jobz_leads")
        .select("*")
        .ilike("phone", `%${last10}%`)
        .limit(1);

      if (jobzData && jobzData.length > 0) {
        const l = jobzData[0];
        // Fetch latest call outcome and notes for this candidate
        let latestOutcome = l.last_call_outcome || "";
        let latestDate = l.last_call_date || "";
        let latestNotes = "";
        let count = l.call_count || 1;

        try {
          const { data: callsData } = await supabaseMobile
            .from("jobz_calls")
            .select("*")
            .ilike("phone", `%${last10}%`)
            .order("created_at", { ascending: false })
            .limit(1);
          if (callsData && callsData.length > 0) {
            latestOutcome = callsData[0].mindset || callsData[0].outcome || latestOutcome;
            latestDate = callsData[0].call_date || latestDate;
            latestNotes = callsData[0].remarks || "";
          }
        } catch {}

        return {
          id: l.id,
          studentName: l.student_name,
          phone: l.phone,
          email: l.email || "",
          courseInterested: l.preferred_domain || l.course_interested || "Job Candidate",
          preferredDomain: l.preferred_domain || "",
          experienceYears: l.experience_years || "",
          currentCompany: l.current_company || "",
          expectedSalary: l.expected_salary || "",
          leadSource: l.lead_source || "Job Portal",
          enquiryDate: l.enquiry_date || "",
          nextFollowUpDate: l.next_follow_up_date || "",
          nextFollowUpTime: l.next_follow_up_time || "",
          assignedCaller: l.assigned_caller || "",
          status: l.status || "Interested",
          priority: l.priority || "Warm",
          stage: l.stage || "Interested",
          qualification: l.qualification || "",
          passedOutYear: l.passed_out_year || "",
          collegeName: l.college_name || "",
          currentCity: l.city || "",
          callCount: count,
          lastCallDate: latestDate,
          lastCallOutcome: latestOutcome,
          lastCallNotes: latestNotes,
          appMode: "jobz",
        };
      }

      // 2. Search Supabase Admission Leads
      const { data: admData } = await supabaseMobile
        .from("leads")
        .select("*")
        .ilike("phone", `%${last10}%`)
        .limit(1);

      if (admData && admData.length > 0) {
        const l = admData[0];
        let latestOutcome = l.last_call_outcome || "";
        let latestDate = l.last_call_date || "";
        let latestNotes = "";
        let count = l.call_count || 1;

        try {
          const { data: callsData } = await supabaseMobile
            .from("calls")
            .select("*")
            .ilike("phone", `%${last10}%`)
            .order("created_at", { ascending: false })
            .limit(1);
          if (callsData && callsData.length > 0) {
            latestOutcome = callsData[0].mindset || callsData[0].outcome || latestOutcome;
            latestDate = callsData[0].call_date || latestDate;
            latestNotes = callsData[0].remarks || "";
          }
        } catch {}

        return {
          id: l.id,
          studentName: l.student_name,
          phone: l.phone,
          email: l.email || "",
          courseInterested: l.course_interested || "Course Inquiry",
          leadSource: l.lead_source || "Phone",
          enquiryDate: l.enquiry_date || "",
          nextFollowUpDate: l.next_follow_up_date || "",
          nextFollowUpTime: l.next_follow_up_time || "",
          assignedCaller: l.assigned_caller || "",
          status: l.status || "Interested",
          priority: l.priority || "Warm",
          stage: l.stage || "Interested",
          qualification: l.qualification || "",
          passedOutYear: l.passed_out_year || "",
          collegeName: l.college_name || "",
          currentCity: l.city || "",
          callCount: count,
          lastCallDate: latestDate,
          lastCallOutcome: latestOutcome,
          lastCallNotes: latestNotes,
          appMode: "admission",
        };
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

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4000);

      const res = await fetch(`${baseUrl}/api/app-version`, {
        signal: controller.signal,
        headers: { "Cache-Control": "no-cache" },
      });
      clearTimeout(timeoutId);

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
    } catch (e) {
      return { hasUpdate: false };
    }
  },

  async syncStaffMembers(): Promise<string[]> {
    const cached = await StorageService.getStaffMembers();
    const staffSet = new Set<string>(cached);
    const deletedStaffSet = new Set<string>();
    let hasAuthoritativeRegistry = false;

    // Load any previously known deleted staff
    try {
      const previouslyDeleted = await StorageService.getDeletedStaff();
      previouslyDeleted.forEach((d) => deletedStaffSet.add(d.toLowerCase().trim()));
    } catch {}

    const applyTelecallerMetadata = async (t: any) => {
      const cleanName = (t?.name || "").trim();
      if (!cleanName || cleanName.toLowerCase() === "unassigned") return;
      if (deletedStaffSet.has(cleanName.toLowerCase())) return; // Never add deleted staff!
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

    // 1. Try fetching from server /api/staff (Wi-Fi / Configured Server URL)
    try {
      const baseUrl = await this.getBaseUrl();
      const candidateUrls = [
        baseUrl ? `${baseUrl}/api/staff` : "",
        "http://192.168.29.60:3001/api/staff",
      ].filter(Boolean);

      for (const targetUrl of candidateUrls) {
        try {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 3500);
          const res = await fetch(targetUrl, {
            signal: controller.signal,
            headers: { "Cache-Control": "no-cache" },
          });
          clearTimeout(timeoutId);
          if (res.ok) {
            const data = await res.json();
            if (data && Array.isArray(data.deletedStaffNames)) {
              data.deletedStaffNames.forEach((d: string) => {
                if (d) deletedStaffSet.add(d.toLowerCase().trim());
              });
            }
            if (data && Array.isArray(data.telecallers) && data.telecallers.length > 0) {
              staffSet.clear();
              hasAuthoritativeRegistry = true;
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
              hasAuthoritativeRegistry = true;
            }
            break;
          }
        } catch {}
      }
    } catch {}

    // 2. Also check Supabase Cloud (Works on 4G / Mobile Data outside office Wi-Fi!)
    if (isSupabaseReady() && supabaseMobile) {
      try {
        // 2a. Read Authoritative Staff Directory & Deleted Staff Blacklist
        const { data: regData, error: regErr } = await supabaseMobile
          .from("jobz_leads")
          .select("college_name, notice_period")
          .eq("id", "SYS-STAFF-REGISTRY")
          .maybeSingle();

        if (!regErr && regData) {
          // Parse Deleted Staff Blacklist from notice_period
          if (regData.notice_period) {
            try {
              const deletedList = JSON.parse(regData.notice_period);
              if (Array.isArray(deletedList)) {
                deletedList.forEach((d: string) => {
                  if (d) deletedStaffSet.add(String(d).toLowerCase().trim());
                });
              }
            } catch {}
          }

          // Parse Active Staff Directory from college_name
          if (regData.college_name) {
            try {
              const registry = JSON.parse(regData.college_name);
              if (Array.isArray(registry) && registry.length > 0) {
                staffSet.clear();
                hasAuthoritativeRegistry = true;
                for (const t of registry) {
                  await applyTelecallerMetadata(t);
                }
              }
            } catch {}
          }
        }

        // 2b. Only fallback to scanning assigned_caller if no registry is defined
        if (!hasAuthoritativeRegistry) {
          const { data, error } = await supabaseMobile
            .from("jobz_leads")
            .select("id, assigned_caller")
            .not("assigned_caller", "is", null)
            .limit(100);

          if (!error && data) {
            for (const row of data) {
              if (row.id === "SYS-STAFF-REGISTRY") continue;
              const name = (row.assigned_caller || "").trim();
              if (name && name.toLowerCase() !== "unassigned" && !deletedStaffSet.has(name.toLowerCase())) {
                staffSet.add(name);
              }
            }
          }
        }
      } catch {}
    }

    // Explicitly prune all deleted staff members from active staff set
    for (const member of Array.from(staffSet)) {
      if (deletedStaffSet.has(member.toLowerCase().trim())) {
        staffSet.delete(member);
      }
    }

    // Always guarantee Muthumeena unless explicitly deleted
    if (!deletedStaffSet.has("muthumeena")) {
      staffSet.add("Muthumeena");
    }

    // Persist deleted blacklist and sanitized active staff list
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
      if (isSupabaseReady() && supabaseMobile) {
        const { data, error } = await supabaseMobile
          .from("jobz_leads")
          .select("college_name")
          .eq("id", "SYS-FORM-CONFIG")
          .maybeSingle();
        if (!error && data?.college_name) {
          const parsed = JSON.parse(data.college_name);
          await AsyncStorage.setItem("@wegrow_mobile_form_config", JSON.stringify(parsed));
          return parsed;
        }
      }
      const baseUrl = await ApiService.getBaseUrl();
      const res = await fetch(`${baseUrl}/api/form-config`);
      const json = await res.json();
      if (json?.success && json?.config) {
        await AsyncStorage.setItem("@wegrow_mobile_form_config", JSON.stringify(json.config));
        return json.config;
      }
    } catch {}
    return await ApiService.getCachedFormConfig();
  },
};
