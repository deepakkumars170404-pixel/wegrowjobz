import { NextResponse, NextRequest } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const host = request.headers.get("host") || "wegrowjobz.vercel.app";
  const protocol = host.includes("localhost") || host.includes("127.0.0.1") ? "http" : "https";

  return NextResponse.json({
    appName: "WeGrow Telecaller & Jobz CRM",
    packageName: "com.wegrow.telecaller",
    versionCode: 25,
    versionName: "1.0.25",
    releaseDate: "2026-12-24",
    apkUrl: `https://${host.includes("localhost") || host.includes("127.0.0.1") ? host : "wegrowjobz.vercel.app"}/api/download-apk`,
    fallbackApkUrl: `${protocol}://${host}/api/download-apk`,
    forceUpdate: false,
    releaseNotes: [
      "🧩 Backend-First Architecture: Queue, Calls, Follow-ups, Lookup & Staff logic centralized on server API",
      "🔄 Future rule updates apply automatically without needing a new APK install",
      "📶 Full offline local queue & auto-sync preserved for low-network zones",
      "⚡ Direct SIM CallLog backfill & Punch-In/Out attendance sync via backend"
    ]
  });
}
