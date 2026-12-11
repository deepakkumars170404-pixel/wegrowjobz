"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  PhoneCall,
  Users2,
  Clock,
  Award,
  TrendingUp,
  RefreshCw,
  Filter,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useCRM } from "@/context/CRMContext";
import { getLeadCategory, isOfficeInternalNumber, LeadCategory } from "@/lib/leadCategory";

interface CallRow {
  id: string;
  phone: string;
  caller_name?: string;
  staff?: string;
  telecaller_name?: string;
  duration_seconds: number;
  call_type?: string;
  notes?: string;
  mindset?: string;
  created_at: string;
}

function norm10(p?: string) {
  const d = (p || "").replace(/\D/g, "");
  return d.length > 10 ? d.slice(-10) : d;
}

function getStaff(r: CallRow): "Muthumeena" | "Divya" | "Other" {
  const raw = r.caller_name || r.staff || r.telecaller_name || "";
  if (/muthumeena/i.test(raw)) return "Muthumeena";
  if (/divya/i.test(raw)) return "Divya";
  return "Other";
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

function localDay(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export const PowerBIOwnerDashboard: React.FC = () => {
  const { leads } = useCRM();
  const [calls, setCalls] = useState<CallRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [dateRange, setDateRange] = useState<"today" | "7d" | "30d" | "all">("all");
  const [staffFilter, setStaffFilter] = useState<"All" | "Muthumeena" | "Divya">("All");
  const [deptFilter, setDeptFilter] = useState<"All" | LeadCategory>("All");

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

  const leadDeptMap = useMemo(() => {
    const map = new Map<string, LeadCategory>();
    for (const l of leads) {
      const p = norm10(l.phone);
      if (p) map.set(p, getLeadCategory(l));
    }
    return map;
  }, [leads]);

  const filteredLeads = useMemo(() => {
    return leads.filter((l) => {
      if (staffFilter !== "All" && !(l.assignedCaller || "").toLowerCase().includes(staffFilter.toLowerCase())) {
        return false;
      }
      if (deptFilter !== "All" && getLeadCategory(l) !== deptFilter) return false;
      return true;
    });
  }, [leads, staffFilter, deptFilter]);

  const filteredCalls = useMemo(() => {
    const now = new Date();
    const todayStr = localDay(now.toISOString());
    const d7 = new Date(now);
    d7.setDate(d7.getDate() - 6);
    const d7Str = localDay(d7.toISOString());
    const d30 = new Date(now);
    d30.setDate(d30.getDate() - 29);
    const d30Str = localDay(d30.toISOString());

    return calls.filter((r) => {
      const p = norm10(r.phone);
      if (!p || isOfficeInternalNumber(p)) return false;
      const st = getStaff(r);
      if (staffFilter !== "All" && st !== staffFilter) return false;
      const dept = leadDeptMap.get(p) || "jobz";
      if (deptFilter !== "All" && dept !== deptFilter) return false;

      const day = localDay(r.created_at);
      if (dateRange === "today" && day !== todayStr) return false;
      if (dateRange === "7d" && day < d7Str) return false;
      if (dateRange === "30d" && day < d30Str) return false;
      return true;
    });
  }, [calls, staffFilter, deptFilter, dateRange, leadDeptMap]);

  const kpis = useMemo(() => {
    const totalCalls = filteredCalls.length;
    const attended = filteredCalls.filter((c) => (c.duration_seconds || 0) > 0).length;
    const talkSec = filteredCalls.reduce((s, c) => s + (c.duration_seconds || 0), 0);
    const pickedPct = totalCalls > 0 ? Math.round((attended / totalCalls) * 100) : 0;
    const placed = filteredLeads.filter((l) => l.status === "Shortlisted" || l.status === "Placed").length;
    return {
      totalLeads: filteredLeads.length,
      totalCalls,
      attended,
      pickedPct,
      talkSec,
      placed,
    };
  }, [filteredCalls, filteredLeads]);

  // Chart 1: Daily Call Trend (last 7 active days in filteredCalls)
  const dailyTrend = useMemo(() => {
    const map = new Map<string, { day: string; total: number; attended: number }>();
    for (const c of filteredCalls) {
      const d = localDay(c.created_at);
      const cur = map.get(d) || { day: d, total: 0, attended: 0 };
      cur.total += 1;
      if ((c.duration_seconds || 0) > 0) cur.attended += 1;
      map.set(d, cur);
    }
    return Array.from(map.values())
      .sort((a, b) => a.day.localeCompare(b.day))
      .slice(-7);
  }, [filteredCalls]);

  const maxDaily = useMemo(() => Math.max(1, ...dailyTrend.map((d) => d.total)), [dailyTrend]);

  // Chart 2: Department Split (Donut)
  const deptSplit = useMemo(() => {
    let jobz = 0;
    let dm = 0;
    let tech = 0;
    for (const l of filteredLeads) {
      const cat = getLeadCategory(l);
      if (cat === "digital_marketing") dm++;
      else if (cat === "tech") tech++;
      else jobz++;
    }
    const total = Math.max(1, jobz + dm + tech);
    return { jobz, dm, tech, total };
  }, [filteredLeads]);

  // Chart 3: Call Outcome Breakdown
  const outcomes = useMemo(() => {
    let attended = 0;
    let outCut = 0;
    let inMissed = 0;
    let noForm = 0;
    for (const c of filteredCalls) {
      if ((c.duration_seconds || 0) > 0) {
        attended++;
        if ((c.mindset || "").toLowerCase().includes("no form")) noForm++;
      } else if (isIncoming(c)) {
        inMissed++;
      } else {
        outCut++;
      }
    }
    const maxVal = Math.max(1, attended, outCut, inMissed, noForm);
    return { attended, outCut, inMissed, noForm, maxVal };
  }, [filteredCalls]);

  // Chart 4: Staff Performance
  const staffStats = useMemo(() => {
    return (["Muthumeena", "Divya"] as const).map((name) => {
      const list = filteredCalls.filter((c) => getStaff(c) === name);
      const spoken = list.filter((c) => (c.duration_seconds || 0) > 0).length;
      const talk = list.reduce((s, c) => s + (c.duration_seconds || 0), 0);
      const pct = list.length > 0 ? Math.round((spoken / list.length) * 100) : 0;
      return { name, total: list.length, spoken, talk, pct };
    });
  }, [filteredCalls]);

  const maxStaffCalls = Math.max(1, ...staffStats.map((s) => s.total));

  const donutJobzPct = Math.round((deptSplit.jobz / deptSplit.total) * 100);
  const donutDmPct = Math.round((deptSplit.dm / deptSplit.total) * 100);

  return (
    <div className="space-y-5">
      {/* Power BI Slicer Bar */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <div className="p-2 rounded-xl bg-indigo-50 text-indigo-600">
            <BarChart3 className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">Executive Analytics</h2>
            <p className="text-[11px] text-slate-500">Power BI Live View • Office numbers excluded</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Filter className="w-3.5 h-3.5 text-slate-400" />
          {(["today", "7d", "30d", "all"] as const).map((r) => (
            <button
              key={r}
              onClick={() => setDateRange(r)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold ${
                dateRange === r ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {r === "today" ? "Today" : r === "7d" ? "7 Days" : r === "30d" ? "30 Days" : "All"}
            </button>
          ))}

          <span className="text-slate-300">|</span>

          {(["All", "Muthumeena", "Divya"] as const).map((s) => (
            <button
              key={s}
              onClick={() => setStaffFilter(s)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold ${
                staffFilter === s ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {s}
            </button>
          ))}

          <span className="text-slate-300">|</span>

          {(["All", "jobz", "digital_marketing", "tech"] as const).map((d) => (
            <button
              key={d}
              onClick={() => setDeptFilter(d)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold ${
                deptFilter === d ? "bg-emerald-600 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {d === "All" ? "All" : d === "jobz" ? "Jobz" : d === "digital_marketing" ? "Digital Marketing" : "Tech"}
            </button>
          ))}

          <button
            onClick={fetchCalls}
            className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
            title="Refresh"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* 5 Compact KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between text-slate-400 text-xs font-semibold">
            <span>TOTAL LEADS</span>
            <Users2 className="w-4 h-4 text-indigo-500" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-1">{kpis.totalLeads}</p>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between text-slate-400 text-xs font-semibold">
            <span>TOTAL CALLS</span>
            <PhoneCall className="w-4 h-4 text-blue-500" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-1">{kpis.totalCalls}</p>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between text-slate-400 text-xs font-semibold">
            <span>PICKED RATE</span>
            <TrendingUp className="w-4 h-4 text-emerald-500" />
          </div>
          <p className="text-2xl font-bold text-emerald-600 mt-1">{kpis.pickedPct}%</p>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between text-slate-400 text-xs font-semibold">
            <span>TALK TIME</span>
            <Clock className="w-4 h-4 text-amber-500" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-1">{fmtTalk(kpis.talkSec)}</p>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm col-span-2 md:col-span-1">
          <div className="flex items-center justify-between text-slate-400 text-xs font-semibold">
            <span>PLACED / SHORTLIST</span>
            <Award className="w-4 h-4 text-purple-500" />
          </div>
          <p className="text-2xl font-bold text-purple-600 mt-1">{kpis.placed}</p>
        </div>
      </div>

      {/* 2x2 Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Chart 1: Daily Call Volume Trend */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-bold text-slate-900">Daily Call Volume Trend</h3>
            <div className="flex items-center gap-3 text-[11px] font-semibold">
              <span className="flex items-center gap-1 text-slate-600">
                <span className="w-2.5 h-2.5 rounded-sm bg-slate-200 inline-block" /> Total
              </span>
              <span className="flex items-center gap-1 text-indigo-600">
                <span className="w-2.5 h-2.5 rounded-sm bg-indigo-600 inline-block" /> Attended
              </span>
            </div>
          </div>

          {dailyTrend.length === 0 ? (
            <div className="h-44 flex items-center justify-center text-xs text-slate-400">No call data in range</div>
          ) : (
            <div className="h-44 flex items-end justify-between gap-2 pt-4">
              {dailyTrend.map((d) => {
                const totalH = Math.max(8, Math.round((d.total / maxDaily) * 120));
                const attH = Math.max(4, Math.round((d.attended / maxDaily) * 120));
                return (
                  <div key={d.day} className="flex-1 flex flex-col items-center gap-1.5">
                    <span className="text-[10px] font-bold text-slate-600">{d.total}</span>
                    <div className="w-full max-w-[36px] h-[120px] flex items-end justify-center relative bg-slate-50 rounded-t-lg overflow-hidden">
                      <div style={{ height: `${totalH}px` }} className="w-full bg-slate-200 rounded-t-lg relative flex items-end">
                        <div style={{ height: `${attH}px` }} className="w-full bg-indigo-600 rounded-t-md" />
                      </div>
                    </div>
                    <span className="text-[10px] text-slate-500 font-medium">{d.day.slice(5)}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Chart 2: Department Split (Donut) */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
          <h3 className="text-sm font-bold text-slate-900 mb-4">Lead Category Split</h3>
          <div className="flex items-center justify-around gap-6 h-44">
            <div
              className="w-32 h-32 rounded-full relative flex items-center justify-center shrink-0"
              style={{
                background: `conic-gradient(#4f46e5 0% ${donutJobzPct}%, #f59e0b ${donutJobzPct}% ${donutJobzPct + donutDmPct}%, #10b981 ${donutJobzPct + donutDmPct}% 100%)`,
              }}
            >
              <div className="w-20 h-20 rounded-full bg-white flex flex-col items-center justify-center">
                <span className="text-lg font-bold text-slate-900">{filteredLeads.length}</span>
                <span className="text-[10px] text-slate-400 font-semibold">LEADS</span>
              </div>
            </div>

            <div className="space-y-2.5 text-xs flex-1 max-w-[200px]">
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

        {/* Chart 3: Call Outcome Breakdown */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
          <h3 className="text-sm font-bold text-slate-900 mb-4">Call Outcome Breakdown</h3>
          <div className="space-y-3.5">
            {[
              { label: "Attended (Spoken)", val: outcomes.attended, color: "bg-emerald-500" },
              { label: "Outgoing Cut (0s)", val: outcomes.outCut, color: "bg-amber-500" },
              { label: "Incoming Missed (0s)", val: outcomes.inMissed, color: "bg-rose-500" },
              { label: "No Form Submitted", val: outcomes.noForm, color: "bg-slate-400" },
            ].map((item) => (
              <div key={item.label} className="space-y-1">
                <div className="flex justify-between text-xs font-semibold">
                  <span className="text-slate-600">{item.label}</span>
                  <span className="text-slate-900">{item.val}</span>
                </div>
                <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className={`h-full ${item.color} rounded-full`}
                    style={{ width: `${Math.round((item.val / outcomes.maxVal) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Chart 4: Staff Performance Comparison */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
          <h3 className="text-sm font-bold text-slate-900 mb-4">Staff Performance Comparison</h3>
          <div className="space-y-5">
            {staffStats.map((s) => (
              <div key={s.name} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-800">{s.name}</span>
                  <span className="text-slate-500 font-semibold">
                    {s.spoken}/{s.total} spoken ({s.pct}%) • {fmtTalk(s.talk)}
                  </span>
                </div>
                <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden flex">
                  <div
                    className="h-full bg-indigo-600 rounded-l-full"
                    style={{ width: `${Math.round((s.spoken / maxStaffCalls) * 100)}%` }}
                  />
                  <div
                    className="h-full bg-indigo-200"
                    style={{ width: `${Math.round(((s.total - s.spoken) / maxStaffCalls) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
