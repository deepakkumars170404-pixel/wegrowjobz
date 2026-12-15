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
  Share2,
  CheckSquare,
  Square,
  MapPin,
} from "lucide-react";
import { useCRM } from "@/context/CRMContext";
import { getProfileType } from "@/lib/leadCategory";

const AI_SYNONYMS: Record<string, string[]> = {
  hr: ["human resource", "recruiter", "talent", "payroll", "coordinator", "admin"],
  admin: ["back office", "office", "operations", "data entry", "coordinator", "receptionist", "executive"],
  boreman: ["borewell", "driller", "rig", "operator", "site", "field", "technician", "helper"],
  developer: ["software", "react", "python", "java", "full stack", "frontend", "backend", "web", "coding", "it"],
  designer: ["ui", "ux", "graphic", "figma", "photoshop", "illustrator", "creative", "video"],
  sales: ["marketing", "bde", "business development", "telecaller", "field sales", "executive"],
  telecaller: ["calling", "bpo", "voice", "customer support", "telesales"],
  accounts: ["accountant", "tally", "gst", "billing", "finance", "audit"],
  driver: ["delivery", "logistics", "transport", "fleet", "heavy"],
  technician: ["mechanic", "electrician", "fitter", "maintenance", "service"],
};

function expandTokensWithAI(rawQuery: string): string[] {
  const baseTokens = rawQuery
    .toLowerCase()
    .split(/[\s,;/|]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !["job", "lead", "candidate", "company", "need", "want", "for", "and", "the", "in"].includes(t));

  const expanded = new Set<string>(baseTokens);
  for (const t of baseTokens) {
    for (const [key, syns] of Object.entries(AI_SYNONYMS)) {
      if (t === key || syns.some((s) => s.includes(t) || t.includes(s))) {
        expanded.add(key);
        syns.forEach((s) => expanded.add(s));
      }
    }
  }
  return Array.from(expanded);
}

function scoreMatch(haystack: string, tokens: string[], baseTokens: string[], status: string): { score: number; matched: string[] } {
  const s = status.toLowerCase();
  const bonus = s === "shortlisted" || s === "placed" ? 20 : s.includes("interested") || s.includes("requirement open") ? 15 : 0;

  if (tokens.length === 0) {
    return { score: 50 + bonus, matched: [] };
  }

  const lower = haystack.toLowerCase();
  const matched: string[] = [];
  let exactHits = 0;
  let aiHits = 0;

  for (const t of baseTokens) {
    if (lower.includes(t)) {
      exactHits++;
      matched.push(t);
    }
  }
  for (const t of tokens) {
    if (!baseTokens.includes(t) && lower.includes(t)) {
      aiHits++;
      if (matched.length < 4) matched.push(t);
    }
  }

  if (exactHits === 0 && aiHits === 0) return { score: 0, matched: [] };

  const exactScore = baseTokens.length > 0 ? Math.round((exactHits / baseTokens.length) * 70) : 0;
  const aiScore = Math.min(20, aiHits * 10);
  return { score: Math.min(100, exactScore + aiScore + bonus), matched };
}

