"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Briefcase,
  Building2,
  CheckCircle2,
  PhoneCall,
  MessageSquare,
  ExternalLink,
  Search,
  RefreshCw,
} from "lucide-react";
import { useCRM } from "@/context/CRMContext";
import { cleanPhone10, getProfileType } from "@/lib/leadCategory";
import { supabase } from "@/lib/supabase";

export default function VacancyCompaniesPage() {
  const { leads } = useCRM();
  const [search, setSearch] = useState("");
  const [dbCalls, setDbCalls] = useState<any[]>([]);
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
      if (Array.isArray(data)) setDbCalls(data);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCalls();
  }, []);

  const vacancyCompanies = useMemo(() => {
    const callFormByPhone = new Map<string, any>();
    for (const c of dbCalls) {
      const p10 = cleanPhone10(c.phone);
      if (!p10) continue;
      const hasForm = c.remarks && !String(c.remarks).includes("Auto-recorded from Office SIM");
      if (!callFormByPhone.has(p10) || hasForm) {
        if (!callFormByPhone.has(p10) || hasForm) {
          callFormByPhone.set(p10, c);
        }
      }
    }

    const seen = new Set<string>();
    const list: any[] = [];

    for (const l of leads) {
      const p10 = cleanPhone10(l.phone);
      if (!p10 || seen.has(p10)) continue;

      const cForm = callFormByPhone.get(p10);
      const st = String(l.status || "").toLowerCase();
      const stage = String(l.stage || "").toLowerCase();
      const rem = String(cForm?.remarks || l.callHistory?.[0]?.remarks || "").toLowerCase();
      const mindset = String(cForm?.mindset || "").toLowerCase();

      const isVacancyTicked =
        rem.includes("[vacancy tick]") ||
        st === "requirement open" ||
        stage === "requirement open" ||
        mindset === "requirement open";

      if (!isVacancyTicked) continue;

      const pType = getProfileType({
        ...l,
        remarks: cForm?.remarks,
        mindset: cForm?.mindset || l.status,
      });
      if (pType !== "recruiter" && !rem.includes("[vacancy tick]") && st !== "requirement open") continue;

      seen.add(p10);
      const rawRole = (cForm?.course_interested || l.courseInterested || "").trim();
      const role = !rawRole || /^(office sim call|general enquiry|job candidate)$/i.test(rawRole) ? "Open Requirement" : rawRole;
      const qual = cForm?.qualification || l.qualification || "";
      const remarks = cForm?.remarks && !String(cForm.remarks).includes("Auto-recorded from Office SIM") ? cForm.remarks : "";

      list.push({
        id: l.id,
        name: l.studentName || cForm?.student_name || p10,
        phone: p10,
        role,
        qualification: qual,
        city: l.city || "",
        caller: cForm?.caller_name || l.assignedCaller || "Staff",
        remarks,
        date: cForm?.call_date || l.lastCallDate || l.enquiryDate || "",
      });
    }

    // Also include any [Vacancy Tick] directly from jobz_calls that isn't in leads
    for (const c of dbCalls) {
      const p10 = cleanPhone10(c.phone);
      if (!p10 || seen.has(p10)) continue;
      const rem = String(c.remarks || "").toLowerCase();
      const mindset = String(c.mindset || "").toLowerCase();
      if (rem.includes("[vacancy tick]") || mindset === "requirement open") {
        seen.add(p10);
        list.push({
          id: c.lead_id || p10,
          name: c.student_name || p10,
          phone: p10,
          role: c.course_interested || "Open Requirement",
          qualification: c.qualification || "",
          city: "",
          caller: c.caller_name || "Staff",
          remarks: c.remarks || "",
          date: c.call_date || "",
        });
      }
    }

    if (!search.trim()) return list;
    const q = search.trim().toLowerCase();
    return list.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.phone.includes(q) ||
        item.role.toLowerCase().includes(q) ||
        item.qualification.toLowerCase().includes(q) ||
        item.city.toLowerCase().includes(q)
    );
  }, [leads, dbCalls, search]);

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-5">
      {/* Header */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-600">
            <Briefcase className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Vacancy Companies</h1>
            <p className="text-xs text-slate-500">
              Companies marked with Vacancy Open (✓ Tick from Mobile App &amp; CRM) for follow-up &amp; placements
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold">
            {vacancyCompanies.length} Active Vacancies
          </span>
          <button
            type="button"
            onClick={fetchCalls}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Search */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search company, role, qualification, city..."
            className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none"
          />
        </div>
      </div>

      {/* Companies List */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        {vacancyCompanies.length === 0 ? (
          <div className="p-12 text-center text-xs text-slate-400">
            No companies ticked as Vacancy Open yet. Tick any company in Mobile App History or mark Requirement Open!
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {vacancyCompanies.map((c) => (
              <div key={`${c.id}-${c.phone}`} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Building2 className="w-4 h-4 text-purple-600 shrink-0" />
                    <span className="text-sm font-bold text-slate-900">{c.name}</span>
                    <span className="text-xs font-mono text-slate-500">{c.phone}</span>
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                      <CheckCircle2 className="w-3 h-3" />
                      Vacancy Open
                    </span>
                  </div>
                  <p className="text-xs text-slate-600">
                    <strong>Roles:</strong> {c.role}
                    {c.qualification ? ` • Qual: ${c.qualification}` : ""}
                    {c.city ? ` • ${c.city}` : ""}
                  </p>
                  {c.remarks && (
                    <p className="text-xs text-slate-500 italic">
                      {c.remarks.replace(/\[Vacancy Tick\]\s*/gi, "")}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <a
                    href={`tel:${c.phone}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 text-blue-700 text-xs font-bold hover:bg-blue-100"
                  >
                    <PhoneCall className="w-3.5 h-3.5" />
                    Call
                  </a>
                  <a
                    href={`https://wa.me/91${c.phone}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-bold hover:bg-emerald-100"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    WhatsApp
                  </a>
                  <Link
                    href={`/leads/${c.id}?phone=${encodeURIComponent(c.phone)}&name=${encodeURIComponent(c.name)}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold hover:bg-slate-200"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Profile
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
