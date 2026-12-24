import { NextRequest, NextResponse } from "next/server";
import {
  fetchRecentCallsFromBackend,
  logMobileCallToBackend,
} from "@/backend/mobileCallsService";
import type { AppMode } from "@/backend/mobileQueueService";
import { mobileCorsHeaders, mobileOptionsResponse } from "@/backend/cors";

export const dynamic = "force-dynamic";

export async function OPTIONS() {
  return mobileOptionsResponse();
}

export async function GET(req: NextRequest) {
  try {
    const modeParam = req.nextUrl.searchParams.get("mode");
    const mode: AppMode = modeParam === "admission" ? "admission" : "jobz";
    const days = Number(req.nextUrl.searchParams.get("days") || 21) || 21;
    const limit = Number(req.nextUrl.searchParams.get("limit") || 400) || 400;

    const result = await fetchRecentCallsFromBackend(mode, days, limit);
    return NextResponse.json(result, {
      status: result.success ? 200 : 500,
      headers: { ...mobileCorsHeaders, "Cache-Control": "no-store" },
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, calls: [], error: err?.message || "Failed to fetch calls" },
      { status: 500, headers: mobileCorsHeaders }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const mode: AppMode = body?.mode === "admission" || body?.record?.appMode === "admission" ? "admission" : "jobz";
    const record = body?.record || body;
    const result = await logMobileCallToBackend(record, mode);
    return NextResponse.json(result, {
      status: result.success ? 200 : 500,
      headers: mobileCorsHeaders,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, cloudSynced: false, error: err?.message || "Failed to log call" },
      { status: 500, headers: mobileCorsHeaders }
    );
  }
}
