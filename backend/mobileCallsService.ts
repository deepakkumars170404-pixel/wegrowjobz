import { supabase, supabaseAdmin, isSupabaseConfigured } from "@/lib/supabase";
import { getISTDate } from "@/lib/ist";
import { isOfficeInternalNumber } from "@/lib/leadCategory";
import { formatISTTimeSecServer } from "./cors";
import type { AppMode } from "./mobileQueueService";

export async function getStaffCallMetricsFromBackend(callerName: string, date?: string) {
  const client = supabaseAdmin || supabase;
  if (!isSupabaseConfigured() || !client) {
    return { success: false, totalCalls: 0, spokenSeconds: 0 };
  }

  const targetDate = date || getISTDate();
  let query = client
    .from("jobz_calls")
    .select("duration_seconds, outcome")
    .eq("call_date", targetDate);

  if (callerName) {
    query = query.ilike("caller_name", `%${callerName}%`);
  }

  const { data, error } = await query;
  if (error || !Array.isArray(data)) {
    return { success: false, totalCalls: 0, spokenSeconds: 0 };
  }

  const attended = data.filter(
    (c: any) => (c.duration_seconds || 0) > 0 || c.outcome === "Attended Call"
  );
  const totalCalls = attended.length;
  const spokenSeconds = data.reduce((sum: number, c: any) => sum + (c.duration_seconds || 0), 0);
  return { success: true, totalCalls, spokenSeconds };
}

export async function fetchRecentCallsFromBackend(activeMode: AppMode = "jobz", days = 21, limit = 400) {
  const client = supabaseAdmin || supabase;
  if (!isSupabaseConfigured() || !client) {
    return { success: false, calls: [], error: "Supabase not configured" };
  }

  const callsTable = activeMode === "jobz" ? "jobz_calls" : "calls";
  const callsSince = getISTDate(Date.now(), -Math.max(1, days));

  const { data: dbCalls, error } = await client
    .from(callsTable)
    .select(
      "id,lead_id,student_name,phone,caller_name,call_date,call_time,from_time,end_time,duration,duration_formatted,duration_seconds,outcome,mindset,course_interested,qualification,passed_out_year,college_name,remarks,created_at"
    )
    .gte("call_date", callsSince)
    .order("created_at", { ascending: false })
    .limit(Math.min(1000, Math.max(50, limit)));

  if (error || !Array.isArray(dbCalls)) {
    return { success: false, calls: [], error: error?.message || "Failed to load calls" };
  }

  const calls = dbCalls.map((c: any) => {
    const rawDur = c.duration_seconds;
    const parsedDur =
      typeof rawDur === "number"
        ? rawDur
        : typeof c.duration === "string" && c.duration.includes(":")
        ? c.duration.split(":").reduce((acc: number, t: string) => 60 * acc + (+t || 0), 0)
        : 0;
    const formatted =
      c.duration ||
      `${Math.floor(parsedDur / 60)
        .toString()
        .padStart(2, "0")}:${(parsedDur % 60).toString().padStart(2, "0")}`;
    const timeVal = c.call_time || c.from_time || "";
    const dateVal = c.call_date || "";

    return {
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
      courseInterested: c.course_interested || "",
      preferredDomain: c.course_interested || "",
      experienceYears: "",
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
      callRecordingUri: "",
    };
  });

  return { success: true, calls };
}

