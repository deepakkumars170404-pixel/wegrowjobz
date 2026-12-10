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
