import { supabase, supabaseAdmin, isSupabaseConfigured } from "@/lib/supabase";

export async function lookupLeadUnifiedFromBackend(rawPhone: string) {
  const client = supabaseAdmin || supabase;
  if (!rawPhone || !isSupabaseConfigured() || !client) return null;

  const cleanDigits = String(rawPhone || "").replace(/\D/g, "");
  const last10 = cleanDigits.slice(-10);
  if (!last10 || last10.length < 7) return null;

  // 1. Search Jobz Leads
  const { data: jobzData } = await client
    .from("jobz_leads")
    .select("*")
    .ilike("phone", `%${last10}%`)
    .limit(1);

  if (jobzData && jobzData.length > 0) {
    const l = jobzData[0];
    let latestOutcome = l.last_call_outcome || "";
    let latestDate = l.last_call_date || "";
    let latestNotes = "";
    const count = l.call_count || 1;

    try {
      const { data: callsData } = await client
        .from("jobz_calls")
        .select("mindset,outcome,call_date,remarks")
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
      appMode: "jobz" as const,
    };
  }

  // 2. Fallback: Search Admission Leads
  const { data: admData } = await client
    .from("leads")
    .select("*")
    .ilike("phone", `%${last10}%`)
    .limit(1);

  if (admData && admData.length > 0) {
    const l = admData[0];
    let latestOutcome = l.last_call_outcome || "";
    let latestDate = l.last_call_date || "";
    let latestNotes = "";
    const count = l.call_count || 1;

    try {
      const { data: callsData } = await client
        .from("calls")
        .select("mindset,outcome,call_date,remarks")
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
      appMode: "admission" as const,
    };
  }

  return null;
}
