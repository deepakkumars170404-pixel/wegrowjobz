"use client";

import React, { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import {
  PhoneCall,
  Clock,
  Search,
  MessageSquare,
  User,
  GraduationCap,
  ShieldCheck,
  Filter,
  ArrowRight,
  Smartphone,
  CheckCircle2,
  Star,
  AlertTriangle,
  X,
  Sparkles,
  Upload,
} from "lucide-react";
import { UniversalImportModal } from "@/components/leads/UniversalImportModal";
import { useCRM } from "@/context/CRMContext";
import { getISTDate } from "@/lib/ist";
import { backendUrl } from "@/lib/backendUrl";
import { CallRecord, WEGROW_STAFF_MEMBERS } from "@/types";
import { supabase, isSupabaseConfigured } from "@/lib/supabase";
import { downloadStyledExcelReport, downloadWeeklyStaffExcelReport } from "@/lib/excelExport";
import { LEAD_CATEGORIES, LeadCategory, getLeadCategory, cleanPhone10, ProfileType, getProfileType, isOfficeInternalNumber } from "@/lib/leadCategory";

export default function CallManagementPage() {
  const { leads, telecallers, currentUser, activeUserRole, auditCallRecord } = useCRM();

  const isSupervisor =
    activeUserRole === "Owner" ||
    activeUserRole === "Owner / MD" ||
    activeUserRole === "Admin" ||
    activeUserRole.includes("Admin");

  // Supervisor Call Quality Audit Modal State
  const [auditingCall, setAuditingCall] = useState<any | null>(null);
  const [auditStatus, setAuditStatus] = useState<"verified" | "suspicious" | "needs_review">("verified");
  const [auditNote, setAuditNote] = useState<string>("");
  const [auditRating, setAuditRating] = useState<number>(5);
  const [isSubmittingAudit, setIsSubmittingAudit] = useState(false);

  // Auto-filter to the logged-in Telecaller when viewing Caller/Telecaller tab
  useEffect(() => {
    if (!isSupervisor && currentUser?.name) {
      setOwnerStaffFilter(currentUser.name);
    } else if (isSupervisor) {
      setOwnerStaffFilter("All");
    }
  }, [isSupervisor, currentUser?.name]);

  // Filters for Audit Oversight Desk
  const getLocalIsoDate = (offsetDays = 0) => getISTDate(undefined, offsetDays);
  const [ownerStaffFilter, setOwnerStaffFilter] = useState<string>("All");
  const [ownerStatusFilter, setOwnerStatusFilter] = useState<"All" | "Attended" | "Not Attended" | "No Form">("All");
  const [ownerDirectionFilter, setOwnerDirectionFilter] = useState<"All" | "Incoming" | "Outgoing" | "Missed">("All");
  const [ownerCategoryFilter, setOwnerCategoryFilter] = useState<"All" | LeadCategory>("All");
  const [ownerProfileFilter, setOwnerProfileFilter] = useState<"All" | ProfileType | "unknown">("All");
  const [ownerDateFilter, setOwnerDateFilter] = useState<string>(() => getLocalIsoDate(0));
  const [ownerSearch, setOwnerSearch] = useState<string>("");
  const [directDbCalls, setDirectDbCalls] = useState<any[]>([]);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);

  // Direct fetch from Supabase jobz_calls table (date-scoped & 30s polling to protect DB)
  useEffect(() => {
    let inFlight = false;
    const fetchDirectCalls = async () => {
      if (!isSupabaseConfigured() || !supabase) return;
      if (typeof document !== "undefined" && document.hidden) return;
      if (inFlight) return;
      inFlight = true;
      try {
        let query = supabase
          .from("jobz_calls")
          .select("*")
          .order("created_at", { ascending: false });

        if (ownerDateFilter && ownerDateFilter !== "All") {
          query = query.eq("call_date", ownerDateFilter).limit(500);
        } else {
          query = query.limit(1000);
        }

        const { data, error } = await query;

        if (!error && data) {
          setDirectDbCalls(data);
        }
      } catch {}
      finally {
        inFlight = false;
      }
    };

    fetchDirectCalls();
    const interval = setInterval(fetchDirectCalls, 30000);
    return () => clearInterval(interval);
  }, [ownerDateFilter]);

  // Determine if call was attended (spoken duration > 0) or not attended
  const isCallAttended = (call: CallRecord) => {
    const raw = String(call.duration || "").replace(/[^\d:]/g, "");
    let isSpoken = false;
    if (raw.includes(":")) {
      const [m, s] = raw.split(":").map(Number);
      isSpoken = (m || 0) > 0 || (s || 0) > 0;
    } else {
      const num = parseInt(raw, 10);
      isSpoken = !isNaN(num) && num > 0;
    }
    if (
      call.outcome === "Not Attended Call" ||
      call.outcome === "Missed" ||
      call.outcome === "Missed / Cut" ||
      call.outcome === "Not Answered"
    ) {
      return false;
    }
    if (call.outcome === "Attended Call" || isSpoken) {
      return true;
    }
    return false;
  };

  const parseCallDurationSec = (c: { duration?: string; durationSeconds?: number; duration_seconds?: number; outcome?: string; mindset?: string; remarks?: string }): number => {
    if (
      c.outcome === "Not Attended Call" ||
      c.outcome === "Missed" ||
      c.outcome === "Missed / Cut" ||
      c.outcome === "Not Answered" ||
      c.mindset === "Not Answered" ||
      (c.remarks && (c.remarks.includes("(MISSED)") || c.remarks.includes("(REJECTED)")))
    ) {
      return 0;
    }
    if (typeof c.durationSeconds === "number" && c.durationSeconds >= 0) return c.durationSeconds;
    if (typeof c.duration_seconds === "number" && c.duration_seconds >= 0) return c.duration_seconds;
    const raw = String(c.duration || "").trim();
    if (raw.includes(":")) {
      const parts = raw.split(":").map((n) => parseInt(n.replace(/\D/g, ""), 10) || 0);
      if (parts.length === 2) return parts[0] * 60 + parts[1];
      if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    }
    const digits = parseInt(raw.replace(/\D/g, ""), 10);
    return isNaN(digits) ? 0 : digits;
  };

  const formatSpokenMinutes = (totalSec: number) => {
    if (totalSec <= 0) return "0s";
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    if (mins === 0) return `${secs}s`;
    return `${mins}m ${secs.toString().padStart(2, "0")}s`;
  };

  // Get clear From Time -> End Time range
  const getCallTimeRange = (call: CallRecord) => {
    if (call.fromTime && call.endTime) {
      if (call.fromTime === call.endTime) {
        return call.fromTime;
      }
      const parseClk = (s: string) => {
        const m = String(s).match(/(\d+):(\d+)(?::(\d+))?\s*(AM|PM)?/i);
        if (!m) return NaN;
        let h = parseInt(m[1], 10);
        const min = parseInt(m[2], 10);
        const sec = parseInt(m[3] || "0", 10);
        const ap = (m[4] || "").toUpperCase();
        if (ap === "PM" && h < 12) h += 12;
        if (ap === "AM" && h === 12) h = 0;
        return h * 3600 + min * 60 + sec;
      };
      const fSec = parseClk(call.fromTime);
      const eSec = parseClk(call.endTime);
      const isZeroDur = !isCallAttended(call);
      if (isZeroDur) {
        return !isNaN(fSec) && !isNaN(eSec) && fSec > eSec ? call.endTime : call.fromTime;
      }
      if (!isNaN(fSec) && !isNaN(eSec) && fSec > eSec) {
        return `${call.endTime} → ${call.fromTime}`;
      }
      return `${call.fromTime} → ${call.endTime}`;
    }
    if (call.callTime) {
      return `At ${call.callTime}`;
    }
    return "";
  };

  // Aggregate all calls from both direct Supabase jobz_calls table and cached leads
  const allCalls = useMemo(() => {
    const list: (CallRecord & {
      studentName: string;
      studentPhone: string;
      studentCourse: string;
      leadId: string;
    })[] = [];

    const seenIds = new Set<string>();
    const keptByPhoneDate = new Map<string, number[]>();
    const seenFallbackSigs = new Set<string>();

    const parseClockSec = (time?: string) => {
      const m = String(time || "").match(/(\d+):(\d+)(?::(\d+))?\s*(AM|PM)?/i);
      if (!m) return null;
      let h = parseInt(m[1], 10);
      const min = parseInt(m[2], 10);
      const sec = parseInt(m[3] || "0", 10);
      const ap = (m[4] || "").toUpperCase();
      if (ap === "PM" && h < 12) h += 12;
      if (ap === "AM" && h === 12) h = 0;
      return h * 3600 + min * 60 + sec;
    };

    const shouldSkipCall = (idKey: string, phone?: string, date?: string, time?: string) => {
      if (seenIds.has(idKey)) return true;
      const cleanPhone = String(phone || "").replace(/\D/g, "").slice(-10);
      const cleanDate = String(date || "").trim();
      const clkSec = parseClockSec(time);
      if (cleanPhone && cleanDate && clkSec !== null) {
        const pdKey = `${cleanPhone}_${cleanDate}`;
        const list = keptByPhoneDate.get(pdKey) || [];
        if (list.some((s) => Math.abs(s - clkSec) <= 120)) return true;
        list.push(clkSec);
        keptByPhoneDate.set(pdKey, list);
      } else if (cleanPhone && cleanDate && time) {
        const sig = `${cleanPhone}_${cleanDate}_${String(time).replace(/[^0-9a-zA-Z]/g, "").toLowerCase()}`;
        if (seenFallbackSigs.has(sig)) return true;
        seenFallbackSigs.add(sig);
      }
      seenIds.add(idKey);
      return false;
    };

    // 1. First add direct Supabase Cloud calls (prefer manual form saves over auto-recorded duplicates)
    const sortedDirect = [...directDbCalls].sort((a, b) => {
      const aAuto =
        String(a.id || "").startsWith("CR-AUTO-") ||
        String(a.remarks || "").includes("Auto-recorded from Office SIM")
          ? 1
          : 0;
      const bAuto =
        String(b.id || "").startsWith("CR-AUTO-") ||
        String(b.remarks || "").includes("Auto-recorded from Office SIM")
          ? 1
          : 0;
      return aAuto - bAuto;
    });

    sortedDirect.forEach((c: any) => {
      if (isOfficeInternalNumber(c.phone || c.student_phone)) return;
      const idKey = c.id || `${c.phone}_${c.call_date}_${c.call_time}_${c.duration_seconds || 0}`;
      if (shouldSkipCall(idKey, c.phone, c.call_date, c.call_time || c.from_time)) return;

      list.push({
        id: c.id,
        leadId: c.lead_id || "",
        studentName: c.student_name || "Candidate",
        phone: c.phone || "",
        studentPhone: c.phone || "",
        callerName: c.caller_name || "Staff",
        callDate: c.call_date,
        callTime: c.call_time || c.from_time,
        fromTime: c.from_time,
        endTime: c.end_time,
        duration: c.duration,
        durationFormatted: c.duration_formatted,
        durationSeconds: c.duration_seconds,
        outcome: c.outcome || (c.duration_seconds > 0 ? "Attended Call" : "Not Attended Call"),
        mindset: c.mindset,
        courseInterested: c.course_interested || "",
        studentCourse: c.course_interested || "Job Candidate",
        qualification: c.qualification || "",
        passedOutYear: c.passed_out_year || "",
        collegeName: c.college_name || "",
        remarks: c.remarks || "",
      });
    });

    // 2. Also merge calls from leads (deduplicated by ID and normalized time window)
    leads.forEach((l) => {
      if (l.callHistory) {
        l.callHistory.forEach((c) => {
          if (isOfficeInternalNumber(c.phone || l.phone)) return;
          const idKey = c.id || `${c.phone || l.phone}_${c.callDate}_${c.callTime}`;
          if (shouldSkipCall(idKey, c.phone || l.phone, c.callDate, c.callTime || c.fromTime)) return;

          list.push({
            ...c,
            studentName: c.studentName || l.studentName,
            studentPhone: c.phone || l.phone,
            studentCourse: c.courseInterested || l.courseInterested,
            qualification: c.qualification || l.qualification || "",
            passedOutYear: c.passedOutYear || l.passedOutYear || "",
            collegeName: c.collegeName || l.collegeName || "",
            leadId: l.id,
          });
        });
      }
    });

    return list.sort((a, b) => {
      if (a.callDate && b.callDate) {
        const aT = new Date(`${a.callDate} ${a.callTime || a.fromTime || "00:00:00"}`).getTime();
        const bT = new Date(`${b.callDate} ${b.callTime || b.fromTime || "00:00:00"}`).getTime();
        if (!isNaN(aT) && !isNaN(bT) && aT !== bT) return bT - aT;
      }
      const aTime = a.id ? parseInt(a.id.replace(/\D/g, ""), 10) || 0 : 0;
      const bTime = b.id ? parseInt(b.id.replace(/\D/g, ""), 10) || 0 : 0;
      return bTime - aTime;
    });
  }, [leads, directDbCalls]);

  const getCallDirection = (c: any): "Incoming" | "Outgoing" | "Missed" => {
    const rem = String(c.remarks || "").toUpperCase();
    const name = String(c.studentName || "").toUpperCase();
    const src = String(c.courseInterested || "").toUpperCase();
    const attended = isCallAttended(c);
    const isIncomingMarker =
      rem.includes("(INCOMING)") ||
      rem.includes("[INCOMING]") ||
      rem.includes("INCOMING") ||
      name.startsWith("INCOMING:") ||
      src.includes("INCOMING");
    if (
      rem.includes("(MISSED)") ||
      rem.includes("(REJECTED)") ||
      rem.includes("[MISSED]") ||
      (isIncomingMarker && !attended)
    ) {
      return "Missed";
    }
    if (isIncomingMarker) {
      return "Incoming";
    }
    return "Outgoing";
  };

  const leadCategoryLookup = useMemo(() => {
    const byId = new Map<string, LeadCategory>();
    const byPhone = new Map<string, LeadCategory>();
    leads.forEach((l) => {
      const cat = getLeadCategory(l);
      if (l.id) byId.set(l.id, cat);
      const p10 = cleanPhone10(l.phone);
      if (p10.length >= 7) byPhone.set(p10, cat);
    });
    return { byId, byPhone };
  }, [leads]);

  const getCallCategory = (c: any): LeadCategory => {
    if (c.leadId && leadCategoryLookup.byId.has(c.leadId)) {
      return leadCategoryLookup.byId.get(c.leadId)!;
    }
    const p10 = cleanPhone10(c.studentPhone || c.phone);
    if (p10.length >= 7 && leadCategoryLookup.byPhone.has(p10)) {
      return leadCategoryLookup.byPhone.get(p10)!;
    }
    return getLeadCategory(c);
  };

  const isUnsubmittedForm = (c: any) => {
    const rem = String(c.remarks || "");
    const hasRealTag = /\[(HR\s*\/\s*Company|Candidate|Vacancy Tick)\]/i.test(rem);
    if (hasRealTag) return false;
    return (
      rem.includes("Auto-recorded from Office SIM") ||
      String(c.mindset || "") === "No Form Submitted" ||
      (String(c.id || "").startsWith("CR-AUTO-") && !rem.trim())
    );
  };

  const getCallProfileKind = (c: any): ProfileType | "unknown" => {
    const rem = String(c.remarks || "");
    if (/\[HR\s*\/\s*Company\]/i.test(rem)) return "recruiter";
    if (/\[Candidate\]/i.test(rem)) return "jobseeker";
    const pType = getProfileType(c);
    if (pType === "recruiter") return "recruiter";
    if (isUnsubmittedForm(c)) return "unknown";
    return pType;
  };

  // Filtered Calls for Audit View
  const filteredOwnerCalls = useMemo(() => {
    return allCalls.filter((c) => {
      if (ownerCategoryFilter !== "All") {
        if (getCallCategory(c) !== ownerCategoryFilter) return false;
      }
      if (ownerProfileFilter !== "All") {
        if (getCallProfileKind(c) !== ownerProfileFilter) return false;
      }
      if (ownerDateFilter !== "All") {
        const callDay = String((c as any).date || c.callDate || "").slice(0, 10);
        if (callDay !== ownerDateFilter) return false;
      }
      if (ownerDirectionFilter !== "All") {
        if (getCallDirection(c) !== ownerDirectionFilter) return false;
      }
      if (ownerStaffFilter !== "All") {
        if (!c.callerName || !c.callerName.toLowerCase().includes(ownerStaffFilter.toLowerCase())) {
          return false;
        }
      }
      const attended = isCallAttended(c);
      if (ownerStatusFilter === "Attended" && !attended) return false;
      if (ownerStatusFilter === "Not Attended" && attended) return false;
      if (ownerStatusFilter === "No Form" && !isUnsubmittedForm(c)) return false;

      if (ownerSearch.trim()) {
        const q = ownerSearch.toLowerCase();
        const matches =
          c.studentName.toLowerCase().includes(q) ||
          c.studentPhone.includes(q) ||
          c.studentCourse.toLowerCase().includes(q) ||
          (c.qualification && c.qualification.toLowerCase().includes(q)) ||
          (c.collegeName && c.collegeName.toLowerCase().includes(q)) ||
          (c.callerName && c.callerName.toLowerCase().includes(q)) ||
          (c.remarks && c.remarks.toLowerCase().includes(q));
        if (!matches) return false;
      }
      return true;
    });
  }, [allCalls, ownerDateFilter, ownerDirectionFilter, ownerCategoryFilter, ownerProfileFilter, ownerStaffFilter, ownerStatusFilter, ownerSearch, leadCategoryLookup]);

  const ownerTotalCalls = allCalls.length;
  const filteredTotalCalls = filteredOwnerCalls.length;
  const filteredAttendedCalls = useMemo(() => filteredOwnerCalls.filter((c) => isCallAttended(c)).length, [filteredOwnerCalls]);
  const filteredNotAttendedCalls = filteredTotalCalls - filteredAttendedCalls;
  const filteredSpokenSeconds = useMemo(() => {
    return filteredOwnerCalls.reduce((acc, c) => acc + parseCallDurationSec(c), 0);
  }, [filteredOwnerCalls]);

  const dynamicStaffList = useMemo(() => ["Muthumeena", "Divya"], []);

  const handleDownloadPeriodStaff = async (staffName: string, period: "weekly" | "monthly") => {
    const toDate = getISTDate(undefined, 0);
    const fromDate = period === "monthly" ? `${toDate.slice(0, 7)}-01` : getISTDate(undefined, -6);
    let attRecords: any[] = [];
    try {
      const res = await fetch(backendUrl("/api/attendance"), { cache: "no-store" });
      const json = await res.json();
      if (json?.success && Array.isArray(json.records)) {
        attRecords = json.records.filter((r: any) => {
          const d = String(r.date || "").slice(0, 10);
          const n = String(r.caller_name || "").toLowerCase();
          return d >= fromDate && d <= toDate && n.includes(staffName.toLowerCase());
        });
      }
    } catch {}
    const staffCalls = allCalls.filter((c) => {
      const d = String((c as any).date || c.callDate || "").slice(0, 10);
      const n = String(c.callerName || "").toLowerCase();
      return d >= fromDate && d <= toDate && n.includes(staffName.toLowerCase());
    });
    downloadWeeklyStaffExcelReport({
      staffName,
      fromDate,
      toDate,
      attendanceRecords: attRecords,
      calls: staffCalls,
    });
  };

  const handleExportExcelForStaff = (staffTarget?: string) => {
    const targetCalls = staffTarget
      ? filteredOwnerCalls.filter((c) => (c.callerName || "").toLowerCase().includes(staffTarget.toLowerCase()))
      : filteredOwnerCalls;
    const attendedCnt = targetCalls.filter((c) => parseCallDurationSec(c) > 0 || c.outcome === "Attended Call").length;
    const spokenSec = targetCalls.reduce((sum, c) => sum + parseCallDurationSec(c), 0);
    const label = staffTarget || ownerStaffFilter;
    downloadStyledExcelReport({
      reportTitle: `WEGROW JOBZ CRM - ${label.toUpperCase()} TELECALLING AUDIT REPORT`,
      staffName: label,
      totalCalls: targetCalls.length,
      totalAttendedCalls: attendedCnt,
      totalSpokenSeconds: spokenSec,
      calls: targetCalls,
      fileName: `WeGrow_Jobz_${label.replace(/\s+/g, "_")}_Calls_${getISTDate()}.xls`,
    });
  };

  return (
    <div className="space-y-6 pb-12">
      {/* 1. Header Banner */}
      <div className="bg-white rounded-2xl p-5 sm:p-6 border border-slate-200/90 shadow-soft flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight flex items-center gap-2">
              <PhoneCall className="w-6 h-6 text-blue-600" />
              <span>WeGrow Jobz • Call Logs & Duration Monitor</span>
            </h1>
            <span className="px-3 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-300 flex items-center gap-1.5 shadow-xs">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <span>Synced from Mobile SIM</span>
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Real-time feed of candidate calls placed from the WeGrow Jobz Telecaller App. Displays telecaller name, candidate domain, call duration, and outcome.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isSupervisor && (
            <button
              type="button"
              onClick={() => setIsImportModalOpen(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs active:scale-95 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import Candidates</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => handleExportExcelForStaff()}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-xl text-xs font-bold transition-all shadow-xs active:scale-95 cursor-pointer"
          >
            <span>📊 Daily Excel Report</span>
          </button>
          {isSupervisor &&
            ["Muthumeena", "Divya"].map((staff) => (
              <button
                key={`daily-${staff}`}
                type="button"
                onClick={() => handleExportExcelForStaff(staff)}
                className="flex items-center gap-1 px-3 py-2 bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 rounded-xl text-xs font-bold transition-all shadow-xs active:scale-95 cursor-pointer"
                title={`Download separate Daily Excel Report for ${staff}`}
              >
                <span>📊 {staff} Daily (.xls)</span>
              </button>
            ))}
          {["Muthumeena", "Divya"].map((staff) => (
            <button
              key={`wk-${staff}`}
              type="button"
              onClick={() => handleDownloadPeriodStaff(staff, "weekly")}
              className="flex items-center gap-1 px-3 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 rounded-xl text-xs font-bold transition-all shadow-xs active:scale-95 cursor-pointer"
              title={`Download last 7 days Attendance + Calls Excel for ${staff}`}
            >
              <span>📥 {staff} Weekly (.xls)</span>
            </button>
          ))}
          {["Muthumeena", "Divya"].map((staff) => (
            <button
              key={`mo-${staff}`}
              type="button"
              onClick={() => handleDownloadPeriodStaff(staff, "monthly")}
              className="flex items-center gap-1 px-3 py-2 bg-purple-50 hover:bg-purple-100 text-purple-800 border border-purple-200 rounded-xl text-xs font-bold transition-all shadow-xs active:scale-95 cursor-pointer"
              title={`Download this month's Attendance + Calls Excel for ${staff}`}
            >
              <span>📅 {staff} Monthly (.xls)</span>
            </button>
          ))}
          <span className="text-xs font-bold text-slate-700 bg-slate-100 px-3.5 py-2 rounded-xl border border-slate-200">
            {ownerTotalCalls} Calls Recorded
          </span>
        </div>
      </div>

      {/* 2. Top 4 Executive KPI Cards (Dynamic from DB & Selected Filters) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl p-5 border border-slate-200/90 shadow-soft space-y-1">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Total Calls</span>
          <div className="flex items-baseline justify-between">
            <span className="text-2xl font-black text-[#142B52]">{filteredTotalCalls}</span>
            <span className="text-xs font-semibold text-slate-500">
              {ownerStaffFilter === "All" ? "All Staff" : ownerStaffFilter}
            </span>
          </div>
          <p className="text-[11px] text-slate-400">
            {ownerDateFilter === "All" ? "All dates" : `Date: ${ownerDateFilter}`}
          </p>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-emerald-300/80 shadow-soft space-y-1 bg-gradient-to-br from-white to-emerald-50/50">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold text-emerald-800 uppercase tracking-wider">Total Spoken Minutes</span>
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
          </div>
          <div className="flex items-baseline justify-between">
            <span className="text-2xl font-black text-emerald-700">{formatSpokenMinutes(filteredSpokenSeconds)}</span>
            <span className="text-xs font-bold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-full">
              Live Talk
            </span>
          </div>
          <p className="text-[11px] text-emerald-600/90 font-medium">Synced from Wegrow Telecaller App</p>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-emerald-200/80 shadow-soft space-y-1 bg-gradient-to-br from-white to-emerald-50/30">
          <span className="text-[11px] font-bold text-emerald-800 uppercase tracking-wider">Attended Calls (Spoken)</span>
          <div className="flex items-baseline justify-between">
            <span className="text-2xl font-black text-emerald-700">{filteredAttendedCalls}</span>
            <span className="text-xs font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full">
              {filteredTotalCalls > 0 ? ((filteredAttendedCalls / filteredTotalCalls) * 100).toFixed(0) : 0}% Picked
            </span>
          </div>
          <p className="text-[11px] text-emerald-600/80">Candidates who attended and spoke</p>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-rose-200/80 shadow-soft space-y-1 bg-gradient-to-br from-white to-rose-50/30">
          <span className="text-[11px] font-bold text-rose-800 uppercase tracking-wider">Not Attended / Rejected</span>
          <div className="flex items-baseline justify-between">
            <span className="text-2xl font-black text-rose-700">{filteredNotAttendedCalls}</span>
            <span className="text-xs font-bold text-rose-700 bg-rose-100 px-2 py-0.5 rounded-full">
              {filteredTotalCalls > 0 ? ((filteredNotAttendedCalls / filteredTotalCalls) * 100).toFixed(0) : 0}% Missed
            </span>
          </div>
          <p className="text-[11px] text-rose-600/80">Disconnected / Not Answered</p>
        </div>
      </div>

      {/* 3. Neat & Aligned Filters & Search Bar */}
      <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-soft space-y-3">
        {/* Row 1: Date + Staff */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
          {/* Date Filter */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-bold text-slate-500 mr-1 whitespace-nowrap">Date:</span>
            <button
              type="button"
              onClick={() => setOwnerDateFilter(getLocalIsoDate(0))}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                ownerDateFilter === getLocalIsoDate(0)
                  ? "bg-emerald-600 text-white shadow-xs"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => setOwnerDateFilter(getLocalIsoDate(-1))}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                ownerDateFilter === getLocalIsoDate(-1)
                  ? "bg-emerald-600 text-white shadow-xs"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              Yesterday
            </button>
            <button
              type="button"
              onClick={() => setOwnerDateFilter("All")}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                ownerDateFilter === "All"
                  ? "bg-[#142B52] text-white shadow-xs"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              All Dates
            </button>
            <input
              type="date"
              value={ownerDateFilter === "All" ? "" : ownerDateFilter}
              onChange={(e) => setOwnerDateFilter(e.target.value || "All")}
              className="px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800"
            />
          </div>

          {/* Staff Filter (Strict isolation for Telecallers, full filter for Owner/Admin) */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-bold text-slate-500 mr-1 flex items-center gap-1 whitespace-nowrap">
              <User className="w-3.5 h-3.5" />
              <span>Staff:</span>
            </span>
            {isSupervisor ? (
              <>
                <button
                  type="button"
                  onClick={() => setOwnerStaffFilter("All")}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                    ownerStaffFilter === "All"
                      ? "bg-[#142B52] text-white shadow-xs"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                  }`}
                >
                  All Staff ({ownerTotalCalls})
                </button>
                {dynamicStaffList.map((staff) => {
                  const count = allCalls.filter(
                    (c) => c.callerName && c.callerName.toLowerCase().includes(staff.toLowerCase())
                  ).length;
                  const isSelected = ownerStaffFilter.toLowerCase() === staff.toLowerCase();
                  return (
                    <button
                      key={staff}
                      type="button"
                      onClick={() => setOwnerStaffFilter(staff)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                        isSelected
                          ? "bg-[#142B52] text-white shadow-xs"
                          : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                      }`}
                    >
                      {staff} ({count})
                    </button>
                  );
                })}
              </>
            ) : (
              <span className="px-3 py-1.5 rounded-xl text-xs font-bold bg-[#142B52] text-white whitespace-nowrap">
                {currentUser?.name || ownerStaffFilter} (My Calls Only)
              </span>
            )}
          </div>
        </div>

        {/* Row 2: Status + Type + Department + Profile (Clean 2-Column Aligned Grid) */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3 pb-3 border-b border-slate-100">
          {/* Status Filter */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="w-24 shrink-0 text-xs font-bold text-slate-500 flex items-center gap-1 whitespace-nowrap">
              <Filter className="w-3.5 h-3.5" />
              <span>Status:</span>
            </span>
            {(["All", "Attended", "Not Attended", "No Form"] as const).map((st) => {
              const isSelected = ownerStatusFilter === st;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => setOwnerStatusFilter(st)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                    isSelected
                      ? st === "Attended"
                        ? "bg-emerald-600 text-white"
                        : st === "Not Attended"
                        ? "bg-rose-600 text-white"
                        : st === "No Form"
                        ? "bg-amber-600 text-white"
                        : "bg-slate-800 text-white"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                  }`}
                >
                  {st === "All"
                    ? "All"
                    : st === "Attended"
                    ? "🟢 Attended"
                    : st === "Not Attended"
                    ? "🔴 Missed / Cut"
                    : "⚠️ No Form"}
                </button>
              );
            })}
          </div>

          {/* Direction Filter: Incoming / Outgoing / Missed */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="w-24 shrink-0 text-xs font-bold text-slate-500 whitespace-nowrap">Type:</span>
            {(["All", "Incoming", "Outgoing", "Missed"] as const).map((dir) => (
              <button
                key={dir}
                type="button"
                onClick={() => setOwnerDirectionFilter(dir)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                  ownerDirectionFilter === dir
                    ? dir === "Incoming"
                      ? "bg-indigo-600 text-white"
                      : dir === "Outgoing"
                      ? "bg-sky-600 text-white"
                      : dir === "Missed"
                      ? "bg-rose-600 text-white"
                      : "bg-slate-800 text-white"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                {dir === "All"
                  ? "All"
                  : dir === "Incoming"
                  ? "📲 Incoming"
                  : dir === "Outgoing"
                  ? "📞 Outgoing"
                  : "📵 Missed Call"}
              </button>
            ))}
          </div>

          {/* Department / Category Split Filter */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="w-24 shrink-0 text-xs font-bold text-slate-500 whitespace-nowrap">Department:</span>
            <button
              type="button"
              onClick={() => setOwnerCategoryFilter("All")}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border whitespace-nowrap transition-all cursor-pointer ${
                ownerCategoryFilter === "All"
                  ? "bg-slate-800 text-white border-slate-900"
                  : "bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200"
              }`}
            >
              All ({allCalls.length})
            </button>
            {LEAD_CATEGORIES.map((cat) => {
              const count = allCalls.filter((c) => getCallCategory(c) === cat.id).length;
              const isSel = ownerCategoryFilter === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setOwnerCategoryFilter(cat.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border whitespace-nowrap transition-all cursor-pointer ${
                    isSel ? cat.activeTabClass : "bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200"
                  }`}
                >
                  {cat.emoji} {cat.shortLabel} ({count})
                </button>
              );
            })}
          </div>

          {/* Profile Type Split: Jobseekers vs Recruiters / HR */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="w-24 shrink-0 text-xs font-bold text-slate-500 whitespace-nowrap">Profile:</span>
            {(
              [
                { key: "All", label: `All (${allCalls.length})`, activeCls: "bg-slate-800 text-white border-slate-900" },
                {
                  key: "jobseeker",
                  label: `👤 Jobseekers (${allCalls.filter((c) => getCallProfileKind(c) === "jobseeker").length})`,
                  activeCls: "bg-blue-600 text-white border-blue-700",
                },
                {
                  key: "recruiter",
                  label: `🏢 Recruiters / HR (${allCalls.filter((c) => getCallProfileKind(c) === "recruiter").length})`,
                  activeCls: "bg-purple-600 text-white border-purple-700",
                },
                {
                  key: "unknown",
                  label: `❔ Unfilled (${allCalls.filter((c) => getCallProfileKind(c) === "unknown").length})`,
                  activeCls: "bg-slate-600 text-white border-slate-700",
                },
              ] as const
            ).map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => setOwnerProfileFilter(p.key)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border whitespace-nowrap transition-all cursor-pointer ${
                  ownerProfileFilter === p.key
                    ? p.activeCls
                    : "bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* Search Input */}
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
          <input
            type="text"
            value={ownerSearch}
            onChange={(e) => setOwnerSearch(e.target.value)}
            placeholder="Search student name, phone (+91...), staff member, course, or callback notes..."
            className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#142B52]/20 font-medium"
          />
        </div>
      </div>

      {/* 4. Live Call Audit Feed / Logs */}
      <div className="bg-white rounded-2xl p-6 border border-slate-200/90 shadow-soft space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-purple-50 text-purple-700 flex items-center justify-center font-bold">
              <Clock className="w-4 h-4 text-purple-600" />
            </div>
            <div>
              <h3 className="font-bold text-sm text-slate-900">
                Staff Telecalling Audit Feed ({filteredOwnerCalls.length} Calls)
              </h3>
              <p className="text-[11px] text-slate-400">
                Detailed inspection of call outcome, spoken duration, staff handler, and student responses
              </p>
            </div>
          </div>

          <span className="text-xs text-slate-500 font-semibold">
            Showing {filteredOwnerCalls.length} of {ownerTotalCalls} calls
          </span>
        </div>

        {filteredOwnerCalls.length === 0 ? (
          <div className="py-12 text-center text-slate-400 text-xs bg-slate-50/70 rounded-xl border border-dashed border-slate-200">
            <PhoneCall className="w-8 h-8 mx-auto mb-2 text-slate-300" />
            <p className="font-bold text-slate-700 text-sm">No calls found</p>
            <p className="text-xs text-slate-400 mt-1">Try adjusting your staff or call status filter above.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredOwnerCalls.map((call, idx) => {
              const attended = isCallAttended(call);
              const displayStatus = attended ? "Attended Call" : "Not Attended Call";
              const mindsetVal = call.mindset || (call.outcome !== "Attended Call" && call.outcome !== "Not Attended Call" ? call.outcome : null);

              return (
                <div
                  key={`${call.leadId}-${call.id || "call"}-${idx}`}
                  className="p-4 rounded-xl bg-slate-50/80 hover:bg-slate-100/90 border border-slate-200/80 transition-all space-y-3 text-xs"
                >
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    {/* Left: Student Name & Course */}
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-[#142B52] text-[#E5B842] font-black text-sm flex items-center justify-center shadow-xs shrink-0">
                        {call.studentName.charAt(0) || "S"}
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h4 className="font-bold text-slate-900 text-sm">
                            {(() => {
                              const rawName = String(call.studentName || "").trim();
                              const isGen = !rawName || /^(job candidate|incoming candidate|candidate|unknown|call:|incoming:)/i.test(rawName);
                              if (isGen) {
                                const p10 = cleanPhone10(call.studentPhone);
                                const ml = leads.find((l) => l.id === call.leadId) || (p10 ? leads.find((l) => cleanPhone10(l.phone) === p10) : undefined);
                                const mlName = String(ml?.studentName || "").trim();
                                if (mlName && !/^(job candidate|incoming candidate|candidate|unknown|call:|incoming:)/i.test(mlName)) {
                                  return mlName;
                                }
                              }
                              return rawName || "Candidate";
                            })()}
                          </h4>
                          <span className="font-mono text-xs font-semibold text-slate-600 bg-white px-2 py-0.5 rounded border border-slate-200">
                            {call.studentPhone}
                          </span>
                        </div>
                        {(() => {
                          const pType = getProfileType(call);
                          const rawRole = (call.courseInterested || call.studentCourse || "").trim();
                          const isGeneric = !rawRole || /^(office sim call|general enquiry|job candidate|candidate|unknown)$/i.test(rawRole);
                          if (isGeneric) return null;
                          return (
                            <p className="text-[11px] text-slate-600 mt-0.5">
                              {pType === "recruiter" ? "Hiring For: " : "Interested Role: "}
                              <strong className={pType === "recruiter" ? "text-purple-700" : "text-blue-700"}>
                                {rawRole}
                              </strong>
                            </p>
                          );
                        })()}
                        {(call.qualification || call.collegeName) && (
                          <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[11px]">
                            {call.qualification && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 text-amber-900 border border-amber-200/80 font-bold">
                                <GraduationCap className="w-3 h-3 text-amber-600" />
                                <span>{call.qualification}</span>
                                {call.passedOutYear && <span className="text-amber-800">({call.passedOutYear})</span>}
                              </span>
                            )}
                            {call.collegeName && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200 font-semibold">
                                <span>🏛️ {call.collegeName}</span>
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Right: Badges */}
                    <div className="flex flex-wrap items-center gap-2">
                      {/* Jobseeker vs Recruiter vs Unfilled Badge */}
                      {(() => {
                        const pKind = getCallProfileKind(call);
                        return (
                          <span
                            className={`px-2.5 py-1 rounded-full text-xs font-bold border shadow-xs ${
                              pKind === "recruiter"
                                ? "bg-purple-50 text-purple-800 border-purple-200"
                                : pKind === "unknown"
                                ? "bg-slate-100 text-slate-600 border-slate-300"
                                : "bg-blue-50 text-blue-800 border-blue-200"
                            }`}
                          >
                            {pKind === "recruiter"
                              ? "🏢 Recruiter / HR"
                              : pKind === "unknown"
                              ? "❔ Unfilled / Unknown"
                              : "👤 Jobseeker"}
                          </span>
                        );
                      })()}

                      {/* Incoming / Outgoing / Missed Direction Badge */}
                      {(() => {
                        const dir = getCallDirection(call);
                        return (
                          <span
                            className={`px-2.5 py-1 rounded-full text-xs font-bold border flex items-center gap-1 shadow-xs ${
                              dir === "Missed"
                                ? "bg-rose-50 text-rose-800 border-rose-200"
                                : dir === "Incoming"
                                ? "bg-indigo-50 text-indigo-800 border-indigo-200"
                                : "bg-sky-50 text-sky-800 border-sky-200"
                            }`}
                          >
                            <span>
                              {dir === "Missed"
                                ? "📵 Missed Call"
                                : dir === "Incoming"
                                ? "📲 Incoming"
                                : "📞 Outgoing"}
                            </span>
                          </span>
                        );
                      })()}

                      {/* Speaked Staff Name Badge */}
                      <span className="px-3 py-1 rounded-full text-xs font-bold bg-purple-100 text-purple-900 border border-purple-200 flex items-center gap-1.5 shadow-xs">
                        <User className="w-3.5 h-3.5 text-purple-700" />
                        <span>Caller: <strong>{call.callerName || "Staff"}</strong></span>
                      </span>

                      {/* Attended vs Not Attended */}
                      <span
                        className={`px-3 py-1 rounded-full text-xs font-bold flex items-center gap-1.5 shadow-xs ${
                          attended
                            ? "bg-emerald-100 text-emerald-800 border border-emerald-300"
                            : "bg-rose-100 text-rose-800 border border-rose-300"
                        }`}
                      >
                        <span
                          className={`w-2 h-2 rounded-full ${
                            attended ? "bg-emerald-500 animate-pulse" : "bg-rose-500"
                          }`}
                        />
                        {displayStatus}
                      </span>

                      {/* Spoken Duration with Exact Seconds */}
                      <span className={`px-2.5 py-1 rounded-lg font-mono font-bold text-xs text-white shadow-xs flex items-center gap-1 ${attended ? "bg-emerald-600" : "bg-slate-500"}`}>
                        <span>⏱️ {attended ? (call.duration || "00:00") : "00:00"}</span>
                        {attended && typeof call.durationSeconds === "number" && call.durationSeconds > 0 && (
                          <span className="text-[10px] bg-emerald-800/90 px-1 py-0.5 rounded font-mono">
                            {call.durationSeconds}s
                          </span>
                        )}
                      </span>

                      {/* Short Spoken Duration Warning Badge */}
                      {attended && parseCallDurationSec(call) > 0 && parseCallDurationSec(call) < 5 && (
                        <span
                          className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-100 text-amber-900 border border-amber-300 flex items-center gap-1 shadow-xs"
                          title="Call duration less than 5 seconds. Supervisor verification recommended."
                        >
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                          <span>Short Call (&lt;5s)</span>
                        </span>
                      )}

                      {/* Supervisor Audit Decision Badge */}
                      {call.auditStatus && (
                        <span
                          className={`px-2.5 py-1 rounded-full text-[11px] font-bold flex items-center gap-1 shadow-xs ${
                            call.auditStatus === "verified"
                              ? "bg-emerald-100 text-emerald-800 border border-emerald-300"
                              : call.auditStatus === "suspicious"
                              ? "bg-rose-100 text-rose-800 border border-rose-300"
                              : "bg-purple-100 text-purple-800 border border-purple-300"
                          }`}
                        >
                          {call.auditStatus === "verified" && <span>✅ Verified</span>}
                          {call.auditStatus === "suspicious" && <span>⚠️ Fake / Suspicious</span>}
                          {call.auditStatus === "needs_review" && <span>🔍 Needs Coaching</span>}
                        </span>
                      )}

                      {/* Timeline */}
                      <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-600 bg-white px-2.5 py-1 rounded-md border border-slate-200">
                        <Clock className="w-3 h-3 text-slate-400" />
                        <span className="font-semibold text-slate-700">
                          {getCallTimeRange(call)}
                        </span>
                        <span className="text-slate-300">•</span>
                        <span className="text-slate-500">{call.callDate}</span>
                      </div>
                    </div>
                  </div>

                  {/* Bottom: Clear Structured Details & Full Remarks + Action Buttons */}
                  {(() => {
                    const rawRem = String(call.remarks || "");
                    const isAutoRec = rawRem.includes("Auto-recorded from Office SIM");
                    const p10 = cleanPhone10(call.studentPhone);
                    const matchedLead =
                      leads.find((l) => l.id === call.leadId) ||
                      (p10 ? leads.find((l) => cleanPhone10(l.phone) === p10) : undefined);

                    const locMatch = rawRem.match(/Location:\s*([^•\n\]]+)/i);
                    const parsedLoc = (locMatch?.[1] || matchedLead?.city || "").trim();
                    const showLoc = parsedLoc && !/^(tamil nadu|india|unknown|-)$/i.test(parsedLoc) ? parsedLoc : "";

                    const vacMatch = rawRem.match(/Vacancies:\s*([^•\n\]]+)/i);
                    const parsedVac = (vacMatch?.[1] || "").trim();

                    const expMatch = rawRem.match(/Exp:\s*([^•\n\]]+)/i);
                    const rawExp = (expMatch?.[1] || "").trim();
                    const parsedExp = rawExp && !/^\d{8,}$/.test(rawExp) ? rawExp : "";

                    const salMatch = rawRem.match(/Salary:\s*([^•\n\]]+)/i);
                    const parsedSal = (salMatch?.[1] || "").trim();

                    const combinedCheck = `${mindsetVal} ${rawRem}`.toLowerCase();
                    const isNeg = /no position|not hiring|not interested|lost|wrong number/.test(combinedCheck);
                    const isPos = !isNeg && /requirement open|interested|vacancy tick|position available/.test(combinedCheck);
                    const isWarn = !isNeg && !isPos && /not answered|didn't pick|not reachable|follow-up|busy/.test(combinedCheck);

                    const statusBadgeClass = isPos
                      ? "bg-emerald-100 text-emerald-900 border-emerald-300"
                      : isNeg
                      ? "bg-rose-100 text-rose-900 border-rose-300"
                      : isWarn
                      ? "bg-amber-100 text-amber-900 border-amber-300"
                      : "bg-[#142B52]/10 text-[#142B52] border-slate-200";

                    const statusLabel = isPos
                      ? mindsetVal || "Vacancy Open / Interested"
                      : isNeg
                      ? mindsetVal || "No Position / Not Hiring"
                      : mindsetVal || "Status";

                    return (
                      <div className="pt-2.5 border-t border-slate-200/70 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <div className="flex items-center gap-2 flex-wrap">
                            {isUnsubmittedForm(call) ? (
                              <span className="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 font-bold">
                                {attended ? "⚠️ No Form Submitted" : "📵 Missed (No Form)"}
                              </span>
                            ) : mindsetVal || isPos || isNeg ? (
                              <span className={`px-2.5 py-0.5 rounded-full border font-bold ${statusBadgeClass}`}>
                                {isPos ? "✅ " : isNeg ? "❌ " : ""}
                                {statusLabel}
                              </span>
                            ) : null}

                            {showLoc && (
                              <span className="px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-800 border border-blue-200 font-bold">
                                📍 {showLoc}
                              </span>
                            )}

                            {parsedVac && (
                              <span className="px-2.5 py-0.5 rounded-full bg-purple-50 text-purple-800 border border-purple-200 font-bold">
                                👥 Vacancies: {parsedVac}
                              </span>
                            )}

                            {parsedExp && (
                              <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200 font-semibold">
                                ⏳ {parsedExp}
                              </span>
                            )}

                            {parsedSal && (
                              <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold">
                                💰 {parsedSal}
                              </span>
                            )}

                            {call.auditNote && (
                              <span className="text-purple-700 font-semibold bg-purple-50 px-2 py-0.5 rounded border border-purple-200">
                                Supervisor: &quot;{call.auditNote}&quot;
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-2">

                      {/* Supervisor Quality Audit Button */}
                      {isSupervisor && (
                        <button
                          type="button"
                          onClick={() => {
                            setAuditingCall(call);
                            const isShort = attended && parseCallDurationSec(call) < 5;
                            setAuditStatus(call.auditStatus || (isShort ? "suspicious" : "verified"));
                            setAuditNote(call.auditNote || "");
                            setAuditRating(call.auditRating || 5);
                          }}
                          className="px-2.5 py-1 bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 rounded-lg font-bold flex items-center gap-1 transition-colors cursor-pointer"
                          title="Quality Audit & Verification"
                        >
                          <ShieldCheck className="w-3.5 h-3.5 text-purple-600" />
                          <span>Audit Call</span>
                        </button>
                      )}

                      <a
                        href={`https://wa.me/91${call.studentPhone.replace(/\D/g, "").slice(-10)}?text=${encodeURIComponent(
                          `Hello ${call.studentName}, greeting from Wegrow Academy.`
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold flex items-center gap-1 shadow-xs transition-colors cursor-pointer"
                        title="Open WhatsApp Chat"
                      >
                        <MessageSquare className="w-3 h-3" />
                        <span>WhatsApp</span>
                      </a>
                          <Link
                            href={
                              matchedLead
                                ? `/leads/${matchedLead.id}`
                                : `/leads/${call.leadId || p10}?phone=${encodeURIComponent(p10)}&name=${encodeURIComponent(call.studentName || "")}`
                            }
                            className="px-2.5 py-1 bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 rounded-lg font-bold transition-colors"
                          >
                            Profile
                          </Link>
                        </div>
                        </div>

                        {rawRem && !isAutoRec && (
                          <div className="bg-white/90 border border-slate-200/80 rounded-xl px-3 py-2 text-xs text-slate-700 font-medium leading-relaxed">
                            {rawRem}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Supervisor Quality Audit & Verification Modal */}
      {auditingCall && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-purple-700 text-white">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-purple-200" />
                <h3 className="font-bold text-base">Call Quality Audit & Flagging</h3>
              </div>
              <button
                type="button"
                onClick={() => setAuditingCall(null)}
                className="text-purple-200 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 font-medium">Candidate:</span>
                  <strong className="text-slate-900">{auditingCall.studentName}</strong>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 font-medium">Caller:</span>
                  <strong className="text-slate-800">{auditingCall.callerName}</strong>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 font-medium">Spoken Duration:</span>
                  <span className="font-mono font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                    ⏱️ {auditingCall.duration} ({auditingCall.durationSeconds || 0}s)
                  </span>
                </div>
              </div>

              {/* Status Decision Buttons */}
              <div>
                <label className="block font-bold text-slate-800 mb-1.5">
                  Supervisor Audit Verdict:
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setAuditStatus("verified")}
                    className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer ${
                      auditStatus === "verified"
                        ? "border-emerald-600 bg-emerald-50 text-emerald-900 font-bold shadow-xs"
                        : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    <span className="block font-bold">✅ Verified</span>
                    <span className="text-[10px] text-slate-500">Genuine call</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setAuditStatus("suspicious")}
                    className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer ${
                      auditStatus === "suspicious"
                        ? "border-rose-600 bg-rose-50 text-rose-900 font-bold shadow-xs"
                        : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    <span className="block font-bold">⚠️ Fake / Cut</span>
                    <span className="text-[10px] text-slate-500">Short / fake log</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setAuditStatus("needs_review")}
                    className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer ${
                      auditStatus === "needs_review"
                        ? "border-purple-600 bg-purple-50 text-purple-900 font-bold shadow-xs"
                        : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    <span className="block font-bold">🔍 Review</span>
                    <span className="text-[10px] text-slate-500">Needs coaching</span>
                  </button>
                </div>
              </div>

              {/* Rating 1-5 Stars */}
              <div>
                <label className="block font-bold text-slate-800 mb-1">
                  Supervisor Call Rating (1 to 5 Stars):
                </label>
                <div className="flex items-center gap-1.5 pt-1">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setAuditRating(star)}
                      className="p-1 text-lg cursor-pointer transition-transform hover:scale-110"
                    >
                      <Star
                        className={`w-5 h-5 ${
                          star <= auditRating
                            ? "text-amber-400 fill-amber-400"
                            : "text-slate-300"
                        }`}
                      />
                    </button>
                  ))}
                  <span className="ml-2 font-bold text-slate-700">{auditRating} / 5 Stars</span>
                </div>
              </div>

              {/* Audit Note */}
              <div>
                <label className="block font-bold text-slate-800 mb-1">
                  Supervisor Audit Remarks:
                </label>
                <textarea
                  rows={3}
                  value={auditNote}
                  onChange={(e) => setAuditNote(e.target.value)}
                  placeholder="e.g. Call duration only 2 seconds. Telecaller marked as attended without speaking to student."
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl outline-none focus:ring-2 focus:ring-purple-600"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t">
                <button
                  type="button"
                  onClick={() => setAuditingCall(null)}
                  className="px-4 py-2 border rounded-xl font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isSubmittingAudit}
                  onClick={async () => {
                    setIsSubmittingAudit(true);
                    await auditCallRecord(
                      auditingCall.leadId,
                      auditingCall.id || auditingCall.callTime,
                      auditStatus,
                      auditNote,
                      auditRating
                    );
                    setIsSubmittingAudit(false);
                    setAuditingCall(null);
                  }}
                  className="px-5 py-2 bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white rounded-xl font-bold shadow-xs cursor-pointer"
                >
                  {isSubmittingAudit ? "Saving..." : "Save Audit Verdict"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <UniversalImportModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
      />
    </div>
  );
}
