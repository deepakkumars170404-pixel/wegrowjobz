import { NextResponse } from "next/server";
import { supabase, supabaseAdmin, isSupabaseConfigured } from "@/lib/supabase";
import { getISTDate } from "@/lib/ist";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

export async function OPTIONS() {
  return NextResponse.json({}, { headers: corsHeaders });
}

export async function GET(request: Request) {
  const client = supabaseAdmin || supabase;
  if (!isSupabaseConfigured() || !client) {
    return NextResponse.json({ success: false, records: [], error: "Supabase not configured" }, { headers: corsHeaders });
  }

  try {
    const { searchParams } = new URL(request.url);
    const date = searchParams.get("date");
    const month = searchParams.get("month");

    let query = client
      .from("jobz_attendance")
      .select("*")
      .order("date", { ascending: false })
      .order("updated_at", { ascending: false });

    if (date) {
      query = query.eq("date", date);
    } else if (month) {
      query = query.ilike("date", `${month}%`);
    }

    const { data, error } = await query;
    if (error) {
      return NextResponse.json({ success: false, records: [], error: error.message }, { status: 500, headers: corsHeaders });
    }

    return NextResponse.json({ success: true, records: data || [] }, { headers: corsHeaders });
  } catch (err: any) {
    return NextResponse.json({ success: false, records: [], error: err?.message || "Failed to fetch attendance" }, { status: 500, headers: corsHeaders });
  }
}

export async function POST(request: Request) {
  const client = supabaseAdmin || supabase;
  if (!isSupabaseConfigured() || !client) {
    return NextResponse.json({ success: false, error: "Supabase not configured" }, { status: 500, headers: corsHeaders });
  }

  try {
    const body = await request.json();
    const callerName = String(body.caller_name || body.callerName || "").trim();
    const date = String(body.date || getISTDate()).slice(0, 10);

    if (!callerName) {
      return NextResponse.json({ success: false, error: "callerName is required" }, { status: 400, headers: corsHeaders });
    }

    const nowMs = Date.now();
    const istTimeStr = new Date(nowMs).toLocaleTimeString("en-US", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: true,
    });
    const statusVal = body.status || "Punched In";
    const punchInTs = body.punch_in_timestamp ?? body.punchInTimestamp ?? (statusVal === "Punched In" ? nowMs : null);
    const punchOutTs = body.punch_out_timestamp ?? body.punchOutTimestamp ?? (statusVal === "Punched Out" ? nowMs : null);

    let workingFmt = body.working_hours_formatted || body.workingHoursFormatted || null;
    if (!workingFmt && statusVal === "Punched Out" && punchInTs && punchOutTs) {
      const diffMs = Math.max(0, Number(punchOutTs) - Number(punchInTs));
      const h = Math.floor(diffMs / 3600000);
      const m = Math.floor((diffMs % 3600000) / 60000);
      workingFmt = `${h} hrs ${m} mins`;
    }

    const payload: Record<string, any> = {
      id: body.id || `att-${date}-${callerName}`,
      caller_name: callerName,
      date,
      login_time: body.login_time || body.loginTime || (statusVal === "Punched In" ? istTimeStr : null),
      logout_time: body.logout_time || body.logoutTime || (statusVal === "Punched Out" ? istTimeStr : null),
      punch_in_timestamp: punchInTs,
      punch_out_timestamp: punchOutTs,
      working_hours_formatted: workingFmt,
      total_calls_today: Number(body.total_calls_today ?? body.totalCallsToday ?? 0) || 0,
      spoken_seconds: Number(body.spoken_seconds ?? body.spokenSeconds ?? 0) || 0,
      status: statusVal,
      updated_at: new Date(nowMs).toISOString(),
    };

    const { data, error } = await client
      .from("jobz_attendance")
      .upsert(payload, { onConflict: "id" })
      .select()
      .maybeSingle();

    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 500, headers: corsHeaders });
    }

    return NextResponse.json({ success: true, record: data || payload }, { headers: corsHeaders });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || "Invalid payload" }, { status: 400, headers: corsHeaders });
  }
}
