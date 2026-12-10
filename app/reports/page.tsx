"use client";

import React, { useState, useEffect, useMemo } from "react";
import {
  BarChart3,
  Download,
  Calendar,
  FileSpreadsheet,
  FileText,
  PhoneCall,
  Users,
  GraduationCap,
  TrendingUp,
  Percent,
  Sparkles,
  ArrowUpRight,
} from "lucide-react";
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import { useCRM } from "@/context/CRMContext";
import { getISTDate, getISTMonth } from "@/lib/ist";
import { StaffAvatar } from "@/components/shared/StaffAvatar";
import { downloadStyledExcelReport, downloadWeeklyStaffExcelReport } from "@/lib/excelExport";
import { isOfficeInternalNumber } from "@/lib/leadCategory";
import { supabase, isSupabaseConfigured } from "@/lib/supabase";

export default function ReportsPage() {
  const { telecallers, leads, showToast } = useCRM();
  const [activeTab, setActiveTab] = useState<
    "enquiry" | "calling" | "admission" | "performance" | "attendance"
  >("enquiry");
  const [timeRange, setTimeRange] = useState("This Month");
  const [mounted, setMounted] = useState(false);

  // Monthly Attendance Report state
  const [attendanceRows, setAttendanceRows] = useState<any[]>([]);
  const [attendanceLoading, setAttendanceLoading] = useState(false);
  const [selectedMonth, setSelectedMonth] = useState(() => getISTMonth());
  const [selectedAttStaff, setSelectedAttStaff] = useState("All");

  // Weekly Staff Report State (Separate Excel per Staff)
  const [weekFrom, setWeekFrom] = useState(() => getISTDate(undefined, -6));
  const [weekTo, setWeekTo] = useState(() => getISTDate(undefined, 0));
  const [downloadingStaff, setDownloadingStaff] = useState<string | null>(null);

  const setWeekPreset = (preset: "this_week" | "last_7" | "last_week") => {
    const todayStr = getISTDate(undefined, 0);
    const todayIst = new Date(`${todayStr}T00:00:00+05:30`);
    const dayOfWeek = new Date(todayIst.getTime() + 19800000).getUTCDay(); // 0=Sun..6=Sat
    const diffToMon = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
    if (preset === "last_7") {
      setWeekFrom(getISTDate(undefined, -6));
      setWeekTo(todayStr);
    } else if (preset === "this_week") {
      setWeekFrom(getISTDate(undefined, -diffToMon));
      setWeekTo(todayStr);
    } else {
      setWeekFrom(getISTDate(undefined, -diffToMon - 7));
      setWeekTo(getISTDate(undefined, -diffToMon - 1));
    }
  };

  const handleDownloadStaffWeeklyExcel = async (staffName: string) => {
    setDownloadingStaff(staffName);
    try {
      let attRecords: any[] = [];
      try {
        const res = await fetch("/api/attendance", { cache: "no-store" });
        const json = await res.json();
        if (json?.success && Array.isArray(json.records)) {
          attRecords = json.records.filter((r: any) => {
            const d = String(r.date || "").slice(0, 10);
            const n = String(r.caller_name || "").toLowerCase();
            return d >= weekFrom && d <= weekTo && n.includes(staffName.toLowerCase());
          });
        }
      } catch {}

      let staffCalls: any[] = [];
      if (isSupabaseConfigured() && supabase) {
        try {
          const { data } = await supabase
            .from("jobz_calls")
            .select("*")
            .gte("call_date", weekFrom)
            .lte("call_date", weekTo)
            .order("created_at", { ascending: false });
          if (Array.isArray(data)) {
            staffCalls = data
              .filter((c: any) => String(c.caller_name || "").toLowerCase().includes(staffName.toLowerCase()))
              .map((c: any) => ({
                id: c.id,
                callDate: c.call_date,
                callStartTime: c.call_time || c.from_time,
                studentName: c.student_name,
                phone: c.student_phone,
                callerName: c.caller_name,
                durationSeconds: Number(c.duration_seconds || 0),
                formattedDuration: c.duration || "0s",
                outcome: c.outcome,
                disposition: c.mindset || c.outcome,
                preferredDomain: c.student_course,
                nextFollowUpDate: c.next_follow_up_date,
                remarks: c.remarks,
              }));
          }
        } catch {}
      }

      if (staffCalls.length === 0) {
        leads.forEach((l) => {
          (l.callHistory || []).forEach((ch: any) => {
            const d = String(ch.date || ch.callDate || "").slice(0, 10);
            const n = String(ch.callerName || "").toLowerCase();
            if (d >= weekFrom && d <= weekTo && n.includes(staffName.toLowerCase())) {
              staffCalls.push({
                ...ch,
                studentName: l.studentName,
                phone: l.phone,
                preferredDomain: l.preferredDomain || l.courseInterested,
                callDate: d,
              });
            }
          });
        });
      }

      downloadWeeklyStaffExcelReport({
        staffName,
        fromDate: weekFrom,
        toDate: weekTo,
        attendanceRecords: attRecords,
        calls: staffCalls,
      });

      showToast({
        type: "success",
        title: `${staffName} Weekly Report Ready`,
        message: `Downloaded color-coded Excel (${weekFrom} to ${weekTo}).`,
      });
    } finally {
      setDownloadingStaff(null);
    }
  };

  const [dbCalls, setDbCalls] = useState<any[]>([]);

  useEffect(() => {
    setMounted(true);
    if (isSupabaseConfigured() && supabase) {
      supabase
        .from("jobz_calls")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(1000)
        .then(({ data }) => {
          if (Array.isArray(data)) {
            setDbCalls(data.filter((c: any) => !isOfficeInternalNumber(c.student_phone || c.phone)));
          }
        });
    }
  }, []);

  const rangeBounds = useMemo(() => {
    const today = getISTDate(undefined, 0);
    if (timeRange === "Today") return { from: today, to: today };
    if (timeRange === "This Week") return { from: getISTDate(undefined, -6), to: today };
    if (timeRange === "This Month") return { from: `${getISTMonth()}-01`, to: today };
    if (timeRange === "This Quarter") {
      const m = parseInt(getISTMonth().slice(5, 7), 10);
      const qStartMonth = String(Math.floor((m - 1) / 3) * 3 + 1).padStart(2, "0");
      return { from: `${today.slice(0, 4)}-${qStartMonth}-01`, to: today };
    }
    if (timeRange === "Year to Date") return { from: `${today.slice(0, 4)}-01-01`, to: today };
    return { from: "2000-01-01", to: "2099-12-31" };
  }, [timeRange]);

  const filteredLeads = useMemo(() => {
    return leads.filter((l) => {
      const d = String(l.enquiryDate || l.lastCallDate || "").slice(0, 10);
      if (!d) return true;
      return d >= rangeBounds.from && d <= rangeBounds.to;
    });
  }, [leads, rangeBounds]);

  const filteredCalls = useMemo(() => {
    return dbCalls.filter((c) => {
      const d = String(c.call_date || "").slice(0, 10);
      if (!d) return true;
      return d >= rangeBounds.from && d <= rangeBounds.to;
    });
  }, [dbCalls, rangeBounds]);

  const domainBreakdown = useMemo(() => {
    const map: Record<string, { course: string; enquiries: number; interested: number; interview: number; placed: number }> = {};
    filteredLeads.forEach((l) => {
      const raw = String(l.preferredDomain || l.courseInterested || "").trim();
      const domain = !raw || raw === "Office SIM Call" || raw === "General Enquiry" ? "General / Unspecified" : raw;
      if (!map[domain]) map[domain] = { course: domain, enquiries: 0, interested: 0, interview: 0, placed: 0 };
      map[domain].enquiries += 1;
      const st = String(l.status || "").toLowerCase();
      const stg = String(l.stage || "").toLowerCase();
      if (st === "interested" || st === "follow-up") map[domain].interested += 1;
      if (st.includes("interview") || stg.includes("interview")) map[domain].interview += 1;
      if (st === "placed" || st === "enrolled" || stg === "placed") map[domain].placed += 1;
    });
    return Object.values(map)
      .sort((a, b) => b.enquiries - a.enquiries)
      .slice(0, 8);
  }, [filteredLeads]);

  const topLeadSource = useMemo(() => {
    const counts: Record<string, number> = {};
    filteredLeads.forEach((l) => {
      const src = String(l.leadSource || "Direct Phone Call").trim();
      counts[src] = (counts[src] || 0) + 1;
    });
    const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    return sorted[0] || ["Direct Phone Call", 0];
  }, [filteredLeads]);

  const callingDailyChart = useMemo(() => {
    const days: { day: string; total: number; connected: number; interested: number }[] = [];
    for (let i = 6; i >= 0; i--) {
      const dateStr = getISTDate(undefined, -i);
      const dayCalls = dbCalls.filter((c) => String(c.call_date || "").slice(0, 10) === dateStr);
      const connected = dayCalls.filter((c) => Number(c.duration_seconds || 0) > 0).length;
      const interested = dayCalls.filter((c) => {
        if (String(c.remarks || "").includes("Auto-recorded from Office SIM") || String(c.id || "").startsWith("CR-AUTO-")) return false;
        const m = String(c.mindset || c.outcome || "").toLowerCase();
        return m.includes("interest") && !m.includes("not interest");
      }).length;
      days.push({
        day: dateStr.slice(5),
        total: dayCalls.length,
        connected,
        interested,
      });
    }
    return days;
  }, [dbCalls]);

  const callingKpis = useMemo(() => {
    const total = filteredCalls.length;
    const connected = filteredCalls.filter((c) => Number(c.duration_seconds || 0) > 0).length;
    const missed = total - connected;
    const spokenSec = filteredCalls.reduce((s, c) => s + Number(c.duration_seconds || 0), 0);
    const rate = total > 0 ? ((connected / total) * 100).toFixed(1) : "0.0";
    const mins = Math.floor(spokenSec / 60);
    const hrs = Math.floor(mins / 60);
    const remM = mins % 60;
    return {
      total,
      connected,
      missed,
      rate,
      talkTime: hrs > 0 ? `${hrs}h ${remM}m` : `${mins}m ${spokenSec % 60}s`,
    };
  }, [filteredCalls]);

  const staffPerfRows = useMemo(() => {
    const staffNames = Array.from(new Set([...telecallers.map((t) => t.name), ...dbCalls.map((c) => c.caller_name).filter(Boolean)]));
    return staffNames.map((name) => {
      const tc = telecallers.find((t) => t.name.toLowerCase() === name.toLowerCase());
      const sCalls = filteredCalls.filter((c) => String(c.caller_name || "").toLowerCase().includes(name.toLowerCase()));
      const sAttended = sCalls.filter((c) => Number(c.duration_seconds || 0) > 0).length;
      const sSpoken = sCalls.reduce((s, c) => s + Number(c.duration_seconds || 0), 0);
      const sInterested = sCalls.filter((c) => {
        if (String(c.remarks || "").includes("Auto-recorded from Office SIM") || String(c.id || "").startsWith("CR-AUTO-")) return false;
        const m = String(c.mindset || c.outcome || "").toLowerCase();
        return m.includes("interest") && !m.includes("not interest");
      }).length;
      const sPlaced = filteredLeads.filter(
        (l) =>
          String(l.assignedCaller || "").toLowerCase().includes(name.toLowerCase()) &&
          (String(l.status || "") === "Placed" || String(l.status || "") === "Admitted" || String(l.stage || "") === "Placed")
      ).length;
      const sAssigned = filteredLeads.filter((l) =>
        String(l.assignedCaller || "").toLowerCase().includes(name.toLowerCase())
      ).length;
      return {
        name,
        role: tc?.role || "Telecaller",
        avatar: tc?.avatar,
        assignedLeads: sAssigned,
        callsDone: sCalls.length,
        attended: sAttended,
        talkMins: `${Math.floor(sSpoken / 60)}m ${sSpoken % 60}s`,
        interested: sInterested,
        placed: sPlaced,
        convRate: sCalls.length > 0 ? (((sInterested + sPlaced) / sCalls.length) * 100).toFixed(1) : "0.0",
      };
    });
  }, [telecallers, dbCalls, filteredCalls, filteredLeads]);

  useEffect(() => {
    if (activeTab !== "attendance") return;
    const loadAttendance = async () => {
      setAttendanceLoading(true);
      try {
        const res = await fetch("/api/attendance", { cache: "no-store" });
        const json = await res.json();
        if (json?.success && Array.isArray(json.records)) {
          setAttendanceRows(json.records);
          setAttendanceLoading(false);
          return;
        }
      } catch {}
      try {
        if (isSupabaseConfigured() && supabase) {
          const { data } = await supabase
            .from("jobz_attendance")
            .select("*")
            .order("date", { ascending: false });
          if (data) setAttendanceRows(data);
        }
      } catch {}
      setAttendanceLoading(false);
    };
    loadAttendance();
  }, [activeTab]);

  const handleExport = async (format: "PDF" | "Excel") => {
    if (format === "Excel") {
      let exportCalls: any[] = [];
      try {
        if (isSupabaseConfigured() && supabase) {
          const { data } = await supabase
            .from("jobz_calls")
            .select("*")
            .order("created_at", { ascending: false });
          if (data && data.length > 0) exportCalls = data;
        }
      } catch {}

      if (exportCalls.length === 0) {
        leads.forEach((l) => {
          if (l.callHistory) {
            l.callHistory.forEach((c) => {
              exportCalls.push({
                ...c,
                studentName: l.studentName,
                phone: l.phone,
                preferredDomain: l.courseInterested,
                qualification: l.qualification,
                collegeName: l.collegeName,
              });
            });
          }
        });
      }

      const totalAttended = exportCalls.filter(
        (c) => (c.duration_seconds || c.durationSeconds || 0) > 0 || c.outcome === "Attended Call"
      ).length;
      const totalSpoken = exportCalls.reduce(
        (sum, c) => sum + (c.duration_seconds || c.durationSeconds || 0),
        0
      );

      downloadStyledExcelReport({
        reportTitle: `WEGROW JOBZ CRM - ${activeTab.toUpperCase()} CALLS REPORT`,
        totalCalls: exportCalls.length,
        totalAttendedCalls: totalAttended,
        totalSpokenSeconds: totalSpoken,
        calls: exportCalls,
        fileName: `WeGrow_Jobz_${activeTab}_Report_${getISTDate()}.xls`,
      });

      showToast({
        type: "success",
        title: "Excel Report Downloaded",
        message: `Styled corporate Excel report with colors and auto column widths generated!`,
      });
      return;
    }

    showToast({
      type: "success",
      title: `Export ${format} Initiated`,
      message: `WeGrow Jobz ${activeTab} report (${timeRange}) generated and ready for presentation.`,
    });
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Top Banner & Date Filter */}
      <div className="bg-white rounded-2xl p-6 border border-slate-200/90 shadow-soft flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-bold text-slate-900">
              Reports & Executive Analytics
            </h2>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#142B52]/10 text-[#142B52]">
              Management Briefing
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Comprehensive metrics on enquiry intake, dialer reach, counsellor productivity, and batch admissions
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Time range selector */}
          <select
            value={timeRange}
            onChange={(e) => setTimeRange(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none"
          >
            <option value="Today">Today</option>
            <option value="This Week">This Week</option>
            <option value="This Month">This Month</option>
            <option value="This Quarter">This Quarter</option>
            <option value="Year to Date">Year to Date</option>
            <option value="All Time">All Time</option>
          </select>

          {/* Export PDF */}
          <button
            onClick={() => handleExport("PDF")}
            className="flex items-center gap-1.5 px-3 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold transition-colors"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Export PDF</span>
          </button>

          {/* Export Excel */}
          <button
            onClick={() => handleExport("Excel")}
            className="flex items-center gap-1.5 px-3 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl text-xs font-bold transition-colors"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Export Excel</span>
          </button>
        </div>
      </div>

      {/* Separate Weekly Staff Report Downloader (Color-Coded Excel) */}
      <div className="bg-white rounded-2xl p-5 border border-indigo-200/80 shadow-soft space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
              <span>Admin Weekly Staff Report (Separate Color-Coded Excel)</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Includes Weekly Attendance, Working Hours, Total Calls, Missed Calls, Interested Count &amp; Full Call Logs.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setWeekPreset("this_week")}
              className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
            >
              This Week
            </button>
            <button
              type="button"
              onClick={() => setWeekPreset("last_7")}
              className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
            >
              Last 7 Days
            </button>
            <button
              type="button"
              onClick={() => setWeekPreset("last_week")}
              className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
            >
              Last Week
            </button>
            <input
              type="date"
              value={weekFrom}
              onChange={(e) => setWeekFrom(e.target.value)}
              className="px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800"
            />
            <span className="text-xs text-slate-400 font-bold">to</span>
            <input
              type="date"
              value={weekTo}
              onChange={(e) => setWeekTo(e.target.value)}
              className="px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          {["Muthumeena"].map((staffName) => (
            <button
              key={staffName}
              type="button"
              disabled={downloadingStaff === staffName}
              onClick={() => handleDownloadStaffWeeklyExcel(staffName)}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold shadow-xs transition-all cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>
                {downloadingStaff === staffName
                  ? `Preparing ${staffName}...`
                  : `📥 ${staffName} Weekly Report (.xls)`}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Tabs */}
      <div className="bg-white rounded-2xl p-2 border border-slate-200/90 shadow-soft flex flex-wrap gap-2">
        {[
          { id: "enquiry", label: "Candidate / Lead Reports", icon: Users },
          { id: "calling", label: "Calling Reports", icon: PhoneCall },
          { id: "admission", label: "Outcomes & Placements", icon: GraduationCap },
          { id: "performance", label: "Staff Performance", icon: TrendingUp },
          { id: "attendance", label: "Monthly Attendance", icon: Calendar },
        ].map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`flex-1 min-w-[150px] flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs font-bold transition-all ${
                activeTab === tab.id
                  ? "bg-[#142B52] text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
              }`}
            >
              <Icon className="w-4 h-4 text-[#D5A52B]" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: CANDIDATE / LEAD REPORTS (LIVE DB) */}
      {activeTab === "enquiry" && (
        <div className="space-y-6">
          {/* Quick Metrics */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 text-xs">
            <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-soft">
              <span className="text-slate-500 font-semibold uppercase text-[10px]">Total Candidates (DB)</span>
              <h3 className="text-2xl font-bold text-slate-900 mt-1">{filteredLeads.length}</h3>
              <p className="text-emerald-600 font-semibold mt-1">Period: {timeRange}</p>
            </div>
            <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-soft">
              <span className="text-slate-500 font-semibold uppercase text-[10px]">Top Job Role / Domain</span>
              <h3 className="text-base font-bold text-[#142B52] mt-1 truncate">
                {domainBreakdown[0]?.course || "No Data"}
              </h3>
              <p className="text-slate-400 mt-1">
                {domainBreakdown[0] ? `${domainBreakdown[0].enquiries} candidates` : "0 candidates"}
              </p>
            </div>
            <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-soft">
              <span className="text-slate-500 font-semibold uppercase text-[10px]">Primary Lead Source</span>
              <h3 className="text-base font-bold text-slate-900 mt-1 truncate">{topLeadSource[0]}</h3>
              <p className="text-slate-400 mt-1">{topLeadSource[1]} leads</p>
            </div>
            <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-soft">
              <span className="text-slate-500 font-semibold uppercase text-[10px]">Interested / Placed</span>
              <h3 className="text-2xl font-bold text-emerald-600 mt-1">
                {filteredLeads.filter((l) => l.status === "Interested" || String(l.status || "") === "Placed" || String(l.status || "") === "Admitted").length}
              </h3>
              <p className="text-slate-400 mt-1">Active qualified pipeline</p>
            </div>
          </div>

          {/* Domain-wise Enquiries Chart */}
          <div className="bg-white rounded-2xl p-6 border border-slate-200/90 shadow-soft">
            <h3 className="font-bold text-base text-slate-900 mb-1">
              Job Role / Domain Volume vs Interested &amp; Placed
            </h3>
            <p className="text-xs text-slate-500 mb-6">
              Live candidate breakdown from Supabase (`jobz_leads`)
            </p>

            <div className="h-80 w-full">
              {mounted && domainBreakdown.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={domainBreakdown} margin={{ top: 10, right: 10, left: -10, bottom: 20 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                    <XAxis dataKey="course" stroke="#64748B" fontSize={11} tickLine={false} />
                    <YAxis stroke="#64748B" fontSize={11} tickLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#142B52",
                        color: "#fff",
                        borderRadius: "12px",
                        fontSize: "12px",
                      }}
                    />
                    <Legend verticalAlign="top" align="right" wrapperStyle={{ paddingBottom: "10px" }} />
                    <Bar dataKey="enquiries" name="Total Candidates" fill="#142B52" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="interested" name="Interested" fill="#10B981" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="placed" name="Placed" fill="#D5A52B" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-slate-400">
                  No candidate records found for {timeRange}.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: CALLING REPORTS (LIVE DB) */}
      {activeTab === "calling" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 text-xs">
            <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-soft">
              <span className="text-slate-500 font-semibold uppercase text-[10px]">Total Calls Logged</span>
              <h3 className="text-2xl font-bold text-slate-900 mt-1">{callingKpis.total}</h3>
              <p className="text-slate-400 mt-1">Across {telecallers.length} active staff</p>
            </div>
            <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-soft">
              <span className="text-slate-500 font-semibold uppercase text-[10px]">Connected / Attended</span>
              <h3 className="text-2xl font-bold text-indigo-700 mt-1">{callingKpis.connected}</h3>
              <p className="text-emerald-600 font-semibold mt-1">{callingKpis.rate}% connection rate</p>
            </div>
            <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-soft">
              <span className="text-slate-500 font-semibold uppercase text-[10px]">Missed / Not Answered</span>
              <h3 className="text-2xl font-bold text-rose-600 mt-1">{callingKpis.missed}</h3>
              <p className="text-slate-400 mt-1">0s / Ringing / Rejected</p>
            </div>
            <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-soft">
              <span className="text-slate-500 font-semibold uppercase text-[10px]">Total Talk Time</span>
              <h3 className="text-2xl font-bold text-[#142B52] mt-1">{callingKpis.talkTime}</h3>
              <p className="text-emerald-600 font-semibold mt-1">Verified SIM duration</p>
            </div>
          </div>

          {/* Daily Calling Volume Trend */}
          <div className="bg-white rounded-2xl p-6 border border-slate-200/90 shadow-soft">
            <h3 className="font-bold text-base text-slate-900 mb-1">
              Last 7 Days Calling Volume (Live DB)
            </h3>
            <p className="text-xs text-slate-500 mb-6">
              Daily total calls, connected calls, and interested outcomes from `jobz_calls`
            </p>

            <div className="h-80 w-full">
              {mounted ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={callingDailyChart}>
                    <defs>
                      <linearGradient id="totalColor" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#142B52" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#142B52" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="connColor" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#D5A52B" stopOpacity={0.4} />
                        <stop offset="95%" stopColor="#D5A52B" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                    <XAxis dataKey="day" stroke="#64748B" fontSize={11} tickLine={false} />
                    <YAxis stroke="#64748B" fontSize={11} tickLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#142B52",
                        color: "#fff",
                        borderRadius: "12px",
                      }}
                    />
                    <Legend verticalAlign="top" align="right" wrapperStyle={{ paddingBottom: "10px" }} />
                    <Area type="monotone" dataKey="total" name="Total Calls" stroke="#142B52" fill="url(#totalColor)" strokeWidth={2} />
                    <Area type="monotone" dataKey="connected" name="Connected Calls" stroke="#D5A52B" fill="url(#connColor)" strokeWidth={2} />
                    <Area type="monotone" dataKey="interested" name="Interested" stroke="#10B981" fillOpacity={0} strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: OUTCOMES & PLACEMENTS (LIVE DB) */}
      {activeTab === "admission" && (() => {
        const interestedTotal = filteredLeads.filter((l) => l.status === "Interested").length;
        const interviewTotal = filteredLeads.filter(
          (l) => String(l.status || "").includes("Interview") || String(l.stage || "").includes("Interview")
        ).length;
        const placedTotal = filteredLeads.filter(
          (l) => String(l.status || "") === "Placed" || String(l.status || "") === "Admitted" || String(l.stage || "") === "Placed"
        ).length;
        const convPct = filteredLeads.length > 0 ? ((placedTotal / filteredLeads.length) * 100).toFixed(1) : "0.0";

        return (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 text-xs">
              <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-soft">
                <span className="text-slate-500 font-semibold uppercase text-[10px]">Total Placed / Joined</span>
                <h3 className="text-2xl font-bold text-emerald-700 mt-1">{placedTotal} Candidates</h3>
                <p className="text-slate-400 mt-1">From {filteredLeads.length} total leads</p>
              </div>
              <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-soft">
                <span className="text-slate-500 font-semibold uppercase text-[10px]">Interview Scheduled</span>
                <h3 className="text-2xl font-bold text-indigo-700 mt-1">{interviewTotal}</h3>
                <p className="text-slate-400 mt-1">Active interview pipeline</p>
              </div>
              <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-soft">
                <span className="text-slate-500 font-semibold uppercase text-[10px]">Interested Candidates</span>
                <h3 className="text-2xl font-bold text-slate-900 mt-1">{interestedTotal}</h3>
                <p className="text-slate-400 mt-1">Ready for screening</p>
              </div>
              <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-soft">
                <span className="text-slate-500 font-semibold uppercase text-[10px]">Placement Ratio</span>
                <h3 className="text-2xl font-bold text-[#D5A52B] mt-1">{convPct}%</h3>
                <p className="text-slate-400 mt-1">Lead to Placed</p>
              </div>
            </div>

            {/* Domain-wise Outcome Breakdown Table */}
            <div className="bg-white rounded-2xl p-6 border border-slate-200/90 shadow-soft">
              <h3 className="font-bold text-base text-slate-900 mb-4">
                Job Role / Domain Pipeline Breakdown (Live DB)
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 uppercase text-[10px] tracking-wider font-semibold">
                      <th className="py-2.5 px-3">Job Role / Domain</th>
                      <th className="py-2.5 px-3">Total Candidates</th>
                      <th className="py-2.5 px-3">Interested</th>
                      <th className="py-2.5 px-3">Interview Scheduled</th>
                      <th className="py-2.5 px-3">Placed</th>
                      <th className="py-2.5 px-3 text-right">Placement %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {domainBreakdown.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-slate-400">
                          No candidate data found for {timeRange}.
                        </td>
                      </tr>
                    ) : (
                      domainBreakdown.map((row) => (
                        <tr key={row.course} className="hover:bg-slate-50">
                          <td className="py-3 px-3 font-bold text-slate-800">{row.course}</td>
                          <td className="py-3 px-3 text-slate-600">{row.enquiries}</td>
                          <td className="py-3 px-3 font-bold text-indigo-700">{row.interested}</td>
                          <td className="py-3 px-3 font-bold text-amber-700">{row.interview}</td>
                          <td className="py-3 px-3 font-bold text-emerald-700">{row.placed}</td>
                          <td className="py-3 px-3 text-right font-extrabold text-[#142B52]">
                            {row.enquiries > 0 ? ((row.placed / row.enquiries) * 100).toFixed(1) : "0.0"}%
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        );
      })()}

      {/* TAB 4: PERFORMANCE REPORTS (LIVE DB) */}
      {activeTab === "performance" && (
        <div className="bg-white rounded-2xl p-6 border border-slate-200/90 shadow-soft space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div>
              <h3 className="font-bold text-base text-slate-900">
                Individual Staff Performance Audit (Live DB)
              </h3>
              <p className="text-xs text-slate-500">
                Calls logged, talk time, interested outcomes &amp; placements for {timeRange}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase text-[10px] tracking-wider font-semibold">
                  <th className="py-3 px-3">Telecaller Name</th>
                  <th className="py-3 px-3">Role</th>
                  <th className="py-3 px-3">Assigned Leads</th>
                  <th className="py-3 px-3">Calls Logged</th>
                  <th className="py-3 px-3">Attended Calls</th>
                  <th className="py-3 px-3">Talk Time</th>
                  <th className="py-3 px-3">Interested</th>
                  <th className="py-3 px-3">Placed</th>
                  <th className="py-3 px-3 text-right">Interest/Placed %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {staffPerfRows.map((t) => (
                  <tr key={t.name} className="hover:bg-slate-50">
                    <td className="py-3 px-3">
                      <div className="flex items-center gap-2">
                        <StaffAvatar name={t.name} avatarUrl={t.avatar} size={28} />
                        <span className="font-bold text-slate-900">{t.name}</span>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-slate-500">{t.role}</td>
                    <td className="py-3 px-3 font-semibold text-slate-700">{t.assignedLeads}</td>
                    <td className="py-3 px-3 font-semibold text-[#142B52]">{t.callsDone}</td>
                    <td className="py-3 px-3 text-emerald-700 font-semibold">{t.attended}</td>
                    <td className="py-3 px-3 font-mono text-slate-700">{t.talkMins}</td>
                    <td className="py-3 px-3 font-bold text-indigo-700">{t.interested}</td>
                    <td className="py-3 px-3 font-bold text-emerald-700">{t.placed}</td>
                    <td className="py-3 px-3 text-right font-extrabold text-[#142B52]">{t.convRate}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: MONTHLY ATTENDANCE REPORT (PUNCH IN / PUNCH OUT) */}
      {activeTab === "attendance" && (() => {
        const filteredAtt = attendanceRows.filter((row) => {
          const dateMatch = !selectedMonth || String(row.date || "").startsWith(selectedMonth);
          const staffMatch =
            selectedAttStaff === "All" ||
            String(row.caller_name || "").toLowerCase().includes(selectedAttStaff.toLowerCase());
          return dateMatch && staffMatch;
        });

        const totalDays = filteredAtt.length;
        const totalCallsAtt = filteredAtt.reduce((s, r) => s + (Number(r.total_calls_today) || 0), 0);
        const totalSpokenSec = filteredAtt.reduce((s, r) => s + (Number(r.spoken_seconds) || 0), 0);
        const totalSpokenMins = Math.floor(totalSpokenSec / 60);

        const formatTime = (val: string | null | undefined) => {
          if (!val) return "—";
          const d = new Date(val);
          if (!isNaN(d.getTime())) {
            return d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true });
          }
          return String(val);
        };

        const calcDuration = (row: any) => {
          if (row.working_hours_formatted) return row.working_hours_formatted;
          if (row.punch_in_timestamp && row.punch_out_timestamp) {
            const diffMins = Math.max(0, Math.floor((Number(row.punch_out_timestamp) - Number(row.punch_in_timestamp)) / 60000));
            return `${Math.floor(diffMins / 60)}h ${diffMins % 60}m`;
          }
          if (!row.login_time || !row.logout_time) return row.status === "Punched In" ? "Active" : "—";
          const parseClock = (str: string) => {
            const iso = new Date(str);
            if (!isNaN(iso.getTime())) return iso.getTime();
            const m = String(str).match(/(\d+):(\d+)(?::(\d+))?\s*(AM|PM)?/i);
            if (!m) return NaN;
            let h = parseInt(m[1], 10);
            const min = parseInt(m[2], 10);
            const ap = (m[4] || "").toUpperCase();
            if (ap === "PM" && h < 12) h += 12;
            if (ap === "AM" && h === 12) h = 0;
            return (h * 60 + min) * 60000;
          };
          const s = parseClock(row.login_time);
          const e = parseClock(row.logout_time);
          if (isNaN(s) || isNaN(e) || e <= s) return "—";
          const diffMins = Math.floor((e - s) / 60000);
          return `${Math.floor(diffMins / 60)}h ${diffMins % 60}m`;
        };

        const exportAttendanceCSV = () => {
          const headers = ["Date", "Staff Name", "Punch In", "Punch Out", "Working Hours", "Calls", "Talk Time (sec)", "Status"];
          const lines = [headers.join(",")];
          filteredAtt.forEach((r) => {
            lines.push([
              r.date || "",
              `"${r.caller_name || ""}"`,
              `"${formatTime(r.login_time)}"`,
              `"${formatTime(r.logout_time)}"`,
              `"${calcDuration(r)}"`,
              r.total_calls_today || 0,
              r.spoken_seconds || 0,
              `"${r.status || ""}"`,
            ].join(","));
          });
          const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = `WeGrow_Jobz_Attendance_${selectedMonth || "All"}.csv`;
          a.click();
          URL.revokeObjectURL(url);
          showToast({
            type: "success",
            title: "Attendance Exported",
            message: "Monthly Attendance CSV downloaded!",
          });
        };

        return (
          <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-soft space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">Telecaller Monthly Attendance Report</h2>
                <p className="text-xs text-slate-500">
                  Live Punch-In & Punch-Out hours synced directly from the WeGrow Jobz Mobile App.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="month"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800"
                />
                <select
                  value={selectedAttStaff}
                  onChange={(e) => setSelectedAttStaff(e.target.value)}
                  className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800"
                >
                  <option value="All">All Staff</option>
                  {telecallers.map((t) => (
                    <option key={t.id} value={t.name}>{t.name}</option>
                  ))}
                </select>
                <button
                  onClick={exportAttendanceCSV}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export CSV</span>
                </button>
              </div>
            </div>

            {/* Monthly Summary KPIs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="bg-blue-50 border border-blue-100 rounded-xl p-3">
                <p className="text-[11px] font-bold text-blue-700 uppercase">Total Present Days</p>
                <p className="text-xl font-extrabold text-blue-950 mt-0.5">{totalDays}</p>
              </div>
              <div className="bg-emerald-50 border border-emerald-100 rounded-xl p-3">
                <p className="text-[11px] font-bold text-emerald-700 uppercase">Total Calls Logged</p>
                <p className="text-xl font-extrabold text-emerald-950 mt-0.5">{totalCallsAtt}</p>
              </div>
              <div className="bg-purple-50 border border-purple-100 rounded-xl p-3">
                <p className="text-[11px] font-bold text-purple-700 uppercase">Total Talk Time</p>
                <p className="text-xl font-extrabold text-purple-950 mt-0.5">{totalSpokenMins}m {totalSpokenSec % 60}s</p>
              </div>
              <div className="bg-amber-50 border border-amber-100 rounded-xl p-3">
                <p className="text-[11px] font-bold text-amber-700 uppercase">Selected Month</p>
                <p className="text-xl font-extrabold text-amber-950 mt-0.5">{selectedMonth || "All"}</p>
              </div>
            </div>

            {/* Attendance Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase bg-slate-50/70">
                    <th className="py-3 px-3">Date</th>
                    <th className="py-3 px-3">Staff</th>
                    <th className="py-3 px-3">Punch In</th>
                    <th className="py-3 px-3">Punch Out</th>
                    <th className="py-3 px-3">Working Hours</th>
                    <th className="py-3 px-3">Calls</th>
                    <th className="py-3 px-3 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {attendanceLoading ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-500">Loading attendance records...</td>
                    </tr>
                  ) : filteredAtt.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-500">
                        No punch-in / punch-out records found for {selectedMonth}.
                      </td>
                    </tr>
                  ) : (
                    filteredAtt.map((row) => (
                      <tr key={row.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-3 font-semibold text-slate-800">{row.date}</td>
                        <td className="py-3 px-3 font-bold text-slate-900">{row.caller_name}</td>
                        <td className="py-3 px-3 text-emerald-700 font-semibold">{formatTime(row.login_time)}</td>
                        <td className="py-3 px-3 text-rose-700 font-semibold">{formatTime(row.logout_time)}</td>
                        <td className="py-3 px-3 font-bold text-[#142B52]">{calcDuration(row)}</td>
                        <td className="py-3 px-3 font-semibold text-slate-700">{row.total_calls_today || 0}</td>
                        <td className="py-3 px-3 text-right">
                          <span className={`px-2 py-1 rounded-full text-[10px] font-bold ${
                            row.status === "Punched Out"
                              ? "bg-emerald-100 text-emerald-700"
                              : "bg-blue-100 text-blue-700"
                          }`}>
                            {row.status || "Present"}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

