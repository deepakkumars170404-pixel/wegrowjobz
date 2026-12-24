import { NextRequest, NextResponse } from "next/server";
import { lookupLeadUnifiedFromBackend } from "@/backend/mobileLookupService";
import { mobileCorsHeaders, mobileOptionsResponse } from "@/backend/cors";

export const dynamic = "force-dynamic";

export async function OPTIONS() {
  return mobileOptionsResponse();
}

export async function GET(req: NextRequest) {
  try {
    const phone = req.nextUrl.searchParams.get("phone") || "";
    const lead = await lookupLeadUnifiedFromBackend(phone);
    return NextResponse.json(
      { success: true, lead },
      { status: 200, headers: { ...mobileCorsHeaders, "Cache-Control": "no-store" } }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, lead: null, error: err?.message || "Lookup failed" },
      { status: 500, headers: mobileCorsHeaders }
    );
  }
}
