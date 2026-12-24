import { supabase, supabaseAdmin, isSupabaseConfigured } from "@/lib/supabase";
import { getISTDate } from "@/lib/ist";

export type AppMode = "jobz" | "admission";

export async function fetchQueueLeadsFromBackend(activeMode: AppMode = "jobz") {
  const client = supabaseAdmin || supabase;
  if (!isSupabaseConfigured() || !client) {
    return { success: false, leads: [], error: "Supabase not configured" };
  }

  const isJobz = activeMode === "jobz";
  const leadsTable = isJobz ? "jobz_leads" : "leads";
  const followUpsTable = isJobz ? "jobz_follow_ups" : "follow_ups";
  const callsTable = isJobz ? "jobz_calls" : "calls";
  const recentCallsSince = getISTDate(undefined, -14);

  const [leadsRes, fuRes, callsRes] = await Promise.all([
    client
      .from(leadsTable)
      .select(
        "id,student_name,phone,email,course_interested,preferred_domain,experience_years,current_company,expected_salary,notice_period,lead_source,enquiry_date,next_follow_up_date,next_follow_up_time,assigned_caller,status,priority,stage,call_count,last_call_date,last_call_outcome,qualification,passed_out_year,college_name,city,call_recording_uri,created_at"
      )
      .order("created_at", { ascending: false })
      .limit(800),
    client
      .from(followUpsTable)
      .select("id,lead_id,phone,caller_name,scheduled_date,scheduled_time,follow_up_date,follow_up_time,status")
      .neq("status", "Completed")
      .limit(500),
    client
      .from(callsTable)
      .select("phone,duration_seconds,call_date")
      .gte("call_date", recentCallsSince)
      .limit(1000),
  ]);

  if (leadsRes.error) {
    return { success: false, leads: [], error: leadsRes.error.message };
  }

  const dbLeads = Array.isArray(leadsRes.data) ? leadsRes.data : [];
  const dbFollowUps = !fuRes.error && Array.isArray(fuRes.data) ? fuRes.data : [];
  const scData = !callsRes.error && Array.isArray(callsRes.data) ? callsRes.data : [];

  const spokenPhones = new Set<string>();
  const missedCountByPhone = new Map<string, number>();
  const lastMissedDateByPhone = new Map<string, string>();
  const lastSpokenDateByPhone = new Map<string, string>();

  for (const sc of scData as any[]) {
    const p10 = String(sc.phone || "").replace(/\D/g, "").slice(-10);
    if (p10.length < 7) continue;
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
  }

  const mappedLeads = dbLeads.map((l: any) => {
    const clean = String(l.phone || "").replace(/\D/g, "").slice(-10);
    const matchingFu = dbFollowUps.find(
      (fu: any) =>
        fu.lead_id === l.id ||
        (fu.phone && clean.length >= 7 && String(fu.phone).replace(/\D/g, "").endsWith(clean))
    );

    const fuDate =
      l.next_follow_up_date ||
      (matchingFu ? matchingFu.scheduled_date || matchingFu.follow_up_date : "") ||
      "";
    const fuTime =
      l.next_follow_up_time ||
      (matchingFu ? matchingFu.scheduled_time || matchingFu.follow_up_time : "") ||
      "";

    const hasPhoneSpoken = clean.length >= 7 && spokenPhones.has(clean);
    const missedCnt = clean.length >= 7 ? missedCountByPhone.get(clean) || 0 : 0;
    const lastMissedDate = clean.length >= 7 ? lastMissedDateByPhone.get(clean) || "" : "";
    const lastSpokenDate = clean.length >= 7 ? lastSpokenDateByPhone.get(clean) || "" : "";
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
        : l.call_count || 0,
      lastCallDate: latestCallDate || l.last_call_date || "",
      lastCallOutcome: hasPhoneSpoken
        ? "Attended Call"
        : missedCnt > 0
        ? "Not Answered"
        : l.last_call_outcome || "",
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
  const dedupedLeads: any[] = [];
  for (const l of mappedLeads) {
    const cleanPhone = String(l.phone || "").replace(/\D/g, "").slice(-10);
    const lowerName = String(l.studentName || "").toLowerCase().trim();
    if (
      l.id === "SYS-STAFF-REGISTRY" ||
      l.id === "SYS-FORM-CONFIG" ||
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

  return { success: true, leads: dedupedLeads };
}
