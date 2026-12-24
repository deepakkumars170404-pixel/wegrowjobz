import { NextRequest, NextResponse } from "next/server";
import { fetchQueueLeadsFromBackend, AppMode } from "@/backend/mobileQueueService";
import { mobileCorsHeaders, mobileOptionsResponse } from "@/backend/cors";

export const dynamic = "force-dynamic";

export async function OPTIONS() {
  return mobileOptionsResponse();
}

export async function GET(req: NextRequest) {
  try {
    const modeParam = req.nextUrl.searchParams.get("mode");
    const mode: AppMode = modeParam === "admission" ? "admission" : "jobz";
    const result = await fetchQueueLeadsFromBackend(mode);
    return NextResponse.json(result, {
      status: result.success ? 200 : 500,
      headers: { ...mobileCorsHeaders, "Cache-Control": "no-store" },
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, leads: [], error: err?.message || "Queue fetch failed" },
      { status: 500, headers: mobileCorsHeaders }
    );
  }
}
