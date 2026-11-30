import { NextResponse, NextRequest } from "next/server";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { url } = body;

    if (!url || typeof url !== "string") {
      return NextResponse.json({ error: "Please provide a valid Google Sheet URL." }, { status: 400 });
    }

    // Extract Sheet ID from URL
    const sheetIdMatch = url.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
    if (!sheetIdMatch || !sheetIdMatch[1]) {
      return NextResponse.json(
        { error: "Invalid Google Sheet link. Make sure the URL has '/spreadsheets/d/<sheetId>'." },
        { status: 400 }
      );
    }

    const sheetId = sheetIdMatch[1];

    // Extract GID (Sheet tab ID) if present in URL
    const gidMatch = url.match(/[#&?]gid=([0-9]+)/);
    const gid = gidMatch ? gidMatch[1] : "";

    // Candidate export URLs in priority order:
    // 1. Google Visualization CSV API with specific GID (most robust, handles all tab types)
    // 2. Google Visualization CSV API default (always exports the primary active sheet tab without HTTP 400)
    // 3. Direct Google Docs CSV Export format
    const candidateUrls = [
      `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:csv${gid ? `&gid=${gid}` : ""}`,
      `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:csv`,
      `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv${gid ? `&gid=${gid}` : ""}`,
      `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv`,
    ];

    let csvText = "";
    let isPrivate = false;
    let lastStatus = 0;

    for (const targetUrl of candidateUrls) {
      try {
        const res = await fetch(targetUrl, {
          method: "GET",
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko)",
            Accept: "text/csv,text/plain,*/*",
          },
          redirect: "follow",
        });

        lastStatus = res.status;

        if (res.status === 401 || res.status === 403) {
          isPrivate = true;
          continue;
        }

        if (!res.ok) {
          continue;
        }

        const text = await res.text();

        // Check if Google returned an HTML login page or auth error
        if (
          text.includes("<!DOCTYPE html>") ||
          text.includes("<html") ||
          text.includes("accounts.google.com") ||
          text.includes("user_not_authorized") ||
          text.includes("ServiceLogin")
        ) {
          isPrivate = true;
          continue;
        }

        // If we got valid text with at least 1 line
        if (text && text.trim().length > 0) {
          csvText = text;
          break;
        }
      } catch (fetchErr) {
        // try next candidate URL
      }
    }

    if (!csvText) {
      if (isPrivate || lastStatus === 401 || lastStatus === 403) {
        return NextResponse.json(
          {
            error:
              "Google Sheet is private or requires sign-in. In Google Sheets, click the 'Share' button in the top-right -> change General Access from 'Restricted' to 'Anyone with the link can view' -> and click 'Fetch Sheet' again.",
          },
          { status: 403 }
        );
      }
      return NextResponse.json(
        {
          error:
            "Could not fetch Google Sheet data. Please ensure the link is correct and set to 'Anyone with the link can view'.",
        },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      csvText,
      sheetId,
      gid: gid || "0",
    });
  } catch (err: any) {
    console.error("import-sheet error:", err);
    return NextResponse.json(
      { error: err?.message || "Failed to fetch Google Sheet data. Please check network connection." },
      { status: 500 }
    );
  }
}
