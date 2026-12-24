"use client";

import React, { useState, useRef, useEffect } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import {
  Menu,
  Search,
  Plus,
  X,
  ExternalLink,
  Shield,
  Headphones,
  ChevronDown,
  UserCheck,
  Check,
  Lock,
  User,
  Settings,
  LogOut,
  Clock,
} from "lucide-react";
import { useCRM } from "@/context/CRMContext";
import { getISTDate } from "@/lib/ist";
import { backendUrl } from "@/lib/backendUrl";
import { SecurityPinModal } from "@/components/shared/SecurityPinModal";
import { UserProfileModal } from "@/components/shared/UserProfileModal";
import { AppUser } from "@/types";

interface HeaderProps {
  onMobileMenuToggle: () => void;
  onOpenAddLeadModal: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  onMobileMenuToggle,
  onOpenAddLeadModal,
}) => {
  const pathname = usePathname();
  const {
    leads,
    activeUserRole,
    setActiveUserRole,
    telecallers,
    users,
    currentUser,
    isManagementUnlocked,
    logoutUser,
    showToast,
  } = useCRM();

  const [activeAttSession, setActiveAttSession] = useState<any | null>(null);
  const [isPunchLoading, setIsPunchLoading] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isRoleDropdownOpen, setIsRoleDropdownOpen] = useState(false);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authTargetRole, setAuthTargetRole] = useState<"Owner" | "Admin" | "Telecaller">("Owner");
  const [authTargetUser, setAuthTargetUser] = useState<AppUser | null>(null);
  const roleDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (roleDropdownRef.current && !roleDropdownRef.current.contains(e.target as Node)) {
        setIsRoleDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const isOwner = activeUserRole === "Owner" || activeUserRole === "Owner / MD";
  const isAdmin = activeUserRole === "Admin" || activeUserRole === "Admin (Gopinath)" || activeUserRole === "Admin (Vijayakumar)";
  const isTelecaller = !isOwner && !isAdmin;

  const refreshMyAttendance = async () => {
    const name = String(currentUser?.name || "").trim();
    if (!name || !isTelecaller) {
      setActiveAttSession(null);
      return;
    }
    try {
      const res = await fetch(backendUrl(`/api/attendance?date=${getISTDate()}`), { cache: "no-store" });
      const data = await res.json();
      if (data?.success && Array.isArray(data.records)) {
        const mine = data.records
          .filter((r: any) => String(r.caller_name || "").trim().toLowerCase() === name.toLowerCase())
          .sort((a: any, b: any) => Number(a.punch_in_timestamp || 0) - Number(b.punch_in_timestamp || 0));
        const latest = mine[mine.length - 1];
        if (latest && latest.status !== "Punched Out" && !latest.logout_time) {
          setActiveAttSession(latest);
        } else {
          setActiveAttSession(null);
        }
      }
    } catch {}
  };

  useEffect(() => {
    refreshMyAttendance();
    const handler = () => refreshMyAttendance();
    window.addEventListener("wegrow-attendance-updated", handler);
    return () => window.removeEventListener("wegrow-attendance-updated", handler);
  }, [currentUser?.name, isTelecaller]);

  const handleWebPunchToggle = async () => {
    const name = String(currentUser?.name || "").trim();
    if (!name || isPunchLoading) return;
    setIsPunchLoading(true);
    try {
      const today = getISTDate();
      const nowMs = Date.now();
      const isOutAction = Boolean(activeAttSession);
      const payload = isOutAction
        ? {
            id: activeAttSession.id,
            callerName: name,
            date: today,
            status: "Punched Out",
            punchInTimestamp: activeAttSession.punch_in_timestamp || nowMs,
            punchOutTimestamp: nowMs,
          }
        : {
            id: `att-${today}-${name}-${nowMs}`,
            callerName: name,
            date: today,
            status: "Punched In",
            punchInTimestamp: nowMs,
          };

      const res = await fetch(backendUrl("/api/attendance"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (json?.success) {
        await refreshMyAttendance();
        window.dispatchEvent(new Event("wegrow-attendance-updated"));
        showToast({
          type: "success",
          title: isOutAction ? "Punched Out" : "Punched In",
          message: isOutAction
            ? `${name} punched out for today.`
            : `${name} punched in successfully from Web CRM!`,
        });
      } else {
        showToast({ type: "error", title: "Punch Failed", message: json?.error || "Could not update attendance." });
      }
    } catch {
      showToast({ type: "error", title: "Network Error", message: "Could not reach attendance server." });
    } finally {
      setIsPunchLoading(false);
    }
  };

  const staffList = [
    "Muthumeena",
  ];

  // Page title mapping for WeGrow Jobz
  const getPageMeta = () => {
    switch (pathname) {
      case "/":
        return { title: isOwner ? "Executive Jobz Overview" : "Telecaller Desk", breadcrumb: "Dashboard" };
      case "/leads":
        return { title: "Candidates Database & Import", breadcrumb: "Candidates" };
      case "/calls":
        return { title: "Call Logs & Durations", breadcrumb: "Call History" };
      case "/follow-ups":
        return { title: "Candidate Follow-up Tasks", breadcrumb: "Follow-ups" };
      case "/reports":
        return { title: "Placement & Calling Reports", breadcrumb: "Reports" };
      case "/settings":
        return { title: "System Settings", breadcrumb: "Settings" };
      default:
        if (pathname.startsWith("/leads/")) {
          return { title: "Candidate Profile", breadcrumb: "Candidates / Profile" };
        }
        return { title: "WeGrow Jobz", breadcrumb: "CRM" };
    }
  };

  const meta = getPageMeta();

  // Search matching candidates
  const searchResults = searchQuery.trim()
    ? leads
        .filter(
          (l) =>
            (l.studentName || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
            (l.phone || "").includes(searchQuery) ||
            (l.courseInterested || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
            ((l as any).preferredDomain || "").toLowerCase().includes(searchQuery.toLowerCase())
        )
        .slice(0, 5)
    : [];

  return (
    <header className="sticky top-0 z-30 h-16 bg-white border-b border-slate-200/80 shadow-xs flex items-center justify-between px-3 sm:px-6">
      {/* Left side: Hamburger + Page Titles */}
      <div className="flex items-center gap-3">
        <button
          onClick={onMobileMenuToggle}
          aria-label="Open navigation menu"
          className="p-2 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 lg:hidden"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div>
          <div className="flex items-center gap-1.5 text-xs text-slate-500 font-medium">
            <span className="font-bold text-blue-700">WeGrow Jobz</span>
            <span>/</span>
            <span className="text-slate-600 font-semibold">{meta.breadcrumb}</span>
          </div>
          <h1 className="text-lg font-bold text-slate-900 leading-tight">
            {meta.title}
          </h1>
        </div>
      </div>

      {/* Center: Global Candidate Search Bar */}
      <div className="relative hidden md:block w-72 lg:w-96">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            type="text"
            placeholder="Search candidate by name, phone, domain..."
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setIsSearchOpen(true);
            }}
            onFocus={() => setIsSearchOpen(true)}
            className="w-full pl-9 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
          />
          {searchQuery && (
            <button
              onClick={() => {
                setSearchQuery("");
                setIsSearchOpen(false);
              }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Global Search Results Dropdown */}
        {isSearchOpen && searchQuery.trim() && (
          <div className="absolute top-full left-0 right-0 mt-1.5 bg-white rounded-xl shadow-lg border border-slate-200 py-2 z-50 animate-in fade-in slide-in-from-top-2 duration-150">
            <div className="px-3 py-1 text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
              Candidates Found ({searchResults.length})
            </div>
            {searchResults.length === 0 ? (
              <div className="px-3 py-4 text-xs text-center text-slate-500">
                No matching candidate found for "{searchQuery}"
              </div>
            ) : (
              searchResults.map((lead) => (
                <Link
                  key={lead.id}
                  href={`/leads`}
                  onClick={() => setIsSearchOpen(false)}
                  className="flex items-center justify-between px-3 py-2 hover:bg-slate-50 transition-colors"
                >
                  <div>
                    <p className="text-xs font-semibold text-slate-800">
                      {lead.studentName}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {lead.phone} • {lead.courseInterested || "Job Placement"}
                    </p>
                  </div>
                  <span className="text-[10px] bg-blue-50 text-blue-700 border border-blue-200 px-2 py-0.5 rounded-full font-semibold">
                    {lead.status}
                  </span>
                </Link>
              ))
            )}
            <div className="border-t border-slate-100 mt-1 pt-1 px-3">
              <Link
                href="/leads"
                onClick={() => setIsSearchOpen(false)}
                className="text-xs text-blue-600 font-semibold hover:underline flex items-center justify-between py-1"
              >
                <span>View all Candidates</span>
                <ExternalLink className="w-3 h-3" />
              </Link>
            </div>
          </div>
        )}
      </div>

      {/* Right side: Punch In (Telecaller) + Add Candidate Button + Role Badge */}
      <div className="flex items-center gap-2 sm:gap-3">
        {isTelecaller && currentUser?.name && (
          <button
            type="button"
            disabled={isPunchLoading}
            onClick={handleWebPunchToggle}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer disabled:opacity-60 ${
              activeAttSession
                ? "bg-emerald-50 hover:bg-rose-50 text-emerald-800 hover:text-rose-700 border-emerald-300 hover:border-rose-300"
                : "bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600 shadow-xs"
            }`}
            title={
              activeAttSession
                ? `Punched in at ${activeAttSession.login_time || "today"} — Click to Punch Out`
                : "Click to Punch In from Web CRM"
            }
          >
            <Clock className="w-3.5 h-3.5" />
            <span>
              {isPunchLoading
                ? "Saving..."
                : activeAttSession
                ? `Punched In (${activeAttSession.login_time || "Live"}) • Out`
                : "Punch In"}
            </span>
          </button>
        )}

        {/* + Add Candidate Button */}
        <button
          onClick={onOpenAddLeadModal}
          className="flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-xs hover:shadow transition-all"
        >
          <Plus className="w-4 h-4 stroke-[2.5]" />
          <span>Add Candidate</span>
        </button>

        {/* My Profile Button */}
        <button
          onClick={() => setIsProfileModalOpen(true)}
          className="flex items-center gap-2 pl-1.5 pr-2.5 py-1.5 bg-slate-50 hover:bg-slate-100 border border-slate-200/90 rounded-xl transition-all shadow-2xs group cursor-pointer"
          title="My Profile, Password & Settings"
        >
          <div className="w-7 h-7 rounded-full bg-blue-100 border border-blue-200 overflow-hidden flex items-center justify-center font-bold text-blue-700 text-xs shrink-0">
            {currentUser?.avatar ? (
              <img src={currentUser.avatar} alt={currentUser.name} className="w-full h-full object-cover" />
            ) : (
              (currentUser?.name || "ME").slice(0, 2).toUpperCase()
            )}
          </div>
          <div className="text-left hidden sm:block">
            <span className="block text-xs font-bold text-slate-800 leading-tight">
              {currentUser?.name || "My Profile"}
            </span>
            <span className="block text-[10px] text-slate-400 font-semibold leading-none">
              {currentUser?.role || "Staff"}
            </span>
          </div>
          <Settings className="w-3.5 h-3.5 text-slate-400 group-hover:text-blue-600 transition-colors" />
        </button>

        {/* Locked Role Badge + Sign Out Only (No Role/User Switching) */}
        <div className="flex items-center gap-2">
          <span className="flex items-center gap-1.5 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700">
            {isOwner ? (
              <>
                <Shield className="w-3.5 h-3.5 text-blue-600" />
                <span className="text-blue-900">Owner</span>
              </>
            ) : currentUser?.role === "Admin" || activeUserRole.includes("Admin") ? (
              <>
                <UserCheck className="w-3.5 h-3.5 text-purple-600" />
                <span className="text-purple-900">Admin</span>
              </>
            ) : (
              <>
                <Headphones className="w-3.5 h-3.5 text-emerald-600" />
                <span className="text-emerald-900">Telecaller</span>
              </>
            )}
          </span>

          <button
            type="button"
            onClick={() => {
              logoutUser();
              setAuthTargetRole("Owner");
              setAuthTargetUser(null);
              setIsAuthModalOpen(true);
            }}
            className="flex items-center gap-1.5 px-3 py-2 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-xl text-xs font-bold text-rose-700 transition-colors cursor-pointer"
            title="Sign Out to switch account"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Sign Out</span>
          </button>
        </div>
      </div>

      {/* Account Security Login Modal */}
      <SecurityPinModal
        isOpen={isAuthModalOpen}
        onClose={() => setIsAuthModalOpen(false)}
        targetRole={authTargetRole}
        targetUser={authTargetUser}
        onSuccess={(user) => {
          if (user) {
            setActiveUserRole(user.role);
          } else {
            setActiveUserRole(authTargetRole);
          }
        }}
      />

      {/* My Profile & Settings Modal */}
      <UserProfileModal
        isOpen={isProfileModalOpen}
        onClose={() => setIsProfileModalOpen(false)}
      />
    </header>
  );
};
