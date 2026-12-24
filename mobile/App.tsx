import "react-native-url-polyfill/auto";
import React, { useState, useEffect, useRef } from "react";
import {
  View,
  Text,
  Image,
  TouchableOpacity,
  StyleSheet,
  SafeAreaView,
  LogBox,
  Platform,
  Alert,
  StatusBar as RNStatusBar,
  AppState,
  AppStateStatus,
} from "react-native";
import { ListFilter, PhoneCall, BarChart3, Settings, Briefcase, GraduationCap } from "lucide-react-native";

LogBox.ignoreAllLogs(true);
import { StatusBar } from "expo-status-bar";
import { THEME } from "./src/constants/theme";
import { QueueScreen } from "./src/screens/QueueScreen";
import { DashboardScreen } from "./src/screens/DashboardScreen";
import { SettingsScreen } from "./src/screens/SettingsScreen";
import { ActiveCallOverlay } from "./src/components/ActiveCallOverlay";
import { CallModal } from "./src/screens/CallModal";
import { TelecallerHeader } from "./src/components/TelecallerHeader";
import { StaffSelectModal } from "./src/components/StaffSelectModal";
import { PunchOutReportModal } from "./src/components/PunchOutReportModal";
import { AppUpdateModal } from "./src/components/AppUpdateModal";
import { Lead, StaffMember, AppMode, AttendanceRecord, CallRecord } from "./src/types";
import { ApiService } from "./src/services/api";
import { StorageService } from "./src/services/storage";
import { TelephonyService, OfficeCallLoggedEvent } from "./src/services/telephony";
import { ExportService } from "./src/services/exportService";
import { getISTDate } from "./src/utils/ist";

type Tab = "queue" | "dashboard" | "settings";

