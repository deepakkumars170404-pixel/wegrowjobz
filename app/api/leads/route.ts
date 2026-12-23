import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { initialLeads, initialFollowUps } from "@/data/dummy-data";
import { supabase, isSupabaseConfigured } from "@/lib/supabase";

const DATA_DIR = path.join(process.cwd(), "data");
const STORAGE_FILE = path.join(DATA_DIR, "crm_storage.json");

function ensureStorage() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(STORAGE_FILE)) {
    const initialData = {
      leads: initialLeads,
      followUps: initialFollowUps,
      savedAt: new Date().toISOString(),
    };
    fs.writeFileSync(STORAGE_FILE, JSON.stringify(initialData, null, 2), "utf8");
  }
}

export async function GET() {
  try {
    // 1. If Supabase is configured, fetch live from Supabase Cloud using FAST flat indexed queries
    // (avoids the slow unindexed nested jobz_calls(*) join that caused 57014 timeouts & PGRST003 pool exhaustion)
    if (isSupabaseConfigured() && supabase) {
      const sevenDaysAgo = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);

      const [
        { data: dbLeads, error: lErr },
        { data: dbFollowUps },
        { data: dbRecentCalls },
      ] = await Promise.all([
        supabase
          .from("jobz_leads")
          .select(
            "id,student_name,phone,email,course_interested,preferred_domain,experience_years,current_company,expected_salary,notice_period,call_recording_uri,lead_source,status,priority,stage,assigned_caller,city,enquiry_date,next_follow_up_date,next_follow_up_time,call_count,qualification,passed_out_year,college_name,last_call_date,last_call_outcome,created_at"
          )
          .order("created_at", { ascending: false })
          .limit(1000),
        supabase
          .from("jobz_follow_ups")
          .select("id,lead_id,student_name,phone,course,caller_name,created_at,scheduled_date,scheduled_time,status,remarks")
          .order("scheduled_date", { ascending: true })
          .limit(500),
        supabase
          .from("jobz_calls")
          .select("id,lead_id,student_name,phone,caller_name,call_date,call_time,from_time,end_time,duration,duration_formatted,duration_seconds,outcome,mindset,course_interested,qualification,passed_out_year,college_name,remarks")
          .gte("call_date", sevenDaysAgo)
          .order("created_at", { ascending: false })
          .limit(500),
      ]);

      const callsByLeadId = new Map<string, any[]>();
      if (Array.isArray(dbRecentCalls)) {
        for (const c of dbRecentCalls) {
          if (!c.lead_id) continue;
          if (!callsByLeadId.has(c.lead_id)) callsByLeadId.set(c.lead_id, []);
          callsByLeadId.get(c.lead_id)!.push(c);
        }
      }

      if (!lErr && dbLeads) {
        const mappedLeads = dbLeads.map((l: any) => {
          const leadCalls = callsByLeadId.get(l.id) || [];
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
          callRecordingUri: l.call_recording_uri || "",
          leadSource: l.lead_source || "Job Portal",
          status: l.status || "Interested",
          priority: l.priority || "Warm",
          stage: l.stage || "Interested",
          assignedCaller: l.assigned_caller || "",
          city: l.city || "Tamil Nadu",
          enquiryDate: l.enquiry_date || "",
          nextFollowUpDate: l.next_follow_up_date || "",
          nextFollowUpTime: l.next_follow_up_time || "",
          callCount: l.call_count || leadCalls.length,
          qualification: l.qualification || "",
          passedOutYear: l.passed_out_year || "",
          collegeName: l.college_name || "",
          lastCallDate: l.last_call_date || "",
          lastCallOutcome: l.last_call_outcome || "",
          notes: [],
          callHistory: leadCalls.map((c: any) => ({
            id: c.id,
            callDate: c.call_date,
            callTime: c.call_time || c.from_time,
            callerName: c.caller_name,
            duration: c.duration,
            durationFormatted: c.duration_formatted,
            durationSeconds: typeof c.duration_seconds === "number" ? c.duration_seconds : undefined,
            fromTime: c.from_time || c.call_time,
            endTime: c.end_time,
            outcome: c.outcome,
            mindset: c.mindset,
            courseInterested: c.course_interested,
            preferredDomain: c.course_interested,
            qualification: c.qualification,
            passedOutYear: c.passed_out_year,
            collegeName: c.college_name,
            studentName: c.student_name || l.student_name,
            phone: c.phone || l.phone,
            remarks: c.remarks,
          })),
        };
        });

        const todayStr = new Date().toISOString().split("T")[0];
        const tmrw = new Date();
        tmrw.setDate(tmrw.getDate() + 1);
        const tomorrowStr = tmrw.toISOString().split("T")[0];

        const mappedFollowUps = (dbFollowUps || []).map((f: any) => {
          let computedStatus = f.status || "Today";
          if (f.status === "Completed") {
            computedStatus = "Completed";
          } else if (f.scheduled_date) {
            if (f.scheduled_date < todayStr) computedStatus = "Overdue";
            else if (f.scheduled_date === todayStr) computedStatus = "Today";
            else if (f.scheduled_date === tomorrowStr) computedStatus = "Tomorrow";
            else computedStatus = "Upcoming";
          }

          return {
            id: f.id,
            leadId: f.lead_id,
            studentName: f.student_name,
            phone: f.phone,
            course: f.course,
            assignedCaller: f.caller_name,
            lastContacted: f.created_at,
            followUpDate: f.scheduled_date,
            followUpTime: f.scheduled_time || "10:30 AM",
            status: computedStatus,
            priority: "Hot",
            remarks: f.remarks || "",
          };
        });

        // Deduplicate follow-ups by 10-digit phone (prefer active over Completed, newest first)
        const fuByPhone = new Map<string, any>();
        for (const f of mappedFollowUps) {
          const p10 = String(f.phone || "").replace(/\D/g, "").slice(-10);
          const k = p10.length >= 7 ? p10 : (f.leadId || f.id);
          const ex = fuByPhone.get(k);
          if (!ex) {
            fuByPhone.set(k, f);
          } else {
            const exAct = ex.status !== "Completed";
            const curAct = f.status !== "Completed";
            if (!exAct && curAct) {
              fuByPhone.set(k, f);
            } else if (exAct === curAct) {
              const exT = new Date(ex.lastContacted || ex.followUpDate || 0).getTime() || 0;
              const curT = new Date(f.lastContacted || f.followUpDate || 0).getTime() || 0;
              if (curT >= exT) fuByPhone.set(k, f);
            }
          }
        }
        const dedupedFollowUps = Array.from(fuByPhone.values()).sort((a: any, b: any) => {
          const aDate = a.followUpDate || "9999-12-31";
          const bDate = b.followUpDate || "9999-12-31";
          if (aDate !== bDate) return aDate.localeCompare(bDate);
          return (a.followUpTime || "").localeCompare(b.followUpTime || "");
        });

        // Deduplicate leads by 10-digit phone number, filtering out dummy test rows
        const seenPhones = new Set<string>();
        const dedupedLeads: any[] = [];
        for (const l of mappedLeads) {
          const clean = String(l.phone || "").replace(/\D/g, "").slice(-10);
          const lowerName = String(l.studentName || "").toLowerCase().trim();
          if (
            l.id === "SYS-STAFF-REGISTRY" ||
            clean === "1234567890" ||
            clean === "9876543210" ||
            lowerName === "test" ||
            lowerName === "dummy"
          ) {
            continue;
          }

          const key = clean || l.id;
          if (!seenPhones.has(key)) {
            seenPhones.add(key);
            dedupedLeads.push(l);
          }
        }

        return NextResponse.json(
          {
            leads: dedupedLeads,
            followUps: dedupedFollowUps,
            source: "supabase",
          },
          {
            headers: {
              "Cache-Control": "public, s-maxage=15, stale-while-revalidate=30",
            },
          }
        );
      }
    }

    // 2. Fallback to local storage file
    ensureStorage();
    const raw = fs.readFileSync(STORAGE_FILE, "utf8");
    const data = JSON.parse(raw);
    const localLeads = Array.isArray(data.leads) ? data.leads : [];
    const seenLocal = new Set<string>();
    const dedupedLocal: any[] = [];
    for (const l of localLeads) {
      const clean = String(l.phone || "").replace(/\D/g, "").slice(-10);
      const key = clean || l.id;
      if (!seenLocal.has(key)) {
        seenLocal.add(key);
        dedupedLocal.push(l);
      }
    }
    const localFollowUps = Array.isArray(data.followUps) ? data.followUps : [];
    localFollowUps.sort((a: any, b: any) => {
      const aDate = a.followUpDate || "9999-12-31";
      const bDate = b.followUpDate || "9999-12-31";
      if (aDate !== bDate) return aDate.localeCompare(bDate);
      return (a.followUpTime || "").localeCompare(b.followUpTime || "");
    });
    return NextResponse.json({
      ...data,
      leads: dedupedLocal,
      followUps: localFollowUps,
    });
  } catch (error: any) {
    return NextResponse.json(
      { leads: initialLeads, followUps: initialFollowUps, error: error.message },
      { status: 200 }
    );
  }
}

