"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  Sparkles,
  Search,
  Building2,
  Users2,
  PhoneCall,
  MessageSquare,
  ExternalLink,
  ArrowLeftRight,
} from "lucide-react";
import { useCRM } from "@/context/CRMContext";
import { getProfileType } from "@/lib/leadCategory";

function scoreMatch(haystack: string, queryTokens: string[], status: string): number {
  if (queryTokens.length === 0) return status === "Shortlisted" || status === "Placed" ? 90 : status === "Interested" ? 75 : 50;
  let hits = 0;
  const lower = haystack.toLowerCase();
  for (const t of queryTokens) {
    if (lower.includes(t)) hits++;
  }
  if (hits === 0) return 0;
  const base = Math.round((hits / queryTokens.length) * 80);
  const bonus = status === "Shortlisted" || status === "Placed" ? 20 : status === "Interested" ? 15 : 5;
  return Math.min(100, base + bonus);
}

export default function JobMatcherPage() {
  const { leads } = useCRM();
  const [mode, setMode] = useState<"recruiter_to_candidate" | "candidate_to_recruiter">("recruiter_to_candidate");
  const [roleQuery, setRoleQuery] = useState("");
  const [selectedLeadId, setSelectedLeadId] = useState<string>("");

  const { jobseekers, recruiters } = useMemo(() => {
    const js = leads.filter((l) => getProfileType(l) === "jobseeker");
    const rec = leads.filter((l) => getProfileType(l) === "recruiter");
    return { jobseekers: js, recruiters: rec };
  }, [leads]);

  const sourceList = mode === "recruiter_to_candidate" ? recruiters : jobseekers;
  const targetList = mode === "recruiter_to_candidate" ? jobseekers : recruiters;

  const selectedSource = useMemo(
    () => sourceList.find((l) => l.id === selectedLeadId) || null,
    [sourceList, selectedLeadId]
  );

  const effectiveQuery = useMemo(() => {
    if (roleQuery.trim()) return roleQuery.trim();
    if (selectedSource) {
      return `${selectedSource.courseInterested || ""} ${selectedSource.qualification || ""}`.trim();
    }
    return "";
  }, [roleQuery, selectedSource]);

  const queryTokens = useMemo(() => {
    return effectiveQuery
      .toLowerCase()
      .split(/[\s,;/|]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2 && !["job", "lead", "candidate", "call", "office", "sim", "the", "and", "for"].includes(t));
  }, [effectiveQuery]);

  const matchedTargets = useMemo(() => {
    return targetList
      .map((l) => {
        const hay = `${l.studentName || ""} ${l.courseInterested || ""} ${l.qualification || ""} ${l.city || ""} ${l.collegeName || ""}`;
        const score = scoreMatch(hay, queryTokens, l.status || "");
        return { lead: l, score };
      })
      .filter((item) => (queryTokens.length > 0 ? item.score > 0 : true))
      .sort((a, b) => b.score - a.score)
      .slice(0, 60);
  }, [targetList, queryTokens]);

  const quickRoles = ["Developer", "Designer", "Digital Marketing", "HR", "Sales", "Telecaller", "Accounts", "Testing"];

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-5">
      {/* Header */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-indigo-50 text-indigo-600">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Job Matcher</h1>
            <p className="text-xs text-slate-500">
              Recruiter requirements & Candidate roles-a auto-sort panni best matches kaattum
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 bg-slate-100 p-1 rounded-xl">
          <button
            onClick={() => {
              setMode("recruiter_to_candidate");
              setSelectedLeadId("");
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
              mode === "recruiter_to_candidate" ? "bg-white text-indigo-600 shadow-xs" : "text-slate-600"
            }`}
          >
            <Building2 className="w-3.5 h-3.5" />
            Recruiter → Candidates
          </button>
          <button
            onClick={() => {
              setMode("candidate_to_recruiter");
              setSelectedLeadId("");
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
              mode === "candidate_to_recruiter" ? "bg-white text-indigo-600 shadow-xs" : "text-slate-600"
            }`}
          >
            <Users2 className="w-3.5 h-3.5" />
            Candidate → Recruiters
          </button>
        </div>
      </div>

      {/* Search & Quick Role Pills */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={roleQuery}
              onChange={(e) => setRoleQuery(e.target.value)}
              placeholder="Type role / skill / location (e.g. Developer, HR, Sales, Chennai)..."
              className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <select
            value={selectedLeadId}
            onChange={(e) => setSelectedLeadId(e.target.value)}
            className="px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none"
          >
            <option value="">
              {mode === "recruiter_to_candidate"
                ? `Select Recruiter / HR (${recruiters.length})`
                : `Select Jobseeker (${jobseekers.length})`}
            </option>
            {sourceList.map((s) => (
              <option key={s.id} value={s.id}>
                {s.studentName} • {s.courseInterested || "General"} ({s.phone})
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold text-slate-400 mr-1">Quick Roles:</span>
          {quickRoles.map((r) => (
            <button
              key={r}
              onClick={() => setRoleQuery(roleQuery === r ? "" : r)}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all ${
                roleQuery.toLowerCase() === r.toLowerCase()
                  ? "bg-indigo-600 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      {/* Results */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ArrowLeftRight className="w-4 h-4 text-indigo-600" />
            <h2 className="text-sm font-bold text-slate-900">
              {mode === "recruiter_to_candidate" ? "Sorted Matching Candidates" : "Sorted Matching Recruiters / HR"}
            </h2>
          </div>
          <span className="text-xs font-bold text-indigo-600 bg-indigo-50 px-2.5 py-1 rounded-full">
            {matchedTargets.length} Matches
          </span>
        </div>

        {matchedTargets.length === 0 ? (
          <div className="p-12 text-center text-xs text-slate-400">
            No matching profiles found for &quot;{effectiveQuery}&quot;. Try another role keyword!
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {matchedTargets.map(({ lead, score }) => {
              const cleanPhone = (lead.phone || "").replace(/\D/g, "").slice(-10);
              return (
                <div key={lead.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-slate-900">{lead.studentName}</span>
                      <span className="text-xs font-mono text-slate-500">{lead.phone}</span>
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">
                        {score}% Match
                      </span>
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                        {lead.status || "New"}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500">
                      Role: <strong className="text-slate-700">{lead.courseInterested || "General"}</strong>
                      {lead.city ? ` • ${lead.city}` : ""}
                      {lead.qualification ? ` • ${lead.qualification}` : ""}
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
                      href={`/leads/${lead.id}`}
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
    </div>
  );
}
