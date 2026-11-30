import { NextResponse, NextRequest } from "next/server";

export async function GET(request: NextRequest) {
  const host = request.headers.get("host") || "192.168.1.41:3001";
  const protocol = host.includes("localhost") || host.includes("127.0.0.1") ? "http" : "http";
  
  // Clean host (remove port if needed for port 8080 or use host)
  const hostIp = host.split(":")[0];

  return NextResponse.json({
    appName: "WeGrow Telecaller & Jobz CRM",
    packageName: "com.wegrow.telecaller",
    versionCode: 15,
    versionName: "1.0.15",
    releaseDate: "2026-11-30",
    apkUrl: `https://${host.includes("localhost") || host.includes("127.0.0.1") ? host : "wegrowjobz.vercel.app"}/WegrowJobz.apk`,
    fallbackApkUrl: `${protocol}://${host}/api/download-apk`,
    forceUpdate: false,
    releaseNotes: [
      "⚡ Dual-SIM Instant Route: Direct hardware slot index routing for Office SIM calls",
      "📊 Direct Supabase Sync: Every call recorded immediately into jobz_calls",
      "👤 Clean Staff Directory: Automatic pruning of deleted staff",
      "🕒 Exact IST Timestamps: Native Android CallLog start and end times"
    ]
  });
}