export default function JobMatcherPage() {
  const { leads } = useCRM();
  const [targetMode, setTargetMode] = useState<"candidates" | "companies">("candidates");
  const [roleQuery, setRoleQuery] = useState("");
  const [interestedOnly, setInterestedOnly] = useState(false);
  const [cityFilter, setCityFilter] = useState("All");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [hrWhatsappPhone, setHrWhatsappPhone] = useState("");

  const { jobseekers, recruiters, cities } = useMemo(() => {
    const js = leads.filter((l) => getProfileType(l) === "jobseeker");
    const rec = leads.filter((l) => getProfileType(l) === "recruiter");
    const citySet = new Set<string>();
    leads.forEach((l) => {
      if (l.city && l.city.trim() && l.city !== "-") citySet.add(l.city.trim());
    });
    return { jobseekers: js, recruiters: rec, cities: Array.from(citySet).sort() };
  }, [leads]);

  const baseTokens = useMemo(
    () =>
      roleQuery
        .toLowerCase()
        .split(/[\s,;/|]+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 2 && !["job", "lead", "candidate", "company", "need", "want", "for", "and", "the", "in"].includes(t)),
    [roleQuery]
  );

  const aiTokens = useMemo(() => expandTokensWithAI(roleQuery), [roleQuery]);

  const activeList = targetMode === "candidates" ? jobseekers : recruiters;

  const matchedTargets = useMemo(() => {
    return activeList
      .filter((l) => {
        if (interestedOnly) {
          const st = (l.status || "").toLowerCase();
          if (!st.includes("interested") && !st.includes("requirement open") && st !== "shortlisted" && st !== "placed") {
            return false;
          }
        }
        if (cityFilter !== "All" && (l.city || "").toLowerCase() !== cityFilter.toLowerCase()) {
          return false;
        }
        return true;
      })
      .map((l) => {
        const hay = `${l.studentName || ""} ${l.courseInterested || ""} ${l.qualification || ""} ${l.city || ""} ${l.collegeName || ""}`;
        const { score, matched } = scoreMatch(hay, aiTokens, baseTokens, l.status || "");
        return { lead: l, score, matched };
      })
      .filter((item) => (aiTokens.length > 0 ? item.score > 0 : true))
      .sort((a, b) => b.score - a.score)
      .slice(0, 60);
  }, [activeList, interestedOnly, cityFilter, aiTokens, baseTokens]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleShareWhatsAppToHR = () => {
    const picked = matchedTargets.filter((m) => selectedIds.has(m.lead.id)).map((m) => m.lead);
    if (picked.length === 0) return;

    const lines = picked.map((c, idx) => {
      const qual = c.qualification ? ` | ${c.qualification}` : "";
      const city = c.city ? ` | ${c.city}` : "";
      return `${idx + 1}. *${c.studentName}* (${c.phone}) - ${c.courseInterested || "Candidate"}${qual}${city}`;
    });

    const msg = `Hello! Here are *${picked.length} Shortlisted Candidates*${roleQuery ? ` for *${roleQuery}*` : ""} from WeGrow Jobz:\n\n${lines.join("\n")}\n\nPlease let us know interview availability.`;
    const cleanHr = hrWhatsappPhone.replace(/\D/g, "").slice(-10);
    const waUrl = cleanHr.length === 10
      ? `https://wa.me/91${cleanHr}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;
    window.open(waUrl, "_blank");
  };

  const quickRoles = ["HR", "Admin", "Boreman", "Developer", "Designer", "Sales", "Telecaller", "Accounts"];

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-5">
      {/* Header */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-indigo-50 text-indigo-600">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">AI Job Matcher</h1>
            <p className="text-xs text-slate-500">
              Type roles (e.g. HR, Admin, Boreman) → choose Candidates or Companies → 1-click Share to HR
            </p>
          </div>
        </div>

        {/* Choice Prompt: Candidates vs Companies */}
        <div className="flex items-center gap-2 bg-slate-100 p-1.5 rounded-xl">
          <button
            type="button"
            onClick={() => {
              setTargetMode("candidates");
              setSelectedIds(new Set());
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              targetMode === "candidates" ? "bg-indigo-600 text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Users2 className="w-3.5 h-3.5" />
            Show Matching Candidates ({jobseekers.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setTargetMode("companies");
              setSelectedIds(new Set());
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              targetMode === "companies" ? "bg-purple-600 text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Building2 className="w-3.5 h-3.5" />
            Show Matching Companies / HR ({recruiters.length})
          </button>
        </div>
      </div>

      {/* Smart Search + Filters */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
          <div className="relative md:col-span-6">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={roleQuery}
              onChange={(e) => setRoleQuery(e.target.value)}
              placeholder="Type role / skills (e.g. hr, admin, boreman, developer)..."
              className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div className="md:col-span-3 flex items-center gap-2">
            <MapPin className="w-4 h-4 text-slate-400 shrink-0" />
            <select
              value={cityFilter}
              onChange={(e) => setCityFilter(e.target.value)}
              className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none"
            >
              <option value="All">All Cities</option>
              {cities.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <label className="md:col-span-3 flex items-center gap-2 px-3 py-2.5 bg-emerald-50/70 border border-emerald-200 rounded-xl text-xs font-bold text-emerald-800 cursor-pointer">
            <input
              type="checkbox"
              checked={interestedOnly}
              onChange={(e) => setInterestedOnly(e.target.checked)}
              className="rounded border-emerald-400 text-emerald-600"
            />
            Interested Only
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold text-slate-400 mr-1">Quick Roles:</span>
          {quickRoles.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRoleQuery(roleQuery.toLowerCase() === r.toLowerCase() ? "" : r)}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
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

      {/* 1-Click Share to HR on WhatsApp Bar */}
      {selectedIds.size > 0 && (
        <div className="bg-emerald-50 border border-emerald-200 p-4 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs font-bold text-emerald-900">
            {selectedIds.size} {targetMode === "candidates" ? "Candidates" : "Companies"} selected for WhatsApp Share
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={hrWhatsappPhone}
              onChange={(e) => setHrWhatsappPhone(e.target.value)}
              placeholder="HR WhatsApp No (optional)"
              className="px-3 py-2 rounded-xl border border-emerald-300 bg-white text-xs font-semibold text-slate-800 w-48 focus:outline-none"
            />
            <button
              type="button"
              onClick={handleShareWhatsAppToHR}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" />
              Share to HR on WhatsApp
            </button>
          </div>
        </div>
      )}

      {/* Results */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900">
            {targetMode === "candidates" ? "AI-Matched Candidates" : "AI-Matched Companies / HR"}
          </h2>
          <span className="text-xs font-bold text-indigo-600 bg-indigo-50 px-2.5 py-1 rounded-full">
            {matchedTargets.length} Matches
          </span>
        </div>

        {matchedTargets.length === 0 ? (
          <div className="p-12 text-center text-xs text-slate-400">
            No matching profiles found{roleQuery ? ` for "${roleQuery}"` : ""}. Try another keyword or turn off filters!
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {matchedTargets.map(({ lead, score, matched }) => {
              const cleanPhone = (lead.phone || "").replace(/\D/g, "").slice(-10);
              const isChecked = selectedIds.has(lead.id);
              return (
                <div key={lead.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70">
                  <div className="flex items-start gap-3">
                    <button
                      type="button"
                      onClick={() => toggleSelect(lead.id)}
                      className="mt-0.5 text-indigo-600 cursor-pointer shrink-0"
                      title="Select for WhatsApp Share"
                    >
                      {isChecked ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4 text-slate-300" />}
                    </button>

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
                      {matched.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1 pt-0.5">
                          <span className="text-[10px] text-indigo-600 font-bold">AI Matched:</span>
                          {matched.map((kw) => (
                            <span key={kw} className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 font-semibold">
                              {kw}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pl-7 sm:pl-0">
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
