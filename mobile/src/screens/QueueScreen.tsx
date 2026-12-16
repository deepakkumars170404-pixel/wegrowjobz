import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  TextInput,
  RefreshControl,
  ActivityIndicator,
  Platform,
  ScrollView,
} from "react-native";
import { THEME } from "../constants/theme";
import { Lead, WEGROW_STAFF_MEMBERS, AppMode } from "../types";
import { ApiService } from "../services/api";
import { StorageService } from "../services/storage";
import { TelephonyService } from "../services/telephony";
import { getISTDate } from "../utils/ist";
import {
  Phone,
  MessageCircle,
  FileEdit,
  Clock,
  Search,
  Users,
  GraduationCap,
  Building2,
  X,
  Filter,
  RefreshCw,
  User,
  ArrowUpDown,
} from "lucide-react-native";

interface QueueScreenProps {
  onOpenCallModal?: (lead: Lead) => void;
  appMode?: AppMode;
}

export const QueueScreen: React.FC<QueueScreenProps> = ({ onOpenCallModal, appMode = "jobz" }) => {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [priorityFilter, setPriorityFilter] = useState<"All" | "Hot" | "Warm" | "Follow-up">("All");
  const [dayFilter, setDayFilter] = useState<"All" | "Yesterday" | "Today">("Today");
  const [showFilters, setShowFilters] = useState(false);
  const [selectedStaff, setSelectedStaff] = useState<string>("Muthumeena");
  const [sortBy, setSortBy] = useState<"upcoming" | "newest" | "oldest">("upcoming");
  const [staffList, setStaffList] = useState<string[]>(["Muthumeena"]);

  const loadQueue = useCallback(async () => {
    StorageService.getSettings()
      .then((s) => {
        if (s?.callerName) {
          setSelectedStaff(s.callerName);
        }
      })
      .catch(() => {});
    StorageService.getStaffMembers().then((list: string[]) => {
      if (list && list.length > 0) setStaffList(list);
    }).catch(() => {});
    setErrorMsg(null);
    const result = await ApiService.fetchTodayQueue();
    if (result.leads) {
      setLeads(result.leads);
    }
    if (result.error) {
      setErrorMsg(result.error);
    }
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    loadQueue();
    const timer = setInterval(() => {
      loadQueue();
    }, 10000);
    return () => clearInterval(timer);
  }, [loadQueue, appMode]);

  const onRefresh = () => {
    setRefreshing(true);
    loadQueue();
  };

  const handleCallLead = async (lead: Lead) => {
    await TelephonyService.dialViaSIM(lead.phone, lead.studentName, appMode);
  };

  const handleWhatsApp = (lead: Lead) => {
    TelephonyService.openWhatsAppChat(lead.phone, lead.studentName, lead.courseInterested);
  };

  const isFollowUpLead = useCallback((l: Lead): boolean => {
    const hasFollowUpDate = Boolean(
      l.nextFollowUpDate &&
      String(l.nextFollowUpDate).trim().length > 0 &&
      l.nextFollowUpDate !== "-" &&
      l.nextFollowUpDate !== "null" &&
      l.nextFollowUpDate !== "undefined"
    );
    const hasFollowUpTime = Boolean(
      l.nextFollowUpTime &&
      String(l.nextFollowUpTime).trim().length > 0 &&
      l.nextFollowUpTime !== "-"
    );
    const isStatusFollowUp =
      l.status === "Follow-up" ||
      (l.status as string) === "Call Later" ||
      (l.status as string) === "Counselling Scheduled";
    const isStageFollowUp =
      l.stage === "Call Scheduled" ||
      (l.stage as string) === "Follow-up";

    return hasFollowUpDate || hasFollowUpTime || isStatusFollowUp || isStageFollowUp;
  }, []);

  // Filter and DEDUPLICATE leads by 10-digit phone number so no student appears twice, then sort
  const uniqueLeads = useMemo(() => {
    const q = search.toLowerCase().trim();
    const todayStr = getISTDate();
    const filtered = leads.filter((l) => {
      // 0. Mode Filter: Admission vs Jobz
      if (appMode === "admission") {
        if (l.appMode === "jobz") return false;
      } else if (appMode === "jobz") {
        if (l.appMode === "admission") return false;
      }

      // 0b. Smart Queue Filter (when not searching):
      // - Start fresh from 2026-12-16 onwards (hide older pre-2026-12-16 DB leads without deleting DB)
      // - Keep ONLY uncalled leads, Not Answered (0s) leads, and due Follow-ups (nextFollowUpDate <= today)
      // - Hide future follow-ups (nextFollowUpDate > today)
      // - Hide already spoken / completed leads (Interested, Not Interested, etc.)
      const QUEUE_START_DATE = "2026-12-16";
      if (!q) {
        const rawFu = String(l.nextFollowUpDate || "").trim();
        const isValidFu = /^\d{4}-\d{2}-\d{2}$/.test(rawFu);
        const rawEnq = String(l.enquiryDate || "").slice(0, 10);
        const isValidEnq = /^\d{4}-\d{2}-\d{2}$/.test(rawEnq);

        // Hide leads created before QUEUE_START_DATE unless they have a new follow-up >= QUEUE_START_DATE
        const hasNewImport = isValidEnq && rawEnq >= QUEUE_START_DATE;
        const hasNewFu = isValidFu && rawFu >= QUEUE_START_DATE;
        if (!hasNewImport && !hasNewFu) {
          return false;
        }

        if (isValidFu && rawFu > todayStr) {
          return false;
        }
        const hasDueFu = isValidFu && rawFu <= todayStr;
        const st = String(l.status || "").toLowerCase();
        const lastOut = String(l.lastCallOutcome || "").toLowerCase();
        const hasSpokenCall =
          Array.isArray(l.callHistory) && l.callHistory.some((c) => (c.durationSeconds || 0) > 0);
        const isNotAnswered =
          st.includes("not answered") ||
          st.includes("not attended") ||
          st.includes("missed") ||
          lastOut.includes("not answered") ||
          lastOut.includes("not attended") ||
          lastOut.includes("missed");

        const isCompletedStatus =
          st === "interested" ||
          st === "not interested" ||
          st === "shortlisted" ||
          st === "placed" ||
          st === "lost" ||
          st === "closed" ||
          st === "requirement open" ||
          st === "not hiring";

        // If already spoken or completed, hide from Queue (unless explicitly scheduled as Follow-up due today/earlier)
        if ((hasSpokenCall || isCompletedStatus) && !(hasDueFu && st === "follow-up")) {
          return false;
        }
        // If called today and Not Answered (0s), hide for rest of today -> auto-appears next day as 2nd Follow-up!
        const lastCallDay = String(l.lastCallDate || "").slice(0, 10);
        if (isNotAnswered && lastCallDay === todayStr) {
          return false;
        }
        // If called before with no spoken duration and NOT marked Not Answered, keep only if uncalled or Not Answered or Follow-up due
        if (!isNotAnswered && (l.callCount || 0) > 0 && !hasDueFu) {
          return false;
        }
      }

      // 1. Staff Filter
      if (selectedStaff !== "All") {
        const caller = (l.assignedCaller || "").toLowerCase();
        if (!caller.includes(selectedStaff.toLowerCase())) {
          return false;
        }
      }

      // 2. Search Query
      if (q) {
        const student = (l.studentName || "").toLowerCase();
        const phone = (l.phone || "").toLowerCase();
        const course = (l.courseInterested || "").toLowerCase();
        const college = (l.collegeName || "").toLowerCase();
        const qual = (l.qualification || "").toLowerCase();
        const matches =
          student.includes(q) ||
          phone.includes(q) ||
          course.includes(q) ||
          college.includes(q) ||
          qual.includes(q);
        if (!matches) return false;
      }

      // 3. Priority / Stage Filter
      if (priorityFilter === "Hot" && l.priority !== "Hot") return false;
      if (priorityFilter === "Warm" && l.priority !== "Warm") return false;
      if (priorityFilter === "Follow-up" && !isFollowUpLead(l)) {
        return false;
      }

      // 4. Day Filter (Yesterday Pending vs Today)
      if (dayFilter !== "All") {
        const todayStr = getISTDate();
        const rawTarget = (l.nextFollowUpDate && l.nextFollowUpDate !== "-" ? l.nextFollowUpDate : l.enquiryDate) || "";
        let dateOnly = String(rawTarget).slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOnly) && rawTarget) {
          const parsed = new Date(rawTarget);
          if (!isNaN(parsed.getTime())) {
            dateOnly = getISTDate(parsed);
          }
        }
        if (dayFilter === "Today" && dateOnly !== todayStr) return false;
        if (dayFilter === "Yesterday") {
          const isCompleted = l.stage === "Placed" || l.stage === "Closed" || l.status === "Not Interested";
          if (isCompleted || !dateOnly || dateOnly >= todayStr) return false;
        }
      }

      return true;
    });

    const seenPhones = new Set<string>();
    const deduped: Lead[] = [];
    for (const lead of filtered) {
      const cleanPhone = (lead.phone || "").replace(/\D/g, "").slice(-10);
      const key = cleanPhone || lead.id;
      if (!seenPhones.has(key)) {
        seenPhones.add(key);
        deduped.push(lead);
      }
    }

    const getLeadLatestActivityTime = (lead: Lead): number => {
      if (lead.lastCallDate && lead.lastCallDate !== "-") {
        const parsed = new Date(lead.lastCallDate).getTime();
        if (!isNaN(parsed)) return parsed;
      }
      if (lead.enquiryDate && lead.enquiryDate !== "-") {
        const parsed = new Date(lead.enquiryDate).getTime();
        if (!isNaN(parsed)) return parsed;
      }
      const match = String(lead.id || "").match(/\d{10,13}/);
      if (match) {
        const num = parseInt(match[0], 10);
        if (num > 1000000000) return num;
      }
      return 0;
    };

    // Sort: upcoming (nearest follow-up due), newest (recent activity/calls), oldest
    return deduped.sort((a, b) => {
      if (sortBy === "upcoming") {
        // Always move leads already called today to the bottom first
        const todayStr = getISTDate();
        const isCalledToday = (lead: Lead) => {
          if (!lead.lastCallDate || lead.lastCallDate === "-") return false;
          const s = String(lead.lastCallDate);
          if (s.slice(0, 10) === todayStr) return true;
          const p = new Date(s);
          return !isNaN(p.getTime()) && getISTDate(p) === todayStr;
        };
        const aCalledToday = isCalledToday(a);
        const bCalledToday = isCalledToday(b);
        if (!aCalledToday && bCalledToday) return -1;
        if (aCalledToday && !bCalledToday) return 1;

        // Prioritize uncalled leads (0 calls) above previously called leads
        const aUncalled = !a.callCount || a.callCount === 0;
        const bUncalled = !b.callCount || b.callCount === 0;
        if (aUncalled && !bUncalled) return -1;
        if (!aUncalled && bUncalled) return 1;

        const aHas = Boolean(
          a.nextFollowUpDate &&
          a.nextFollowUpDate !== "-" &&
          a.nextFollowUpDate !== "null"
        );
        const bHas = Boolean(
          b.nextFollowUpDate &&
          b.nextFollowUpDate !== "-" &&
          b.nextFollowUpDate !== "null"
        );
        if (aHas && !bHas) return -1;
        if (!aHas && bHas) return 1;
        if (aHas && bHas) {
          const aDate = a.nextFollowUpDate || "9999-12-31";
          const bDate = b.nextFollowUpDate || "9999-12-31";
          if (aDate !== bDate) return aDate.localeCompare(bDate);
          return (a.nextFollowUpTime || "").localeCompare(b.nextFollowUpTime || "");
        }
        return getLeadLatestActivityTime(b) - getLeadLatestActivityTime(a);
      } else if (sortBy === "oldest") {
        return getLeadLatestActivityTime(a) - getLeadLatestActivityTime(b);
      } else {
        // "newest" / recent activity
        return getLeadLatestActivityTime(b) - getLeadLatestActivityTime(a);
      }
    });
  }, [leads, search, priorityFilter, selectedStaff, sortBy, isFollowUpLead]);

  // Counts reflecting selected staff member (or all)
  const staffFilteredLeads = useMemo(() => {
    if (selectedStaff === "All") return leads;
    return leads.filter((l) =>
      (l.assignedCaller || "").toLowerCase().includes(selectedStaff.toLowerCase())
    );
  }, [leads, selectedStaff]);

  const totalCount = staffFilteredLeads.length;
  const hotCount = useMemo(() => staffFilteredLeads.filter((l) => l.priority === "Hot").length, [staffFilteredLeads]);
  const warmCount = useMemo(() => staffFilteredLeads.filter((l) => l.priority === "Warm").length, [staffFilteredLeads]);
  const followUpCount = useMemo(
    () => staffFilteredLeads.filter(isFollowUpLead).length,
    [staffFilteredLeads, isFollowUpLead]
  );

  const renderLeadCard = useCallback(({ item }: { item: Lead }) => {
    const isHot = item.priority === "Hot";
    const initial = (item.studentName || "S").trim().charAt(0).toUpperCase();

    return (
      <View style={[styles.card, isHot && styles.hotCardBorder]}>
        {/* Top Row: Avatar, Student Name, Phone & Priority */}
        <View style={styles.cardHeader}>
          <View style={styles.studentInfoLeft}>
            <View style={[styles.avatarCircle, isHot ? styles.avatarHot : styles.avatarNormal]}>
              <Text style={styles.avatarText}>{initial}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <View style={styles.nameRow}>
                <Text style={styles.leadName} numberOfLines={1}>
                  {item.studentName}
                </Text>
                <View style={styles.phonePill}>
                  <Text style={styles.phoneText}>{item.phone}</Text>
                </View>
              </View>
              <Text style={styles.courseText} numberOfLines={1}>
                Role: <Text style={styles.courseHighlight}>{item.preferredDomain || item.courseInterested || "General"}</Text>
              </Text>
            </View>
          </View>

          {/* Badges: Priority & Stage */}
          <View style={styles.badgeCol}>
            <View
              style={[
                styles.priorityBadge,
                item.priority === "Hot"
                  ? styles.badgeHot
                  : item.priority === "Warm"
                  ? styles.badgeWarm
                  : styles.badgeCold,
              ]}
            >
              <Text
                style={[
                  styles.priorityText,
                  item.priority === "Hot"
                    ? styles.textHot
                    : item.priority === "Warm"
                    ? styles.textWarm
                    : styles.textCold,
                ]}
              >
                {item.priority || "Warm"}
              </Text>
            </View>
            <View style={styles.stageBadge}>
              <Text style={styles.stageText} numberOfLines={1}>
                {item.stage || item.status || "New"}
              </Text>
            </View>
            {/* Feature 3: Repeat Caller / 1st Time Badge */}
            <View
              style={{
                backgroundColor: !item.callCount || item.callCount === 0 ? "#DCFCE7" : "#FEF3C7",
                paddingHorizontal: 6,
                paddingVertical: 2,
                borderRadius: 4,
                marginTop: 3,
                alignSelf: "flex-end",
              }}
            >
              <Text
                style={{
                  fontSize: 9,
                  fontWeight: "700",
                  color: !item.callCount || item.callCount === 0 ? "#15803D" : "#B45309",
                }}
              >
                {!item.callCount || item.callCount === 0
                  ? "★ 1st Time"
                  : item.callCount === 1
                  ? "2nd Follow-up"
                  : `Follow-up #${item.callCount + 1}`}
              </Text>
            </View>
          </View>
        </View>

        {/* Academic & Job Preference Row */}
        {(item.qualification || item.collegeName || item.preferredDomain || item.experienceYears) && (
          <View style={styles.academicRow}>
            {item.preferredDomain ? (
              <View style={[styles.academicBadge, { backgroundColor: "#E0F2FE", borderColor: "#BAE6FD" }]}>
                <Text style={[styles.academicBadgeText, { color: "#0369A1" }]}>
                  💼 {item.preferredDomain} ({item.experienceYears || "Fresher"})
                </Text>
              </View>
            ) : null}
            {item.qualification ? (
              <View style={styles.academicBadge}>
                <GraduationCap size={11} color="#92400E" strokeWidth={2} />
                <Text style={styles.academicBadgeText}>
                  {item.qualification} {item.passedOutYear ? `(${item.passedOutYear})` : ""}
                </Text>
              </View>
            ) : null}
            {item.collegeName ? (
              <View style={styles.collegeBadge}>
                <Building2 size={11} color="#475569" strokeWidth={2} />
                <Text style={styles.collegeBadgeText} numberOfLines={1}>
                  {item.collegeName}
                </Text>
              </View>
            ) : null}
          </View>
        )}

        {/* Counselor & Follow-up Info */}
        <View style={styles.metaRow}>
          <Text style={styles.metaText}>
            Staff: <Text style={{ fontWeight: "700", color: "#334155" }}>{item.assignedCaller || "Unassigned"}</Text>
            {item.callCount !== undefined ? ` • Calls: ${item.callCount}` : ""}
          </Text>
          {item.nextFollowUpDate ? (
            <View style={styles.followUpTag}>
              <Clock size={10} color="#B45309" strokeWidth={2.2} />
              <Text style={styles.followUpTagText}>
                Due: {item.nextFollowUpDate} {item.nextFollowUpTime || ""}
              </Text>
            </View>
          ) : null}
        </View>

        {/* Action Buttons: 1-Tap SIM Call, 1-Tap WhatsApp, Log */}
        <View style={styles.actionsRow}>
          <TouchableOpacity
            style={styles.callButton}
            onPress={() => handleCallLead(item)}
            activeOpacity={0.8}
          >
            <Phone size={13} color="#FFFFFF" strokeWidth={2.5} />
            <Text style={styles.callButtonText}>Call SIM</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.waButton}
            onPress={() => handleWhatsApp(item)}
            activeOpacity={0.8}
          >
            <MessageCircle size={13} color="#FFFFFF" strokeWidth={2.5} />
            <Text style={styles.waButtonText}>WhatsApp</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.dispButton}
            onPress={() => {
              if (onOpenCallModal) onOpenCallModal(item);
            }}
            activeOpacity={0.7}
          >
            <FileEdit size={13} color="#475569" strokeWidth={2.2} />
            <Text style={styles.dispButtonText}>Log</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }, [onOpenCallModal]);

  return (
    <View style={styles.container}>
      {/* 1. Header Banner */}
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <View style={styles.headerTitleRow}>
            <Users size={18} color="#1E40AF" strokeWidth={2.5} />
            <Text style={styles.headerTitle}>
              {appMode === "jobz" ? "Job Candidates Queue" : "Student Call Queue"}
            </Text>
          </View>
          <Text style={styles.headerSubtitle}>
            {appMode === "jobz"
              ? "WeGrow Jobz • Placement Telecalling"
              : "Wegrow Skill Campus • Daily Telecalling"}
          </Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <TouchableOpacity
            style={[styles.refreshHeaderBtn, showFilters && { backgroundColor: "#DBEAFE", borderColor: "#93C5FD" }]}
            onPress={() => setShowFilters((v) => !v)}
            activeOpacity={0.7}
          >
            <Filter size={12} color="#1D4ED8" strokeWidth={2.4} style={{ marginRight: 4 }} />
            <Text style={styles.refreshHeaderText}>{showFilters ? "Hide ▴" : "Filters ▾"}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.refreshHeaderBtn} onPress={onRefresh} activeOpacity={0.7}>
            <RefreshCw size={12} color="#1D4ED8" strokeWidth={2.4} style={{ marginRight: 4 }} />
            <Text style={styles.refreshHeaderText}>Refresh</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Offline Notice if CRM is unreachable */}
      {errorMsg && (
        <View style={styles.noticeBar}>
          <Text style={styles.noticeText}>
            Offline Mode: Showing cached {appMode === "jobz" ? "candidate" : "student"} queue
          </Text>
        </View>
      )}

      {showFilters && (
        <>
          {/* 2. Staff Filter Horizontal Chips */}
          <View style={styles.staffFilterSection}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.staffChipsContainer}
        >
          <TouchableOpacity
            style={[styles.staffChip, selectedStaff === "All" && styles.staffChipActive]}
            onPress={() => setSelectedStaff("All")}
            activeOpacity={0.7}
          >
            <Text style={[styles.staffChipText, selectedStaff === "All" && styles.staffChipTextActive]}>
              All Staff ({leads.length})
            </Text>
          </TouchableOpacity>

          {staffList.map((staff) => {
            const count = leads.filter((l) =>
              (l.assignedCaller || "").toLowerCase().includes(staff.toLowerCase())
            ).length;
            const isSelected = selectedStaff === staff;
            return (
              <TouchableOpacity
                key={staff}
                style={[styles.staffChip, isSelected && styles.staffChipActive]}
                onPress={() => setSelectedStaff(staff)}
                activeOpacity={0.7}
              >
                <Text style={[styles.staffChipText, isSelected && styles.staffChipTextActive]}>
                  {staff} ({count})
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* 3. Priority & Follow-up Filter Tabs */}
      <View style={styles.filterTabsRow}>
        <TouchableOpacity
          style={[styles.filterTab, priorityFilter === "All" && styles.filterTabActive]}
          onPress={() => setPriorityFilter("All")}
          activeOpacity={0.7}
        >
          <Text style={[styles.filterTabText, priorityFilter === "All" && styles.filterTabTextActive]}>
            All ({totalCount})
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.filterTab, priorityFilter === "Hot" && styles.filterTabHot]}
          onPress={() => setPriorityFilter("Hot")}
          activeOpacity={0.7}
        >
          <Text style={[styles.filterTabText, priorityFilter === "Hot" && styles.filterTextHot]}>
            🔥 Hot ({hotCount})
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.filterTab, priorityFilter === "Warm" && styles.filterTabWarm]}
          onPress={() => setPriorityFilter("Warm")}
          activeOpacity={0.7}
        >
          <Text style={[styles.filterTabText, priorityFilter === "Warm" && styles.filterTextWarm]}>
            ⭐ Warm ({warmCount})
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.filterTab, priorityFilter === "Follow-up" && styles.filterTabFu]}
          onPress={() => setPriorityFilter("Follow-up")}
          activeOpacity={0.7}
        >
          <Text style={[styles.filterTabText, priorityFilter === "Follow-up" && styles.filterTextFu]}>
            📅 Follow-up ({followUpCount})
          </Text>
        </TouchableOpacity>
      </View>

      {/* 4. Search Bar & Sort Selector */}
      <View style={styles.searchAndSortContainer}>
        <View style={styles.searchInputWrapper}>
          <Search size={14} color="#94A3B8" style={{ marginRight: 6 }} />
          <TextInput
            style={styles.searchInput}
            placeholder={
              appMode === "jobz"
                ? "Search candidate, phone, domain, college..."
                : "Search student, phone, course..."
            }
            placeholderTextColor="#94A3B8"
            value={search}
            onChangeText={setSearch}
            clearButtonMode="while-editing"
          />
          {search.length > 0 && (
            <TouchableOpacity onPress={() => setSearch("")} style={{ padding: 4 }}>
              <X size={13} color="#64748B" strokeWidth={2.5} />
            </TouchableOpacity>
          )}
        </View>

        {/* Sort Selector Bar (Upcoming / Newest / Oldest) */}
        <View style={styles.sortRow}>
          <View style={styles.sortLabelGroup}>
            <ArrowUpDown size={11} color="#475569" strokeWidth={2.2} />
            <Text style={styles.sortLabelText}>Sort Queue:</Text>
          </View>
          <View style={styles.sortButtonsPill}>
            <TouchableOpacity
              style={[styles.sortBtn, sortBy === "upcoming" && styles.sortBtnActive]}
              onPress={() => setSortBy("upcoming")}
              activeOpacity={0.7}
            >
              <Text style={[styles.sortBtnText, sortBy === "upcoming" && styles.sortBtnTextActive]}>
                🕒 Upcoming Due
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.sortBtn, sortBy === "newest" && styles.sortBtnActive]}
              onPress={() => setSortBy("newest")}
              activeOpacity={0.7}
            >
              <Text style={[styles.sortBtnText, sortBy === "newest" && styles.sortBtnTextActive]}>
                🆕 Newest
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.sortBtn, sortBy === "oldest" && styles.sortBtnActive]}
              onPress={() => setSortBy("oldest")}
              activeOpacity={0.7}
            >
              <Text style={[styles.sortBtnText, sortBy === "oldest" && styles.sortBtnTextActive]}>
                ⏳ Oldest
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Day Filter Bar (All / Yesterday Pending / Today) */}
        <View style={[styles.sortRow, { marginTop: 6 }]}>
          <View style={styles.sortLabelGroup}>
            <Clock size={11} color="#475569" strokeWidth={2.2} />
            <Text style={styles.sortLabelText}>Day:</Text>
          </View>
          <View style={styles.sortButtonsPill}>
            <TouchableOpacity
              style={[styles.sortBtn, dayFilter === "All" && styles.sortBtnActive]}
              onPress={() => setDayFilter("All")}
              activeOpacity={0.7}
            >
              <Text style={[styles.sortBtnText, dayFilter === "All" && styles.sortBtnTextActive]}>
                All
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.sortBtn, dayFilter === "Yesterday" && styles.sortBtnActive]}
              onPress={() => setDayFilter("Yesterday")}
              activeOpacity={0.7}
            >
              <Text style={[styles.sortBtnText, dayFilter === "Yesterday" && styles.sortBtnTextActive]}>
                ⏮ Yesterday Pending
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.sortBtn, dayFilter === "Today" && styles.sortBtnActive]}
              onPress={() => setDayFilter("Today")}
              activeOpacity={0.7}
            >
              <Text style={[styles.sortBtnText, dayFilter === "Today" && styles.sortBtnTextActive]}>
                📅 Today
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
        </>
      )}

      {/* 4. Queue List */}
      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#2563EB" />
          <Text style={styles.loadingText}>Syncing leads with Wegrow CRM...</Text>
        </View>
      ) : (
        <FlatList
          data={uniqueLeads}
          keyExtractor={(item) => item.id}
          renderItem={renderLeadCard}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          initialNumToRender={8}
          maxToRenderPerBatch={10}
          windowSize={7}
          removeClippedSubviews={Platform.OS === "android"}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor="#2563EB"
              colors={["#2563EB"]}
            />
          }
          ListEmptyComponent={
            <View style={styles.centerEmpty}>
              <Users size={36} color="#CBD5E1" strokeWidth={1.5} />
              <Text style={styles.emptyTitle}>
                {appMode === "jobz" ? "No Job Candidates in Queue" : "No Students in Queue"}
              </Text>
              <Text style={styles.emptySub}>
                {search
                  ? "No leads matched your search query."
                  : appMode === "jobz"
                  ? "Import candidates from Web CRM or pull down to refresh."
                  : "Pull down to refresh from Wegrow Cloud CRM."}
              </Text>
            </View>
          }
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#F8FAFC",
  },
  header: {
    paddingTop: 14,
    paddingHorizontal: 16,
    paddingBottom: 12,
    backgroundColor: "#FFFFFF",
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  headerTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  headerTitle: {
    color: "#0F172A",
    fontSize: 18,
    fontWeight: "900",
    letterSpacing: -0.3,
  },
  headerSubtitle: {
    color: "#64748B",
    fontSize: 11,
    marginTop: 2,
  },
  refreshHeaderBtn: {
    backgroundColor: "#EFF6FF",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#BFDBFE",
    flexDirection: "row",
    alignItems: "center",
  },
  refreshHeaderText: {
    color: "#1D4ED8",
    fontSize: 11,
    fontWeight: "800",
  },
  noticeBar: {
    backgroundColor: "#FEF3C7",
    paddingVertical: 6,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: "#FDE68A",
  },
  noticeText: {
    color: "#92400E",
    fontSize: 11,
    fontWeight: "700",
    textAlign: "center",
  },
  filterTabsRow: {
    flexDirection: "row",
    paddingHorizontal: 14,
    paddingTop: 10,
    gap: 6,
  },
  filterTab: {
    flex: 1,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    paddingVertical: 6,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  filterTabActive: {
    backgroundColor: "#1E40AF",
    borderColor: "#1E40AF",
  },
  filterTabHot: {
    backgroundColor: "#FEF2F2",
    borderColor: "#FECACA",
  },
  filterTabWarm: {
    backgroundColor: "#FFFBEB",
    borderColor: "#FDE68A",
  },
  filterTabFu: {
    backgroundColor: "#EEF2FF",
    borderColor: "#C7D2FE",
  },
  filterTabText: {
    color: "#475569",
    fontSize: 10.5,
    fontWeight: "700",
  },
  filterTabTextActive: {
    color: "#FFFFFF",
    fontWeight: "800",
  },
  filterTextHot: {
    color: "#B91C1C",
    fontWeight: "800",
  },
  filterTextWarm: {
    color: "#B45309",
    fontWeight: "800",
  },
  filterTextFu: {
    color: "#4338CA",
    fontWeight: "800",
  },
  staffFilterSection: {
    paddingVertical: 8,
    backgroundColor: "#FFFFFF",
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
  },
  staffChipsContainer: {
    paddingHorizontal: 14,
    gap: 6,
  },
  staffChip: {
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 16,
  },
  staffChipActive: {
    backgroundColor: "#1E40AF",
    borderColor: "#1E40AF",
  },
  staffChipText: {
    color: "#475569",
    fontSize: 11,
    fontWeight: "700",
  },
  staffChipTextActive: {
    color: "#FFFFFF",
    fontWeight: "800",
  },
  searchAndSortContainer: {
    paddingHorizontal: 14,
    paddingTop: 8,
    paddingBottom: 4,
    gap: 7,
  },
  searchInputWrapper: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderRadius: 10,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    height: 36,
  },
  searchInput: {
    flex: 1,
    color: "#0F172A",
    fontSize: 12,
    fontWeight: "500",
    paddingVertical: 0,
  },
  sortRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#FFFFFF",
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  sortLabelGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  sortLabelText: {
    color: "#475569",
    fontSize: 11,
    fontWeight: "700",
  },
  sortButtonsPill: {
    flexDirection: "row",
    gap: 4,
  },
  sortBtn: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 7,
    backgroundColor: "#F1F5F9",
  },
  sortBtnActive: {
    backgroundColor: "#1E40AF",
  },
  sortBtnText: {
    color: "#64748B",
    fontSize: 10.5,
    fontWeight: "700",
  },
  sortBtnTextActive: {
    color: "#FFFFFF",
    fontWeight: "800",
  },
  listContent: {
    paddingHorizontal: 14,
    paddingBottom: 30,
  },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 14,
    padding: 13,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1.5,
  },
  hotCardBorder: {
    borderColor: "#FCA5A5",
    borderLeftWidth: 3.5,
    borderLeftColor: "#EF4444",
  },
  cardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 4,
  },
  studentInfoLeft: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 9,
    flex: 1,
  },
  avatarCircle: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  avatarHot: {
    backgroundColor: "#DC2626",
  },
  avatarNormal: {
    backgroundColor: "#1E40AF",
  },
  avatarText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "900",
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
  },
  leadName: {
    color: "#0F172A",
    fontSize: 14,
    fontWeight: "800",
  },
  phonePill: {
    backgroundColor: "#F1F5F9",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 5,
  },
  phoneText: {
    color: "#475569",
    fontSize: 10.5,
    fontFamily: "monospace",
    fontWeight: "700",
  },
  courseText: {
    color: "#64748B",
    fontSize: 11,
    marginTop: 2,
  },
  courseHighlight: {
    color: "#1E3A8A",
    fontWeight: "700",
  },
  badgeCol: {
    alignItems: "flex-end",
    gap: 3,
    marginLeft: 6,
  },
  priorityBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
  },
  badgeHot: {
    backgroundColor: "#FEF2F2",
    borderColor: "#FECACA",
  },
  badgeWarm: {
    backgroundColor: "#FFFBEB",
    borderColor: "#FDE68A",
  },
  badgeCold: {
    backgroundColor: "#F0F9FF",
    borderColor: "#BAE6FD",
  },
  priorityText: {
    fontSize: 9.5,
    fontWeight: "800",
  },
  textHot: {
    color: "#DC2626",
  },
  textWarm: {
    color: "#D97706",
  },
  textCold: {
    color: "#0284C7",
  },
  stageBadge: {
    backgroundColor: "#F1F5F9",
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 5,
  },
  stageText: {
    color: "#475569",
    fontSize: 9.5,
    fontWeight: "600",
  },
  academicRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 5,
    marginTop: 3,
    marginBottom: 5,
  },
  academicBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3.5,
    backgroundColor: "#FFFBEB",
    borderWidth: 1,
    borderColor: "#FDE68A",
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  academicBadgeText: {
    color: "#92400E",
    fontSize: 10,
    fontWeight: "700",
  },
  collegeBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3.5,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    maxWidth: "90%",
  },
  collegeBadgeText: {
    color: "#475569",
    fontSize: 10,
    fontWeight: "600",
  },
  metaRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 2,
    marginBottom: 6,
  },
  metaText: {
    color: "#64748B",
    fontSize: 10.5,
  },
  followUpTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: "#FEF3C7",
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 5,
  },
  followUpTagText: {
    color: "#92400E",
    fontSize: 9.5,
    fontWeight: "700",
  },
  actionsRow: {
    flexDirection: "row",
    gap: 7,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
  },
  callButton: {
    flex: 2,
    backgroundColor: "#2563EB",
    borderRadius: 8,
    paddingVertical: 7,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
  },
  callButtonText: {
    color: "#FFFFFF",
    fontSize: 11.5,
    fontWeight: "800",
  },
  waButton: {
    flex: 2,
    backgroundColor: "#059669",
    borderRadius: 8,
    paddingVertical: 7,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
  },
  waButtonText: {
    color: "#FFFFFF",
    fontSize: 11.5,
    fontWeight: "800",
  },
  dispButton: {
    flex: 1,
    backgroundColor: "#F1F5F9",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 8,
    paddingVertical: 7,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  dispButtonText: {
    color: "#334155",
    fontSize: 11,
    fontWeight: "700",
  },
  center: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingTop: 60,
  },
  loadingText: {
    marginTop: 12,
    color: "#64748B",
    fontSize: 12,
    fontWeight: "600",
  },
  centerEmpty: {
    paddingVertical: 50,
    alignItems: "center",
    paddingHorizontal: 30,
  },
  emptyTitle: {
    color: "#475569",
    fontSize: 15,
    fontWeight: "800",
    marginTop: 10,
  },
  emptySub: {
    color: "#94A3B8",
    fontSize: 11.5,
    textAlign: "center",
    marginTop: 4,
  },
});
