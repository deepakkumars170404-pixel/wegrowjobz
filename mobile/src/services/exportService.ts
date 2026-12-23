import { CallRecord, AttendanceRecord } from "../types";
import { getISTDate } from "../utils/ist";

export const ExportService = {
  /**
   * Generates a beautifully styled, color-coded HTML/XML Excel Workbook (.xls)
   * with custom column widths, pastel status badges, executive KPI cards,
   * and text-formatted phone numbers (mso-number-format: "\@") so phone
   * numbers NEVER turn into scientific notation (1E+10) and dates NEVER show "########".
   */
  /**
   * Filters calls strictly for the given date & staff member, and deduplicates
   * manual CR-* form saves over CR-AUTO-* auto-recorded duplicates.
   */
  filterCallsForStaffDay(
    calls: CallRecord[],
    callerName: string,
    targetDate: string
  ): CallRecord[] {
    const targetLower = String(callerName || "").trim().toLowerCase();
    const isAll = !targetLower || targetLower === "all";
    const isAuto = (c: CallRecord) =>
      String(c.id || "").startsWith("CR-AUTO-") ||
      String(c.remarks || c.notes || "").includes("Auto-recorded from Office SIM");

    const byDateAndStaff = (calls || []).filter((c) => {
      const cDate = String(c.callDate || "").slice(0, 10);
      const tsDate = c.timestamp ? getISTDate(c.timestamp) : "";
      const dateMatch = cDate ? cDate === targetDate : tsDate === targetDate;
      if (!dateMatch) return false;
      if (!isAll) {
        const cCaller = String(c.callerName || "").trim().toLowerCase();
        if (!cCaller || !cCaller.includes(targetLower)) return false;
      }
      return true;
    });

    const sorted = [...byDateAndStaff].sort((a, b) => {
      const aAuto = isAuto(a) ? 1 : 0;
      const bAuto = isAuto(b) ? 1 : 0;
      if (aAuto !== bAuto) return aAuto - bAuto;
      return (b.timestamp || 0) - (a.timestamp || 0);
    });

    const seenIds = new Set<string>();
    const seenSigs = new Set<string>();
    const parseTimeToSeconds = (timeStr?: string): number => {
      const m = String(timeStr || "")
        .replace(/[\u202F\u00A0]/g, " ")
        .trim()
        .match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?/i);
      if (!m) return Number.MAX_SAFE_INTEGER;
      let h = parseInt(m[1], 10);
      const min = parseInt(m[2], 10);
      const sec = parseInt(m[3] || "0", 10);
      const ap = (m[4] || "").toUpperCase();
      if (ap === "PM" && h < 12) h += 12;
      if (ap === "AM" && h === 12) h = 0;
      return h * 3600 + min * 60 + sec;
    };

    const result: CallRecord[] = [];
    for (const c of sorted) {
      const p10 = String(c.phone || c.studentPhone || "").replace(/\D/g, "").slice(-10);
      const d = String(c.callDate || targetDate).slice(0, 10);
      const t = String(c.callStartTime || c.callTime || c.fromTime || "")
        .replace(/[^0-9a-zA-Z]/g, "")
        .toLowerCase();
      const sig = p10 && d && t ? `${p10}_${d}_${t}` : "";
      if (c.id && seenIds.has(c.id)) continue;
      if (sig && seenSigs.has(sig)) continue;
      if (c.id) seenIds.add(c.id);
      if (sig) seenSigs.add(sig);
      result.push(c);
    }

    // Sort final report chronologically (Morning → Evening) by actual call start time
    result.sort((a, b) => {
      const aDate = String(a.callDate || targetDate).slice(0, 10);
      const bDate = String(b.callDate || targetDate).slice(0, 10);
      if (aDate !== bDate) return aDate.localeCompare(bDate);
      const aSec = parseTimeToSeconds(a.callStartTime || a.callTime || a.fromTime);
      const bSec = parseTimeToSeconds(b.callStartTime || b.callTime || b.fromTime);
      if (aSec !== bSec) return aSec - bSec;
      return (a.timestamp || 0) - (b.timestamp || 0);
    });

    return result;
  },

  generateDailyCallReportExcel(
    attendance: AttendanceRecord | null,
    calls: CallRecord[],
    callerName: string
  ): string {
    const today = attendance?.date || getISTDate();
    const scopedCalls = this.filterCallsForStaffDay(calls, callerName, today);

    const cleanStr = (val: any) =>
      String(val || "")
        .replace(/[\u202F\u00A0]/g, " ")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .trim();

    const formatSec = (total: number) => {
      const mins = Math.floor(total / 60);
      const secs = total % 60;
      if (mins >= 60) {
        const hrs = Math.floor(mins / 60);
        const remMins = mins % 60;
        return `${hrs}h ${remMins}m ${secs}s`;
      }
      return `${mins}m ${secs}s`;
    };

    const getDurationSec = (c: CallRecord) => {
      if (typeof c.durationSeconds === "number" && c.durationSeconds >= 0) return c.durationSeconds;
      if (typeof c.duration_seconds === "number" && c.duration_seconds >= 0) return c.duration_seconds;
      const raw = String(c.duration || c.formattedDuration || "").trim();
      if (raw.includes(":")) {
        const parts = raw.split(":").map((n) => parseInt(n.replace(/\D/g, ""), 10) || 0);
        if (parts.length === 2) return parts[0] * 60 + parts[1];
      }
      return 0;
    };

    const totalSpoken = scopedCalls.reduce((acc, c) => acc + getDurationSec(c), 0);
    const totalAttended = scopedCalls.filter((c) => getDurationSec(c) > 0).length;

    const rowsHtml = scopedCalls.length === 0
      ? `<tr><td colspan="17" style="text-align:center; padding:18px; color:#64748B; font-style:italic;">No calls logged for ${cleanStr(callerName)} on ${today}.</td></tr>`
      : scopedCalls
      .map((c, idx) => {
        const phone = cleanStr(c.phone || c.studentPhone || "");
        const date = cleanStr(c.callDate || today);
        const caller = cleanStr(c.callerName || callerName || "Staff");
        const student = cleanStr(c.studentName || "Candidate");
        const startTime = cleanStr(c.callStartTime || c.callTime || c.fromTime || "");
        const endTime = cleanStr(c.callEndTime || c.endTime || "");
        const durSec = getDurationSec(c);
        const durFormatted = cleanStr(c.formattedDuration || (durSec > 0 ? formatSec(durSec) : "0m 0s"));
        const outcome = durSec > 0 ? "Attended Call" : "Not Attended Call";
        const rawRemarks = String(c.notes || c.remarks || "");
        const rawDisp = String(c.disposition || c.mindset || "").trim();
        const disposition = cleanStr(rawDisp || (durSec > 0 ? "Attended Call" : "Not Answered"));
        const rawDomain = cleanStr(c.preferredDomain || c.courseInterested || "");
        const domain = /^(office sim call|general enquiry|general)$/i.test(rawDomain) ? "" : rawDomain;
        const isHr =
          /\[HR\s*\/\s*Company\]|\[Vacancy Tick\]/i.test(rawRemarks) ||
          /requirement open|not hiring/i.test(rawDisp);
        const isAutoUnfilled =
          !isHr &&
          !/\[Candidate\]/i.test(rawRemarks) &&
          (rawRemarks.includes("Auto-recorded from Office SIM") || String(c.id || "").startsWith("CR-AUTO-"));
        const profileLabel = isHr ? "HR / Company" : isAutoUnfilled ? "Unfilled" : "Candidate";
        const profileBg = isHr ? "#F3E8FF" : isAutoUnfilled ? "#F1F5F9" : "#EFF6FF";
        const profileColor = isHr ? "#6B21A8" : isAutoUnfilled ? "#475569" : "#1D4ED8";
        const exp = cleanStr(c.experienceYears || "");
        const qual = cleanStr(c.qualification || "");
        const college = cleanStr(c.collegeName || "");
        const nextFu = cleanStr(c.nextFollowUpDate || "");
        const remarks = cleanStr(rawRemarks);

        const isAttended = durSec > 0;
        const statusBg = isAttended ? "#D1FAE5" : "#FEE2E2";
        const statusColor = isAttended ? "#065F46" : "#991B1B";

        let dispBg = "#F1F5F9";
        let dispColor = "#334155";
        const lowerDisp = disposition.toLowerCase();
        if (lowerDisp.includes("requirement open") || (lowerDisp.includes("interest") && !lowerDisp.includes("not")) || lowerDisp.includes("shortlist")) {
          dispBg = "#DCFCE7";
          dispColor = "#15803D";
        } else if (lowerDisp.includes("later") || lowerDisp.includes("callback") || lowerDisp.includes("follow")) {
          dispBg = "#FEF3C7";
          dispColor = "#B45309";
        } else if (
          lowerDisp.includes("reject") ||
          lowerDisp.includes("not") ||
          lowerDisp.includes("cut") ||
          lowerDisp.includes("busy") ||
          lowerDisp.includes("lost")
        ) {
          dispBg = "#FEE2E2";
          dispColor = "#B91C1C";
        }

        const rowBg = idx % 2 === 0 ? "#FFFFFF" : "#F8FAFC";

        return `
      <tr style="background-color: ${rowBg};">
        <td style="text-align: center; mso-number-format: '\\@';">${idx + 1}</td>
        <td style="text-align: center; white-space: nowrap; mso-number-format: 'yyyy-mm-dd';">${date}</td>
        <td style="mso-number-format: '\\@'; font-weight: 500;">${caller}</td>
        <td style="text-align: center; background-color: ${profileBg}; color: ${profileColor}; font-weight: bold;">${profileLabel}</td>
        <td style="mso-number-format: '\\@'; font-weight: 600; color: #0F172A;">${student}</td>
        <td style="text-align: center; mso-number-format: '\\@'; font-family: Consolas, monospace; font-weight: bold; color: #1E293B;">${phone}</td>
        <td style="text-align: center; white-space: nowrap; mso-number-format: '\\@';">${startTime}</td>
        <td style="text-align: center; white-space: nowrap; mso-number-format: '\\@';">${endTime}</td>
        <td style="text-align: center; font-weight: 600; color: ${isAttended ? "#047857" : "#64748B"}; mso-number-format: '\\@';">${durFormatted}</td>
        <td style="text-align: center; background-color: ${statusBg}; color: ${statusColor}; font-weight: bold;">${outcome}</td>
        <td style="text-align: center; background-color: ${dispBg}; color: ${dispColor}; font-weight: 600;">${disposition}</td>
        <td style="mso-number-format: '\\@';">${domain}</td>
        <td style="text-align: center; mso-number-format: '\\@';">${exp}</td>
        <td style="mso-number-format: '\\@';">${qual}</td>
        <td style="mso-number-format: '\\@';">${college}</td>
        <td style="text-align: center; white-space: nowrap; font-weight: 600; color: #4338CA; mso-number-format: 'yyyy-mm-dd';">${nextFu || "-"}</td>
        <td style="mso-number-format: '\\@'; font-size: 10pt; color: #475569;">${remarks}</td>
      </tr>`;
      })
      .join("");

    return `
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=utf-8" />
  <!--[if gte mso 9]>
  <xml>
    <x:ExcelWorkbook>
      <x:ExcelWorksheets>
        <x:ExcelWorksheet>
          <x:Name>Daily Calls Report</x:Name>
          <x:WorksheetOptions>
            <x:DisplayGridlines/>
            <x:Print>
              <x:ValidPrinterInfo/>
            </x:Print>
          </x:WorksheetOptions>
        </x:ExcelWorksheet>
      </x:ExcelWorksheets>
    </x:ExcelWorkbook>
  </xml>
  <![endif]-->
  <style>
    body { font-family: 'Segoe UI', Calibri, Arial, sans-serif; font-size: 11pt; }
    table { border-collapse: collapse; width: 100%; }
    th, td { border: 1px solid #CBD5E1; padding: 7px 10px; font-size: 11pt; vertical-align: middle; }
    .banner { background-color: #142B52; color: #FFFFFF; font-size: 16pt; font-weight: bold; text-align: center; height: 44px; }
    .sub-banner { background-color: #1E3A8A; color: #E0E7FF; font-size: 10pt; text-align: center; height: 24px; }
    .kpi-hdr { background-color: #F1F5F9; color: #334155; font-weight: bold; font-size: 10pt; }
    .kpi-val { font-weight: bold; font-size: 11pt; color: #0F172A; }
    .th-col { background-color: #142B52; color: #FFFFFF; font-weight: bold; font-size: 10.5pt; text-align: center; height: 32px; }
  </style>
</head>
<body>
  <table>
    <col style="width: 45pt;" />
    <col style="width: 90pt;" />
    <col style="width: 105pt;" />
    <col style="width: 95pt;" />
    <col style="width: 130pt;" />
    <col style="width: 115pt;" />
    <col style="width: 85pt;" />
    <col style="width: 85pt;" />
    <col style="width: 80pt;" />
    <col style="width: 105pt;" />
    <col style="width: 115pt;" />
    <col style="width: 150pt;" />
    <col style="width: 80pt;" />
    <col style="width: 130pt;" />
    <col style="width: 160pt;" />
    <col style="width: 95pt;" />
    <col style="width: 260pt;" />

    <!-- Title Banner -->
    <tr>
      <td colspan="17" class="banner">WEGROW TELECALLING CRM - DAILY CALL REPORT</td>
    </tr>
    <tr>
      <td colspan="17" class="sub-banner">WeGrow Jobz Telecalling CRM & Placement Management System</td>
    </tr>
    <tr><td colspan="17" style="height: 8px; border: none;"></td></tr>

    <!-- Top KPI Summary Cards -->
    <tr>
      <td colspan="2" class="kpi-hdr">Report Date:</td>
      <td colspan="3" class="kpi-val" style="mso-number-format: 'yyyy-mm-dd';">${today}</td>
      <td colspan="2" class="kpi-hdr">Total Calls Made:</td>
      <td colspan="2" class="kpi-val" style="background-color: #EFF6FF; color: #1D4ED8; text-align: center; font-size: 13pt;">${scopedCalls.length} (${totalAttended} Attended)</td>
      <td colspan="2" class="kpi-hdr">Total Talk Time:</td>
      <td colspan="6" class="kpi-val" style="background-color: #ECFDF5; color: #047857; text-align: center; font-size: 13pt;">${formatSec(totalSpoken)}</td>
    </tr>
    <tr>
      <td colspan="2" class="kpi-hdr">Telecaller Staff:</td>
      <td colspan="3" class="kpi-val">${cleanStr(callerName || "Staff")}</td>
      <td colspan="2" class="kpi-hdr">Morning Punch In:</td>
      <td colspan="2" class="kpi-val" style="mso-number-format: '\\@';">${cleanStr(attendance?.loginTime || "N/A")}</td>
      <td colspan="2" class="kpi-hdr">Evening Punch Out:</td>
      <td colspan="6" class="kpi-val" style="mso-number-format: '\\@';">${cleanStr(attendance?.logoutTime || "In Progress")}</td>
    </tr>
    <tr><td colspan="17" style="height: 10px; border: none;"></td></tr>

    <!-- Table Headers -->
    <thead>
      <tr>
        <th class="th-col">S.No</th>
        <th class="th-col">Date</th>
        <th class="th-col">Caller Name</th>
        <th class="th-col">Profile Type</th>
        <th class="th-col">Name / Company</th>
        <th class="th-col">Phone Number</th>
        <th class="th-col">Call Start</th>
        <th class="th-col">Call End</th>
        <th class="th-col">Talk Duration</th>
        <th class="th-col">Call Outcome</th>
        <th class="th-col">Disposition</th>
        <th class="th-col">Job Domain</th>
        <th class="th-col">Experience</th>
        <th class="th-col">Qualification</th>
        <th class="th-col">College Name</th>
        <th class="th-col">Next Follow-up</th>
        <th class="th-col">Feedback / Remarks</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
  </table>
</body>
</html>`.trim();
  },

  /**
   * Enhanced CSV generator with UTF-8 BOM, text-formatted phone numbers (="9843173678"),
   * and clean ASCII time strings.
   */
  generateDailyCallReportCSV(
    attendance: AttendanceRecord | null,
    calls: CallRecord[],
    callerName: string
  ): string {
    const today = attendance?.date || getISTDate();
    const scopedCalls = this.filterCallsForStaffDay(calls, callerName, today);

    const clean = (val: any) =>
      String(val || "")
        .replace(/[\u202F\u00A0]/g, " ")
        .trim();

    // CSV Headers
    const headers = [
      "S.No",
      "Date",
      "Caller Name",
      "Profile Type",
      "Name / Company",
      "Phone Number",
      "Call Start Time",
      "Call End Time",
      "Spoken Duration",
      "Call Outcome",
      "Disposition / Status",
      "Job Domain / Course",
      "Experience",
      "Qualification",
      "College Name",
      "Next Follow-up Date",
      "Feedback / Remarks",
    ];

    const totalSpokenSec = scopedCalls.reduce((sum, c) => sum + (Number(c.durationSeconds ?? c.duration_seconds) || 0), 0);

    const rows = scopedCalls.map((c, idx) => {
      const escape = (val: any) => `"${clean(val).replace(/"/g, '""')}"`;
      const phoneText = clean(c.phone || c.studentPhone || "");
      const safePhone = phoneText ? `="${phoneText}"` : '""';
      const durSec = Number(c.durationSeconds ?? c.duration_seconds) || 0;
      const rawRem = String(c.notes || c.remarks || "");
      const rawDisp = String(c.disposition || c.mindset || "").trim();
      const isHr = /\[HR\s*\/\s*Company\]|\[Vacancy Tick\]/i.test(rawRem) || /requirement open|not hiring/i.test(rawDisp);
      const isAutoUnfilled =
        !isHr &&
        !/\[Candidate\]/i.test(rawRem) &&
        (rawRem.includes("Auto-recorded from Office SIM") || String(c.id || "").startsWith("CR-AUTO-"));
      const profileLabel = isHr ? "HR / Company" : isAutoUnfilled ? "Unfilled" : "Candidate";
      const rawDomain = clean(c.preferredDomain || c.courseInterested || "");
      const domain = /^(office sim call|general enquiry|general)$/i.test(rawDomain) ? "" : rawDomain;

      return [
        idx + 1,
        escape(c.callDate || today),
        escape(c.callerName || callerName),
        escape(profileLabel),
        escape(c.studentName || "Candidate"),
        safePhone,
        escape(c.callStartTime || c.callTime || c.fromTime || ""),
        escape(c.callEndTime || c.endTime || ""),
        escape(c.formattedDuration || `${Math.floor(durSec / 60)}m ${durSec % 60}s`),
        escape(durSec > 0 ? "Attended Call" : "Not Attended Call"),
        escape(rawDisp || (durSec > 0 ? "Attended Call" : "Not Answered")),
        escape(domain),
        escape(c.experienceYears || ""),
        escape(c.qualification || ""),
        escape(c.collegeName || ""),
        escape(c.nextFollowUpDate || ""),
        escape(rawRem),
      ].join(",");
    });

    // Summary metadata rows at top
    const summaryLines = [
      `"WEGROW TELECALLING CRM - DAILY CALL REPORT"`,
      `"Report Date:","${today}"`,
      `"Caller Name:","${clean(callerName)}"`,
      `"Morning Punch In:","${clean(attendance?.loginTime || "N/A")}"`,
      `"Evening Punch Out:","${clean(attendance?.logoutTime || "In Progress")}"`,
      `"Total Calls Made:","${scopedCalls.length}"`,
      `"Total Spoken Seconds:","${totalSpokenSec}s"`,
      `"Total Idle Seconds:","${attendance?.idleSeconds || 0}s"`,
      `""`,
    ];

    // Prepend UTF-8 BOM (\uFEFF) so Excel opens UTF-8 text properly
    return "\uFEFF" + [...summaryLines, headers.join(","), ...rows].join("\r\n");
  },
};

