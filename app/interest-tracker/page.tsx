"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Building2,
  Users2,
  CheckCircle2,
  XCircle,
  PhoneCall,
  MessageSquare,
  ExternalLink,
  Search,
  X,
} from "lucide-react";
import { useCRM } from "@/context/CRMContext";
import { cleanPhone10, getProfileType } from "@/lib/leadCategory";
import { supabase } from "@/lib/supabase";
import { Lead } from "@/types";

type BucketKey =
  | "hr_interested"
  | "hr_not_interested"
  | "cand_interested"
  | "cand_not_interested"
  | null;

function classifyInterest(
  lead: Lead,
  phoneSpokenMap: Map<string, boolean>,
  phoneHasAnyCallMap: Map<string, boolean>,
  formInfo?: { role?: string; remarks?: string; mindset?: string; callDate?: string }
): "interested" | "not_interested" | "other" {
  const s = String(lead.status || "").toLowerCase();
  const note = [
    lead.callHistory?.[0]?.remarks,
    lead.notes?.[0]?.content,
    formInfo?.remarks,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  const outcome = String(lead.lastCallOutcome || lead.callHistory?.[0]?.outcome || "").toLowerCase();
  const mindset = [lead.callHistory?.[0]?.mindset, formInfo?.mindset]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  const p10 = cleanPhone10(lead.phone);
  const calls = lead.callHistory || [];
  const hasSpokenLocal = calls.some((c) => (c.durationSeconds || 0) > 0);
  const hasSpokenDb = p10 ? phoneSpokenMap.get(p10) === true : false;
  const hasAnyCallDb = p10 ? phoneHasAnyCallMap.get(p10) === true : false;
  const hasSpoken = hasSpokenLocal || hasSpokenDb;
  const allUnanswered = (calls.length > 0 || hasAnyCallDb) && !hasSpoken;

  // Exclude Call Later from both Interested and Not Interested
  if (s.includes("call later") || mindset.includes("call later") || outcome.includes("call later")) {
    return "other";
  }

  // Explicit Not Interested / Not Hiring / No Position Available
  if (
    s.includes("not interested") ||
    s.includes("not hiring") ||
    s.includes("no position") ||
    s.includes("no vacancy") ||
    s.includes("no opening") ||
    s === "lost" ||
    s === "rejected" ||
    note.includes("not interested") ||
    note.includes("not hiring") ||
    note.includes("no position") ||
    note.includes("no vacancy") ||
    note.includes("no opening") ||
    mindset.includes("not interested") ||
    mindset.includes("not hiring") ||
    mindset.includes("no position")
  ) {
    return "not_interested";
  }

  // Never mark unanswered / not answered / didn't pick / missed / wrong number / no-form calls as Interested
  if (
    allUnanswered ||
    s.includes("not answered") ||
    s.includes("not attended") ||
    s.includes("missed") ||
    s.includes("dont pick") ||
    s.includes("don't pick") ||
    s.includes("didnt pick") ||
    s.includes("didn't pick") ||
    s.includes("wrong number") ||
    s.includes("invalid") ||
    s.includes("no form") ||
    outcome.includes("not answered") ||
    outcome.includes("not attended") ||
    outcome.includes("missed") ||
    outcome.includes("wrong number") ||
    mindset.includes("not answered") ||
    mindset.includes("wrong number") ||
    mindset.includes("no form") ||
    note.includes("not answered") ||
    note.includes("dont pick") ||
    note.includes("don't pick") ||
    note.includes("didn't pick") ||
    note.includes("wrong number") ||
    note.includes("missed / ringing only")
  ) {
    return "other";
  }

  // Require at least one spoken call (or explicit Requirement Open / Shortlisted / Placed)
  // AND exclude generic/empty form submissions with no interest/vacancy
  if (
    s.includes("requirement open") ||
    s === "shortlisted" ||
    s === "placed" ||
    mindset.includes("requirement open") ||
    note.includes("vacancies:") ||
    (hasSpoken && (s.includes("interested") || mindset.includes("interested")))
  ) {
    return "interested";
  }

  return "other";
}

export default function InterestTrackerPage() {
  const { leads, activeUserRole } = useCRM();
  const isManagement =
    activeUserRole === "Owner" ||
    activeUserRole === "Owner / MD" ||
    activeUserRole === "Admin" ||
    activeUserRole.includes("Admin");
  const [selectedBucket, setSelectedBucket] = useState<BucketKey>(null);
  const [search, setSearch] = useState("");
  const [dbCalls, setDbCalls] = useState<any[]>([]);

  useEffect(() => {
    if (!supabase) return;
    supabase
      .from("jobz_calls")
      .select("phone, duration_seconds, course_interested, remarks, mindset, call_date")
      .order("created_at", { ascending: false })
      .limit(1000)
      .then(({ data }) => {
        if (Array.isArray(data)) setDbCalls(data);
      });
  }, []);

  const { phoneSpokenMap, phoneHasAnyCallMap, phoneFormMap } = useMemo(() => {
    const spoken = new Map<string, boolean>();
    const hasAny = new Map<string, boolean>();
    const formMap = new Map<string, { role?: string; remarks?: string; mindset?: string; callDate?: string }>();
    for (const c of dbCalls) {
      const p10 = cleanPhone10(c.phone);
      if (!p10) continue;
      hasAny.set(p10, true);
      if ((c.duration_seconds || 0) > 0) {
        spoken.set(p10, true);
      }
      const hasRealForm = c.remarks && !String(c.remarks).includes("Auto-recorded from Office SIM");
      if (!formMap.has(p10) || hasRealForm) {
        const existing = formMap.get(p10);
        if (!existing || hasRealForm) {
          formMap.set(p10, {
            role: c.course_interested || "",
            remarks: hasRealForm ? c.remarks : "",
            mindset: c.mindset || "",
            callDate: c.call_date || "",
          });
        }
      }
    }
    return { phoneSpokenMap: spoken, phoneHasAnyCallMap: hasAny, phoneFormMap: formMap };
  }, [dbCalls]);

  const buckets = useMemo(() => {
    const hrInterested: Lead[] = [];
    const hrNotInterested: Lead[] = [];
    const candInterested: Lead[] = [];
    const candNotInterested: Lead[] = [];

    for (const l of leads) {
      const pType = getProfileType(l);
      const p10 = cleanPhone10(l.phone);
      const cls = classifyInterest(l, phoneSpokenMap, phoneHasAnyCallMap, p10 ? phoneFormMap.get(p10) : undefined);
      if (pType === "recruiter") {
        if (cls === "interested") hrInterested.push(l);
        else if (cls === "not_interested") hrNotInterested.push(l);
      } else {
        if (cls === "interested") candInterested.push(l);
        else if (cls === "not_interested") candNotInterested.push(l);
      }
    }

    return { hrInterested, hrNotInterested, candInterested, candNotInterested };
  }, [leads, phoneSpokenMap, phoneHasAnyCallMap, phoneFormMap]);

  const hrTotal = Math.max(1, buckets.hrInterested.length + buckets.hrNotInterested.length);
  const hrIntPct = Math.round((buckets.hrInterested.length / hrTotal) * 100);

  const candTotal = Math.max(1, buckets.candInterested.length + buckets.candNotInterested.length);
  const candIntPct = Math.round((buckets.candInterested.length / candTotal) * 100);

  const activeList = useMemo(() => {
    let list: Lead[] = [];
    if (selectedBucket === "hr_interested") list = buckets.hrInterested;
    else if (selectedBucket === "hr_not_interested") list = buckets.hrNotInterested;
    else if (selectedBucket === "cand_interested") list = buckets.candInterested;
    else if (selectedBucket === "cand_not_interested") list = buckets.candNotInterested;

    if (!search.trim()) return list;
    const q = search.trim().toLowerCase();
    return list.filter(
      (l) =>
        (l.studentName || "").toLowerCase().includes(q) ||
        (l.phone || "").toLowerCase().includes(q) ||
        (l.courseInterested || "").toLowerCase().includes(q)
    );
  }, [selectedBucket, buckets, search]);

  const bucketTitle: Record<Exclude<BucketKey, null>, string> = {
    hr_interested: "Interested Companies / HR (Tie-Up Ready)",
    hr_not_interested: "Not Interested Companies / HR",
    cand_interested: "Interested Candidates",
    cand_not_interested: "Not Interested Candidates",
  };

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Tie-Ups & Interest</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Click any Interested / Not Interested card below to open the contact list
          </p>
        </div>
      </div>

      {/* 2 Clean Power BI Donut Cards (Telecaller sees Companies / HR only) */}
      <div className={`grid grid-cols-1 ${isManagement ? "lg:grid-cols-2" : ""} gap-5`}>
        {/* Card 1: Companies / HR */}
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-5">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-purple-50 text-purple-600">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">Companies / HR Tie-Up Status</h2>
              <p className="text-[11px] text-slate-500">Interested vs Not Interested Companies</p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-around gap-6">
            <div
              className="w-36 h-36 rounded-full relative flex items-center justify-center shrink-0"
              style={{
                background:
                  buckets.hrInterested.length + buckets.hrNotInterested.length === 0
                    ? "#e2e8f0"
                    : `conic-gradient(#10b981 0% ${hrIntPct}%, #f43f5e ${hrIntPct}% 100%)`,
              }}
            >
              <div className="w-24 h-24 rounded-full bg-white flex flex-col items-center justify-center">
                <span className="text-xl font-bold text-slate-900">
                  {buckets.hrInterested.length + buckets.hrNotInterested.length}
                </span>
                <span className="text-[10px] text-slate-400 font-semibold">COMPANIES</span>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 w-full sm:max-w-[230px]">
              <button
                type="button"
                onClick={() => setSelectedBucket(selectedBucket === "hr_interested" ? null : "hr_interested")}
                className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between ${
                  selectedBucket === "hr_interested"
                    ? "bg-emerald-50 border-emerald-400 ring-2 ring-emerald-200"
                    : "bg-slate-50 border-slate-200 hover:bg-emerald-50/50"
                }`}
              >
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span className="text-xs font-bold text-slate-700">Interested</span>
                </div>
                <span className="text-lg font-black text-emerald-700">{buckets.hrInterested.length}</span>
              </button>

              <button
                type="button"
                onClick={() => setSelectedBucket(selectedBucket === "hr_not_interested" ? null : "hr_not_interested")}
                className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between ${
                  selectedBucket === "hr_not_interested"
                    ? "bg-rose-50 border-rose-400 ring-2 ring-rose-200"
                    : "bg-slate-50 border-slate-200 hover:bg-rose-50/50"
                }`}
              >
                <div className="flex items-center gap-2">
                  <XCircle className="w-4 h-4 text-rose-600" />
                  <span className="text-xs font-bold text-slate-700">Not Interested</span>
                </div>
                <span className="text-lg font-black text-rose-700">{buckets.hrNotInterested.length}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Card 2: Candidates (Management only) */}
        {isManagement && (
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-5">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-blue-50 text-blue-600">
              <Users2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">Candidates Interest Status</h2>
              <p className="text-[11px] text-slate-500">Interested vs Not Interested Jobseekers</p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-around gap-6">
            <div
              className="w-36 h-36 rounded-full relative flex items-center justify-center shrink-0"
              style={{
                background:
                  buckets.candInterested.length + buckets.candNotInterested.length === 0
                    ? "#e2e8f0"
                    : `conic-gradient(#3b82f6 0% ${candIntPct}%, #f43f5e ${candIntPct}% 100%)`,
              }}
            >
              <div className="w-24 h-24 rounded-full bg-white flex flex-col items-center justify-center">
                <span className="text-xl font-bold text-slate-900">
                  {buckets.candInterested.length + buckets.candNotInterested.length}
                </span>
                <span className="text-[10px] text-slate-400 font-semibold">CANDIDATES</span>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 w-full sm:max-w-[230px]">
              <button
                type="button"
                onClick={() => setSelectedBucket(selectedBucket === "cand_interested" ? null : "cand_interested")}
                className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between ${
                  selectedBucket === "cand_interested"
                    ? "bg-blue-50 border-blue-400 ring-2 ring-blue-200"
                    : "bg-slate-50 border-slate-200 hover:bg-blue-50/50"
                }`}
              >
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-blue-600" />
                  <span className="text-xs font-bold text-slate-700">Interested</span>
                </div>
                <span className="text-lg font-black text-blue-700">{buckets.candInterested.length}</span>
              </button>

              <button
                type="button"
                onClick={() => setSelectedBucket(selectedBucket === "cand_not_interested" ? null : "cand_not_interested")}
                className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between ${
                  selectedBucket === "cand_not_interested"
                    ? "bg-rose-50 border-rose-400 ring-2 ring-rose-200"
                    : "bg-slate-50 border-slate-200 hover:bg-rose-50/50"
                }`}
              >
                <div className="flex items-center gap-2">
                  <XCircle className="w-4 h-4 text-rose-600" />
                  <span className="text-xs font-bold text-slate-700">Not Interested</span>
                </div>
                <span className="text-lg font-black text-rose-700">{buckets.candNotInterested.length}</span>
              </button>
            </div>
          </div>
        </div>
        )}
      </div>

      {/* Drill-Down List (Only shown when user clicks a card) */}
      {selectedBucket && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-slate-900">{bucketTitle[selectedBucket]}</h3>
              <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700">
                {activeList.length}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search name, phone, role..."
                  className="pl-8 pr-3 py-1.5 text-xs rounded-xl border border-slate-200 bg-slate-50 focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => setSelectedBucket(null)}
                className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100"
                title="Close list"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {activeList.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-400">No records found in this category.</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {activeList.map((l) => {
                const cleanPhone = (l.phone || "").replace(/\D/g, "").slice(-10);
                const formInfo = phoneFormMap.get(cleanPhone);
                const roleDisplay =
                  (formInfo?.role && !/^(office sim call|general enquiry|job candidate)$/i.test(formInfo.role)
                    ? formInfo.role
                    : l.courseInterested) || "General";
                const remarksDisplay = formInfo?.remarks || l.callHistory?.[0]?.remarks || "";
                return (
                  <div key={l.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-slate-900">{l.studentName}</span>
                        <span className="text-xs font-mono text-slate-500">{l.phone}</span>
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                          {formInfo?.mindset || l.status}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 mt-0.5">
                        <strong>Vacancy / Role:</strong> {roleDisplay}
                        {remarksDisplay ? ` • ${remarksDisplay}` : ""}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <a
                        href={`tel:${cleanPhone}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 text-blue-700 text-xs font-bold hover:bg-blue-100"
                      >
                        <PhoneCall className="w-3.5 h-3.5" />
                        Call
                      </a>
                      <a
                        href={`https://wa.me/91${cleanPhone}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-bold hover:bg-emerald-100"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        WhatsApp
                      </a>
                      <Link
                        href={`/leads/${l.id}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold hover:bg-slate-200"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Profile
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
