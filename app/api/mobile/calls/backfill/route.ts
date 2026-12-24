import { NextRequest, NextResponse } from "next/server";
import { backfillDeviceCallsToBackend } from "@/backend/mobileCallsService";
import { mobileCorsHeaders, mobileOptionsResponse } from "@/backend/cors";

export const dynamic = "force-dynamic";

export async function OPTIONS() {
  return mobileOptionsResponse();
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const callerName = String(body?.callerName || "Muthumeena");
    const deviceLogs = Array.isArray(body?.deviceLogs) ? body.deviceLogs : [];
    const result = await backfillDeviceCallsToBackend(callerName, deviceLogs);
    return NextResponse.json(result, {
      status: 200,
      headers: mobileCorsHeaders,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, uploadedCount: 0, error: err?.message || "Backfill failed" },
      { status: 500, headers: mobileCorsHeaders }
    );
  }
}
