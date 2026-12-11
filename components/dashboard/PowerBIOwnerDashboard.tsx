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

export const PowerBIOwnerDashboard: React.FC = () => {
  const { leads } = useCRM();
  const [calls, setCalls] = useState<CallRow[]>([]);
  const [loading, setLoading] = useState(true);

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

  const muthuLeads = useMemo(
    () => leads.filter((l) => (l.assignedCaller || "").toLowerCase().includes("muthumeena")),
    [leads]
  );

  const muthuCalls = useMemo(() => {
    return calls.filter((r) => {
      const p = norm10(r.phone);
      if (!p || isOfficeInternalNumber(p)) return false;
      return isMuthumeena(r);
    });
  }, [calls]);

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

  const callSummary = useMemo(() => {
    let attended = 0;
    let outCut = 0;
    let inMissed = 0;
    let talkSec = 0;
    for (const c of muthuCalls) {
      if ((c.duration_seconds || 0) > 0) {
        attended++;
        talkSec += c.duration_seconds || 0;
      } else if (isIncoming(c)) {
        inMissed++;
      } else {
        outCut++;
      }
    }
    const total = Math.max(1, muthuCalls.length);
    return {
      totalCalls: muthuCalls.length,
      attended,
      outCut,
      inMissed,
      talkSec,
      attPct: Math.round((attended / total) * 100),
      cutPct: Math.round((outCut / total) * 100),
    };
  }, [muthuCalls]);

  const donutJobzPct = Math.round((deptSplit.jobz / deptSplit.total) * 100);
  const donutDmPct = Math.round((deptSplit.dm / deptSplit.total) * 100);

  return (
    <div className="space-y-5">
      {/* Clean Header */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-indigo-50 text-indigo-600">
            <BarChart3 className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">Muthumeena • Executive Analytics</h2>
            <p className="text-[11px] text-slate-500">Live CRM Overview • Office numbers excluded</p>
          </div>
        </div>
        <button
          onClick={fetchCalls}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {/* 2 Clean Donut Views */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Donut 1: Lead Category Split */}
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
          <h3 className="text-sm font-bold text-slate-900 mb-5">Muthumeena — Lead Category Split</h3>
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
          <h3 className="text-sm font-bold text-slate-900 mb-5">Muthumeena — Call Outcome Split</h3>
          <div className="flex items-center justify-around gap-6">
            <div
              className="w-36 h-36 rounded-full relative flex items-center justify-center shrink-0"
              style={{
                background: `conic-gradient(#10b981 0% ${callSummary.attPct}%, #f59e0b ${callSummary.attPct}% ${callSummary.attPct + callSummary.cutPct}%, #f43f5e ${callSummary.attPct + callSummary.cutPct}% 100%)`,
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
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500" /> Outgoing Cut
                </span>
                <span className="font-bold text-slate-900">{callSummary.outCut}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 font-semibold text-slate-700">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500" /> Incoming Missed
                </span>
                <span className="font-bold text-slate-900">{callSummary.inMissed}</span>
              </div>
              <div className="pt-1 border-t border-slate-100 flex items-center justify-between">
                <span className="font-semibold text-slate-500">Total Talk Time</span>
                <span className="font-bold text-indigo-600">{fmtTalk(callSummary.talkSec)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
