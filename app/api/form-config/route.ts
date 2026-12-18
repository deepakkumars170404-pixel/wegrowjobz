import { NextResponse } from "next/server";
import { supabase, supabaseAdmin, isSupabaseConfigured } from "@/lib/supabase";

const FORM_CONFIG_ID = "SYS-FORM-CONFIG";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

export interface DynamicCustomField {
  id: string;
  label: string;
  type: "text" | "number" | "chips";
  category: "both" | "candidate" | "hr";
  placeholder?: string;
  options?: string[];
  enabled: boolean;
}

const DEFAULT_SECTION_ORDER = [
  "identity",
  "disposition",
  "roles",
  "experience",
  "followup",
  "customFields",
  "notes",
];

export interface MobileFormConfig {
  candidateDispositions: string[];
  hrDispositions: string[];
  jobRoles: string[];
  customFields: DynamicCustomField[];
  sectionOrder?: string[];
  hiddenSections?: string[];
  updatedAt: string;
}

const DEFAULT_MOBILE_FORM_CONFIG: MobileFormConfig = {
  candidateDispositions: [
    "Interested",
    "Not Interested",
    "Follow-up",
    "Not Answered",
    "Wrong Number",
    "Lost",
  ],
  hrDispositions: [
    "Requirement Open",
    "Interested",
    "Follow-up",
    "Not Hiring",
    "Not Answered",
    "Wrong Number",
    "Lost",
  ],
  jobRoles: [],
  customFields: [],
  sectionOrder: DEFAULT_SECTION_ORDER,
  hiddenSections: [],
  updatedAt: new Date(0).toISOString(),
};

export async function OPTIONS() {
  return NextResponse.json({}, { headers: corsHeaders });
}

export async function GET() {
  const client = supabaseAdmin || supabase;
  if (!isSupabaseConfigured() || !client) {
    return NextResponse.json(
      { success: true, config: DEFAULT_MOBILE_FORM_CONFIG },
      { headers: corsHeaders }
    );
  }

  try {
    const { data, error } = await client
      .from("jobz_leads")
      .select("college_name, updated_at")
      .eq("id", FORM_CONFIG_ID)
      .maybeSingle();

    if (error || !data?.college_name) {
      return NextResponse.json(
        { success: true, config: DEFAULT_MOBILE_FORM_CONFIG },
        { headers: corsHeaders }
      );
    }

    const parsed = JSON.parse(data.college_name);
    const config: MobileFormConfig = {
      candidateDispositions:
        Array.isArray(parsed.candidateDispositions) && parsed.candidateDispositions.length > 0
          ? parsed.candidateDispositions
          : DEFAULT_MOBILE_FORM_CONFIG.candidateDispositions,
      hrDispositions:
        Array.isArray(parsed.hrDispositions) && parsed.hrDispositions.length > 0
          ? parsed.hrDispositions
          : DEFAULT_MOBILE_FORM_CONFIG.hrDispositions,
      jobRoles: Array.isArray(parsed.jobRoles) ? parsed.jobRoles : [],
      customFields: Array.isArray(parsed.customFields) ? parsed.customFields : [],
      sectionOrder:
        Array.isArray(parsed.sectionOrder) && parsed.sectionOrder.length > 0
          ? parsed.sectionOrder
          : DEFAULT_SECTION_ORDER,
      hiddenSections: Array.isArray(parsed.hiddenSections) ? parsed.hiddenSections : [],
      updatedAt: parsed.updatedAt || data.updated_at || new Date().toISOString(),
    };

    return NextResponse.json({ success: true, config }, { headers: corsHeaders });
  } catch {
    return NextResponse.json(
      { success: true, config: DEFAULT_MOBILE_FORM_CONFIG },
      { headers: corsHeaders }
    );
  }
}

export async function POST(request: Request) {
  const client = supabaseAdmin || supabase;
  if (!isSupabaseConfigured() || !client) {
    return NextResponse.json(
      { success: false, error: "Supabase not configured" },
      { status: 500, headers: corsHeaders }
    );
  }

  try {
    const body = await request.json();
    const nowIso = new Date().toISOString();
    const config: MobileFormConfig = {
      candidateDispositions:
        Array.isArray(body.candidateDispositions) && body.candidateDispositions.length > 0
          ? body.candidateDispositions.map((s: any) => String(s).trim()).filter(Boolean)
          : DEFAULT_MOBILE_FORM_CONFIG.candidateDispositions,
      hrDispositions:
        Array.isArray(body.hrDispositions) && body.hrDispositions.length > 0
          ? body.hrDispositions.map((s: any) => String(s).trim()).filter(Boolean)
          : DEFAULT_MOBILE_FORM_CONFIG.hrDispositions,
      jobRoles: Array.isArray(body.jobRoles)
        ? body.jobRoles.map((s: any) => String(s).trim()).filter(Boolean)
        : [],
      customFields: Array.isArray(body.customFields) ? body.customFields : [],
      sectionOrder:
        Array.isArray(body.sectionOrder) && body.sectionOrder.length > 0
          ? body.sectionOrder
          : DEFAULT_SECTION_ORDER,
      hiddenSections: Array.isArray(body.hiddenSections) ? body.hiddenSections : [],
      updatedAt: nowIso,
    };

    const { error } = await client.from("jobz_leads").upsert(
      {
        id: FORM_CONFIG_ID,
        student_name: "System Form Config",
        phone: "0000000000",
        assigned_caller: "System",
        status: "Inactive",
        stage: "System",
        college_name: JSON.stringify(config),
        updated_at: nowIso,
      },
      { onConflict: "id" }
    );

    if (error) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: 500, headers: corsHeaders }
      );
    }

    return NextResponse.json({ success: true, config }, { headers: corsHeaders });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to save form config" },
      { status: 500, headers: corsHeaders }
    );
  }
}
