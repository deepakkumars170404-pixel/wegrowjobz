import { NextRequest, NextResponse } from "next/server";
import { getStaffCallMetricsFromBackend } from "@/backend/mobileCallsService";
import { mobileCorsHeaders, mobileOptionsResponse } from "@/backend/cors";

export const dynamic = "force-dynamic";

export async function OPTIONS() {
  return mobileOptionsResponse();
}

export async function GET(req: NextRequest) {
  try {
    const callerName = req.nextUrl.searchParams.get("callerName") || "";
    const date = req.nextUrl.searchParams.get("date") || undefined;
    const result = await getStaffCallMetricsFromBackend(callerName, date);
    return NextResponse.json(result, {
      status: 200,
      headers: { ...mobileCorsHeaders, "Cache-Control": "no-store" },
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, totalCalls: 0, spokenSeconds: 0, error: err?.message || "Metrics failed" },
      { status: 500, headers: mobileCorsHeaders }
    );
  }
}
