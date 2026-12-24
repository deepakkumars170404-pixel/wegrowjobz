import { NextRequest, NextResponse } from "next/server";
import { toggleVacancyTickInBackend } from "@/backend/mobileCallsService";
import { mobileCorsHeaders, mobileOptionsResponse } from "@/backend/cors";

export const dynamic = "force-dynamic";

export async function OPTIONS() {
  return mobileOptionsResponse();
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const result = await toggleVacancyTickInBackend(body);
    return NextResponse.json(result, {
      status: result.success ? 200 : 500,
      headers: mobileCorsHeaders,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || "Vacancy tick update failed" },
      { status: 500, headers: mobileCorsHeaders }
    );
  }
}
