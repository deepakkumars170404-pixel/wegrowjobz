import React, { useState, useEffect } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Alert,
  Platform,
} from "react-native";
import { User, ShieldAlert, Check, CheckCircle2, Lock, KeyRound, Smartphone, ShieldCheck } from "lucide-react-native";
import { THEME } from "../constants/theme";
import { StorageService } from "../services/storage";
import { ApiService } from "../services/api";
import { TelephonyService, SimCardInfo, OfficeSimPreference } from "../services/telephony";
import { AppSettings, WEGROW_STAFF_MEMBERS } from "../types";

export const SettingsScreen: React.FC = () => {
  const [callerName, setCallerName] = useState("Muthumeena");
  const [staffList, setStaffList] = useState<string[]>(["Muthumeena"]);
  const [currentPin, setCurrentPin] = useState("1234");
  const [localRecording, setLocalRecording] = useState(true);
  const [pendingCount, setPendingCount] = useState(0);
  const [availableSims, setAvailableSims] = useState<SimCardInfo[]>([]);
  const [selectedOfficeSim, setSelectedOfficeSim] = useState<OfficeSimPreference | null>(null);
  const [hasOverlayPermission, setHasOverlayPermission] = useState(true);

  useEffect(() => {
    (async () => {
      const list = await StorageService.getStaffMembers();
      if (list && list.length > 0) setStaffList(list);
      const s = await StorageService.getSettings();
      const staff = s.callerName || "Muthumeena";
      if (s.callerName) setCallerName(s.callerName);
      if (s.localRecordingEnabled !== undefined) setLocalRecording(s.localRecordingEnabled);
      const pending = await StorageService.getPendingCalls();
      setPendingCount(pending.length);
      const passwords = await StorageService.getStaffPasswords();
      if (passwords[staff]) {
        setCurrentPin(passwords[staff]);
      }

      // Check overlay permission
      const hasOverlay = await TelephonyService.checkOverlayPermission();
      setHasOverlayPermission(hasOverlay);

      // Load Dual-SIM Cards & Office SIM preference
      try {
        const office = await TelephonyService.getOfficeSim();
        setSelectedOfficeSim(office);
        const sims = await TelephonyService.getAvailableSimCards();
        setAvailableSims(sims);
      } catch {}
    })();
  }, []);

  const handleSelectOfficeSim = async (sim: SimCardInfo) => {
    const success = await TelephonyService.setOfficeSim(sim);
    if (success) {
      const office = await TelephonyService.getOfficeSim();
      setSelectedOfficeSim(office);
      Alert.alert(
        "Office SIM Activated ✓",
        `${sim.displayName || sim.carrierName} (SIM ${sim.slotIndex + 1}) is now set as your Office SIM.\n\nAll candidate calls will strictly route through this SIM. Your personal SIM is 100% protected.`
      );
    }
  };

  const handleSave = async () => {
    const current = await StorageService.getSettings();
    const updated: AppSettings = {
      ...current,
      callerName: callerName.trim(),
      autoPopupDisposition: true,
      strictSafetyBlock: true,
      vibrateOnCall: true,
      activeAppMode: "jobz",
      localRecordingEnabled: localRecording,
    };
    await StorageService.saveSettings(updated);
    if (currentPin.trim()) {
      await StorageService.saveStaffPassword(callerName.trim(), currentPin.trim());
      // Also sync updated password to server /api/staff if connected
      try {
        const baseUrl = await ApiService.getBaseUrl();
        const candidateUrls = [
          baseUrl ? `${baseUrl}/api/staff` : "",
          "http://192.168.29.60:3001/api/staff",
        ].filter(Boolean);
        for (const url of candidateUrls) {
          fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: callerName.trim(), password: currentPin.trim() }),
          }).catch(() => {});
        }
      } catch {}
    }
    Alert.alert("Saved ✓", "WeGrow Jobz settings & staff password updated successfully!");
  };

  const handleSyncPending = async () => {
    const res = await ApiService.syncPendingCalls();
    const pending = await StorageService.getPendingCalls();
    setPendingCount(pending.length);
    Alert.alert("Sync Result", `Synced ${res.syncedCount} records. Remaining pending: ${pending.length}`);
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>WeGrow Jobz Settings</Text>
        <Text style={styles.headerSubtitle}>Staff Profile, Safety Guard & Sync Management</Text>
      </View>

      {/* Telecaller Identity */}
      <View style={styles.card}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 8 }}>
          <User size={15} color="#2563EB" />
          <Text style={styles.label}>TELECALLER NAME (SELECT OR TYPE)</Text>
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
          {staffList.map((staff) => {
            const isSel = callerName === staff;
            return (
              <TouchableOpacity
                key={staff}
                style={{
                  paddingVertical: 8,
                  paddingHorizontal: 14,
                  borderRadius: 10,
                  backgroundColor: isSel ? "#2563EB" : "#F1F5F9",
                  borderWidth: 1.5,
                  borderColor: isSel ? "#1D4ED8" : "#CBD5E1",
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 6,
                  shadowColor: isSel ? "#2563EB" : "transparent",
                  shadowOffset: { width: 0, height: 2 },
                  shadowOpacity: isSel ? 0.25 : 0,
                  shadowRadius: 4,
                  elevation: isSel ? 3 : 0,
                }}
                onPress={() => setCallerName(staff)}
                activeOpacity={0.7}
              >
                {isSel && <Check size={14} color="#FFFFFF" strokeWidth={3} />}
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: isSel ? "800" : "700",
                    color: isSel ? "#FFFFFF" : "#0F172A",
                  }}
                >
                  {staff === "Muthumeena" ? "Muthumeena" : staff}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
        <TextInput
          style={styles.input}
          placeholder="e.g. Muthumeena"
          placeholderTextColor={THEME.colors.textMuted}
          value={callerName}
          onChangeText={setCallerName}
        />
        <Text style={styles.helpText}>
          This staff name will be automatically tagged on all call logs and follow-up activities in Supabase CRM.
        </Text>
      </View>

      {/* Staff Personal Password / PIN */}
      <View style={styles.card}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 8 }}>
          <KeyRound size={15} color="#2563EB" />
          <Text style={styles.label}>LOGIN PASSWORD / PIN ({callerName.toUpperCase()})</Text>
        </View>
        <TextInput
          style={styles.input}
          placeholder="e.g. 1234 or custom password"
          placeholderTextColor={THEME.colors.textMuted}
          value={currentPin}
          onChangeText={setCurrentPin}
          secureTextEntry={false}
        />
        <Text style={styles.helpText}>
          Personal PIN required when logging in or punching in on this device. (Default: 1234).
        </Text>
      </View>

      {/* Office SIM Card Selection (Dual-SIM Privacy Protection) */}
      <View style={styles.card}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Smartphone size={16} color="#2563EB" />
            <Text style={styles.label}>OFFICE SIM CARD (DUAL-SIM CALLING)</Text>
          </View>
          {selectedOfficeSim?.isConfigured && (
            <View style={{ backgroundColor: "#DCFCE7", paddingHorizontal: 8, paddingVertical: 3, borderRadius: 12 }}>
              <Text style={{ fontSize: 10, fontWeight: "800", color: "#15803D" }}>ACTIVE</Text>
            </View>
          )}
        </View>

        <Text style={{ fontSize: 12, color: "#475569", marginBottom: 12, lineHeight: 18 }}>
          Select which SIM is your <Text style={{ fontWeight: "700", color: "#0F172A" }}>Office SIM</Text>. All candidate calls will strictly route through this SIM. Your personal SIM calls will be completely ignored for 100% privacy.
        </Text>

        {availableSims.length > 0 ? (
          <View style={{ gap: 8, marginBottom: 10 }}>
            {availableSims.map((sim) => {
              const isSelected =
                selectedOfficeSim?.isConfigured &&
                (selectedOfficeSim.slotIndex === sim.slotIndex ||
                  (selectedOfficeSim.subscriptionId === sim.subscriptionId && sim.subscriptionId !== -1));
              return (
                <TouchableOpacity
                  key={`${sim.slotIndex}-${sim.subscriptionId}`}
                  style={{
                    padding: 12,
                    borderRadius: 12,
                    borderWidth: 2,
                    borderColor: isSelected ? "#2563EB" : "#E2E8F0",
                    backgroundColor: isSelected ? "#EFF6FF" : "#F8FAFC",
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                  }}
                  onPress={() => handleSelectOfficeSim(sim)}
                  activeOpacity={0.7}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                    <View
                      style={{
                        width: 36,
                        height: 36,
                        borderRadius: 18,
                        backgroundColor: isSelected ? "#2563EB" : "#CBD5E1",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Text style={{ color: "#FFFFFF", fontWeight: "800", fontSize: 13 }}>
                        {sim.slotIndex + 1}
                      </Text>
                    </View>
                    <View>
                      <Text style={{ fontSize: 14, fontWeight: "700", color: "#0F172A" }}>
                        SIM {sim.slotIndex + 1}: {sim.carrierName || sim.displayName}
                      </Text>
                      <Text style={{ fontSize: 11, color: isSelected ? "#2563EB" : "#64748B", fontWeight: isSelected ? "700" : "500" }}>
                        {isSelected ? "✓ Official Calling SIM (Active)" : "Tap to set as Office SIM"}
                      </Text>
                    </View>
                  </View>
                  {isSelected ? (
                    <View style={{ backgroundColor: "#2563EB", padding: 6, borderRadius: 20 }}>
                      <Check size={14} color="#FFFFFF" strokeWidth={3} />
                    </View>
                  ) : (
                    <Text style={{ fontSize: 12, fontWeight: "700", color: "#2563EB" }}>Select</Text>
                  )}
                </TouchableOpacity>
              );
            })}
          </View>
        ) : (
          <View style={{ padding: 12, backgroundColor: "#F1F5F9", borderRadius: 10, marginBottom: 8 }}>
            <Text style={{ fontSize: 12, color: "#64748B", textAlign: "center" }}>
              Single SIM detected or Phone permission needed to detect SIM slots.
            </Text>
          </View>
        )}

        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 }}>
          <ShieldCheck size={14} color="#16A34A" />
          <Text style={{ fontSize: 11, color: "#16A34A", fontWeight: "600" }}>
            Personal SIM Guarantee: Your personal calls are never dialed, monitored, or logged.
          </Text>
        </View>
      </View>

      {/* Auto-Popup Over Google Dialer / Home Screen */}
      <View style={styles.card}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
          <View style={{ flex: 1, marginRight: 8 }}>
            <Text style={{ fontSize: 13, fontWeight: "700", color: "#1E293B" }}>Candidate Form Auto-Popup</Text>
            <Text style={{ fontSize: 11, color: hasOverlayPermission ? "#16A34A" : "#D97706", fontWeight: "600", marginTop: 2 }}>
              {hasOverlayPermission
                ? "✓ Active • Pops up directly over Google Dialer / Home Screen when call ends"
                : "⚠️ 'Display over other apps' required to pop up over Google Dialer"}
            </Text>
          </View>
          {!hasOverlayPermission && (
            <TouchableOpacity
              style={{ backgroundColor: "#2563EB", paddingVertical: 6, paddingHorizontal: 12, borderRadius: 8 }}
              onPress={async () => {
                await TelephonyService.requestOverlayPermission();
                setTimeout(async () => {
                  const check = await TelephonyService.checkOverlayPermission();
                  setHasOverlayPermission(check);
                }, 1000);
              }}
            >
              <Text style={{ color: "#FFFFFF", fontSize: 12, fontWeight: "700" }}>Enable</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Safety Guard Status */}
      <View style={styles.card}>
        <View style={styles.guardHeader}>
          <Text style={styles.label}>STRICT SAFETY GUARD</Text>
          <View style={styles.lockedBadge}>
            <Text style={styles.lockedText}>LOCKED ON</Text>
          </View>
        </View>
        <Text style={styles.guardDesc}>
          • Number <Text style={styles.boldRed}>9952337331</Text> is strictly and permanently blocked from being dialed or messaged on this device.
        </Text>
      </View>

      {/* Offline Sync Status */}
      <View style={styles.card}>
        <Text style={styles.label}>OFFLINE QUEUE & SYNC</Text>
        <View style={styles.syncRow}>
          <Text style={styles.syncCountText}>
            {pendingCount} offline calls waiting to sync
          </Text>
          <TouchableOpacity
            style={[styles.syncNowBtn, pendingCount === 0 && styles.syncNowDisabled]}
            onPress={handleSyncPending}
            disabled={pendingCount === 0}
          >
            <Text style={styles.syncNowText}>Sync Now</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Local Call Recording Settings */}
      <View style={styles.card}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
          <View style={{ flex: 1, marginRight: 8 }}>
            <Text style={{ fontSize: 13, fontWeight: "700", color: "#1E293B" }}>Local Call Recording</Text>
            <Text style={{ fontSize: 11, color: "#16A34A", fontWeight: "600" }}>✓ Always Enabled • Audio saved to internal storage</Text>
          </View>
          <View
            style={{
              backgroundColor: "#16A34A",
              paddingHorizontal: 12,
              paddingVertical: 6,
              borderRadius: 20,
            }}
          >
            <Text style={{ color: "#FFFFFF", fontWeight: "800", fontSize: 11 }}>
              ALWAYS ON
            </Text>
          </View>
        </View>
      </View>

      {/* Save Button */}
      <TouchableOpacity style={styles.saveBtn} onPress={handleSave}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <CheckCircle2 size={18} color="#FFFFFF" strokeWidth={2.5} />
          <Text style={styles.saveBtnText}>Save Settings</Text>
        </View>
      </TouchableOpacity>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: THEME.colors.background,
  },
  content: {
    paddingBottom: 40,
  },
  header: {
    paddingTop: 14,
    paddingHorizontal: 20,
    paddingBottom: 16,
    backgroundColor: THEME.colors.card,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.border,
    marginBottom: 16,
  },
  headerTitle: {
    color: THEME.colors.textPrimary,
    fontSize: 22,
    fontWeight: "bold",
  },
  headerSubtitle: {
    color: THEME.colors.textSecondary,
    fontSize: 13,
    marginTop: 2,
  },
  card: {
    backgroundColor: THEME.colors.card,
    borderRadius: 14,
    padding: 16,
    marginHorizontal: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: THEME.colors.border,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 2,
  },
  label: {
    color: "#2563EB",
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.8,
    marginBottom: 8,
  },
  input: {
    backgroundColor: "#F8FAFC",
    color: THEME.colors.textPrimary,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    borderWidth: 1,
    borderColor: "#CBD5E1",
  },
  helpText: {
    color: THEME.colors.textMuted,
    fontSize: 11,
    marginTop: 6,
  },
  testBtn: {
    backgroundColor: "#EFF6FF",
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: "center",
    marginTop: 12,
    borderWidth: 1,
    borderColor: "#BFDBFE",
  },
  testBtnText: {
    color: "#1D4ED8",
    fontSize: 13,
    fontWeight: "bold",
  },
  guardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  lockedBadge: {
    backgroundColor: THEME.colors.surface,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: THEME.colors.emerald,
  },
  lockedText: {
    color: THEME.colors.emerald,
    fontSize: 10,
    fontWeight: "bold",
  },
  guardDesc: {
    color: THEME.colors.textSecondary,
    fontSize: 12,
    lineHeight: 18,
  },
  boldRed: {
    color: THEME.colors.danger,
    fontWeight: "bold",
  },
  syncRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 4,
  },
  syncCountText: {
    color: THEME.colors.textSecondary,
    fontSize: 13,
  },
  syncNowBtn: {
    backgroundColor: THEME.colors.emerald,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
  },
  syncNowDisabled: {
    opacity: 0.4,
  },
  syncNowText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "bold",
  },
  saveBtn: {
    backgroundColor: "#2563EB",
    marginHorizontal: 16,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: "center",
    marginTop: 8,
    shadowColor: "#2563EB",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.2,
    shadowRadius: 6,
    elevation: 3,
  },
  saveBtnText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "bold",
  },
});
