import { NextRequest, NextResponse } from "next/server";
import { supabase, isSupabaseConfigured } from "@/lib/supabase";
import { cleanPhone10, getProfileType } from "@/lib/leadCategory";

export async function GET(req: NextRequest) {
  try {
    const rawPhone = req.nextUrl.searchParams.get("phone") || "";
    const phone10 = cleanPhone10(rawPhone);
    if (phone10.length < 7) {
      return NextResponse.json({ found: false });
    }

    if (!isSupabaseConfigured() || !supabase) {
      return NextResponse.json({ found: false });
    }

    // Fetch matching lead & recent calls from Supabase
    const [{ data: leadRows }, { data: callRows }] = await Promise.all([
      supabase
        .from("jobz_leads")
        .select("*")
        .ilike("phone", `%${phone10}%`)
        .order("created_at", { ascending: false })
        .limit(5),
      supabase
        .from("jobz_calls")
        .select("*")
        .ilike("phone", `%${phone10}%`)
        .order("created_at", { ascending: false })
        .limit(10),
    ]);

    const lead = leadRows?.[0] || null;
    const calls = callRows || [];
    const formCall =
      calls.find((c: any) => c.remarks && !String(c.remarks).includes("Auto-recorded from Office SIM")) ||
      calls[0] ||
      null;

    if (!lead && !formCall) {
      return NextResponse.json({ found: false, phone: phone10 });
    }

    const pType = getProfileType({
      studentName: lead?.student_name || formCall?.student_name,
      remarks: formCall?.remarks,
      lastCallNote: formCall?.remarks,
      leadSource: lead?.lead_source,
      mindset: formCall?.mindset || lead?.status,
      status: lead?.status,
      courseInterested: formCall?.course_interested || lead?.course_interested,
    });

    const rawRole = (formCall?.course_interested || lead?.course_interested || lead?.preferred_domain || "").trim();
    const isGeneric = !rawRole || /^(office sim call|general enquiry|job candidate|candidate|unknown)$/i.test(rawRole);

    const status =
      formCall?.mindset ||
      lead?.status ||
      formCall?.outcome ||
      "New";

    const remarks =
      formCall?.remarks && !String(formCall.remarks).includes("Auto-recorded from Office SIM")
        ? formCall.remarks
        : "";

    return NextResponse.json({
      found: true,
      phone: phone10,
      name: lead?.student_name || formCall?.student_name || phone10,
      profileType: pType === "recruiter" ? "Company / HR" : "Candidate",
      status,
      role: isGeneric ? "" : rawRole,
      lastCallDate: formCall?.call_date || lead?.last_call_date || "",
      remarks,
    });
  } catch (e: any) {
    return NextResponse.json({ found: false, error: e?.message || "Error" });
  }
}
