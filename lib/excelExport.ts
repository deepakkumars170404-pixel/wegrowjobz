/**
 * WeGrow Jobz CRM - Styled Excel (.xls) Exporter
 * Generates an executive corporate spreadsheet with:
 * - Royal Navy Blue header banner
 * - Executive KPI summary cards (Total Calls, Spoken Minutes, Picked %, Staff Shift Timings)
 * - Auto column widths (Date never shows '########')
 * - Text-formatted phone numbers (mso-number-format: "\@") so phone numbers NEVER turn into scientific notation (1E+10)
 * - Color-coded pastel status badges (Attended = Green, Call Later = Amber, Rejected/Missed = Red)
 * - Zebra row striping & clean borders
 */

import { getISTDate } from "./ist";

export function downloadStyledExcelReport(params: {
  fileName?: string;
  reportTitle: string;
  reportDate?: string;
  staffName?: string;
  totalCalls: number;
  totalAttendedCalls: number;
  totalSpokenSeconds: number;
  calls: any[];
}) {
  const today = params.reportDate || getISTDate();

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

  const sortedCalls = [...(params.calls || [])].sort((a, b) => {
    const aDate = String(a.callDate || a.call_date || today).slice(0, 10);
    const bDate = String(b.callDate || b.call_date || today).slice(0, 10);
    if (aDate !== bDate) return aDate.localeCompare(bDate);
    const aSec = parseTimeToSeconds(a.callStartTime || a.callTime || a.call_time || a.from_time);
    const bSec = parseTimeToSeconds(b.callStartTime || b.callTime || b.call_time || b.from_time);
    return aSec - bSec;
  });

  const rowsHtml = sortedCalls
    .map((c, idx) => {
      const phone = cleanStr(c.phone || c.studentPhone || "");
      const date = cleanStr(c.callDate || c.call_date || today);
      const caller = cleanStr(c.callerName || c.caller_name || params.staffName || "Staff");
      const student = cleanStr(c.studentName || c.student_name || "Candidate");
      const startTime = cleanStr(c.callStartTime || c.callTime || c.call_time || c.from_time || "");
      const endTime = cleanStr(c.callEndTime || c.endTime || c.end_time || "");
      const durSec = Number(c.durationSeconds || c.duration_seconds || 0);
      const durFormatted = cleanStr(c.formattedDuration || c.duration || (durSec > 0 ? formatSec(durSec) : "00:00"));
      const outcome = durSec > 0 ? "Attended Call" : "Not Attended Call";
      const disposition = cleanStr(c.disposition || c.mindset || outcome);
      const domain = cleanStr(c.preferredDomain || c.courseInterested || c.course_interested || c.studentCourse || "");
      const exp = cleanStr(c.experienceYears || c.experience_years || "");
      const qual = cleanStr(c.qualification || "");
      const college = cleanStr(c.collegeName || c.college_name || "");
      const nextFu = cleanStr(c.nextFollowUpDate || c.next_follow_up_date || "");
      const remarks = cleanStr(c.notes || c.remarks || "");

      const isAttended = durSec > 0;
      const statusBg = isAttended ? "#D1FAE5" : "#FEE2E2";
      const statusColor = isAttended ? "#065F46" : "#991B1B";

      let dispBg = "#F1F5F9";
      let dispColor = "#334155";
      const lowerDisp = disposition.toLowerCase();
      if (lowerDisp.includes("interest") || lowerDisp.includes("shortlist")) {
        dispBg = "#DCFCE7";
        dispColor = "#15803D";
      } else if (lowerDisp.includes("later") || lowerDisp.includes("callback") || lowerDisp.includes("follow")) {
        dispBg = "#FEF3C7";
        dispColor = "#B45309";
      } else if (
        lowerDisp.includes("reject") ||
        lowerDisp.includes("not") ||
        lowerDisp.includes("cut") ||
        lowerDisp.includes("busy")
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
      <td style="mso-number-format: '\\@'; font-weight: 600; color: #0F172A;">${student}</td>
      <td style="text-align: center; mso-number-format: '\\@'; font-family: Consolas, monospace; font-weight: bold; color: #1E293B;">${phone}</td>
      <td style="text-align: center; white-space: nowrap; mso-number-format: '\\@';">${startTime}</td>
      <td style="text-align: center; white-space: nowrap; mso-number-format: '\\@';">${endTime}</td>
      <td style="text-align: center; font-weight: 600; color: #047857; mso-number-format: '\\@';">${durFormatted}</td>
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

  const pickedRate = params.totalCalls > 0 ? Math.round((params.totalAttendedCalls / params.totalCalls) * 100) : 0;

  const html = `
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=utf-8" />
  <!--[if gte mso 9]>
  <xml>
    <x:ExcelWorkbook>
      <x:ExcelWorksheets>
        <x:ExcelWorksheet>
          <x:Name>Call Report</x:Name>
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
      <td colspan="16" class="banner">${cleanStr(params.reportTitle)}</td>
    </tr>
    <tr>
      <td colspan="16" class="sub-banner">WeGrow Jobz Telecalling CRM & Placement Management System</td>
    </tr>
    <tr><td colspan="16" style="height: 8px; border: none;"></td></tr>

    <!-- Top KPI Summary Cards -->
    <tr>
      <td colspan="2" class="kpi-hdr">Report Date:</td>
      <td colspan="3" class="kpi-val" style="mso-number-format: 'yyyy-mm-dd';">${today}</td>
      <td colspan="2" class="kpi-hdr">Total Calls Made:</td>
      <td colspan="2" class="kpi-val" style="background-color: #EFF6FF; color: #1D4ED8; text-align: center; font-size: 13pt;">${params.totalCalls}</td>
      <td colspan="2" class="kpi-hdr">Total Spoken Time:</td>
      <td colspan="5" class="kpi-val" style="background-color: #ECFDF5; color: #047857; text-align: center; font-size: 13pt;">${formatSec(params.totalSpokenSeconds)}</td>
    </tr>
    <tr>
      <td colspan="2" class="kpi-hdr">Telecaller Filter:</td>
      <td colspan="3" class="kpi-val">${cleanStr(params.staffName || "All Telecallers")}</td>
      <td colspan="2" class="kpi-hdr">Attended Calls (Spoken):</td>
      <td colspan="2" class="kpi-val" style="background-color: #DCFCE7; color: #15803D; text-align: center; font-size: 12pt;">${params.totalAttendedCalls} (${pickedRate}%)</td>
      <td colspan="2" class="kpi-hdr">Missed / Rejected:</td>
      <td colspan="5" class="kpi-val" style="background-color: #FEE2E2; color: #B91C1C; text-align: center; font-size: 12pt;">${params.totalCalls - params.totalAttendedCalls}</td>
    </tr>
    <tr><td colspan="16" style="height: 10px; border: none;"></td></tr>

    <!-- Table Headers -->
    <thead>
      <tr>
        <th class="th-col">S.No</th>
        <th class="th-col">Date</th>
        <th class="th-col">Caller Name</th>
        <th class="th-col">Candidate Name</th>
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

  // Create downloadable file in browser
  const blob = new Blob([html], { type: "application/vnd.ms-excel;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = params.fileName || `WeGrow_Jobz_Calls_Report_${today}.xls`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Generates a color-coded Weekly Staff Report (.xls) containing:
 * - Weekly KPI Summary (Attendance Days, Working Hours, Calls, Interested, Interview/Placed, Talk Time)
 * - Table 1: Day-by-day Attendance (From -> To)
 * - Table 2: Complete Color-Coded Call Logs for that Staff & Week
 */
export function downloadWeeklyStaffExcelReport(params: {
  staffName: string;
  fromDate: string;
  toDate: string;
  attendanceRecords: any[];
  calls: any[];
  fileName?: string;
}) {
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

  const formatDurationMs = (ms: number) => {
    const totalMins = Math.max(0, Math.floor(ms / 60000));
    const h = Math.floor(totalMins / 60);
    const m = totalMins % 60;
    return `${h}h ${m}m`;
  };

  // Build list of dates from fromDate -> toDate
  const dateList: string[] = [];
  const startD = new Date(`${params.fromDate}T00:00:00+05:30`);
  const endD = new Date(`${params.toDate}T00:00:00+05:30`);
  if (!isNaN(startD.getTime()) && !isNaN(endD.getTime())) {
    const cur = new Date(startD.getTime());
    let guard = 0;
    while (cur.getTime() <= endD.getTime() && guard < 31) {
      dateList.push(getISTDate(cur));
      cur.setTime(cur.getTime() + 86400000);
      guard++;
    }
  }

  // Group attendance sessions by date
  const attByDate: Record<string, any[]> = {};
  params.attendanceRecords.forEach((r) => {
    const d = String(r.date || "").slice(0, 10);
    if (!d) return;
    if (!attByDate[d]) attByDate[d] = [];
    attByDate[d].push(r);
  });

  // Group calls by date
  const callsByDate: Record<string, any[]> = {};
  params.calls.forEach((c) => {
    const d = String(c.callDate || c.call_date || c.date || "").slice(0, 10);
    if (!d) return;
    if (!callsByDate[d]) callsByDate[d] = [];
    callsByDate[d].push(c);
  });

  let presentDays = 0;
  let totalWorkMs = 0;

  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const attRowsHtml = dateList
    .map((dateStr, idx) => {
      const sessions = (attByDate[dateStr] || []).slice().sort((a, b) => {
        const ta = Number(a.punch_in_timestamp || new Date(a.created_at || 0).getTime() || 0);
        const tb = Number(b.punch_in_timestamp || new Date(b.created_at || 0).getTime() || 0);
        return ta - tb;
      });
      const dayCalls = callsByDate[dateStr] || [];
      const daySpoken = dayCalls.reduce((s, c) => s + Number(c.durationSeconds ?? c.duration_seconds ?? 0), 0);
      const dayObj = new Date(`${dateStr}T00:00:00+05:30`);
      const dayLabel = !isNaN(dayObj.getTime()) ? dayNames[dayObj.getUTCDay() === undefined ? dayObj.getDay() : new Date(dayObj.getTime() + 19800000).getUTCDay()] : "";

      const isPresent = sessions.length > 0 || dayCalls.length > 0;
      if (isPresent) presentDays++;

      let dayWorkMs = 0;
      sessions.forEach((s) => {
        if (s.punch_in_timestamp && s.punch_out_timestamp) {
          dayWorkMs += Math.max(0, Number(s.punch_out_timestamp) - Number(s.punch_in_timestamp));
        } else if (s.working_hours_formatted) {
          const hm = String(s.working_hours_formatted).match(/(\d+)\s*h.*?(\d+)\s*m/i);
          if (hm) dayWorkMs += (parseInt(hm[1], 10) * 60 + parseInt(hm[2], 10)) * 60000;
        }
      });
      totalWorkMs += dayWorkMs;

      const firstIn = sessions[0]?.login_time || "-";
      const lastSess = sessions[sessions.length - 1];
      const lastOut = lastSess?.logout_time || (lastSess?.status === "Punched In" ? "Active (No Punch Out)" : "-");
      const workStr =
        dayWorkMs > 0
          ? formatDurationMs(dayWorkMs)
          : lastSess?.working_hours_formatted || (sessions.length > 0 ? "Active" : "-");

      const statusLabel = sessions.length > 0 ? "Present" : dayCalls.length > 0 ? "Calls Only (No Punch)" : "Absent / Off";
      const statusBg = sessions.length > 0 ? "#DCFCE7" : dayCalls.length > 0 ? "#FEF3C7" : "#FEE2E2";
      const statusColor = sessions.length > 0 ? "#15803D" : dayCalls.length > 0 ? "#B45309" : "#B91C1C";
      const rowBg = idx % 2 === 0 ? "#FFFFFF" : "#F8FAFC";

      return `
      <tr style="background-color: ${rowBg};">
        <td style="text-align: center; white-space: nowrap; font-weight: 600; mso-number-format: 'yyyy-mm-dd';">${dateStr}</td>
        <td style="text-align: center; font-weight: 600; color: #475569;">${dayLabel}</td>
        <td style="text-align: center; background-color: ${statusBg}; color: ${statusColor}; font-weight: bold;">${statusLabel}</td>
        <td style="text-align: center; color: #047857; font-weight: 600; mso-number-format: '\\@';">${cleanStr(firstIn)}</td>
        <td style="text-align: center; color: #B91C1C; font-weight: 600; mso-number-format: '\\@';">${cleanStr(lastOut)}</td>
        <td style="text-align: center; font-weight: 600;">${sessions.length}</td>
        <td style="text-align: center; font-weight: bold; color: #5B21B6; mso-number-format: '\\@';">${cleanStr(workStr)}</td>
        <td style="text-align: center; font-weight: bold; color: #1E3A8A;">${dayCalls.length}</td>
        <td style="text-align: center; font-weight: 600; color: #065F46; mso-number-format: '\\@';">${formatSec(daySpoken)}</td>
      </tr>`;
    })
    .join("");

  // Compute call KPIs
  let attendedCount = 0;
  let missedCount = 0;
  let interestedCount = 0;
  let interviewOrPlacedCount = 0;
  let totalSpokenSec = 0;

  const callRowsHtml = params.calls
    .map((c, idx) => {
      const durSec = Number(c.durationSeconds ?? c.duration_seconds ?? 0);
      totalSpokenSec += durSec;
      const outcome = cleanStr(c.outcome || (durSec > 0 ? "Attended Call" : "Not Attended Call"));
      const isAttended =
        durSec > 0 ||
        (outcome.toLowerCase().includes("attended") && !outcome.toLowerCase().includes("not attended"));
      if (isAttended) attendedCount++;

      const remUpper = String(c.remarks || c.notes || "").toUpperCase();
      const nameUpper = String(c.studentName || c.student_name || "").toUpperCase();
      const isIncoming =
        remUpper.includes("(INCOMING)") ||
        remUpper.includes("[INCOMING]") ||
        remUpper.includes("INCOMING") ||
        nameUpper.startsWith("INCOMING:");
      const isMissed =
        remUpper.includes("(MISSED)") ||
        remUpper.includes("(REJECTED)") ||
        remUpper.includes("[MISSED]") ||
        (isIncoming && !isAttended);
      if (isMissed) missedCount++;

      const typeLabel = isMissed ? "Missed Call" : isIncoming ? "Incoming" : "Outgoing";
      const typeBg = isMissed ? "#FFE4E6" : isIncoming ? "#E0E7FF" : "#E0F2FE";
      const typeColor = isMissed ? "#BE123C" : isIncoming ? "#3730A3" : "#0369A1";

      const isAutoUnfilled =
        String(c.remarks || c.notes || "").includes("Auto-recorded from Office SIM") ||
        String(c.id || "").startsWith("CR-AUTO-");
      const rawDisposition = cleanStr(c.disposition || c.mindset || outcome);
      const disposition = isAutoUnfilled
        ? isAttended
          ? "No Form Submitted"
          : "Missed (No Form)"
        : rawDisposition;
      const lowerDisp = disposition.toLowerCase();
      if (!isAutoUnfilled && lowerDisp.includes("interest") && !lowerDisp.includes("not interest")) interestedCount++;
      if (!isAutoUnfilled && (lowerDisp.includes("interview") || lowerDisp.includes("shortlist") || lowerDisp.includes("placed"))) {
        interviewOrPlacedCount++;
      }

      let dispBg = "#F1F5F9";
      let dispColor = "#334155";
      if (isAutoUnfilled) {
        dispBg = isAttended ? "#FEF3C7" : "#FEE2E2";
        dispColor = isAttended ? "#B45309" : "#B91C1C";
      } else if ((lowerDisp.includes("interest") && !lowerDisp.includes("not interest")) || lowerDisp.includes("shortlist") || lowerDisp.includes("placed")) {
        dispBg = "#DCFCE7";
        dispColor = "#15803D";
      } else if (lowerDisp.includes("interview") || lowerDisp.includes("scheduled")) {
        dispBg = "#DBEAFE";
        dispColor = "#1D4ED8";
      } else if (lowerDisp.includes("later") || lowerDisp.includes("callback") || lowerDisp.includes("follow") || lowerDisp.includes("busy")) {
        dispBg = "#FEF3C7";
        dispColor = "#B45309";
      } else if (lowerDisp.includes("not") || lowerDisp.includes("reject") || lowerDisp.includes("lost") || lowerDisp.includes("missed")) {
        dispBg = "#FEE2E2";
        dispColor = "#B91C1C";
      }

      const statusBg = isAttended ? "#D1FAE5" : "#FEE2E2";
      const statusColor = isAttended ? "#065F46" : "#991B1B";
      const rowBg = idx % 2 === 0 ? "#FFFFFF" : "#F8FAFC";

      const phone = cleanStr(c.phone || c.studentPhone || "");
      const date = cleanStr(c.callDate || c.call_date || c.date || "");
      const student = cleanStr(c.studentName || c.student_name || "Candidate");
      const startTime = cleanStr(c.callStartTime || c.callTime || c.call_time || "");
      const durFormatted = cleanStr(c.formattedDuration || c.duration || (durSec > 0 ? formatSec(durSec) : "0s"));
      const domain = cleanStr(c.preferredDomain || c.courseInterested || c.studentCourse || "");
      const nextFu = cleanStr(c.nextFollowUpDate || c.next_follow_up_date || "");
      const remarks = cleanStr(c.notes || c.remarks || "");

      return `
      <tr style="background-color: ${rowBg};">
        <td style="text-align: center;">${idx + 1}</td>
        <td style="text-align: center; white-space: nowrap; mso-number-format: 'yyyy-mm-dd';">${date}</td>
        <td style="text-align: center; white-space: nowrap; mso-number-format: '\\@';">${startTime}</td>
        <td style="font-weight: 600; color: #0F172A; mso-number-format: '\\@';">${student}</td>
        <td style="text-align: center; font-family: Consolas, monospace; font-weight: bold; mso-number-format: '\\@';">${phone}</td>
        <td style="text-align: center; background-color: ${typeBg}; color: ${typeColor}; font-weight: bold;">${typeLabel}</td>
        <td style="text-align: center; font-weight: 600; color: #047857; mso-number-format: '\\@';">${durFormatted}</td>
        <td style="text-align: center; background-color: ${statusBg}; color: ${statusColor}; font-weight: bold;">${outcome}</td>
        <td style="text-align: center; background-color: ${dispBg}; color: ${dispColor}; font-weight: bold;">${disposition}</td>
        <td style="mso-number-format: '\\@';">${domain}</td>
        <td style="text-align: center; white-space: nowrap; color: #4338CA; font-weight: 600; mso-number-format: 'yyyy-mm-dd';">${nextFu || "-"}</td>
        <td style="font-size: 10pt; color: #475569; mso-number-format: '\\@';">${remarks}</td>
      </tr>`;
    })
    .join("");

  const html = `
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=utf-8" />
  <style>
    body { font-family: 'Segoe UI', Calibri, Arial, sans-serif; font-size: 11pt; }
    table { border-collapse: collapse; width: 100%; margin-bottom: 18px; }
    th, td { border: 1px solid #CBD5E1; padding: 7px 10px; font-size: 10.5pt; vertical-align: middle; }
    .banner { background-color: #142B52; color: #FFFFFF; font-size: 15pt; font-weight: bold; text-align: center; height: 42px; }
    .sub-banner { background-color: #1E3A8A; color: #E0E7FF; font-size: 10pt; text-align: center; height: 24px; }
    .sec-title { background-color: #0F172A; color: #FFFFFF; font-size: 11.5pt; font-weight: bold; padding: 8px 12px; }
    .th-col { background-color: #1E293B; color: #FFFFFF; font-weight: bold; text-align: center; white-space: nowrap; }
  </style>
</head>
<body>
  <table>
    <tr>
      <td colspan="12" class="banner">WEGROW JOBZ CRM — WEEKLY STAFF REPORT (${cleanStr(params.staffName).toUpperCase()})</td>
    </tr>
    <tr>
      <td colspan="12" class="sub-banner">Period: ${params.fromDate} to ${params.toDate} (IST) &nbsp;|&nbsp; Generated: ${getISTDate()} &nbsp;|&nbsp; Telecaller: ${cleanStr(params.staffName)}</td>
    </tr>
    <tr>
      <td colspan="2" style="background-color: #DBEAFE; color: #1E40AF; font-weight: bold; text-align: center;">Present Days: ${presentDays} / ${dateList.length}</td>
      <td colspan="2" style="background-color: #EDE9FE; color: #5B21B6; font-weight: bold; text-align: center;">Work Hours: ${formatDurationMs(totalWorkMs)}</td>
      <td colspan="2" style="background-color: #F1F5F9; color: #0F172A; font-weight: bold; text-align: center;">Total Calls: ${params.calls.length}</td>
      <td colspan="2" style="background-color: #DCFCE7; color: #15803D; font-weight: bold; text-align: center;">Attended: ${attendedCount} | Missed: ${missedCount}</td>
      <td colspan="2" style="background-color: #D1FAE5; color: #065F46; font-weight: bold; text-align: center;">Interested: ${interestedCount} | Interview/Placed: ${interviewOrPlacedCount}</td>
      <td colspan="2" style="background-color: #FEF3C7; color: #B45309; font-weight: bold; text-align: center;">Talk Time: ${formatSec(totalSpokenSec)}</td>
    </tr>
  </table>

  <table>
    <tr><td colspan="9" class="sec-title">1. WEEKLY ATTENDANCE SUMMARY (${params.fromDate} to ${params.toDate})</td></tr>
    <thead>
      <tr>
        <th class="th-col">Date</th>
        <th class="th-col">Day</th>
        <th class="th-col">Status</th>
        <th class="th-col">First Punch In</th>
        <th class="th-col">Last Punch Out</th>
        <th class="th-col">Sessions</th>
        <th class="th-col">Working Hours</th>
        <th class="th-col">Calls Logged</th>
        <th class="th-col">Talk Time</th>
      </tr>
    </thead>
    <tbody>
      ${attRowsHtml}
    </tbody>
  </table>

  <table>
    <tr><td colspan="12" class="sec-title">2. DETAILED CALL LOGS (${params.calls.length} CALLS)</td></tr>
    <thead>
      <tr>
        <th class="th-col">#</th>
        <th class="th-col">Date</th>
        <th class="th-col">Time (IST)</th>
        <th class="th-col">Candidate Name</th>
        <th class="th-col">Phone</th>
        <th class="th-col">Call Type</th>
        <th class="th-col">Duration</th>
        <th class="th-col">Outcome</th>
        <th class="th-col">Mindset / Status</th>
        <th class="th-col">Job Role</th>
        <th class="th-col">Next Follow-up</th>
        <th class="th-col">Remarks</th>
      </tr>
    </thead>
    <tbody>
      ${callRowsHtml || `<tr><td colspan="12" style="text-align: center; color: #64748B;">No calls recorded for ${cleanStr(params.staffName)} in this period.</td></tr>`}
    </tbody>
  </table>
</body>
</html>`.trim();

  const blob = new Blob([html], { type: "application/vnd.ms-excel;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = params.fileName || `WeGrow_${params.staffName.replace(/\s+/g, "_")}_Weekly_Report_${params.fromDate}_to_${params.toDate}.xls`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Generates a styled Excel (.xls) report for Vacancy Companies
 * Ready for staff sharing, follow-up & placement tracking.
 */
export function downloadVacancyCompaniesExcel(params: {
  companies: Array<{
    name: string;
    phone: string;
    role: string;
    qualification?: string;
    city?: string;
    experience?: string;
    salary?: string;
    remarks?: string;
    caller?: string;
    date?: string;
  }>;
  fileName?: string;
}) {
  const today = getISTDate();

  const cleanStr = (val: any) =>
    String(val || "")
      .replace(/[\u202F\u00A0]/g, " ")
      .replace(/\[Vacancy Tick\]\s*/gi, "")
      .replace(/[\r\n]+/g, " ")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .trim();

  const uniqueCities = new Set(
    params.companies.map((c) => (c.city || "").trim().toLowerCase()).filter(Boolean)
  ).size;

  // Sort strictly date-wise (newest date first), then group into dated sections
  const sortedCompanies = [...params.companies].sort((a, b) => {
    const ad = String(a.date || "").slice(0, 10);
    const bd = String(b.date || "").slice(0, 10);
    const aValid = /^\d{4}-\d{2}-\d{2}$/.test(ad) ? ad : "";
    const bValid = /^\d{4}-\d{2}-\d{2}$/.test(bd) ? bd : "";
    if (aValid !== bValid) return bValid.localeCompare(aValid);
    return String(a.name || "").localeCompare(String(b.name || ""));
  });

  const dateGroups = new Map<string, typeof sortedCompanies>();
  for (const c of sortedCompanies) {
    const d = String(c.date || "").slice(0, 10);
    const key = /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : "No Date";
    if (!dateGroups.has(key)) dateGroups.set(key, []);
    dateGroups.get(key)!.push(c);
  }

  let runningIdx = 0;
  const rowsHtml = Array.from(dateGroups.entries())
    .map(([dateKey, items]) => {
      const groupBanner = `
    <tr>
      <td colspan="13" style="background-color: #E2E8F0; color: #0F172A; font-weight: bold; font-size: 11pt; padding: 7px 10px; border: 1px solid #94A3B8;">
        Date: ${cleanStr(dateKey)} &nbsp;|&nbsp; ${items.length} ${items.length === 1 ? "Company" : "Companies"}
      </td>
    </tr>`;
      const itemRows = items
        .map((c, idx) => {
          runningIdx++;
          const rowBg = idx % 2 === 0 ? "#FFFFFF" : "#F8FAFC";
          return `
    <tr style="background-color: ${rowBg};">
      <td style="text-align: center; mso-number-format: '\\@';">${runningIdx}</td>
      <td style="text-align: center; white-space: nowrap; mso-number-format: 'yyyy-mm-dd'; font-weight: 600; color: #1E3A8A;">${cleanStr(dateKey === "No Date" ? "-" : dateKey)}</td>
      <td style="mso-number-format: '\\@'; font-weight: 700; color: #0F172A;">${cleanStr(c.name)}</td>
      <td style="text-align: center; mso-number-format: '\\@'; font-family: Consolas, monospace; font-weight: bold; color: #1E293B;">${cleanStr(c.phone)}</td>
      <td style="text-align: center; background-color: #D1FAE5; color: #065F46; font-weight: bold;">Vacancy Open</td>
      <td style="mso-number-format: '\\@'; font-weight: 600; color: #1E3A8A;">${cleanStr(c.role)}</td>
      <td style="text-align: center; mso-number-format: '\\@';">${cleanStr(c.qualification) || "-"}</td>
      <td style="text-align: center; mso-number-format: '\\@';">${cleanStr(c.experience) || "-"}</td>
      <td style="text-align: center; mso-number-format: '\\@'; font-weight: 600; color: #065F46;">${cleanStr(c.salary) || "-"}</td>
      <td style="text-align: center; mso-number-format: '\\@';">${cleanStr(c.city) || "-"}</td>
      <td style="mso-number-format: '\\@'; color: #334155;">${cleanStr(c.remarks) || "-"}</td>
      <td style="text-align: center; mso-number-format: '\\@';">${cleanStr(c.caller) || "Staff"}</td>
      <td style="text-align: center; mso-number-format: '\\@'; color: #64748B;"></td>
    </tr>`;
        })
        .join("");
      return groupBanner + itemRows;
    })
    .join("");

  const html = `
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=utf-8" />
  <!--[if gte mso 9]>
  <xml>
    <x:ExcelWorkbook>
      <x:ExcelWorksheets>
        <x:ExcelWorksheet>
          <x:Name>Vacancy Companies</x:Name>
          <x:WorksheetOptions>
            <x:DisplayGridlines/>
            <x:FreezePanes/>
            <x:FrozenNoSplit/>
            <x:SplitHorizontal>6</x:SplitHorizontal>
            <x:TopRowBottomPane>6</x:TopRowBottomPane>
            <x:ActivePane>2</x:ActivePane>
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
    th, td { border: 1px solid #CBD5E1; padding: 8px 10px; font-size: 10.5pt; vertical-align: middle; }
    .banner { background-color: #064E3B; color: #FFFFFF; font-size: 16pt; font-weight: bold; text-align: center; height: 44px; }
    .sub-banner { background-color: #047857; color: #ECFDF5; font-size: 10pt; text-align: center; height: 24px; }
    .kpi-hdr { background-color: #F1F5F9; color: #334155; font-weight: bold; font-size: 10pt; }
    .kpi-val { font-weight: bold; font-size: 11pt; color: #0F172A; text-align: center; }
    .th-col { background-color: #142B52; color: #FFFFFF; font-weight: bold; font-size: 10.5pt; text-align: center; height: 34px; white-space: nowrap; }
  </style>
</head>
<body>
  <table>
    <col style="width: 45pt;" />
    <col style="width: 95pt;" />
    <col style="width: 170pt;" />
    <col style="width: 115pt;" />
    <col style="width: 105pt;" />
    <col style="width: 185pt;" />
    <col style="width: 125pt;" />
    <col style="width: 90pt;" />
    <col style="width: 135pt;" />
    <col style="width: 110pt;" />
    <col style="width: 240pt;" />
    <col style="width: 100pt;" />
    <col style="width: 125pt;" />

    <tr>
      <td colspan="13" class="banner">WEGROW JOBZ — ACTIVE VACANCY COMPANIES LIST</td>
    </tr>
    <tr>
      <td colspan="13" class="sub-banner">Staff Follow-up &amp; Candidate Placement Sheet &nbsp;|&nbsp; Generated on ${today} (IST)</td>
    </tr>
    <tr><td colspan="13" style="height: 8px; border: none;"></td></tr>
    <tr>
      <td colspan="2" class="kpi-hdr">Report Date:</td>
      <td colspan="2" class="kpi-val" style="mso-number-format: 'yyyy-mm-dd';">${today}</td>
      <td colspan="2" class="kpi-hdr">Total Active Vacancies:</td>
      <td colspan="3" class="kpi-val" style="background-color: #D1FAE5; color: #065F46; font-size: 12.5pt;">${params.companies.length}</td>
      <td colspan="2" class="kpi-hdr">Cities Covered:</td>
      <td colspan="2" class="kpi-val" style="background-color: #EFF6FF; color: #1D4ED8; font-size: 12pt;">${uniqueCities || "-"}</td>
    </tr>
    <tr><td colspan="13" style="height: 10px; border: none;"></td></tr>
    <thead>
      <tr>
        <th class="th-col">S.No</th>
        <th class="th-col">Date</th>
        <th class="th-col">Company Name</th>
        <th class="th-col">Phone Number</th>
        <th class="th-col">Status</th>
        <th class="th-col">Roles / Requirement</th>
        <th class="th-col">Qualification</th>
        <th class="th-col">Experience</th>
        <th class="th-col">Salary</th>
        <th class="th-col">Location</th>
        <th class="th-col">Notes / Remarks</th>
        <th class="th-col">Staff</th>
        <th class="th-col">Posted on Jobz?</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml || `<tr><td colspan="13" style="text-align: center; color: #64748B;">No active vacancy companies found.</td></tr>`}
    </tbody>
  </table>
</body>
</html>`.trim();

  const blob = new Blob([html], { type: "application/vnd.ms-excel;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = params.fileName || `WeGrow_Vacancy_Companies_${today}.xls`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