export async function logMobileCallToBackend(record: any, activeMode: AppMode = "jobz") {
  const client = supabaseAdmin || supabase;
  if (!isSupabaseConfigured() || !client) {
    return { success: false, cloudSynced: false, error: "Supabase not configured" };
  }

  const isJobz = activeMode === "jobz";
  const leadsTable = isJobz ? "jobz_leads" : "leads";
  const callsTable = isJobz ? "jobz_calls" : "calls";
  const followUpsTable = isJobz ? "jobz_follow_ups" : "follow_ups";

  const cleanDigits = String(record.phone || "").replace(/\D/g, "");
  const last10 = cleanDigits.slice(-10);

  if (isOfficeInternalNumber(last10)) {
    return { success: true, cloudSynced: true, ignored: true };
  }

  let safeLeadId = String(record.leadId || "");
  if (last10.length >= 7) {
    try {
      const { data: existingLeads } = await client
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

  const callId = record.id || `cr-mob-${Date.now()}`;
  const disposition = String(record.disposition || record.mindset || "");
  const mappedStatus =
    disposition === "Not Interested"
      ? "Lost"
      : disposition === "Visit to Institute"
      ? "Counselling Scheduled"
      : disposition === "Joined"
      ? "Admitted"
      : disposition || (record.nextFollowUpDate ? "Follow-up" : "");

  const dateStr = record.callDate || getISTDate(record.timestamp || Date.now());
  const endMs = Number(record.timestamp) || Date.now();
  const durSec = typeof record.durationSeconds === "number" ? record.durationSeconds : Number(record.durationSeconds) || 0;
  const startMs = endMs - durSec * 1000;
  const formattedDuration =
    record.formattedDuration ||
    record.duration ||
    `${Math.floor(durSec / 60).toString().padStart(2, "0")}:${(durSec % 60).toString().padStart(2, "0")}`;

  const validStartTime =
    record.callStartTime &&
    record.callStartTime !== "11:59 AM" &&
    (durSec === 0 || record.callStartTime !== record.callEndTime)
      ? record.callStartTime
      : formatISTTimeSecServer(new Date(startMs));

  const validEndTime =
    record.callEndTime && record.callEndTime !== "11:59 AM"
      ? record.callEndTime
      : formatISTTimeSecServer(new Date(endMs));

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

  const rawNotes = String(record.notes || record.remarks || "");
  const combinedRemarks = rawNotes
    ? `${rawNotes}${academicInfo && !rawNotes.includes(academicInfo) ? ` [${academicInfo}]` : ""}`
    : `Inquiry handled by ${record.callerName || "Staff"}. Spoke for ${formattedDuration} (${validStartTime} - ${validEndTime}). Mindset: ${disposition}${academicInfo ? ` [${academicInfo}]` : ""}`;

  const isFinalDisposition = /not interested|lost|placed|closed|not hiring|admitted/i.test(disposition);
  const keepFollowUpDate = !isFinalDisposition && record.nextFollowUpDate ? record.nextFollowUpDate : null;
  const keepFollowUpTime = keepFollowUpDate ? record.nextFollowUpTime || "10:30 AM" : null;

  // Step 1: Upsert Lead first (FK compliance)
  const leadPayload: any = {
    id: safeLeadId,
    student_name: record.studentName || "Candidate",
    phone: record.phone || last10,
    course_interested: targetDomain,
    status: mappedStatus,
    stage: mappedStatus,
    assigned_caller: record.callerName || "Staff",
    last_call_date: dateStr,
    last_call_outcome: disposition,
    qualification: record.qualification || null,
    passed_out_year: record.passedOutYear || null,
    college_name: record.collegeName || null,
    ...(record.city ? { city: record.city } : {}),
    next_follow_up_date: keepFollowUpDate,
    next_follow_up_time: keepFollowUpTime,
    updated_at: new Date().toISOString(),
  };

  const { error: lErr } = await client.from(leadsTable).upsert(leadPayload, { onConflict: "id" });
  if (lErr) {
    console.warn(`Backend ${leadsTable} upsert error:`, lErr.message);
  }

  // Step 2: Upsert Call
  const callPayload: any = {
    id: callId,
    lead_id: safeLeadId,
    student_name: record.studentName || "Candidate",
    phone: record.phone || last10,
    caller_name: record.callerName || "Staff",
    call_date: dateStr,
    call_time: validStartTime,
    duration: formattedDuration,
    duration_formatted: `${durSec} seconds`,
    duration_seconds: durSec,
    from_time: validStartTime,
    end_time: validEndTime,
    outcome: durSec > 0 ? "Attended Call" : "Not Attended Call",
    mindset: disposition,
    course_interested: targetDomain,
    qualification: record.qualification || null,
    passed_out_year: record.passedOutYear || null,
    college_name: record.collegeName || null,
    remarks: combinedRemarks,
  };

  const { error: cErr } = await client.from(callsTable).upsert(callPayload, { onConflict: "id" });
  if (cErr) {
    return { success: false, cloudSynced: false, error: cErr.message, leadId: safeLeadId };
  }

  // Step 3: Auto-complete previous pending follow-ups for this lead/phone when manual form submitted
  const isManualCall =
    !String(callId).startsWith("CR-AUTO-") &&
    !rawNotes.includes("Auto-recorded from Office SIM");

  if (isManualCall) {
    try {
      await client
        .from(followUpsTable)
        .update({ status: "Completed" })
        .eq("lead_id", safeLeadId)
        .neq("status", "Completed");
      if (last10.length >= 7) {
        await client
          .from(followUpsTable)
          .update({ status: "Completed" })
          .ilike("phone", `%${last10}%`)
          .neq("status", "Completed");
      }
    } catch {}
  }

  // Step 4: Deterministic 1-row-per-phone follow-up upsert
  if (keepFollowUpDate) {
    const deterministicFuId = last10.length >= 7 ? `fu-${last10}` : `fu-${safeLeadId}`;
    await client.from(followUpsTable).upsert(
      {
        id: deterministicFuId,
        lead_id: safeLeadId,
        student_name: record.studentName || "Candidate",
        phone: record.phone || last10,
        caller_name: record.callerName || "Staff",
        course: targetDomain,
        scheduled_date: keepFollowUpDate,
        scheduled_time: keepFollowUpTime || "10:30 AM",
        status: "Pending",
        remarks: combinedRemarks,
      },
      { onConflict: "id" }
    );
  }

  return { success: true, cloudSynced: true, leadId: safeLeadId };
}

export async function autoLogOfficeCallToBackend(data: {
  phone: string;
  durationSeconds: number;
  callType: string;
  isMissed: boolean;
  isIncoming: boolean;
  timestamp: number;
  callerName: string;
}) {
  const cleanDigits = String(data.phone || "").replace(/\D/g, "").slice(-10);
  if (!cleanDigits || cleanDigits.length < 7) {
    return { success: false, error: "Invalid phone" };
  }
  if (isOfficeInternalNumber(cleanDigits)) {
    return { success: true, ignored: true };
  }

  const client = supabaseAdmin || supabase;
  if (!isSupabaseConfigured() || !client) {
    return { success: false, error: "Supabase not configured" };
  }

  const startMs = Number(data.timestamp) || Date.now();
  const dur = data.isMissed ? 0 : Math.max(0, Number(data.durationSeconds) || 0);
  const endMs = startMs + dur * 1000;
  const startDate = new Date(startMs);
  const localDateStr = getISTDate(startDate);
  const startTimeStr = formatISTTimeSecServer(startDate);
  const endTimeStr = formatISTTimeSecServer(new Date(endMs));
  const formattedDur = `${Math.floor(dur / 60)}m ${dur % 60}s`;
  const disposition = data.isMissed || dur === 0 ? "Not Answered" : "";

  let existingLeadId: string | null = null;
  let existingName = data.isIncoming ? "Incoming Candidate" : "Job Candidate";
  let isNewCandidate = false;

  const { data: found } = await client
    .from("jobz_leads")
    .select("id, student_name")
    .ilike("phone", `%${cleanDigits}%`)
    .limit(1)
    .maybeSingle();

  if (found?.id) {
    existingLeadId = found.id;
    if (found.student_name) existingName = found.student_name;
  } else {
    isNewCandidate = true;
    const newLeadId = `lead-inc-${startMs}`;
    existingLeadId = newLeadId;
    await client.from("jobz_leads").insert([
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

  const autoCallId = `CR-AUTO-${startMs}`;
  const { error: acErr } = await client.from("jobz_calls").upsert(
    {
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
    },
    { onConflict: "id" }
  );

  if (acErr) {
    return { success: false, error: acErr.message };
  }

  return {
    success: true,
    leadId: existingLeadId || undefined,
    studentName: existingName,
    isNewCandidate,
  };
}

export async function backfillDeviceCallsToBackend(
  callerName: string,
  deviceLogs: Array<{ number: string; durationSeconds: number; callType: string; timestamp: number }>
) {
  const client = supabaseAdmin || supabase;
  if (!isSupabaseConfigured() || !client || !Array.isArray(deviceLogs) || deviceLogs.length === 0) {
    return { success: true, uploadedCount: 0 };
  }

  const today = getISTDate();
  const { data: existingRows } = await client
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

  const missingLogs = deviceLogs.filter((dl) => {
    const p10 = String(dl.number || "").replace(/\D/g, "").slice(-10);
    if (p10.length < 7 || isOfficeInternalNumber(p10)) return false;
    const ts = Math.round(dl.timestamp || 0);
    if (ts <= 0) return false;
    const startTimeStr = formatISTTimeSecServer(new Date(ts));
    const tKey = startTimeStr.replace(/[^0-9a-zA-Z]/g, "").toLowerCase();
    const autoId = `CR-AUTO-${ts}`;
    return !existingIds.has(autoId) && !existingSigs.has(`${p10}_${tKey}`);
  });

  if (missingLogs.length === 0) {
    return { success: true, uploadedCount: 0 };
  }

  const phoneSet = Array.from(
    new Set(
      missingLogs
        .map((l) => String(l.number || "").replace(/\D/g, "").slice(-10))
        .filter((p) => p.length >= 7)
    )
  );

  const leadMap = new Map<string, { id: string; name: string }>();
  try {
    const { data: leadsData } = await client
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

  let uploadedCount = 0;
  const payloads: any[] = [];

  for (const dl of missingLogs) {
    const ts = Math.round(dl.timestamp || 0);
    const p10 = String(dl.number || "").replace(/\D/g, "").slice(-10);
    if (ts <= 0 || p10.length < 7) continue;

    const isMissed = dl.callType === "MISSED" || dl.callType === "REJECTED";
    const isIncoming = dl.callType === "INCOMING" || isMissed;
    const dur = isMissed ? 0 : Math.max(0, Number(dl.durationSeconds) || 0);
    const startDate = new Date(ts);
    const callDateStr = getISTDate(startDate);
    const startTimeStr = formatISTTimeSecServer(startDate);
    const endTimeStr = formatISTTimeSecServer(new Date(ts + dur * 1000));
    const formattedDur = `${Math.floor(dur / 60)}m ${dur % 60}s`;

    let matched = leadMap.get(p10);
    const leadId = matched?.id || `lead-inc-${ts}`;
    const studentName = matched?.name || (isIncoming ? `Incoming: ${p10}` : `Call: ${p10}`);

    if (!matched) {
      try {
        await client.from("jobz_leads").upsert(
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

  for (let i = 0; i < payloads.length; i += 25) {
    const chunk = payloads.slice(i, i + 25);
    const { error } = await client.from("jobz_calls").upsert(chunk, { onConflict: "id" });
    if (!error) uploadedCount += chunk.length;
  }

  return { success: true, uploadedCount };
}

export async function toggleVacancyTickInBackend(payload: {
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
}) {
  const client = supabaseAdmin || supabase;
  if (!isSupabaseConfigured() || !client) {
    return { success: false, error: "Supabase not configured" };
  }

  await client
    .from("jobz_calls")
    .update({ mindset: payload.nextMindset, remarks: payload.updatedRemarks })
    .eq("id", payload.callId);

  const p10 = String(payload.phone || "").replace(/\D/g, "").slice(-10);
  if (p10.length === 10) {
    const { data: foundLeads } = await client
      .from("jobz_leads")
      .select("id")
      .ilike("phone", `%${p10}`)
      .limit(1);

    if (foundLeads && foundLeads.length > 0) {
      await client
        .from("jobz_leads")
        .update({
          status: payload.nextTicked ? "Requirement Open" : "Interested",
          stage: payload.nextTicked ? "Requirement Open" : "Interested",
          updated_at: new Date().toISOString(),
        })
        .eq("id", foundLeads[0].id);
    } else if (payload.nextTicked) {
      await client.from("jobz_leads").insert([
        {
          id: `lead-vac-${Date.now()}`,
          student_name: payload.studentName || "Company / HR",
          phone: p10,
          course_interested: payload.courseInterested || "Vacancy Open",
          status: "Requirement Open",
          stage: "Requirement Open",
          assigned_caller: payload.callerName || "Staff",
          qualification: payload.qualification || null,
          enquiry_date: payload.callDate || getISTDate(),
        },
      ]);
    }
  }

  return { success: true };
}
