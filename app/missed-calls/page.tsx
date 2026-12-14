"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  PhoneMissed,
  PhoneOff,
  PhoneIncoming,
  PhoneOutgoing,
  Download,
  Send,
  Search,
  RefreshCw,
  CheckCircle2,
  Clock,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { isOfficeInternalNumber } from "@/lib/leadCategory";

interface CallRow {
  id: string;
  phone: string;
  candidate_name?: string;
  caller_name?: string;
  staff?: string;
  telecaller_name?: string;
  duration_seconds: number;
  call_type?: string;
  notes?: string;
  remarks?: string;
  call_date?: string;
  call_time?: string;
  from_time?: string;
  created_at: string;
}

function normalizePhone10(phone: string | undefined): string {
  const digits = (phone || "").replace(/\D/g, "");
  return digits.length > 10 ? digits.slice(-10) : digits;
}

function getStaffName(row: CallRow): string {
  const raw = row.caller_name || row.staff || row.telecaller_name || "";
  if (/muthumeena/i.test(raw)) return "Muthumeena";
  if (/divya/i.test(raw)) return "Divya";
  return raw || "Unknown";
}

function isIncomingMissed(row: CallRow): boolean {
  const ct = (row.call_type || "").toUpperCase();
  const notes = (row.notes || "").toUpperCase();
  return ct.includes("INCOMING") || ct.includes("MISSED") || notes.includes("INCOMING") || notes.includes("MISSED_CALL");
}

