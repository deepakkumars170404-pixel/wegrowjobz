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
  FileSpreadsheet,
  Copy,
  Check,
  Calendar,
} from "lucide-react";
import { useCRM } from "@/context/CRMContext";
import { getISTDate } from "@/lib/ist";
import { cleanPhone10, getProfileType } from "@/lib/leadCategory";
import { supabase } from "@/lib/supabase";
import { downloadVacancyCompaniesExcel } from "@/lib/excelExport";

export default function VacancyCompaniesPage() {
  const { leads } = useCRM();
  const [search, setSearch] = useState("");
  const [dateFilter, setDateFilter] = useState<string>("All");
  const [dbCalls, setDbCalls] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedPhones, setSelectedPhones] = useState<Set<string>>(new Set());
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const todayStr = useMemo(() => getISTDate(undefined, 0), []);
  const yesterdayStr = useMemo(() => getISTDate(undefined, -1), []);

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

      const isGenericName = (n?: string) =>
        !n || /^(call:|incoming:|job candidate|incoming candidate|candidate|unknown|company \/ hr)/i.test(String(n).trim());
      const resolvedName =
        (!isGenericName(cForm?.student_name) ? cForm?.student_name : "") ||
        (!isGenericName(l.studentName) ? l.studentName : "") ||
        l.studentName ||
        cForm?.student_name ||
        p10;

      seen.add(p10);
      const rawRole = (cForm?.course_interested || l.courseInterested || "").trim();
      const role = !rawRole || /^(office sim call|general enquiry|job candidate)$/i.test(rawRole) ? "Open Requirement" : rawRole;
      const qual = cForm?.qualification || l.qualification || "";
      const remarks = cForm?.remarks && !String(cForm.remarks).includes("Auto-recorded from Office SIM") ? cForm.remarks : "";

      list.push({
        id: l.id,
        name: resolvedName,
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

    // Normalize date to YYYY-MM-DD and sort strictly newest date first
    const normalized = list.map((item) => ({
      ...item,
      date: String(item.date || "").slice(0, 10),
    }));
    normalized.sort((a, b) => {
      const ad = /^\d{4}-\d{2}-\d{2}$/.test(a.date) ? a.date : "";
      const bd = /^\d{4}-\d{2}-\d{2}$/.test(b.date) ? b.date : "";
      if (ad !== bd) return bd.localeCompare(ad); // Newest date first, blank last
      return String(a.name || "").localeCompare(String(b.name || ""));
    });

    const dateFiltered =
      dateFilter === "All"
        ? normalized
        : normalized.filter((item) => item.date === dateFilter);

    if (!search.trim()) return dateFiltered;
    const q = search.trim().toLowerCase();
    return dateFiltered.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.phone.includes(q) ||
        item.role.toLowerCase().includes(q) ||
        item.qualification.toLowerCase().includes(q) ||
        item.city.toLowerCase().includes(q) ||
        item.date.includes(q)
    );
  }, [leads, dbCalls, search, dateFilter]);

  const groupedByDate = useMemo(() => {
    const map = new Map<string, any[]>();
    for (const c of vacancyCompanies) {
      const key = /^\d{4}-\d{2}-\d{2}$/.test(c.date) ? c.date : "No Date";
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(c);
    }
    return Array.from(map.entries()).sort(([a], [b]) => {
      if (a === "No Date") return 1;
      if (b === "No Date") return -1;
      return b.localeCompare(a);
    });
  }, [vacancyCompanies]);

  const formatDateLabel = (d: string) => {
    if (d === todayStr) return `${d} (Today)`;
    if (d === yesterdayStr) return `${d} (Yesterday)`;
    return d;
  };

  const toggleSelectDateGroup = (items: any[]) => {
    const allGroupSelected = items.every((c) => selectedPhones.has(c.phone));
    setSelectedPhones((prev) => {
      const next = new Set(prev);
      for (const c of items) {
        if (allGroupSelected) next.delete(c.phone);
        else next.add(c.phone);
      }
      return next;
    });
  };

  const targetCompanies = useMemo(() => {
    if (selectedPhones.size === 0) return vacancyCompanies;
    return vacancyCompanies.filter((c) => selectedPhones.has(c.phone));
  }, [vacancyCompanies, selectedPhones]);

  const allVisibleSelected =
    vacancyCompanies.length > 0 &&
    vacancyCompanies.every((c) => selectedPhones.has(c.phone));

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedPhones(new Set());
    } else {
      setSelectedPhones(new Set(vacancyCompanies.map((c) => c.phone)));
    }
  };

  const toggleSelectOne = (phone: string) => {
    setSelectedPhones((prev) => {
      const next = new Set(prev);
      if (next.has(phone)) next.delete(phone);
      else next.add(phone);
      return next;
    });
  };

  const cleanCell = (val: any) =>
    String(val || "")
      .replace(/\[Vacancy Tick\]\s*/gi, "")
      .replace(/[\t\r\n]+/g, " ")
      .trim();

  const parseVacancyDetails = (c: any) => {
    const rawRemarks = String(c.remarks || "").replace(/\[Vacancy Tick\]\s*/gi, "");
    const locMatch = rawRemarks.match(/Location:\s*([^•\[\n]+)/i);
    const expMatch = rawRemarks.match(/Exp:\s*([^•\]\n]+)/i);
    const salMatch = rawRemarks.match(/Salary:\s*([^•\]\n]+)/i);
    const qualMatch = rawRemarks.match(/Qual:\s*([^•\]\n]+)/i);

    const parsedLocation = locMatch?.[1]?.trim() || "";
    const city =
      parsedLocation && (!c.city || /^tamil\s*nadu$/i.test(String(c.city).trim()))
        ? parsedLocation
        : c.city || parsedLocation || "";

    const notes = rawRemarks
      .replace(/\[(?:MISSED|HR\s*\/\s*Company|Vacancy Tick)\]\s*•?\s*/gi, "")
      .replace(/Location:\s*[^•\[\n]+\s*•?\s*/gi, "")
      .replace(/\[[^\]]*\]/g, "")
      .replace(/•\s*Vacancy Open/gi, "")
      .replace(/^\s*[•\-|]+\s*|\s*[•\-|]+\s*$/g, "")
      .replace(/\s{2,}/g, " ")
      .trim();

    return {
      ...c,
      city,
      qualification: c.qualification || qualMatch?.[1]?.trim() || "",
      experience: expMatch?.[1]?.trim() || "",
      salary: salMatch?.[1]?.trim() || "",
      remarks: notes,
    };
  };

  const formattedTargetCompanies = useMemo(
    () => targetCompanies.map(parseVacancyDetails),
    [targetCompanies]
  );

  const copyText = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
  };

  const handleCopyForExcel = () => {
    if (formattedTargetCompanies.length === 0) return;
    const headers = [
      "S.No",
      "Date",
      "Company Name",
      "Phone Number",
      "Status",
      "Roles / Requirement",
      "Qualification",
      "Experience",
      "Salary",
      "Location",
      "Notes / Remarks",
      "Staff",
      "Posted on Jobz?",
    ];
    const sorted = [...formattedTargetCompanies].sort((a, b) => {
      const ad = /^\d{4}-\d{2}-\d{2}$/.test(String(a.date || "")) ? String(a.date) : "";
      const bd = /^\d{4}-\d{2}-\d{2}$/.test(String(b.date || "")) ? String(b.date) : "";
      if (ad !== bd) return bd.localeCompare(ad);
      return String(a.name || "").localeCompare(String(b.name || ""));
    });
    const rows = sorted.map((c, idx) =>
      [
        idx + 1,
        cleanCell(c.date) || "-",
        cleanCell(c.name),
        cleanCell(c.phone),
        "Vacancy Open",
        cleanCell(c.role),
        cleanCell(c.qualification) || "-",
        cleanCell(c.experience) || "-",
        cleanCell(c.salary) || "-",
        cleanCell(c.city) || "-",
        cleanCell(c.remarks) || "-",
        cleanCell(c.caller) || "Staff",
        "",
      ].join("\t")
    );
    copyText([headers.join("\t"), ...rows].join("\n"), "excel-tsv");
  };

  const handleCopyRow = (raw: any) => {
    const c = parseVacancyDetails(raw);
    const line = [
      cleanCell(c.name),
      cleanCell(c.phone),
      cleanCell(c.role),
      cleanCell(c.qualification) || "-",
      cleanCell(c.experience) || "-",
      cleanCell(c.salary) || "-",
      cleanCell(c.city) || "-",
      cleanCell(c.remarks) || "-",
      cleanCell(c.caller) || "Staff",
      cleanCell(c.date) || "-",
    ].join("\t");
    copyText(line, `row-${c.phone}`);
  };

  const handleExportExcel = () => {
    if (formattedTargetCompanies.length === 0) return;
    downloadVacancyCompaniesExcel({ companies: formattedTargetCompanies });
  };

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

        <div className="flex items-center gap-2 flex-wrap">
          <span className="px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold">
            {vacancyCompanies.length} Active Vacancies
          </span>
          <button
            type="button"
            onClick={handleCopyForExcel}
            disabled={targetCompanies.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-50 text-blue-700 border border-blue-200 text-xs font-bold hover:bg-blue-100 disabled:opacity-50"
            title="Copy tab-separated rows ready to paste into Excel or Google Sheets"
          >
            {copiedKey === "excel-tsv" ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedKey === "excel-tsv"
              ? "Copied for Excel!"
              : selectedPhones.size > 0
              ? `Copy Selected (${selectedPhones.size})`
              : "Copy for Excel"}
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={targetCompanies.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 disabled:opacity-50 shadow-sm"
            title="Download styled Excel (.xls) sheet"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            {selectedPhones.size > 0 ? `Export Excel (${selectedPhones.size})` : "Export Excel"}
          </button>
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

      {/* Search, Date Filter & Select All */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search company, role, qualification, city, date..."
              className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none"
            />
          </div>
          {vacancyCompanies.length > 0 && (
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={allVisibleSelected}
                onChange={toggleSelectAll}
                className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              Select All ({vacancyCompanies.length})
              {selectedPhones.size > 0 && (
                <span className="text-emerald-700 font-bold">• {selectedPhones.size} selected</span>
              )}
            </label>
          )}
        </div>

        {/* Date Filter Bar */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
          <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-500">
            <Calendar className="w-3.5 h-3.5" />
            Date:
          </span>
          {[
            { key: "All", label: "All Dates" },
            { key: todayStr, label: "Today" },
            { key: yesterdayStr, label: "Yesterday" },
          ].map((btn) => (
            <button
              key={btn.key}
              type="button"
              onClick={() => setDateFilter(btn.key)}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors ${
                dateFilter === btn.key
                  ? "bg-emerald-600 text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              {btn.label}
            </button>
          ))}
          <input
            type="date"
            value={dateFilter === "All" ? "" : dateFilter}
            onChange={(e) => setDateFilter(e.target.value || "All")}
            className="px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800"
          />
        </div>
      </div>

      {/* Companies List — Grouped Date-wise */}
      <div className="space-y-4">
        {groupedByDate.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-12 text-center text-xs text-slate-400">
            No companies found for this filter. Tick any company in Mobile App History or mark Requirement Open!
          </div>
        ) : (
          groupedByDate.map(([dateKey, items]) => {
            const allGroupSelected = items.every((c) => selectedPhones.has(c.phone));
            return (
              <div key={dateKey} className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                {/* Date Group Header */}
                <div className="px-4 py-2.5 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-emerald-400" />
                    <span className="text-xs font-extrabold tracking-wide">
                      {formatDateLabel(dateKey)}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-200 border border-emerald-400/30 text-[11px] font-bold">
                      {items.length} {items.length === 1 ? "Company" : "Companies"}
                    </span>
                  </div>
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-200 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={allGroupSelected}
                      onChange={() => toggleSelectDateGroup(items)}
                      className="w-3.5 h-3.5 rounded border-slate-400 text-emerald-500 focus:ring-emerald-400"
                    />
                    Select this date
                  </label>
                </div>

                <div className="divide-y divide-slate-100">
                  {items.map((c) => {
                    const isSelected = selectedPhones.has(c.phone);
                    return (
                    <div key={`${c.id}-${c.phone}`} className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${isSelected ? "bg-emerald-50/40" : "hover:bg-slate-50/70"}`}>
                      <div className="flex items-start gap-3">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectOne(c.phone)}
                          className="mt-1 w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 shrink-0"
                          aria-label={`Select ${c.name}`}
                        />
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Building2 className="w-4 h-4 text-purple-600 shrink-0" />
                          <span className="text-sm font-bold text-slate-900">{c.name}</span>
                          <span className="text-xs font-mono text-slate-500">{c.phone}</span>
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <CheckCircle2 className="w-3 h-3" />
                            Vacancy Open
                          </span>
                          {c.date && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                              <Calendar className="w-3 h-3" />
                              {c.date}
                            </span>
                          )}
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
                      </div>

                      <div className="flex items-center gap-2 flex-wrap pl-7 sm:pl-0">
                        <button
                          type="button"
                          onClick={() => handleCopyRow(c)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 text-xs font-bold hover:bg-indigo-100"
                          title="Copy single company row for Excel / Sheet"
                        >
                          {copiedKey === `row-${c.phone}` ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          {copiedKey === `row-${c.phone}` ? "Copied" : "Copy"}
                        </button>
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
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