export async function POST(request: Request) {
  try {
    ensureStorage();
    const body = await request.json();
    const { leads, followUps } = body;

    let existingData: any = { leads: initialLeads, followUps: initialFollowUps };
    try {
      existingData = JSON.parse(fs.readFileSync(STORAGE_FILE, "utf8"));
    } catch {}

    const updatedData = {
      ...existingData,
      ...(leads ? { leads } : {}),
      ...(followUps ? { followUps } : {}),
      savedAt: new Date().toISOString(),
    };

    fs.writeFileSync(STORAGE_FILE, JSON.stringify(updatedData, null, 2), "utf8");

    // Also sync to Supabase if configured
    if (isSupabaseConfigured() && supabase && Array.isArray(leads)) {
      const leadsToUpsert = leads.map((l: any) => ({
        id: l.id,
        student_name: l.studentName,
        phone: l.phone,
        email: l.email || null,
        course_interested: l.courseInterested || l.preferredDomain || null,
        preferred_domain: l.preferredDomain || l.courseInterested || null,
        experience_years: l.experienceYears || null,
        current_company: l.currentCompany || null,
        expected_salary: l.expectedSalary || null,
        notice_period: l.noticePeriod || null,
        call_recording_uri: l.callRecordingUri || null,
        lead_source: l.leadSource || "Job Portal",
        status: l.status || "Interested",
        priority: l.priority || "Warm",
        stage: l.stage || "Interested",
        assigned_caller: l.assignedCaller || null,
        city: l.city || "Tamil Nadu",
        enquiry_date: l.enquiryDate || null,
        next_follow_up_date: l.nextFollowUpDate || null,
        next_follow_up_time: l.nextFollowUpTime || null,
        call_count: l.callCount || 0,
        qualification: l.qualification || null,
        passed_out_year: l.passedOutYear || null,
        college_name: l.collegeName || null,
        last_call_date: l.lastCallDate || null,
        last_call_outcome: l.lastCallOutcome || null,
      }));
      await supabase.from("jobz_leads").upsert(leadsToUpsert, { onConflict: "id" });

      // Upsert follow_ups to Supabase jobz_follow_ups table
      if (Array.isArray(followUps) && followUps.length > 0) {
        const fuToUpsert = followUps.map((f: any) => ({
          id: f.id,
          lead_id: f.leadId || null,
          student_name: f.studentName || "",
          phone: f.phone || "",
          caller_name: f.assignedCaller || f.caller_name || "Staff",
          course: f.course || "",
          scheduled_date: f.followUpDate || f.scheduled_date || "",
          scheduled_time: f.followUpTime || f.scheduled_time || "10:30 AM",
          status: f.status === "Completed" ? "Completed" : "Pending",
          remarks: f.remarks || "",
        }));
        await supabase.from("jobz_follow_ups").upsert(fuToUpsert, { onConflict: "id" });
      }

      // Upsert each call in callHistory to Supabase jobz_calls table
      const callsToUpsert: any[] = [];
      leads.forEach((l: any) => {
        if (Array.isArray(l.callHistory)) {
          l.callHistory.forEach((c: any) => {
            const raw = String(c.duration || "").replace(/[^\d:]/g, "");
            let secs = 0;
            if (raw.includes(":")) {
              const [m, s] = raw.split(":").map(Number);
              secs = (m || 0) * 60 + (s || 0);
            } else {
              secs = parseInt(raw, 10) || 0;
            }

            callsToUpsert.push({
              id: c.id,
              lead_id: l.id,
              student_name: c.studentName || l.studentName,
              phone: l.phone,
              caller_name: c.callerName || "Staff",
              call_date: c.callDate || new Date().toISOString().split("T")[0],
              call_time: c.callTime || "12:00 PM",
              duration: c.duration || "00:00",
              duration_formatted: c.durationFormatted || `${secs} seconds`,
              duration_seconds: secs,
              from_time: c.fromTime || c.callTime || null,
              end_time: c.endTime || null,
              outcome: c.outcome || (secs > 0 ? "Attended Call" : "Not Attended Call"),
              mindset: c.mindset || null,
              course_interested: c.courseInterested || l.courseInterested || null,
              qualification: c.qualification || l.qualification || null,
              passed_out_year: c.passedOutYear || l.passedOutYear || null,
              college_name: c.collegeName || l.collegeName || null,
              remarks: c.remarks || null,
            });
          });
        }
      });

      if (callsToUpsert.length > 0) {
        await supabase.from("jobz_calls").upsert(callsToUpsert, { onConflict: "id" });
      }
    }

    return NextResponse.json({ success: true, count: updatedData.leads.length });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