function formatLocalDate(iso: string): string {
  const d = new Date(iso);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatLocalTime(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

export default function MissedCallsPage() {
  const [calls, setCalls] = useState<CallRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [dateFilter, setDateFilter] = useState<"today" | "yesterday" | "all" | "custom">("today");
  const [customDate, setCustomDate] = useState(() => formatLocalDate(new Date().toISOString()));
  const [staffFilter, setStaffFilter] = useState<"All" | "Muthumeena" | "Divya">("All");
  const [activeTab, setActiveTab] = useState<"outgoing_cut" | "incoming_missed">("outgoing_cut");
  const [dedupeAndHideSpoken, setDedupeAndHideSpoken] = useState(true);
  const [search, setSearch] = useState("");
  const [pushing, setPushing] = useState(false);
  const [pushStatus, setPushStatus] = useState<string | null>(null);

  const fetchCalls = async () => {
    if (!supabase) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("jobz_calls")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(1000);
      if (!error && data) {
        setCalls(data as CallRow[]);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCalls();
  }, []);

  const todayStr = useMemo(() => formatLocalDate(new Date().toISOString()), []);
  const yesterdayStr = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return formatLocalDate(d.toISOString());
  }, []);

  const spokenPhoneSet = useMemo(() => {
    const set = new Set<string>();
    for (const r of calls) {
      if ((r.duration_seconds || 0) > 0) {
        const p = normalizePhone10(r.phone);
        if (p) set.add(p);
      }
    }
    return set;
  }, [calls]);

  const filteredCalls = useMemo(() => {
    const clean = calls.filter((r) => {
      const p = normalizePhone10(r.phone);
      if (!p || isOfficeInternalNumber(p)) return false;
      if ((r.duration_seconds || 0) !== 0) return false;

      const staff = getStaffName(r);
      if (staffFilter !== "All" && staff !== staffFilter) return false;

      const rowDate = formatLocalDate(r.created_at);
      if (dateFilter === "today" && rowDate !== todayStr) return false;
      if (dateFilter === "yesterday" && rowDate !== yesterdayStr) return false;
      if (dateFilter === "custom" && rowDate !== customDate) return false;

      const incoming = isIncomingMissed(r);
      if (activeTab === "incoming_missed" && !incoming) return false;
      if (activeTab === "outgoing_cut" && incoming) return false;

      if (dedupeAndHideSpoken && spokenPhoneSet.has(p)) return false;

      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const name = (r.candidate_name || "").toLowerCase();
        if (!p.includes(q) && !name.includes(q) && !staff.toLowerCase().includes(q)) return false;
      }
      return true;
    });

    if (!dedupeAndHideSpoken) {
      return clean.map((r) => ({ ...r, attempts: 1, normPhone: normalizePhone10(r.phone) }));
    }

    // Deduplicate same-call rows (auto-recorded + manual save) before counting attempts
    const uniqueCallSigs = new Set<string>();
    const dedupedRaw: CallRow[] = [];
    for (const r of clean) {
      const p = normalizePhone10(r.phone);
      const t = String(r.call_time || r.from_time || "").replace(/[^0-9a-zA-Z]/g, "").toLowerCase();
      const d = (r.call_date || formatLocalDate(r.created_at)).trim();
      const sig = t ? `${p}_${d}_${t}` : "";
      if (sig && uniqueCallSigs.has(sig)) continue;
      if (sig) uniqueCallSigs.add(sig);
      dedupedRaw.push(r);
    }

    const map = new Map<string, CallRow & { attempts: number; normPhone: string }>();
    for (const r of dedupedRaw) {
      const p = normalizePhone10(r.phone);
      const existing = map.get(p);
      if (existing) {
        existing.attempts += 1;
      } else {
        map.set(p, { ...r, attempts: 1, normPhone: p });
      }
    }
    return Array.from(map.values());
  }, [calls, staffFilter, dateFilter, customDate, todayStr, yesterdayStr, activeTab, dedupeAndHideSpoken, spokenPhoneSet, search]);

  const counts = useMemo(() => {
    let outCount = 0;
    let inCount = 0;
    const outSet = new Set<string>();
    const inSet = new Set<string>();

    for (const r of calls) {
      const p = normalizePhone10(r.phone);
      if (!p || isOfficeInternalNumber(p)) continue;
      if ((r.duration_seconds || 0) !== 0) continue;
      const staff = getStaffName(r);
      if (staffFilter !== "All" && staff !== staffFilter) continue;
      const rowDate = formatLocalDate(r.created_at);
      if (dateFilter === "today" && rowDate !== todayStr) continue;
      if (dateFilter === "yesterday" && rowDate !== yesterdayStr) continue;
      if (dateFilter === "custom" && rowDate !== customDate) continue;
      if (dedupeAndHideSpoken && spokenPhoneSet.has(p)) continue;

      if (isIncomingMissed(r)) {
        if (dedupeAndHideSpoken) inSet.add(p);
        else inCount++;
      } else {
        if (dedupeAndHideSpoken) outSet.add(p);
        else outCount++;
      }
    }
    return {
      outgoingCut: dedupeAndHideSpoken ? outSet.size : outCount,
      incomingMissed: dedupeAndHideSpoken ? inSet.size : inCount,
    };
  }, [calls, staffFilter, dateFilter, customDate, todayStr, yesterdayStr, dedupeAndHideSpoken, spokenPhoneSet]);

  const handleExportCSV = () => {
    const header = "Phone,Name,Staff,Type,Attempts,Last Call Time\n";
    const rows = filteredCalls
      .map((r) => {
        const typeLabel = isIncomingMissed(r) ? "Incoming Missed" : "Outgoing Not Answered";
        return `"${r.normPhone}","${(r.candidate_name || "Unknown").replace(/"/g, '""')}","${getStaffName(r)}","${typeLabel}",${r.attempts},"${formatLocalTime(r.created_at)}"`;
      })
      .join("\n");
    const blob = new Blob([header + rows], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `missed_unanswered_${dateFilter}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handlePushToQueue = async (targetStaff: "Muthumeena" | "Divya") => {
    if (!supabase || filteredCalls.length === 0) return;
    setPushing(true);
    setPushStatus(null);
    try {
      const payload = filteredCalls.map((r, idx) => ({
        name: r.candidate_name && r.candidate_name !== "Unknown" ? r.candidate_name : `Follow-up ${idx + 1}`,
        phone: r.normPhone,
        role: "Jobz Lead",
        assigned_to: targetStaff,
        status: "Pending",
      }));
      const { error } = await supabase.from("jobz_candidates").insert(payload);
      if (error) {
        setPushStatus(`Error: ${error.message}`);
      } else {
        setPushStatus(`${payload.length} numbers pushed to ${targetStaff}'s Calling Queue!`);
      }
    } finally {
      setPushing(false);
    }
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-rose-50 text-rose-600">
              <PhoneMissed className="w-5 h-5" />
            </div>
            <h1 className="text-xl font-bold text-slate-900">Missed & Unanswered Calls</h1>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Opposite person edukkaatha outgoing calls & staff attend pannaatha incoming calls (Office numbers excluded)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={fetchCalls}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <button
            onClick={handleExportCSV}
            disabled={filteredCalls.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV ({filteredCalls.length})
          </button>
          <button
            onClick={() => handlePushToQueue(staffFilter === "Divya" ? "Divya" : "Muthumeena")}
            disabled={pushing || filteredCalls.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            Push to {staffFilter === "Divya" ? "Divya" : "Muthumeena"} Queue
          </button>
        </div>
      </div>

      {pushStatus && (
        <div className="flex items-center gap-2 px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          {pushStatus}
        </div>
      )}

      {/* Tabs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <button
          onClick={() => setActiveTab("outgoing_cut")}
          className={`flex items-center justify-between p-4 rounded-2xl border text-left transition-all ${
            activeTab === "outgoing_cut"
              ? "bg-amber-50/70 border-amber-300 shadow-sm"
              : "bg-white border-slate-200 hover:bg-slate-50"
          }`}
        >
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-amber-100 text-amber-700">
              <PhoneOutgoing className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase">Outgoing — Opposite Not Answered</p>
              <p className="text-2xl font-bold text-slate-900 mt-0.5">{counts.outgoingCut}</p>
            </div>
          </div>
          <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-amber-100 text-amber-800">0s Cut</span>
        </button>

        <button
          onClick={() => setActiveTab("incoming_missed")}
          className={`flex items-center justify-between p-4 rounded-2xl border text-left transition-all ${
            activeTab === "incoming_missed"
              ? "bg-rose-50/70 border-rose-300 shadow-sm"
              : "bg-white border-slate-200 hover:bg-slate-50"
          }`}
        >
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-rose-100 text-rose-700">
              <PhoneIncoming className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase">Incoming — Staff Missed</p>
              <p className="text-2xl font-bold text-slate-900 mt-0.5">{counts.incomingMissed}</p>
            </div>
          </div>
          <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-rose-100 text-rose-800">Missed</span>
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-500">Date:</span>
            {(["today", "yesterday", "all"] as const).map((d) => (
              <button
                key={d}
                onClick={() => setDateFilter(d)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize ${
                  dateFilter === d ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {d === "all" ? "All Dates" : d}
              </button>
            ))}
            <input
              type="date"
              value={customDate}
              onChange={(e) => {
                setCustomDate(e.target.value);
                setDateFilter("custom");
              }}
              className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs text-slate-700"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-500">Staff:</span>
            {(["All", "Muthumeena", "Divya"] as const).map((s) => (
              <button
                key={s}
                onClick={() => setStaffFilter(s)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                  staffFilter === s ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {s === "All" ? "All Staff" : s}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search phone number or staff..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={dedupeAndHideSpoken}
              onChange={(e) => setDedupeAndHideSpoken(e.target.checked)}
              className="rounded border-slate-300 text-indigo-600"
            />
            Unique numbers only & hide already spoken
          </label>
        </div>
      </div>

      {/* List */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-sm text-slate-500">Loading missed & unanswered calls...</div>
        ) : filteredCalls.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <PhoneOff className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-semibold text-slate-600">No calls found for this filter</p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredCalls.map((r) => (
              <div key={r.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70">
                <div className="flex items-center gap-3">
                  <div
                    className={`p-2 rounded-xl ${
                      isIncomingMissed(r) ? "bg-rose-50 text-rose-600" : "bg-amber-50 text-amber-600"
                    }`}
                  >
                    {isIncomingMissed(r) ? <PhoneIncoming className="w-4 h-4" /> : <PhoneOutgoing className="w-4 h-4" />}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-slate-900">{r.normPhone}</span>
                      {r.attempts > 1 && (
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                          {r.attempts}x attempts
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500">
                      {r.candidate_name || "Unknown"} • Staff: <span className="font-semibold text-slate-700">{getStaffName(r)}</span>
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3 text-xs text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    {formatLocalTime(r.created_at)}
                  </span>
                  <span
                    className={`px-2.5 py-1 rounded-full font-semibold ${
                      isIncomingMissed(r) ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-700"
                    }`}
                  >
                    {isIncomingMissed(r) ? "Staff Missed" : "Not Answered (0s)"}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