export default function App() {
  const [currentTab, setCurrentTab] = useState<Tab>("queue");
  const [modalLead, setModalLead] = useState<Lead | null>(null);
  const [editingCallRecord, setEditingCallRecord] = useState<CallRecord | null>(null);
  const [modalCallType, setModalCallType] = useState<"INCOMING" | "OUTGOING" | "MISSED">("OUTGOING");
  const [modalDuration, setModalDuration] = useState<number>(0);
  const [modalStartMs, setModalStartMs] = useState<number | undefined>(undefined);
  const [modalEndMs, setModalEndMs] = useState<number | undefined>(undefined);
  const [isModalVisible, setIsModalVisible] = useState<boolean>(false);
  const [activeStaff, setActiveStaff] = useState<StaffMember>("Muthumeena");

  // Mode Switcher: Admission vs Jobz
  const [appMode, setAppMode] = useState<AppMode>("jobz");

  // Telecaller Attendance States
  const [isPunchedIn, setIsPunchedIn] = useState<boolean>(false);
  const [attendanceRecord, setAttendanceRecord] = useState<AttendanceRecord | null>(null);
  const [completedCallsCount, setCompletedCallsCount] = useState<number>(0);
  const [spokenSeconds, setSpokenSeconds] = useState<number>(0);

  // Modals for Staff Selection & Punch Out Report
  const [isStaffSelectVisible, setIsStaffSelectVisible] = useState<boolean>(false);
  const [isPunchOutModalVisible, setIsPunchOutModalVisible] = useState<boolean>(false);
  const [todayCallsForReport, setTodayCallsForReport] = useState<CallRecord[]>([]);

  // In-App Auto Update States
  const [updateInfo, setUpdateInfo] = useState<{
    hasUpdate: boolean;
    latestVersion?: string;
    currentVersion?: string;
    releaseNotes?: string[];
    apkUrl?: string;
    forceUpdate?: boolean;
  } | null>(null);
  const [isUpdateModalVisible, setIsUpdateModalVisible] = useState<boolean>(false);

  const isCallingRef = useRef<boolean>(false);

  // Track when dial session started for recording lookup
  const dialSessionStartMsRef = useRef<number>(0);

  // Recording path found after call ended (passed to CallModal)
  const [modalRecordingPath, setModalRecordingPath] = useState<string | undefined>(undefined);
  const pendingFormsQueueRef = React.useRef<OfficeCallLoggedEvent[]>([]);
  const isModalVisibleRef = React.useRef<boolean>(false);
  useEffect(() => {
    isModalVisibleRef.current = isModalVisible;
  }, [isModalVisible]);

  // Anti-duplication lock to prevent double-firing call ended from both telephony listener and appState change
  const lastHandledCallRef = useRef<{ phone: string; timestamp: number }>({ phone: "", timestamp: 0 });

  // Initialize App Mode, Settings and Attendance Gate
  useEffect(() => {
    (async () => {
      // Sync dynamic staff members from server / Supabase
      ApiService.syncStaffMembers().catch(() => {});

      const savedMode = await StorageService.getAppMode();
      setAppMode(savedMode);

      const settings = await StorageService.getSettings();
      const staff = (settings.callerName as StaffMember) || "Muthumeena";
      setActiveStaff(staff);
      try { (require("react-native").NativeModules?.WegrowTelephony)?.setActiveCallerName?.(staff); } catch {}

      // Check today's attendance for this staff
      const att = await StorageService.getTodayAttendance(staff);
      const metrics = await ApiService.getTodayStaffMetrics(staff);

      if (att && att.status === "Punched In") {
        att.totalCallsToday = metrics.totalCalls;
        att.spokenSeconds = metrics.spokenSeconds;
        await StorageService.saveTodayAttendance(att);
        setAttendanceRecord(att);
        setIsPunchedIn(true);
      } else {
        // App open -> Show staff selection & punch-in gate so caller identity is verified
        setIsStaffSelectVisible(true);
      }

      setCompletedCallsCount(metrics.totalCalls);
      setSpokenSeconds(metrics.spokenSeconds);

      // Sync today's call count & talk time from server so app matches website
      ApiService.fetchAllCalls()
        .then((res) => {
          if (!res?.calls) return;
          const now = new Date();
          const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
          const todayDmy = `${String(now.getDate()).padStart(2, "0")}/${String(now.getMonth() + 1).padStart(2, "0")}/${now.getFullYear()}`;
          const staffLower = (staff || "").toLowerCase();
          const todayStaffCalls = res.calls.filter((c) => {
            const rawDate = c.callDate || (c as any).date || (c as any).createdAt || c.timestamp || "";
            let isToday = false;
            if (typeof rawDate === "number") {
              const d = new Date(rawDate);
              const dIso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
              isToday = dIso === todayIso;
            } else {
              const s = String(rawDate).trim();
              if (s.startsWith(todayIso) || s.startsWith(todayDmy)) {
                isToday = true;
              } else if (s) {
                const p = new Date(s);
                if (!isNaN(p.getTime())) {
                  const pIso = `${p.getFullYear()}-${String(p.getMonth() + 1).padStart(2, "0")}-${String(p.getDate()).padStart(2, "0")}`;
                  isToday = pIso === todayIso;
                }
              }
            }
            const cCaller = String(c.callerName || (c as any).staffName || "").toLowerCase();
            return isToday && (!staffLower || !cCaller || cCaller.includes(staffLower));
          });
          const serverTotal = todayStaffCalls.length;
          const serverSecs = todayStaffCalls.reduce((sum, c) => {
            if (typeof c.durationSeconds === "number" && c.durationSeconds >= 0) return sum + c.durationSeconds;
            const dStr = String((c as any).duration || "");
            const mMatch = dStr.match(/(\d+)\s*m/i);
            const sMatch = dStr.match(/(\d+)\s*s/i);
            return sum + (mMatch ? parseInt(mMatch[1], 10) * 60 : 0) + (sMatch ? parseInt(sMatch[1], 10) : 0);
          }, 0);
          setCompletedCallsCount((prev) => Math.max(prev, serverTotal));
          setSpokenSeconds((prev) => Math.max(prev, serverSecs));
        })
        .catch(() => {});

      // Sync offline calls & attendance in background immediately on launch
      const runAutoCloudSync = async () => {
        try {
          await ApiService.syncPendingCalls();
        } catch {}
        try {
          const s = await StorageService.getSettings();
          const staff = (s.callerName || "Muthumeena") as StaffMember;
          const att = await StorageService.getTodayAttendance(staff);
          if (att) {
            await ApiService.syncAttendanceRecord(att);
          }
          const yestStr = getISTDate(Date.now(), -1);
          const yestAtt = await StorageService.getAttendanceForDate(yestStr, staff);
          if (yestAtt && yestAtt.status === "Punched Out") {
            await ApiService.syncAttendanceRecord(yestAtt);
          }
          await ApiService.backfillTodayOfficeCallsFromDevice(staff);
        } catch {}
      };
      runAutoCloudSync();

      const autoSyncTimer = setInterval(runAutoCloudSync, 30000);
      const appStateSub = AppState.addEventListener("change", (nextState: AppStateStatus) => {
        if (nextState === "active") {
          runAutoCloudSync();
        }
      });

      // Check for In-App Updates on Launch
      setTimeout(async () => {
        try {
          const update = await ApiService.checkAppUpdate();
          if (update && update.hasUpdate) {
            setUpdateInfo(update);
            setIsUpdateModalVisible(true);
          }
        } catch {}
      }, 1500);
    })();
  }, []);

  // Mode Switch Helper
  const handleToggleMode = async (mode: AppMode) => {
    setAppMode(mode);
    await StorageService.setAppMode(mode);
    if (mode === "admission") {
      Alert.alert(
        "Mode: Admission CRM 🎓",
        "Calls will now connect automatically through WeGrow In-App Dialer with live call controls."
      );
    } else {
      Alert.alert(
        "Mode: Jobz CRM 💼",
        "Calls will now connect automatically through Google Dialer with post-call form return."
      );
    }
  };

  // Handle Staff Selection & Punch In
  const handleSelectAndPunchIn = async (staff: StaffMember) => {
    setActiveStaff(staff);
    try { (require("react-native").NativeModules?.WegrowTelephony)?.setActiveCallerName?.(staff); } catch {}
    await StorageService.saveSettings({ callerName: staff });

    const newAtt = await StorageService.punchInAttendance(staff);
    const metrics = await ApiService.getTodayStaffMetrics(staff);
    newAtt.totalCallsToday = metrics.totalCalls;
    newAtt.spokenSeconds = metrics.spokenSeconds;
    await StorageService.saveTodayAttendance(newAtt);

    setCompletedCallsCount(metrics.totalCalls);
    setSpokenSeconds(metrics.spokenSeconds);
    setAttendanceRecord(newAtt);
    setIsPunchedIn(true);
    setIsStaffSelectVisible(false);

    // Sync attendance to Supabase Cloud & Website API immediately (with retry)
    const ok = await ApiService.syncAttendanceRecord(newAtt);
    if (!ok) {
      setTimeout(() => {
        ApiService.syncAttendanceRecord(newAtt).catch(() => {});
      }, 3000);
    }
  };

  // Handle Dedicated Punch Out Toggle
  const handlePunchToggle = async () => {
    if (!isPunchedIn) {
      // If not punched in, show staff selection modal
      setIsStaffSelectVisible(true);
      return;
    }

    Alert.alert(
      "Shift Punch Out",
      `Are you sure you want to Punch Out as ${activeStaff} and generate your Daily Calls Report?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Yes, Punch Out",
          style: "destructive",
          onPress: async () => {
            // Try syncing pending/device calls first so the Punch Out report has the exact latest calls
            try {
              await ApiService.syncPendingCalls();
              await ApiService.backfillTodayOfficeCallsFromDevice(activeStaff);
            } catch {}
            const [history, freshRes] = await Promise.all([
              StorageService.getCallHistory(),
              ApiService.fetchAllCalls().catch(() => ({ calls: [] as CallRecord[] })),
            ]);
            const todayStr = getISTDate();
            const combined = [...(freshRes.calls || []), ...history];
            const todayCalls = ExportService.filterCallsForStaffDay(combined, activeStaff, todayStr);
            const exactCallsCount = todayCalls.length;
            const exactSpokenSec = todayCalls.reduce(
              (sum, c) => sum + (Number(c.durationSeconds ?? c.duration_seconds) || 0),
              0
            );

            const updatedAtt = await StorageService.punchOutAttendance(
              activeStaff,
              exactCallsCount,
              exactSpokenSec
            );

            if (updatedAtt) {
              // Sync Punch Out to cloud BEFORE showing Exit modal so "Close & Exit App" cannot cancel the upload
              try {
                await Promise.race([
                  ApiService.syncAttendanceRecord(updatedAtt),
                  new Promise((resolve) => setTimeout(resolve, 4000)),
                ]);
              } catch {}

              setAttendanceRecord(updatedAtt);
              setIsPunchedIn(false);
              setTodayCallsForReport(todayCalls);
              setIsPunchOutModalVisible(true);
            }
          },
        },
      ]
    );
  };

  const handleCallEnded = (callData: {
    phoneNumber: string;
    studentName: string;
    durationSeconds: number;
    startMs?: number;
    endMs?: number;
    lead: Lead | null;
    recordingPath?: string;
    callType?: "INCOMING" | "OUTGOING" | "MISSED";
  }) => {
    isCallingRef.current = false;

    // Strict deduplication guard: ignore duplicate triggers for the same number within 4 seconds
    const cleanPhone = (callData.phoneNumber || "").replace(/\D/g, "").slice(-10);
    const now = Date.now();
    if (
      cleanPhone &&
      lastHandledCallRef.current.phone === cleanPhone &&
      now - lastHandledCallRef.current.timestamp < 4000
    ) {
      console.log("[WeGrow] Duplicate callEnded event ignored for", cleanPhone);
      return;
    }
    lastHandledCallRef.current = { phone: cleanPhone, timestamp: now };

    const targetLead: Lead = callData.lead || {
      id: `inq-${Date.now()}`,
      studentName: callData.studentName || (appMode === "jobz" ? "Job Candidate Inquiry" : "Student Inquiry"),
      phone: callData.phoneNumber,
      email: "",
      courseInterested: "",
      leadSource: "Direct Phone Call",
      enquiryDate: getISTDate(),
      nextFollowUpDate: "",
      nextFollowUpTime: "",
      assignedCaller: activeStaff,
      status: "New",
      priority: "Warm",
      stage: "New Enquiry",
      appMode,
    };

    setEditingCallRecord(null);
    setModalCallType(callData.callType || "OUTGOING");
    setModalLead(targetLead);
    setModalDuration(callData.durationSeconds);
    setModalStartMs(callData.startMs);
    setModalEndMs(callData.endMs);
    setModalRecordingPath(callData.recordingPath);
    setIsModalVisible(true);
  };

  // Auto-detect returning from Google Dialer: Opens Post-Call Feedback Form automatically!
  // Robust Retry Loop: polls CallLog up to 5 times (total ~2.5s) to guarantee accurate carrier seconds
  useEffect(() => {
    const processOfficeCallEvent = async (event: OfficeCallLoggedEvent) => {
      console.log("[WeGrow] Processing Office SIM Call Event:", event);
      if (!event.phoneNumber) return;

      const cleanPhone = (event.phoneNumber || "").replace(/\D/g, "").slice(-10);
      if (!cleanPhone || cleanPhone.length < 7) return;

      // If Call 1's form is already open, queue Call 2 (if spoken) to open automatically after Call 1 submits
      if (isModalVisibleRef.current) {
        if ((event.durationSeconds || 0) > 0) {
          const alreadyQueued = pendingFormsQueueRef.current.some(
            (q) => q.phoneNumber === event.phoneNumber && q.timestamp === event.timestamp
          );
          if (!alreadyQueued) {
            pendingFormsQueueRef.current.push(event);
          }
        }
        ApiService.autoLogOfficeCall({
          phone: cleanPhone,
          durationSeconds: event.durationSeconds,
          callType: event.callType,
          isMissed: event.isMissed,
          isIncoming: event.isIncoming,
          timestamp: event.timestamp,
          callerName: activeStaff,
        }).catch(() => {});
        return;
      }

      // 1. Fetch existing lead from local unified database fast
      const existingLead = await StorageService.lookupLeadUnified(cleanPhone);

      // 2. Open Post-Call Form / Candidate Quick Registration Form IMMEDIATELY (non-blocking)
      const callStart = event.timestamp || Date.now();
      const callEnd = callStart + ((event.durationSeconds || 0) * 1000);

      const mappedType: "INCOMING" | "OUTGOING" | "MISSED" =
        event.isMissed || event.callType === "MISSED" || event.callType === "REJECTED"
          ? "MISSED"
          : event.isIncoming || event.callType === "INCOMING"
          ? "INCOMING"
          : "OUTGOING";

      handleCallEnded({
        phoneNumber: cleanPhone,
        studentName: existingLead?.studentName || "Job Candidate",
        durationSeconds: event.durationSeconds,
        startMs: callStart,
        endMs: callEnd,
        lead: existingLead || null,
        callType: mappedType,
      });

      // 3. Auto-save raw call to Supabase & local DB in background without blocking the form
      ApiService.autoLogOfficeCall({
        phone: cleanPhone,
        durationSeconds: event.durationSeconds,
        callType: event.callType,
        isMissed: event.isMissed,
        isIncoming: event.isIncoming,
        timestamp: event.timestamp,
        callerName: activeStaff,
      }).catch((err) => {
        console.warn("[WeGrow] Background autoLogOfficeCall failed:", err);
      });
    };

    const handleAppStateChange = async (nextAppState: AppStateStatus) => {
      if (nextAppState === "active") {
        // Check for any pending Office SIM call when returning to active foreground
        const pending = await TelephonyService.consumePendingOfficeCall();
        if (pending) {
          processOfficeCallEvent(pending);
        }

        const session = TelephonyService.getActiveDialSession();
        if (session) {
          TelephonyService.clearActiveDialSession();

          // Poll CallLog with retry loop (Android CallLog can take 500ms - 2000ms to persist)
          let exactDuration: number | null = null;
          let startMs: number | undefined = undefined;
          let endMs: number | undefined = undefined;
          let callActuallyHappened = false;

          const maxAttempts = 6;
          for (let attempt = 1; attempt <= maxAttempts; attempt++) {
            // Wait interval: 350ms before check
            await new Promise((r) => setTimeout(r, 350));

            try {
              const lastLog = await TelephonyService.getLastCallLog(session.phone);
              if (lastLog && typeof lastLog.durationSeconds === "number") {
                const logTimestamp = lastLog.timestamp || 0;
                // Allow matching within 10 seconds before dial session or after
                const isRecent = logTimestamp > session.startTime - 10000;
                const callType = lastLog.callType;
                const isCallRecorded = callType === 1 || callType === 2 || callType === 3 || callType === 5 || callType === 6;

                if (isRecent && isCallRecorded) {
                  callActuallyHappened = true;
                  exactDuration = lastLog.durationSeconds;
                  const logTimestamp = lastLog.timestamp || 0;
                  if (logTimestamp > 0) {
                    startMs = logTimestamp;
                    endMs = logTimestamp + ((exactDuration || 0) * 1000);
                  }

                  // If we got a positive duration (>0), carrier log is fully written!
                  if (exactDuration > 0) {
                    console.log(`[WeGrow] CallLog accurate seconds found on attempt ${attempt}: ${exactDuration}s`);
                    break;
                  }
                }
              }
            } catch (err) {
              console.warn("[WeGrow] CallLog poll error:", err);
            }
          }

          // If no call was detected in Android CallLog, user did not place the call (e.g. cancelled/returned). Skip form!
          if (!callActuallyHappened) {
            console.log("[WeGrow] No outgoing call detected in CallLog for", session.phone, ". User did not place call. Form skipped.");
            return;
          }

          const finalDuration = exactDuration !== null && exactDuration >= 0 ? exactDuration : 0;
          if (!startMs) startMs = session.startTime;
          if (!endMs) endMs = startMs + (finalDuration * 1000);

          const cachedLead = await StorageService.lookupLeadUnified(session.phone);

          // ── RECORDING AUTO-FETCH ──
          let recordingPath: string | undefined = undefined;
          try {
            const rec = await TelephonyService.getLatestCallRecording(session.startTime);
            if (rec && rec.path) {
              recordingPath = rec.path;
              console.log("[WeGrow] Call recording detected:", rec.name, rec.size, "bytes");
            }
          } catch (e) {
            console.warn("[WeGrow] Recording fetch error:", e);
          }

          handleCallEnded({
            phoneNumber: session.phone,
            studentName: session.name,
            durationSeconds: finalDuration,
            startMs,
            endMs,
            lead: cachedLead ? { ...cachedLead, phone: session.phone } : null,
            recordingPath,
          });
        }
      }
    };

    const sub = AppState.addEventListener("change", handleAppStateChange);

    // Office SIM Call Event Listener (Auto-detects incoming answered, missed, or outgoing calls strictly on Office SIM)
    const subOfficeCall = TelephonyService.onOfficeCallLogged(processOfficeCallEvent);

    // Initial check for pending call event on launch
    TelephonyService.consumePendingOfficeCall().then((pending) => {
      if (pending) processOfficeCallEvent(pending);
    });

    return () => {
      sub.remove();
      subOfficeCall.remove();
    };
  }, [appMode, activeStaff]);

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="dark" backgroundColor="#FFFFFF" />

      {/* Single Clean 1-Line Header: Staff Name + Calls/Time + Punch In/Out */}
      <TelecallerHeader
        completedCalls={completedCallsCount}
        spokenSeconds={spokenSeconds}
        staffName={activeStaff}
        isPunchedIn={isPunchedIn}
        onPunchToggle={handlePunchToggle}
        onChangeStaff={() => setIsStaffSelectVisible(true)}
      />

      {/* Screen Body */}
      <View style={styles.screenArea}>
        {currentTab === "queue" && (
          <QueueScreen
            appMode={appMode}
            onOpenCallModal={(lead: Lead) => {
              setEditingCallRecord(null);
              setModalLead(lead);
              setModalDuration(0);
              setIsModalVisible(true);
            }}
          />
        )}
        {currentTab === "dashboard" && (
          <DashboardScreen
            onAddManualCall={() => {
              setEditingCallRecord(null);
              setModalLead({
                id: `manual-${Date.now()}`,
                studentName: "",
                phone: "",
                email: "",
                courseInterested: "",
                leadSource: "Manual Entry",
                enquiryDate: getISTDate(),
                nextFollowUpDate: "",
                nextFollowUpTime: "",
                assignedCaller: activeStaff,
                status: "New",
                priority: "Warm",
                stage: "New Enquiry",
                appMode,
              });
              setModalDuration(0);
              setModalStartMs(Date.now());
              setModalEndMs(Date.now());
              setIsModalVisible(true);
            }}
            onEditCall={(call) => {
              const dur = typeof call.durationSeconds === "number" ? call.durationSeconds : 0;
              setEditingCallRecord(call);
              setModalLead({
                id: call.leadId || call.id || `edit-${Date.now()}`,
                studentName: call.studentName || "",
                phone: call.phone || call.studentPhone || "",
                email: "",
                courseInterested: call.courseInterested || "",
                preferredDomain: call.preferredDomain || call.courseInterested || "",
                experienceYears: call.experienceYears || "",
                expectedSalary: call.expectedSalary || "",
                qualification: call.qualification || "",
                passedOutYear: call.passedOutYear || "",
                collegeName: call.collegeName || "",
                leadSource: "Edited Call Record",
                enquiryDate: call.callDate || getISTDate(),
                nextFollowUpDate: call.nextFollowUpDate || "",
                nextFollowUpTime: call.nextFollowUpTime || "",
                assignedCaller: call.callerName || activeStaff,
                status: (call.disposition as any) || "Interested",
                priority: "Warm",
                stage: "Contacted",
                appMode,
              });
              setModalDuration(dur);
              setModalStartMs(call.timestamp || Date.now());
              setModalEndMs((call.timestamp || Date.now()) + dur * 1000);
              setIsModalVisible(true);
            }}
          />
        )}
        {currentTab === "settings" && <SettingsScreen />}
      </View>

      {/* Global In-Call Overlay */}
      <ActiveCallOverlay
        appMode={appMode}
        onCallEnded={handleCallEnded}
        onCallStarted={() => {
          isCallingRef.current = true;
        }}
      />

      {/* Post-Call Modal with Candidate Details & Outcome Disposition */}
      <CallModal
        visible={isModalVisible}
        lead={modalLead}
        editingCall={editingCallRecord}
        callType={modalCallType}
        durationSeconds={modalDuration}
        startMs={modalStartMs}
        endMs={modalEndMs}
        appMode={appMode}
        recordingPath={modalRecordingPath}
        onClose={() => {
          setIsModalVisible(false);
          isModalVisibleRef.current = false;
          const nextEv = pendingFormsQueueRef.current.shift();
          if (nextEv) {
            setTimeout(() => {
              (async () => {
                const p = (nextEv.phoneNumber || "").replace(/\D/g, "").slice(-10);
                if (!p) return;
                const ex = await StorageService.lookupLeadUnified(p);
                const cs = nextEv.timestamp || Date.now();
                const ce = cs + (nextEv.durationSeconds || 0) * 1000;
                const mt: "INCOMING" | "OUTGOING" | "MISSED" =
                  nextEv.isMissed || nextEv.callType === "MISSED" || nextEv.callType === "REJECTED"
                    ? "MISSED"
                    : nextEv.isIncoming || nextEv.callType === "INCOMING"
                    ? "INCOMING"
                    : "OUTGOING";
                handleCallEnded({
                  phoneNumber: p,
                  studentName: ex?.studentName || "Job Candidate",
                  durationSeconds: nextEv.durationSeconds,
                  startMs: cs,
                  endMs: ce,
                  lead: ex || null,
                  callType: mt,
                });
              })();
            }, 250);
          }
        }}
        onSaveSuccess={async () => {
          setIsModalVisible(false);
          isModalVisibleRef.current = false;
          const nextEv = pendingFormsQueueRef.current.shift();
          if (nextEv) {
            setTimeout(() => {
              (async () => {
                const p = (nextEv.phoneNumber || "").replace(/\D/g, "").slice(-10);
                if (!p) return;
                const ex = await StorageService.lookupLeadUnified(p);
                const cs = nextEv.timestamp || Date.now();
                const ce = cs + (nextEv.durationSeconds || 0) * 1000;
                const mt: "INCOMING" | "OUTGOING" | "MISSED" =
                  nextEv.isMissed || nextEv.callType === "MISSED" || nextEv.callType === "REJECTED"
                    ? "MISSED"
                    : nextEv.isIncoming || nextEv.callType === "INCOMING"
                    ? "INCOMING"
                    : "OUTGOING";
                handleCallEnded({
                  phoneNumber: p,
                  studentName: ex?.studentName || "Job Candidate",
                  durationSeconds: nextEv.durationSeconds,
                  startMs: cs,
                  endMs: ce,
                  lead: ex || null,
                  callType: mt,
                });
              })();
            }, 250);
          }
          // Query verified metrics directly from jobz_calls database
          const metrics = await ApiService.getTodayStaffMetrics(activeStaff);
          setCompletedCallsCount(metrics.totalCalls);
          setSpokenSeconds(metrics.spokenSeconds);
          const updatedAtt = await StorageService.updateAttendanceMetrics(
            activeStaff,
            metrics.totalCalls,
            metrics.spokenSeconds
          );
          if (updatedAtt) {
            setAttendanceRecord(updatedAtt);
            ApiService.syncAttendanceRecord(updatedAtt).catch(() => {});
          }
        }}
      />

      {/* Staff Selection & Punch In Gate Modal */}
      <StaffSelectModal
        visible={isStaffSelectVisible}
        currentStaff={activeStaff}
        canCancel={isPunchedIn}
        onCancel={() => setIsStaffSelectVisible(false)}
        onSelectAndPunchIn={handleSelectAndPunchIn}
      />

      {/* Punch Out Report & Instant Exit Modal */}
      <PunchOutReportModal
        visible={isPunchOutModalVisible}
        attendance={attendanceRecord}
        staffName={activeStaff}
        todayCalls={todayCallsForReport}
        onClose={() => setIsPunchOutModalVisible(false)}
      />

      {/* In-App Auto Update Modal (Play Store style one-click installer) */}
      {updateInfo?.hasUpdate && (
        <AppUpdateModal
          visible={isUpdateModalVisible}
          latestVersion={updateInfo.latestVersion || "1.0.2"}
          currentVersion={updateInfo.currentVersion || "1.0.0"}
          releaseNotes={updateInfo.releaseNotes || []}
          apkUrl={updateInfo.apkUrl || ""}
          forceUpdate={updateInfo.forceUpdate}
          onDismiss={() => setIsUpdateModalVisible(false)}
        />
      )}

      {/* Bottom Navigation (3 Clean Tabs) */}
      <View style={styles.bottomNav}>
        <TouchableOpacity
          style={[styles.navItem, currentTab === "queue" && styles.navItemActive]}
          onPress={() => setCurrentTab("queue")}
        >
          <ListFilter size={20} color={currentTab === "queue" ? THEME.colors.primary : "#94A3B8"} />
          <Text style={[styles.navText, currentTab === "queue" && styles.navTextActive]}>Queue</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.navItem, currentTab === "dashboard" && styles.navItemActive]}
          onPress={() => setCurrentTab("dashboard")}
        >
          <BarChart3 size={20} color={currentTab === "dashboard" ? THEME.colors.primary : "#94A3B8"} />
          <Text style={[styles.navText, currentTab === "dashboard" && styles.navTextActive]}>History</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.navItem, currentTab === "settings" && styles.navItemActive]}
          onPress={() => setCurrentTab("settings")}
        >
          <Settings size={20} color={currentTab === "settings" ? THEME.colors.primary : "#94A3B8"} />
          <Text style={[styles.navText, currentTab === "settings" && styles.navTextActive]}>Settings</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#F8FAFC",
    paddingTop: Platform.OS === "android" ? (RNStatusBar.currentHeight || 28) + 4 : 0,
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 4,
    backgroundColor: "#FFFFFF",
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
  },
  jobzTopLogo: {
    width: 115,
    height: 28,
  },
  modeSwitcher: {
    flexDirection: "row",
    backgroundColor: "#F1F5F9",
    borderRadius: 10,
    padding: 3,
    gap: 4,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  modeBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 7,
  },
  modeBtnActiveAdmission: {
    backgroundColor: "#1E3A8A",
  },
  modeBtnActiveJobz: {
    backgroundColor: "#0D9488",
  },
  modeBtnText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#64748B",
  },
  modeBtnTextActive: {
    color: "#FFFFFF",
  },
  updateBadgeBtn: {
    backgroundColor: "#DCFCE7",
    borderWidth: 1,
    borderColor: "#86EFAC",
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
  },
  updateBadgeText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#15803D",
  },
  switchStaffBtn: {
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#BFDBFE",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  switchStaffText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#1E40AF",
  },
  screenArea: {
    flex: 1,
  },
  bottomNav: {
    flexDirection: "row",
    height: 58,
    backgroundColor: "#FFFFFF",
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
    justifyContent: "space-around",
    alignItems: "center",
  },
  navItem: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 4,
  },
  navItemActive: {
    borderTopWidth: 2,
    borderTopColor: THEME.colors.primary,
  },
  navText: {
    fontSize: 11,
    color: "#94A3B8",
    marginTop: 2,
    fontWeight: "500",
  },
  navTextActive: {
    color: THEME.colors.primary,
    fontWeight: "700",
  },
});
