"use client";

import React, { useEffect, useMemo, useState } from "react";
import { BarChart3, RefreshCw } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useCRM } from "@/context/CRMContext";
import { getLeadCategory, isOfficeInternalNumber } from "@/lib/leadCategory";

interface CallRow {
  id: string;
  phone: string;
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

function norm10(p?: string) {
  const d = (p || "").replace(/\D/g, "");
  return d.length > 10 ? d.slice(-10) : d;
}

function isMuthumeena(r: CallRow): boolean {
  const raw = r.caller_name || r.staff || r.telecaller_name || "";
  return /muthumeena/i.test(raw);
}

function isIncoming(r: CallRow): boolean {
  const ct = (r.call_type || "").toUpperCase();
  const n = (r.notes || "").toUpperCase();
  return ct.includes("INCOMING") || ct.includes("MISSED") || n.includes("INCOMING") || n.includes("MISSED_CALL");
}

function fmtTalk(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function getCallDateKey(c: CallRow): string {
  const cd = (c.call_date || "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(cd)) return cd;
  const d = new Date(c.created_at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function getCurrentMonthKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function formatMonthLabel(ym: string): string {
  return new Date(`${ym}-01T00:00:00`).toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
  });
}

export const PowerBIOwnerDashboard: React.FC = () => {
  const { leads } = useCRM();
  const [calls, setCalls] = useState<CallRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedMonth, setSelectedMonth] = useState<string>(() => getCurrentMonthKey());
  const [selectedStaff, setSelectedStaff] = useState<"All Staff" | "Muthumeena" | "Divya">("All Staff");

  const fetchCalls = async () => {
    if (!supabase) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const { data } = await supabase
        .from("jobz_calls")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(1000);
      if (data) setCalls(data as CallRow[]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCalls();
  }, []);

  const muthuLeads = useMemo(() => {
    if (selectedStaff === "All Staff") {
      return leads.filter((l) => /muthumeena|divya/i.test(l.assignedCaller || ""));
    }
    return leads.filter((l) => (l.assignedCaller || "").toLowerCase().includes(selectedStaff.toLowerCase()));
  }, [leads, selectedStaff]);

  const muthuCalls = useMemo(() => {
    const sorted = [...calls].sort((a, b) => {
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
    const seenIds = new Set<string>();
    const keptByPhoneDate = new Map<string, number[]>();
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
    const out: CallRow[] = [];

    for (const r of sorted) {
      const p = norm10(r.phone);
      if (!p || isOfficeInternalNumber(p)) continue;
      const rawStaff = r.caller_name || r.staff || r.telecaller_name || "";
      if (selectedStaff === "All Staff") {
        if (!/muthumeena|divya/i.test(rawStaff)) continue;
      } else {
        if (!rawStaff.toLowerCase().includes(selectedStaff.toLowerCase())) continue;
      }

      const idKey = r.id || `${p}_${r.call_date}_${r.call_time}_${r.duration_seconds || 0}`;
      if (seenIds.has(idKey)) continue;
      const cDate = String(r.call_date || "").trim();
      const clkSec = parseClockSec(r.call_time || r.from_time);
      if (cDate && clkSec !== null) {
        const pdKey = `${p}_${cDate}`;
        const list = keptByPhoneDate.get(pdKey) || [];
        if (list.some((s) => Math.abs(s - clkSec) <= 120)) continue;
        list.push(clkSec);
        keptByPhoneDate.set(pdKey, list);
      }
      seenIds.add(idKey);
      out.push(r);
    }
    return out;
  }, [calls, selectedStaff]);

  const deptSplit = useMemo(() => {
    let jobz = 0;
    let dm = 0;
    let tech = 0;
    for (const l of muthuLeads) {
      const cat = getLeadCategory(l);
      if (cat === "digital_marketing") dm++;
      else if (cat === "tech") tech++;
      else jobz++;
    }
    const total = Math.max(1, jobz + dm + tech);
    return { jobz, dm, tech, total };
  }, [muthuLeads]);

  const availableMonths = useMemo(() => {
    const set = new Set<string>([getCurrentMonthKey()]);
    for (const c of muthuCalls) {
      set.add(getCallDateKey(c).slice(0, 7));
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [muthuCalls]);

  const muthuMonthCalls = useMemo(() => {
    return muthuCalls.filter((c) => getCallDateKey(c).startsWith(selectedMonth));
  }, [muthuCalls, selectedMonth]);

  const callSummary = useMemo(() => {
    let attended = 0;
    let outCut = 0;
    let inMissed = 0;
    let talkSec = 0;
    for (const c of muthuMonthCalls) {
      if ((c.duration_seconds || 0) > 0) {
        attended++;
        talkSec += c.duration_seconds || 0;
      } else if (isIncoming(c)) {
        inMissed++;
      } else {
        outCut++;
      }
    }
    const total = Math.max(1, muthuMonthCalls.length);
    return {
      totalCalls: muthuMonthCalls.length,
      attended,
      outCut,
      inMissed,
      talkSec,
      attPct: muthuMonthCalls.length > 0 ? Math.round((attended / total) * 100) : 0,
      cutPct: muthuMonthCalls.length > 0 ? Math.round((outCut / total) * 100) : 0,
    };
  }, [muthuMonthCalls]);

  const dayWiseSplit = useMemo(() => {
    const map = new Map<
      string,
      { date: string; total: number; attended: number; outCut: number; inMissed: number; talkSec: number }
    >();
    for (const c of muthuMonthCalls) {
      const key = getCallDateKey(c);
      const cur = map.get(key) || { date: key, total: 0, attended: 0, outCut: 0, inMissed: 0, talkSec: 0 };
      cur.total += 1;
      if ((c.duration_seconds || 0) > 0) {
        cur.attended += 1;
        cur.talkSec += c.duration_seconds || 0;
      } else if (isIncoming(c)) {
        cur.inMissed += 1;
      } else {
        cur.outCut += 1;
      }
      map.set(key, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.date.localeCompare(a.date));
  }, [muthuMonthCalls]);

  const donutJobzPct = Math.round((deptSplit.jobz / deptSplit.total) * 100);
  const donutDmPct = Math.round((deptSplit.dm / deptSplit.total) * 100);

  return (
    <div className="space-y-5">
      {/* Clean Header + Month Selector */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-indigo-50 text-indigo-600">
            <BarChart3 className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">{selectedStaff} • Executive Analytics</h2>
            <p className="text-[11px] text-slate-500">
              {formatMonthLabel(selectedMonth)} • Fresh monthly tracking (Office numbers excluded)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
            {(["All Staff", "Muthumeena", "Divya"] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setSelectedStaff(st)}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${selectedStaff === st ? "bg-indigo-600 text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
                  }`}
              >
                {st}
              </button>
            ))}
          </div>
          <select
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-800 focus:outline-none"
          >
            {availableMonths.map((m) => (
              <option key={m} value={m}>
                {formatMonthLabel(m)}
              </option>
            ))}
          </select>
          <button
            onClick={fetchCalls}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* 2 Clean Donut Views */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Donut 1: Lead Category Split */}
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
          <h3 className="text-sm font-bold text-slate-900 mb-5">{selectedStaff} — Lead Category Split</h3>
          <div className="flex items-center justify-around gap-6">
            <div
              className="w-36 h-36 rounded-full relative flex items-center justify-center shrink-0"
              style={{
                background: `conic-gradient(#4f46e5 0% ${donutJobzPct}%, #f59e0b ${donutJobzPct}% ${donutJobzPct + donutDmPct}%, #10b981 ${donutJobzPct + donutDmPct}% 100%)`,
              }}
            >
              <div className="w-24 h-24 rounded-full bg-white flex flex-col items-center justify-center">
                <span className="text-xl font-bold text-slate-900">{muthuLeads.length}</span>
                <span className="text-[10px] text-slate-400 font-semibold">LEADS</span>
              </div>
            </div>

            <div className="space-y-3 text-xs flex-1 max-w-[200px]">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 font-semibold text-slate-700">
                  <span className="w-2.5 h-2.5 rounded-full bg-indigo-600" /> Jobz Leads
                </span>
                <span className="font-bold text-slate-900">{deptSplit.jobz}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 font-semibold text-slate-700">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500" /> Digital Marketing
                </span>
                <span className="font-bold text-slate-900">{deptSplit.dm}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 font-semibold text-slate-700">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /> Tech Leads
                </span>
                <span className="font-bold text-slate-900">{deptSplit.tech}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Donut 2: Call Outcome Split */}
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
          <h3 className="text-sm font-bold text-slate-900 mb-5">{selectedStaff} — Call Outcome Split</h3>
          <div className="flex items-center justify-around gap-6">
            <div
              className="w-36 h-36 rounded-full relative flex items-center justify-center shrink-0"
              style={{
                background: `conic-gradient(#10b981 0% ${callSummary.attPct}%, #f59e0b ${callSummary.attPct}% 100%)`,
              }}
            >
              <div className="w-24 h-24 rounded-full bg-white flex flex-col items-center justify-center">
                <span className="text-xl font-bold text-slate-900">{callSummary.totalCalls}</span>
                <span className="text-[10px] text-slate-400 font-semibold">CALLS</span>
              </div>
            </div>

            <div className="space-y-3 text-xs flex-1 max-w-[210px]">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 font-semibold text-slate-700">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /> Attended ({callSummary.attPct}%)
                </span>
                <span className="font-bold text-slate-900">{callSummary.attended}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 font-semibold text-slate-700">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500" /> Not Attended
                </span>
                <span className="font-bold text-slate-900">{callSummary.outCut}</span>
              </div>
              <div className="pt-1 border-t border-slate-100 flex items-center justify-between">
                <span className="font-semibold text-slate-500">Total Talk Time</span>
                <span className="font-bold text-indigo-600">{fmtTalk(callSummary.talkSec)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Day-Wise Split Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900">{selectedStaff} — Day-Wise Split</h3>
            <p className="text-[11px] text-slate-500">Daily call counts, attended rate & talk time</p>
          </div>
          <span className="text-xs font-semibold text-slate-500">{dayWiseSplit.length} Days</span>
        </div>

        {dayWiseSplit.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">No day-wise call data found</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-500 uppercase text-[10px] font-bold border-b border-slate-100">
                  <th className="py-3 px-5">Date</th>
                  <th className="py-3 px-4 text-center">Total Calls</th>
                  <th className="py-3 px-4 text-center">Attended</th>
                  <th className="py-3 px-4 text-center">Picked %</th>
                  <th className="py-3 px-4 text-center">Not Attended</th>
                  <th className="py-3 px-5 text-right">Talk Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {dayWiseSplit.map((row) => {
                  const pct = row.total > 0 ? Math.round((row.attended / row.total) * 100) : 0;
                  const prettyDate = new Date(row.date + "T00:00:00").toLocaleDateString("en-IN", {
                    day: "2-digit",
                    month: "short",
                    year: "numeric",
                  });
                  return (
                    <tr key={row.date} className="hover:bg-slate-50/70">
                      <td className="py-3 px-5 font-bold text-slate-900 whitespace-nowrap">{prettyDate}</td>
                      <td className="py-3 px-4 text-center font-bold text-slate-800">{row.total}</td>
                      <td className="py-3 px-4 text-center font-bold text-emerald-600">{row.attended}</td>
                      <td className="py-3 px-4 text-center">
                        <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-bold">
                          {pct}%
                        </span>
                      </td>
                      <td className="py-3 px-4 text-center font-semibold text-amber-600">{row.outCut}</td>
                      <td className="py-3 px-5 text-right font-bold text-indigo-600 whitespace-nowrap">
                        {fmtTalk(row.talkSec)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
