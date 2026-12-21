"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  Phone,
  MessageSquare,
  Calendar,
  Clock,
  UserCheck,
  Tag,
  Mail,
  MapPin,
  GraduationCap,
  Sparkles,
  CheckCircle2,
  PhoneForwarded,
  PhoneCall,
  PlusCircle,
  FileText,
  Send,
  AlertCircle,
  Mic,
  MicOff,
  Volume2,
  X,
} from "lucide-react";
import { useCRM } from "@/context/CRMContext";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Lead, LeadPriority, LeadStatus, PipelineStage } from "@/types";
import { LogCallModal } from "@/components/shared/LogCallModal";
import { supabase } from "@/lib/supabase";

export default function LeadDetailPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const router = useRouter();
  const leadId = params.id as string;
  const queryPhone = (searchParams.get("phone") || "").replace(/\D/g, "").slice(-10);
  const queryName = searchParams.get("name") || "";

  const {
    leads,
    followUps,
    telecallers,
    courses,
    updateLead,
    updateLeadStatus,
    assignCaller,
    addLeadNote,
    addCallRecord,
    markFollowUpCompleted,
    completeLeadFollowUp,
    addNewFollowUp,
    activeUserRole,
    addToast,
    initiateCall,
  } = useCRM();

  const isOwnerMD =
    activeUserRole === "Owner" ||
    activeUserRole === "Owner / MD" ||
    activeUserRole === "Admin" ||
    activeUserRole.includes("Admin") ||
    activeUserRole === "Gopinath (HR)" ||
    activeUserRole === "Vijayakumar";

  const matchedById = leads.find((l) => l.id === leadId);
  const matchedByPhone =
    !matchedById && queryPhone
      ? leads.find((l) => String(l.phone || "").replace(/\D/g, "").slice(-10) === queryPhone)
      : undefined;
  const lead =
    matchedById ||
    matchedByPhone ||
    ({
      id: leadId,
      studentName: queryName || (queryPhone ? `Candidate (${queryPhone})` : "Candidate"),
      phone: queryPhone || "",
      email: "",
      courseInterested: "",
      leadSource: "Phone" as const,
      status: "New" as LeadStatus,
      priority: "Warm" as LeadPriority,
      stage: "New" as PipelineStage,
      assignedCaller: "Muthumeena",
      city: "Tamil Nadu",
      enquiryDate: "",
      nextFollowUpDate: "",
      nextFollowUpTime: "",
      callCount: 0,
      notes: [],
      callHistory: [],
    } as Lead);

  // Fetch ALL call & form records from Supabase jobz_calls matching this mobile number
  const [dbPhoneCalls, setDbPhoneCalls] = useState<any[]>([]);
  useEffect(() => {
    const clean10 = String(lead?.phone || queryPhone || "").replace(/\D/g, "").slice(-10);
    if (!supabase || clean10.length < 7) return;
    let active = true;
    supabase
      .from("jobz_calls")
      .select("*")
      .ilike("phone", `%${clean10}%`)
      .order("created_at", { ascending: false })
      .limit(100)
      .then(({ data }) => {
        if (active && Array.isArray(data)) {
          setDbPhoneCalls(data);
        }
      });
    return () => {
      active = false;
    };
  }, [lead?.phone]);

  const mergedCallHistory = useMemo(() => {
    const seen = new Set<string>();
    const list: any[] = [];
    const sortedDb = [...dbPhoneCalls].sort((a, b) => {
      const aAuto = String(a.remarks || "").includes("Auto-recorded from Office SIM") ? 1 : 0;
      const bAuto = String(b.remarks || "").includes("Auto-recorded from Office SIM") ? 1 : 0;
      return aAuto - bAuto;
    });
    for (const c of sortedDb) {
      const sig = `${c.call_date || ""}_${String(c.call_time || c.from_time || "").replace(/[^0-9a-zA-Z]/g, "").toLowerCase()}`;
      if (sig !== "_" && seen.has(sig)) continue;
      if (sig !== "_") seen.add(sig);
      list.push({
        id: c.id,
        callerName: c.caller_name || "Staff",
        callDate: c.call_date || (c.created_at ? String(c.created_at).slice(0, 10) : ""),
        callTime: c.call_time || c.from_time || "",
        duration: c.duration || c.duration_formatted || (c.duration_seconds ? `${c.duration_seconds}s` : "00:00"),
        durationSeconds: c.duration_seconds || 0,
        outcome: c.outcome || (c.duration_seconds > 0 ? "Attended Call" : "Not Attended Call"),
        mindset: c.mindset || "",
        courseInterested: c.course_interested || "",
        qualification: c.qualification || "",
        passedOutYear: c.passed_out_year || "",
        collegeName: c.college_name || "",
        remarks: c.remarks || "",
      });
    }
    for (const c of lead?.callHistory || []) {
      const sig = `${c.callDate || ""}_${String(c.callTime || c.fromTime || "").replace(/[^0-9a-zA-Z]/g, "").toLowerCase()}`;
      if (sig !== "_" && seen.has(sig)) continue;
      if (sig !== "_") seen.add(sig);
      list.push(c);
    }
    return list;
  }, [dbPhoneCalls, lead?.callHistory]);

  const [activeTab, setActiveTab] = useState<
    "overview" | "calls" | "followups" | "messages" | "notes"
  >("overview");

  // Notes state
  const [newNote, setNewNote] = useState("");

  // WhatsApp messages state (starts empty, no hardcoded demo messages)
  const [chatMessages, setChatMessages] = useState<
    { id: string; sender: string; text: string; time: string }[]
  >([]);
  const [chatInput, setChatInput] = useState("");

  // Simulated calling modal state
  const [isCallingModalOpen, setIsCallingModalOpen] = useState(false);
  const [callDuration, setCallDuration] = useState(0);
  const [isCallMuted, setIsCallMuted] = useState(false);
  const [isSpeakerOn, setIsSpeakerOn] = useState(true);
  const [callOutcome, setCallOutcome] = useState("Interested");
  const [callRemarks, setCallRemarks] = useState("");
  const [followUpDate, setFollowUpDate] = useState("");
  const [followUpTime, setFollowUpTime] = useState("03:00 PM");

  // Schedule follow up modal state
  const [isScheduleModalOpen, setIsScheduleModalOpen] = useState(false);
  const [isLogCallModalOpen, setIsLogCallModalOpen] = useState(false);
  const [schedDate, setSchedDate] = useState("");
  const [schedTime, setSchedTime] = useState("11:00 AM");
  const [schedRemarks, setSchedRemarks] = useState("");

  if (!lead) {
    return (
      <div className="bg-white rounded-2xl p-12 text-center border border-slate-200">
        <AlertCircle className="w-12 h-12 text-slate-400 mx-auto mb-3" />
        <h3 className="text-base font-bold text-slate-800">Lead Not Found</h3>
        <p className="text-xs text-slate-500 mt-1">The requested enquiry could not be loaded.</p>
        <Link
          href="/leads"
          className="inline-block mt-4 px-4 py-2 bg-[#142B52] text-white rounded-xl text-xs font-semibold"
        >
          Return to Leads
        </Link>
      </div>
    );
  }

  // Handle Note Submission
  const handleAddNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNote.trim()) return;
    addLeadNote(lead.id, newNote.trim(), lead.assignedCaller);
    setNewNote("");
  };

  // Handle WhatsApp Message Send
  const handleSendChatMessage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    const now = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    setChatMessages((prev) => [
      ...prev,
      {
        id: "cm-" + Date.now(),
        sender: "caller",
        text: chatInput.trim(),
        time: now,
      },
    ]);
    setChatInput("");
  };

  // Start in-browser VoIP call via CRM Softphone
  const startSimulatedCall = () => {
    if (lead) {
      initiateCall(lead);
    }
  };

  // Save call result
  const handleSaveCallResult = () => {
    addCallRecord(lead.id, {
      callerName: lead.assignedCaller,
      outcome: callOutcome,
      duration: `${Math.floor(callDuration / 60)}m ${callDuration % 60}s`,
      remarks: callRemarks || `Call completed with outcome: ${callOutcome}`,
      nextFollowUpDate: followUpDate || undefined,
      nextFollowUpTime: followUpTime || undefined,
    });
    setIsCallingModalOpen(false);
  };

  // Save Scheduled Follow-up
  const handleSaveSchedule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!schedDate) return;
    updateLead(lead.id, {
      nextFollowUpDate: schedDate,
      nextFollowUpTime: schedTime,
      stage: "Counselling Scheduled",
    });
    addNewFollowUp({
      leadId: lead.id,
      studentName: lead.studentName,
      phone: lead.phone,
      course: lead.courseInterested,
      assignedCaller: lead.assignedCaller,
      lastContacted: "Scheduled",
      followUpDate: schedDate,
      followUpTime: schedTime,
      status: "Upcoming",
      priority: lead.priority,
      remarks: schedRemarks || "Scheduled follow-up reminder.",
    });
    addToast(`Callback scheduled for ${lead.studentName} on ${schedDate} at ${schedTime}.`, "success");
    setIsScheduleModalOpen(false);
  };

  return (
    <div className="space-y-6 pb-12 max-w-full overflow-x-hidden">
      {/* Top Navigation & Breadcrumb */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/leads"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#142B52] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to All Leads</span>
        </Link>

        <div className="flex items-center gap-2">
          <span className="text-xs text-slate-400 font-mono">Lead ID: #{lead.id}</span>
          <StatusBadge status={lead.priority} type="priority" />
          <StatusBadge status={lead.status} />
        </div>
      </div>

      {/* Profile Header Card */}
      <div className="bg-white rounded-2xl p-5 sm:p-6 border border-slate-200/90 shadow-soft">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="flex items-start gap-4 min-w-0">
            <div className="w-14 h-14 rounded-2xl bg-[#142B52] text-white flex items-center justify-center font-bold text-xl flex-shrink-0 shadow-md shadow-[#142B52]/20">
              {lead.studentName.charAt(0)}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-xl font-bold text-slate-900">
                  {lead.studentName}
                </h2>
                <span className="text-xs font-semibold text-[#B88A1B] bg-[#D5A52B]/15 px-2.5 py-0.5 rounded-full border border-[#D5A52B]/30">
                  {lead.courseInterested}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-y-1 gap-x-4 mt-2 text-xs text-slate-500">
                <span className="flex items-center gap-1 font-mono text-slate-700 font-semibold">
                  <Phone className="w-3.5 h-3.5 text-[#142B52]" />
                  {lead.phone}
                </span>
                <span className="flex items-center gap-1">
                  <Mail className="w-3.5 h-3.5 text-slate-400" />
                  {lead.email}
                </span>
                {lead.city && (
                  <span className="flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-slate-400" />
                    {lead.city}
                  </span>
                )}
                <span className="flex items-center gap-1">
                  <Tag className="w-3.5 h-3.5 text-slate-400" />
                  Source: {lead.leadSource}
                </span>
              </div>
            </div>
          </div>

          {/* Quick Contact & Log Buttons */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              onClick={() => setIsLogCallModalOpen(true)}
              className="flex items-center gap-1.5 px-3.5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-all shadow-md shadow-blue-500/20 whitespace-nowrap"
            >
              <FileText className="w-4 h-4 text-orange-300 shrink-0" />
              <span>Log Call / Add Remarks</span>
            </button>

            <a
              href={`https://wa.me/91${(lead.phone || "").replace(/\D/g, "").slice(-10)}?text=${encodeURIComponent(`Hello ${lead.studentName}, Greetings from WeGrow Jobz!`)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 px-3.5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all shadow-md shadow-emerald-600/20 whitespace-nowrap"
            >
              <MessageSquare className="w-4 h-4 text-emerald-200 shrink-0" />
              <span>WhatsApp Chat</span>
            </a>

            <button
              onClick={() => setIsScheduleModalOpen(true)}
              className="flex items-center gap-1.5 px-3.5 py-2.5 border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <Calendar className="w-4 h-4 text-slate-500 shrink-0" />
              <span>Schedule Follow-up</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Grid: Tabs & Action Panel */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        {/* Left Side: Tabs Content (2 cols) */}
        <div className="xl:col-span-2 min-w-0 space-y-4">
          {/* Tabs Navigation Header */}
          <div className="bg-white rounded-2xl p-1.5 border border-slate-200/90 shadow-soft flex flex-wrap gap-1">
            {[
              { id: "overview", label: "Overview" },
              { id: "calls", label: `Call History (${mergedCallHistory.length})` },
              { id: "followups", label: "Follow-ups" },
              { id: "messages", label: "WhatsApp Messages" },
              { id: "notes", label: `Internal Notes (${lead.notes?.length || 0})` },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={`flex-1 min-w-[100px] py-2 px-2.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
                  activeTab === tab.id
                    ? "bg-[#142B52] text-white shadow-xs"
                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* TAB 1: OVERVIEW — Exact Submitted Mobile Form View */}
          {activeTab === "overview" && (() => {
            const latestCall = mergedCallHistory[0];
            const latestFormCall =
              mergedCallHistory.find((c) => {
                const r = String(c.remarks || "");
                return /\[(HR\s*\/\s*Company|Candidate|Vacancy Tick)\]/i.test(r) || (r && !r.includes("Auto-recorded from Office SIM"));
              }) || latestCall;

            const rawRem = String(latestFormCall?.remarks || "");
            const isAutoOnly = rawRem.includes("Auto-recorded from Office SIM");
            const isHrProfile =
              /\[HR\s*\/\s*Company\]/i.test(rawRem) ||
              /requirement open|not hiring|vacancy tick/i.test(`${latestFormCall?.mindset || ""} ${lead.status || ""} ${rawRem}`);

            const locMatch = rawRem.match(/Location:\s*([^•\n\]]+)/i);
            const rawCity = (locMatch?.[1] || lead.city || "").trim();
            const displayCity = rawCity && !/^(tamil nadu|india|unknown|-)$/i.test(rawCity) ? rawCity : "—";

            const vacMatch = rawRem.match(/Vacancies:\s*([^•\n\]]+)/i);
            const displayVacancies = (vacMatch?.[1] || "").trim();

            const expMatch = rawRem.match(/Exp:\s*([^•\n\]]+)/i);
            const rawExp = ((expMatch?.[1] || (lead as any).experienceYears || "") as string).trim();
            const displayExp = rawExp && !/^\d{8,}$/.test(rawExp) ? rawExp : "";

            const salMatch = rawRem.match(/Salary:\s*([^•\n\]]+)/i);
            const displaySal = ((salMatch?.[1] || (lead as any).expectedSalary || "") as string).trim();

            const qualMatch = rawRem.match(/Qual:\s*([^•\n\]]+)/i);
            const displayQual = (lead.qualification || lead.education || latestFormCall?.qualification || qualMatch?.[1] || "").trim() || "—";

            const rawRole = String(latestFormCall?.courseInterested || lead.courseInterested || (lead as any).preferredDomain || "").trim();
            const roleList: string[] =
              rawRole && !/^(office sim call|general enquiry|general|job candidate|candidate|unknown)$/i.test(rawRole)
                ? rawRole.split(",").map((r: string) => r.trim()).filter(Boolean)
                : [];

            const displayCollege = (lead.collegeName || latestFormCall?.collegeName || "").trim();
            const displayFollowUp =
              lead.nextFollowUpDate && lead.nextFollowUpDate !== "-"
                ? `${lead.nextFollowUpDate}${lead.nextFollowUpTime && lead.nextFollowUpTime !== "-" ? ` at ${lead.nextFollowUpTime}` : ""}`
                : "Not Scheduled";
            const displayOutcome = (
              latestFormCall?.mindset ||
              lead.lastCallOutcome ||
              lead.status ||
              latestFormCall?.outcome ||
              "No Call Yet"
            ).trim();

            const checkStr = `${displayOutcome} ${rawRem}`.toLowerCase();
            const isPos = /requirement open|interested|vacancy tick|position available/.test(checkStr) && !/not interested|no position|not hiring/.test(checkStr);
            const isNeg = /not interested|no position|not hiring|lost|wrong number/.test(checkStr);

            // Clean free-text notes & extract any custom Label: Value fields from remarks
            const knownKeys = /^(location|vacancies|exp|salary|qual|college|reason|inquiry handled by)/i;
            const customPairs: { label: string; value: string }[] = [];
            const noteParts: string[] = [];
            if (rawRem && !isAutoOnly) {
              rawRem
                .replace(/\[[^\]]+\]/g, "")
                .split("•")
                .map((p) => p.trim())
                .filter(Boolean)
                .forEach((part) => {
                  const kv = part.match(/^([A-Za-z][A-Za-z0-9\s\/()&-]{1,30}):\s*(.+)$/);
                  if (kv && !knownKeys.test(kv[1].trim())) {
                    customPairs.push({ label: kv[1].trim(), value: kv[2].trim() });
                  } else if (kv && /^reason$/i.test(kv[1].trim())) {
                    noteParts.push(kv[2].trim());
                  } else if (!kv) {
                    noteParts.push(part);
                  }
                });
            }
            const cleanNotes = noteParts.join(" • ");

            return (
              <div className="space-y-5">
                {/* Exact Submitted Mobile Form Card */}
                <div className="bg-white rounded-2xl border border-slate-200/90 shadow-soft overflow-hidden">
                  {/* Form Header */}
                  <div className="bg-[#0F172A] text-white px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-extrabold tracking-tight">
                          📋 Submitted Mobile Call Form
                        </h3>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                            isHrProfile
                              ? "bg-purple-500/20 text-purple-200 border-purple-400/40"
                              : "bg-blue-500/20 text-blue-200 border-blue-400/40"
                          }`}
                        >
                          {isHrProfile ? "🏢 Company / HR Form" : "👤 Candidate Form"}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-300 mt-1">
                        Caller: <strong className="text-white">{latestFormCall?.callerName || lead.assignedCaller || "Staff"}</strong>
                        {" • "}
                        {latestFormCall?.callDate || lead.lastCallDate || lead.enquiryDate || "—"}
                        {latestFormCall?.duration ? ` • Duration: ${latestFormCall.duration}` : ""}
                      </p>
                    </div>
                    <span
                      className={`px-3 py-1 rounded-full text-xs font-extrabold self-start sm:self-auto ${
                        isPos
                          ? "bg-emerald-500 text-white"
                          : isNeg
                          ? "bg-rose-500 text-white"
                          : "bg-white/15 text-white border border-white/20"
                      }`}
                    >
                      {isPos ? "✅ " : isNeg ? "❌ " : ""}
                      {displayOutcome}
                    </span>
                  </div>

                  {/* Form Fields Body */}
                  <div className="p-5 sm:p-6 space-y-5 text-xs">
                    {/* Row 1: Identity */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                      <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200/80">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-0.5">
                          {isHrProfile ? "Company Name" : "Candidate Name"}
                        </span>
                        <span className="font-bold text-slate-900 text-sm">{lead.studentName || "—"}</span>
                      </div>
                      <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200/80">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-0.5">
                          Phone Number
                        </span>
                        <span className="font-mono font-bold text-slate-900 text-sm">{lead.phone || "—"}</span>
                      </div>
                      <div className="bg-blue-50/60 p-3.5 rounded-xl border border-blue-200/70">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-blue-600 block mb-0.5">
                          📍 Location / City
                        </span>
                        <span className="font-bold text-slate-900 text-sm">{displayCity}</span>
                      </div>
                    </div>

                    {/* Row 2: Job Roles / Hiring For Chips */}
                    <div className="bg-slate-50 p-4 rounded-xl border border-slate-200/80 space-y-2">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                        💼 {isHrProfile ? "Hiring For / Open Vacancy Roles" : "Interested Job Roles / Domains"}
                      </span>
                      {roleList.length > 0 ? (
                        <div className="flex flex-wrap gap-2">
                          {roleList.map((r) => (
                            <span
                              key={r}
                              className={`px-3 py-1 rounded-xl text-xs font-bold border ${
                                isHrProfile
                                  ? "bg-purple-50 text-purple-800 border-purple-200"
                                  : "bg-blue-50 text-blue-800 border-blue-200"
                              }`}
                            >
                              {r}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-slate-400 italic">No specific job role entered</span>
                      )}
                    </div>

                    {/* Row 3: Qualification, Vacancies, Exp, Salary, College, Follow-up */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                      <div className="bg-amber-50/50 p-3.5 rounded-xl border border-amber-200/70">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-amber-700 block mb-0.5">
                          🎓 {isHrProfile ? "Expected Qualification" : "Educational Qualification"}
                        </span>
                        <span className="font-bold text-slate-900">{displayQual}</span>
                      </div>

                      {displayVacancies && (
                        <div className="bg-purple-50/60 p-3.5 rounded-xl border border-purple-200/70">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-purple-700 block mb-0.5">
                            👥 No. of Vacancies
                          </span>
                          <span className="font-bold text-slate-900">{displayVacancies}</span>
                        </div>
                      )}

                      {displayExp && (
                        <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200/80">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-0.5">
                            ⏳ {isHrProfile ? "Experience Needed" : "Work Experience"}
                          </span>
                          <span className="font-bold text-slate-900">{displayExp}</span>
                        </div>
                      )}

                      {displaySal && (
                        <div className="bg-emerald-50/60 p-3.5 rounded-xl border border-emerald-200/70">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 block mb-0.5">
                            💰 {isHrProfile ? "Salary Range" : "Expected Salary"}
                          </span>
                          <span className="font-bold text-slate-900">{displaySal}</span>
                        </div>
                      )}

                      {displayCollege && (
                        <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200/80">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-0.5">
                            🏛️ College Name
                          </span>
                          <span className="font-bold text-slate-900">{displayCollege}</span>
                        </div>
                      )}

                      <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200/80">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-0.5">
                          📅 Next Follow-up
                        </span>
                        <span className="font-bold text-[#142B52]">{displayFollowUp}</span>
                      </div>
                    </div>

                    {/* Row 4: Admin-Configured Custom Fields (if any) */}
                    {customPairs.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        {customPairs.map((cp, i) => (
                          <div key={i} className="bg-indigo-50/50 p-3.5 rounded-xl border border-indigo-200/70">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-700 block mb-0.5">
                              {cp.label}
                            </span>
                            <span className="font-bold text-slate-900">{cp.value}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Row 5: Discussion Remarks / Feedback */}
                    <div className="bg-slate-50 p-4 rounded-xl border border-slate-200/80 space-y-1.5">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                        💬 Discussion Remarks / Notes
                      </span>
                      {cleanNotes ? (
                        <p className="text-slate-800 text-xs font-medium leading-relaxed bg-white p-3 rounded-lg border border-slate-200/70">
                          {cleanNotes}
                        </p>
                      ) : isAutoOnly ? (
                        <p className="text-amber-700 text-xs font-semibold italic">
                          Auto-recorded call (no remarks submitted yet)
                        </p>
                      ) : (
                        <p className="text-slate-400 italic">No remarks entered</p>
                      )}
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-[11px] text-slate-500">
                      <span>
                        Enquiry Date: <strong className="text-slate-700">{lead.enquiryDate || "—"}</strong>
                      </span>
                      <span>
                        Total Calls Logged: <strong className="text-slate-900">{mergedCallHistory.length} calls</strong>
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* TAB 2: CALL HISTORY */}
          {activeTab === "calls" && (
            <div className="bg-white rounded-2xl p-6 border border-slate-200/90 shadow-soft space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Telecalling Touchpoint Logs
                  </h3>
                  <p className="text-xs text-slate-500">
                    Audit trail of all telecalling conversations with this student
                  </p>
                </div>
                <button
                  onClick={startSimulatedCall}
                  className="px-3 py-1.5 bg-[#142B52] text-white rounded-lg text-xs font-semibold hover:bg-[#1E3B6E]"
                >
                  + Log Call
                </button>
              </div>

              {mergedCallHistory.length === 0 ? (
                <div className="py-8 text-center text-slate-400 text-xs">
                  No previous call records logged yet. Click &quot;Call Now&quot; to log the first call.
                </div>
              ) : (
                <div className="space-y-3">
                  {mergedCallHistory.map((call) => (
                    <div
                      key={call.id}
                      className="p-4 rounded-xl bg-slate-50 border border-slate-100 space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="w-6 h-6 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold">
                            <PhoneCall className="w-3.5 h-3.5" />
                          </span>
                          <span className="font-bold text-slate-800">
                            {call.callerName}
                          </span>
                          <span className="text-slate-400">• Duration: {call.duration}</span>
                        </div>
                        <span className="text-slate-500 font-medium">
                          {call.callDate} at {call.callTime}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-blue-100 text-[#142B52] font-semibold text-[11px]">
                          {call.outcome}
                        </span>
                      </div>

                      <p className="text-slate-700 bg-white p-2.5 rounded-lg border border-slate-200/60 italic">
                        "{call.remarks}"
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: FOLLOW-UPS */}
          {activeTab === "followups" && (
            <div className="bg-white rounded-2xl p-6 border border-slate-200/90 shadow-soft space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Scheduled Follow-up Reminders
                  </h3>
                  <p className="text-xs text-slate-500">
                    Never miss a promised callback with the prospective student
                  </p>
                </div>
                <button
                  onClick={() => setIsScheduleModalOpen(true)}
                  className="px-3 py-1.5 bg-[#142B52] text-white rounded-lg text-xs font-semibold hover:bg-[#1E3B6E]"
                >
                  + Schedule Callback
                </button>
              </div>

              {lead.nextFollowUpDate && lead.nextFollowUpDate.trim() && lead.nextFollowUpDate !== "-" ? (
                <div className="p-4 rounded-xl border border-amber-200 bg-amber-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-800">
                        Next Follow-up Due
                      </span>
                      <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-bold text-[10px]">
                        Scheduled
                      </span>
                    </div>
                    <p className="text-slate-600 mt-1">
                      Date: <strong className="text-slate-900">{lead.nextFollowUpDate}</strong> at{" "}
                      <strong className="text-slate-900">{lead.nextFollowUpTime || "11:00 AM"}</strong>
                    </p>
                    <p className="text-slate-500 text-[11px] mt-0.5">
                      Assigned Caller: {lead.assignedCaller || "Staff"}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => completeLeadFollowUp(lead.id)}
                      className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Mark Done / Accept</span>
                    </button>
                    <button
                      onClick={() => {
                        setSchedDate(lead.nextFollowUpDate || "");
                        setSchedTime(lead.nextFollowUpTime || "11:00 AM");
                        setIsScheduleModalOpen(true);
                      }}
                      className="px-3 py-1.5 border border-slate-300 bg-white text-slate-700 rounded-lg font-semibold hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      Reschedule
                    </button>
                  </div>
                </div>
              ) : (
                <div className="p-6 rounded-xl border border-emerald-200 bg-emerald-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold shrink-0">
                      <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                    </div>
                    <div>
                      <p className="font-bold text-slate-900 text-sm">All Scheduled Follow-ups Completed</p>
                      <p className="text-slate-500 text-[11px] mt-0.5">
                        No pending callbacks due for {lead.studentName}. Click schedule if you want to set a future reminder.
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      setSchedDate("");
                      setSchedTime("11:00 AM");
                      setIsScheduleModalOpen(true);
                    }}
                    className="px-3.5 py-2 bg-[#142B52] hover:bg-[#1E3B6E] text-white rounded-xl font-bold transition-all shadow-xs shrink-0 cursor-pointer"
                  >
                    + Schedule Next Follow-up
                  </button>
                </div>
              )}
            </div>
          )}

          {/* TAB 4: WHATSAPP MESSAGES */}
          {activeTab === "messages" && (
            <div className="bg-white rounded-2xl border border-slate-200/90 shadow-soft overflow-hidden flex flex-col h-[520px]">
              {/* Chat Header */}
              <div className="px-4 py-3 bg-[#142B52] text-white flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-full bg-emerald-500 text-white flex items-center justify-center font-bold text-xs">
                    WA
                  </div>
                  <div>
                    <p className="text-xs font-bold leading-tight">{lead.studentName}</p>
                    <p className="text-[10px] text-emerald-300 font-mono">{lead.phone}</p>
                  </div>
                </div>
                <span className="text-[10px] bg-white/10 px-2 py-0.5 rounded text-slate-200">
                  Simulated WhatsApp
                </span>
              </div>

              {/* Chat Body */}
              <div className="flex-1 p-4 bg-[#F0F2F5] overflow-y-auto space-y-3">
                {chatMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex ${
                      msg.sender === "caller" ? "justify-end" : "justify-start"
                    }`}
                  >
                    <div
                      className={`max-w-[80%] rounded-2xl px-3.5 py-2 text-xs shadow-xs ${
                        msg.sender === "caller"
                          ? "bg-[#D9FDD3] text-slate-800 rounded-tr-none"
                          : "bg-white text-slate-800 rounded-tl-none border border-slate-100"
                      }`}
                    >
                      <p className="leading-relaxed">{msg.text}</p>
                      <span className="text-[9px] text-slate-400 mt-1 block text-right">
                        {msg.time}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Quick Template pills */}
              <div className="px-3 py-1.5 bg-slate-100 border-t border-slate-200 flex items-center gap-1.5 overflow-x-auto text-[11px]">
                <span className="text-slate-400 font-semibold flex-shrink-0">Quick:</span>
                <button
                  onClick={() =>
                    setChatInput(
                      `Hi ${lead.studentName}, here is the curriculum syllabus and schedule for ${lead.courseInterested}. Let me know if you need any clarification!`
                    )
                  }
                  className="px-2 py-0.5 bg-white border border-slate-200 rounded text-slate-700 whitespace-nowrap hover:bg-slate-50"
                >
                  Send Syllabus
                </button>
                <button
                  onClick={() =>
                    setChatInput(
                      `Namaste ${lead.studentName}, would you like to visit WeGrow Skill Campus tomorrow at 4 PM for a free 1:1 counselling session?`
                    )
                  }
                  className="px-2 py-0.5 bg-white border border-slate-200 rounded text-slate-700 whitespace-nowrap hover:bg-slate-50"
                >
                  Campus Visit Invite
                </button>
              </div>

              {/* Chat Input */}
              <form
                onSubmit={handleSendChatMessage}
                className="p-3 bg-white border-t border-slate-200 flex items-center gap-2"
              >
                <input
                  type="text"
                  placeholder="Type WhatsApp message..."
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  className="flex-1 px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                />
                <button
                  type="submit"
                  className="p-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl transition-colors"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          )}

          {/* TAB 5: NOTES */}
          {activeTab === "notes" && (
            <div className="bg-white rounded-2xl p-6 border border-slate-200/90 shadow-soft space-y-6">
              <div>
                <h3 className="text-sm font-bold text-slate-900 mb-1">
                  Internal Telecaller Notes
                </h3>
                <p className="text-xs text-slate-500 mb-4">
                  Confidential notes visible only to WeGrow counselling staff
                </p>

                <form onSubmit={handleAddNote} className="space-y-2">
                  <textarea
                    rows={3}
                    placeholder="Add an internal observation, objection raised, or negotiation detail..."
                    value={newNote}
                    onChange={(e) => setNewNote(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#142B52]/20 focus:border-[#142B52]"
                  />
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      className="px-4 py-2 bg-[#142B52] hover:bg-[#1E3B6E] text-white rounded-xl text-xs font-bold transition-colors"
                    >
                      Save Internal Note
                    </button>
                  </div>
                </form>
              </div>

              <div className="space-y-3 pt-2 border-t border-slate-100">
                {!lead.notes || lead.notes.length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-4">
                    No notes recorded yet.
                  </p>
                ) : (
                  lead.notes.map((note) => (
                    <div
                      key={note.id}
                      className="p-3.5 rounded-xl bg-slate-50 border border-slate-100 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-bold text-[#142B52]">{note.author}</span>
                        <span className="text-slate-400">{note.timestamp}</span>
                      </div>
                      <p className="text-slate-700 leading-relaxed">{note.content}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right Side: Quick Action Panel - Role Adapted */}
        <div className="space-y-4 min-w-0">
          {isOwnerMD ? (
            /* ================= OWNER / MD: EXECUTIVE AUDIT & DOSSIER SUMMARY ================= */
            <div className="bg-white rounded-2xl p-5 border border-slate-200/90 shadow-soft space-y-4 overflow-hidden">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 min-w-0">
                <h3 className="text-sm font-bold text-slate-900 truncate">
                  Executive Dossier & Audit
                </h3>
                <span className="text-[10px] font-bold bg-[#142B52] text-[#D5A52B] px-2 py-0.5 rounded shrink-0">
                  Read Only
                </span>
              </div>

              {/* Role / Stage Summary */}
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200/80 space-y-2 text-xs min-w-0">
                <div className="flex items-start justify-between gap-2 min-w-0">
                  <span className="text-slate-500 font-medium shrink-0">Role / Hiring For:</span>
                  <span className="font-bold text-slate-800 text-right break-words min-w-0">
                    {lead.courseInterested || "—"}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 min-w-0">
                  <span className="text-slate-500 font-medium shrink-0">Current Stage:</span>
                  <span className="font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 text-[11px] truncate max-w-[60%]">
                    {lead.status}
                  </span>
                </div>
              </div>

              {/* Telecalling Activity Audit */}
              <div className="space-y-2 text-xs min-w-0">
                <span className="font-bold text-slate-700 block">Touchpoint Audit</span>
                <div className="grid grid-cols-2 gap-2 text-center">
                  <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-100 min-w-0">
                    <span className="text-base font-bold text-slate-900 block font-mono">
                      {mergedCallHistory.length}
                    </span>
                    <span className="text-[10px] text-slate-500 block truncate">Calls Logged</span>
                  </div>
                  <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-100 min-w-0">
                    <span className="text-base font-bold text-slate-900 block font-mono">
                      {chatMessages.length}
                    </span>
                    <span className="text-[10px] text-slate-500 block truncate">WhatsApp</span>
                  </div>
                </div>
              </div>

              {/* Floor Protocol Notice */}
              <div className="bg-blue-50/70 p-3 rounded-xl border border-blue-100 text-[11px] text-blue-900 leading-relaxed break-words">
                <p className="font-semibold mb-0.5">Jobz Floor Protocol:</p>
                Direct telecalling, stage updates, and follow-up executions are assigned to telecaller <strong className="font-bold text-[#142B52]">{lead.assignedCaller}</strong>.
              </div>

              {/* Export Button for MD */}
              <button
                onClick={() => {
                  addToast(`Exported profile summary for ${lead.studentName}.`, "success");
                }}
                className="w-full py-2.5 px-3 bg-[#142B52] hover:bg-[#1E3B6E] text-white rounded-xl text-xs font-bold transition-all shadow-sm flex items-center justify-center gap-2"
              >
                <FileText className="w-4 h-4 text-[#D5A52B] shrink-0" />
                <span className="truncate">Export Profile Summary (PDF)</span>
              </button>
            </div>
          ) : (
            /* ================= TELECALLING TEAM & STAFF OPERATIONAL CONTROLS ================= */
            <div className="bg-white rounded-2xl p-5 border border-slate-200/90 shadow-soft space-y-5">
              <h3 className="text-sm font-bold text-slate-900 pb-3 border-b border-slate-100">
                Lead Workflow Controls
              </h3>

              {/* Change Status */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Change Pipeline Status
                </label>
                <select
                  value={lead.status}
                  onChange={(e) =>
                    updateLeadStatus(
                      lead.id,
                      e.target.value as LeadStatus,
                      e.target.value as PipelineStage
                    )
                  }
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#142B52]/20 focus:border-[#142B52]"
                >
                  <option value="New">New</option>
                  <option value="Contacted">Contacted</option>
                  <option value="Interested">Interested</option>
                  <option value="Busy">Busy</option>
                  <option value="Call Later">Call Later</option>
                  <option value="Not Interested">Not Interested</option>
                  <option value="Counselling Scheduled">Counselling Scheduled</option>
                  <option value="Visited Campus">Visited Campus</option>
                  <option value="Admitted">Admitted</option>
                  <option value="Lost">Lost</option>
                </select>
              </div>

              {/* Assign Caller */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Assign Telecaller
                </label>
                <select
                  value={lead.assignedCaller}
                  onChange={(e) => assignCaller(lead.id, e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#142B52]/20 focus:border-[#142B52]"
                >
                  {telecallers.map((t) => (
                    <option key={t.id} value={t.name}>
                      {t.name} ({t.role})
                    </option>
                  ))}
                </select>
              </div>

              {/* Quick Action Buttons */}
              <div className="pt-2 space-y-2">
                <a
                  href={`https://wa.me/91${lead.phone.replace(/\D/g, "").slice(-10)}?text=${encodeURIComponent(
                    `Hello ${lead.studentName}, greeting from Wegrow Academy.`
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full flex items-center justify-center gap-2 py-2.5 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all shadow-sm cursor-pointer"
                >
                  <MessageSquare className="w-4 h-4 text-emerald-200" />
                  <span>Chat on WhatsApp</span>
                </a>

                <button
                  onClick={() => setIsScheduleModalOpen(true)}
                  className="w-full flex items-center justify-center gap-2 py-2.5 px-3 border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-xl text-xs font-semibold transition-colors"
                >
                  <Calendar className="w-4 h-4 text-slate-500" />
                  <span>Reschedule Follow-up</span>
                </button>
              </div>
            </div>
          )}

          {/* Telecaller Assigned Card */}
          <div className="bg-[#142B52] text-white rounded-2xl p-5 shadow-card">
            <span className="text-[10px] font-bold text-[#D5A52B] uppercase tracking-wider block mb-2">
              Assigned Telecaller
            </span>
            <div className="flex items-center gap-3">
              <img
                src="https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=150&auto=format&fit=crop&q=80"
                alt={lead.assignedCaller}
                className="w-10 h-10 rounded-full object-cover ring-2 ring-[#D5A52B]"
              />
              <div>
                <p className="text-xs font-bold text-white">{lead.assignedCaller}</p>
                <p className="text-[11px] text-slate-300">WeGrow Jobz Team</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Simulated Call Modal */}
      {isCallingModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-150">
            {/* Call Header */}
            <div className="bg-[#142B52] text-white p-6 text-center relative overflow-hidden">
              <div className="absolute top-3 right-3">
                <button
                  onClick={() => setIsCallingModalOpen(false)}
                  className="text-slate-400 hover:text-white"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Pulse Avatar */}
              <div className="w-16 h-16 rounded-full bg-gradient-to-tr from-[#D5A52B] to-[#FAF1D6] text-[#142B52] font-extrabold text-2xl flex items-center justify-center mx-auto mb-3 shadow-lg calling-pulse">
                {lead.studentName.charAt(0)}
              </div>

              <h3 className="text-base font-bold text-white">{lead.studentName}</h3>
              <p className="text-xs text-slate-300 font-mono mt-0.5">{lead.phone}</p>
              <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-500/20 text-emerald-300 rounded-full text-xs font-bold mt-2">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                <span>Call in progress (Demo: 01m 24s)</span>
              </div>
            </div>

            {/* Call Control Simulation Buttons */}
            <div className="p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-around">
              <button
                onClick={() => setIsCallMuted(!isCallMuted)}
                className={`p-3 rounded-full transition-colors ${
                  isCallMuted ? "bg-rose-100 text-rose-600" : "bg-white text-slate-700 hover:bg-slate-100"
                }`}
                title="Mute / Unmute"
              >
                {isCallMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
              </button>
              <button
                onClick={() => setIsSpeakerOn(!isSpeakerOn)}
                className={`p-3 rounded-full transition-colors ${
                  isSpeakerOn ? "bg-blue-100 text-[#142B52]" : "bg-white text-slate-700"
                }`}
                title="Speaker"
              >
                <Volume2 className="w-5 h-5" />
              </button>
              <button
                onClick={() => setCallOutcome("Interested")}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-full text-xs font-bold shadow-md"
              >
                End Call
              </button>
            </div>

            {/* Post-Call Outcome Form */}
            <div className="p-5 space-y-3 text-xs">
              <h4 className="font-bold text-slate-900">Log Call Result & Next Steps</h4>

              <div>
                <label className="block text-slate-700 font-semibold mb-1">
                  Call Outcome
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    "Interested",
                    "Busy",
                    "Call Later",
                    "Not Interested",
                    "Counselling Scheduled",
                    "Admitted",
                  ].map((outcome) => (
                    <button
                      type="button"
                      key={outcome}
                      onClick={() => setCallOutcome(outcome)}
                      className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold border transition-all ${
                        callOutcome === outcome
                          ? "bg-[#142B52] text-white border-[#142B52]"
                          : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                      }`}
                    >
                      {outcome}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-slate-700 font-semibold mb-1">
                  Remarks / Summary
                </label>
                <textarea
                  rows={2}
                  placeholder="e.g. Student interested in weekend Full Stack batch..."
                  value={callRemarks}
                  onChange={(e) => setCallRemarks(e.target.value)}
                  className="w-full px-3 py-2 border rounded-xl"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-slate-700 font-semibold mb-1">
                    Next Follow-up Date
                  </label>
                  <input
                    type="date"
                    value={followUpDate}
                    onChange={(e) => setFollowUpDate(e.target.value)}
                    className="w-full px-2 py-1.5 border rounded-lg text-xs"
                  />
                </div>
                <div>
                  <label className="block text-slate-700 font-semibold mb-1">
                    Follow-up Time
                  </label>
                  <input
                    type="text"
                    value={followUpTime}
                    onChange={(e) => setFollowUpTime(e.target.value)}
                    className="w-full px-2 py-1.5 border rounded-lg text-xs"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t">
                <button
                  type="button"
                  onClick={() => setIsCallingModalOpen(false)}
                  className="px-3 py-1.5 border rounded-lg text-slate-600 hover:bg-slate-100"
                >
                  Discard
                </button>
                <button
                  type="button"
                  onClick={handleSaveCallResult}
                  className="px-4 py-1.5 bg-[#142B52] hover:bg-[#1E3B6E] text-white rounded-lg font-bold"
                >
                  Save Call Record
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Schedule Follow-up Modal */}
      {isScheduleModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 bg-[#142B52] text-white">
              <h3 className="font-bold text-sm">Schedule Follow-up Call</h3>
              <button
                onClick={() => setIsScheduleModalOpen(false)}
                className="text-slate-300 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveSchedule} className="p-6 space-y-4 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Follow-up Date *
                </label>
                <input
                  type="date"
                  required
                  value={schedDate}
                  onChange={(e) => setSchedDate(e.target.value)}
                  className="w-full px-3 py-2 border rounded-xl"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Time Slot
                </label>
                <select
                  value={schedTime}
                  onChange={(e) => setSchedTime(e.target.value)}
                  className="w-full px-3 py-2 border rounded-xl bg-white"
                >
                  <option value="10:00 AM">10:00 AM (Morning)</option>
                  <option value="11:30 AM">11:30 AM (Pre-noon)</option>
                  <option value="02:30 PM">02:30 PM (Afternoon)</option>
                  <option value="04:00 PM">04:00 PM (Tea time)</option>
                  <option value="05:30 PM">05:30 PM (Evening)</option>
                  <option value="07:00 PM">07:00 PM (Post-work)</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Discussion Goal / Reminder Note
                </label>
                <textarea
                  rows={2}
                  placeholder="e.g. Check on loan application or campus visit timing..."
                  value={schedRemarks}
                  onChange={(e) => setSchedRemarks(e.target.value)}
                  className="w-full px-3 py-2 border rounded-xl"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t">
                <button
                  type="button"
                  onClick={() => setIsScheduleModalOpen(false)}
                  className="px-3 py-1.5 border rounded-lg text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-[#142B52] hover:bg-[#1E3B6E] text-white rounded-lg font-bold"
                >
                  Confirm Schedule
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Log Call Modal */}
      <LogCallModal
        isOpen={isLogCallModalOpen}
        onClose={() => setIsLogCallModalOpen(false)}
        lead={lead}
      />
    </div>
  );
}

