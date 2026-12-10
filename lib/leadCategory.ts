export type LeadCategory = "jobz" | "digital_marketing" | "tech";

export interface LeadCategoryMeta {
  id: LeadCategory;
  label: string;
  shortLabel: string;
  tag: string;
  emoji: string;
  badgeClass: string;
  activeTabClass: string;
}

export const LEAD_CATEGORIES: LeadCategoryMeta[] = [
  {
    id: "jobz",
    label: "Jobz Leads",
    shortLabel: "Jobz",
    tag: "[Jobz]",
    emoji: "💼",
    badgeClass: "bg-blue-50 text-blue-800 border-blue-200",
    activeTabClass: "bg-blue-600 text-white border-blue-700",
  },
  {
    id: "digital_marketing",
    label: "Digital Marketing Leads",
    shortLabel: "Digital Marketing",
    tag: "[Digital Marketing]",
    emoji: "📣",
    badgeClass: "bg-purple-50 text-purple-800 border-purple-200",
    activeTabClass: "bg-purple-600 text-white border-purple-700",
  },
  {
    id: "tech",
    label: "Tech Leads",
    shortLabel: "Tech Leads",
    tag: "[Tech Leads]",
    emoji: "💻",
    badgeClass: "bg-emerald-50 text-emerald-800 border-emerald-200",
    activeTabClass: "bg-emerald-600 text-white border-emerald-700",
  },
];

export function getCategoryMeta(cat: LeadCategory): LeadCategoryMeta {
  return LEAD_CATEGORIES.find((c) => c.id === cat) || LEAD_CATEGORIES[0];
}

export function getLeadCategory(item: {
  leadSource?: string;
  lead_source?: string;
  courseInterested?: string;
  preferredDomain?: string;
  studentCourse?: string;
  remarks?: string;
}): LeadCategory {
  const src = String(item.leadSource || item.lead_source || "").toLowerCase();
  if (src.includes("[digital marketing]") || src.includes("digital marketing")) {
    return "digital_marketing";
  }
  if (src.includes("[tech leads]") || src.includes("[tech]") || src.includes("tech leads")) {
    return "tech";
  }
  if (src.includes("[jobz]")) {
    return "jobz";
  }
  return "jobz";
}

export function applyCategoryTag(leadSource: string, category: LeadCategory): string {
  const cleaned = String(leadSource || "Job Portal")
    .replace(/\[(Jobz|Digital Marketing|Tech Leads|Tech)\]\s*/gi, "")
    .trim();
  const meta = getCategoryMeta(category);
  return `${meta.tag} ${cleaned || "Direct"}`.trim();
}

export function cleanPhone10(raw?: string): string {
  const d = String(raw || "").replace(/\D/g, "");
  return d.length > 10 ? d.slice(-10) : d;
}

export const OFFICE_INTERNAL_NUMBERS = new Set([
  "9092322803",
  "9344337332",
  "7010539551",
  "9843173678",
  "7708406689",
  "9344337331",
  "6385817055",
]);

export function isOfficeInternalNumber(rawPhone?: string): boolean {
  const p10 = cleanPhone10(rawPhone);
  return p10.length === 10 && OFFICE_INTERNAL_NUMBERS.has(p10);
}

export type ProfileType = "jobseeker" | "recruiter";

export function getProfileType(item: {
  studentName?: string;
  student_name?: string;
  remarks?: string;
  mindset?: string;
  status?: string;
  courseInterested?: string;
  studentCourse?: string;
  notes?: any;
}): ProfileType {
  const rem = String(item.remarks || "").toLowerCase();
  const mindset = String(item.mindset || item.status || "").toLowerCase();
  const name = String(item.studentName || item.student_name || "").toLowerCase();
  const course = String(item.courseInterested || item.studentCourse || "").toLowerCase();
  const notesStr = Array.isArray(item.notes)
    ? item.notes.map((n: any) => String(n?.content || n || "")).join(" ").toLowerCase()
    : String(item.notes || "").toLowerCase();

  if (
    rem.includes("[hr / company]") ||
    notesStr.includes("[hr / company]") ||
    rem.includes("vacancies:") ||
    mindset === "requirement open" ||
    mindset === "not hiring" ||
    name.includes("pvt ltd") ||
    name.includes("technologies") ||
    name.includes("solutions") ||
    name.includes("software") ||
    name.includes("infotech") ||
    name.includes("consultancy") ||
    course.includes("hr")
  ) {
    return "recruiter";
  }
  return "jobseeker";
}
