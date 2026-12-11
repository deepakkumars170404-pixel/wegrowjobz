import React, { useState, useEffect } from "react";
import { View, Text, StyleSheet, TouchableOpacity, Image } from "react-native";
import { PhoneCall, UserCheck, LogOut, Play, User } from "lucide-react-native";
import { THEME } from "../constants/theme";
import { StorageService } from "../services/storage";

interface TelecallerHeaderProps {
  completedCalls: number;
  spokenSeconds: number;
  staffName: string;
  isPunchedIn: boolean;
  onPunchToggle: () => void;
  onChangeStaff?: () => void;
}

export const TelecallerHeader: React.FC<TelecallerHeaderProps> = ({
  completedCalls,
  spokenSeconds,
  staffName,
  isPunchedIn,
  onPunchToggle,
  onChangeStaff,
}) => {
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);

  useEffect(() => {
    StorageService.getStaffAvatars().then((map) => {
      if (staffName && map[staffName]) {
        setAvatarUrl(map[staffName]);
      } else {
        setAvatarUrl(null);
      }
    });
  }, [staffName]);

  const initial = (staffName || "S").trim().charAt(0).toUpperCase();

  const formatSec = (total: number) => {
    const mins = Math.floor(total / 60);
    const secs = total % 60;
    if (mins >= 60) {
      const hrs = Math.floor(mins / 60);
      const remMins = mins % 60;
      return `${hrs}h ${remMins}m`;
    }
    return `${mins}m ${secs}s`;
  };

  return (
    <View style={styles.card}>
      {/* Left: Staff Identity & Switcher */}
      <TouchableOpacity
        style={styles.staffBox}
        onPress={onChangeStaff}
        activeOpacity={0.7}
      >
        <View style={styles.avatarCircle}>
          {avatarUrl ? (
            <Image source={{ uri: avatarUrl }} style={styles.avatarImg} />
          ) : (
            <Text style={styles.avatarLetter}>{initial}</Text>
          )}
        </View>
        <View>
          <Text style={styles.staffLabel}>Telecaller</Text>
          <Text style={styles.staffName} numberOfLines={1}>
            {staffName || "Staff"}
          </Text>
        </View>
      </TouchableOpacity>

      {/* Center: Compact Today Calls & Talk Time */}
      <View style={styles.metricsBox}>
        <View style={styles.metricPill}>
          <PhoneCall size={11} color="#1D4ED8" strokeWidth={2.5} />
          <Text style={styles.metricText}>{completedCalls}</Text>
        </View>
        <Text style={styles.metricDot}>•</Text>
        <Text style={styles.metricTime}>{formatSec(spokenSeconds)}</Text>
      </View>

      {/* Right: Dedicated Punch In / Punch Out Button */}
      <TouchableOpacity
        style={[styles.punchBtn, isPunchedIn ? styles.punchBtnOut : styles.punchBtnIn]}
        onPress={onPunchToggle}
        activeOpacity={0.8}
      >
        {isPunchedIn ? (
          <>
            <LogOut size={12} color="#FFFFFF" strokeWidth={2.5} />
            <Text style={styles.punchBtnText}>Punch Out</Text>
          </>
        ) : (
          <>
            <Play size={12} color="#FFFFFF" strokeWidth={2.5} />
            <Text style={styles.punchBtnText}>Punch In</Text>
          </>
        )}
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 5,
    marginHorizontal: 10,
    marginTop: 4,
    marginBottom: 4,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 2,
  },
  staffBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    maxWidth: 130,
  },
  avatarCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: "#2563EB",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  avatarImg: {
    width: 30,
    height: 30,
    borderRadius: 15,
  },
  avatarLetter: {
    fontSize: 14,
    fontWeight: "800",
    color: "#FFFFFF",
  },
  staffLabel: {
    fontSize: 10,
    fontWeight: "600",
    color: "#64748B",
    textTransform: "uppercase",
  },
  staffName: {
    fontSize: 13,
    fontWeight: "800",
    color: "#0F172A",
  },
  metricsBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#EFF6FF",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#BFDBFE",
    gap: 5,
  },
  metricPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  metricText: {
    fontSize: 12,
    fontWeight: "800",
    color: "#1E3A8A",
  },
  metricDot: {
    fontSize: 11,
    color: "#93C5FD",
    fontWeight: "700",
  },
  metricTime: {
    fontSize: 11,
    fontWeight: "700",
    color: "#047857",
  },
  metricsRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F8FAFC",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    gap: 8,
  },
  metricItem: {
    alignItems: "center",
  },
  metricLabel: {
    fontSize: 9,
    fontWeight: "600",
    color: "#64748B",
    textTransform: "uppercase",
  },
  metricValue: {
    fontSize: 13,
    fontWeight: "800",
    color: "#1E293B",
  },
  metricDivider: {
    width: 1,
    height: 18,
    backgroundColor: "#CBD5E1",
  },
  punchBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 8,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.15,
    shadowRadius: 2,
    elevation: 2,
  },
  punchBtnIn: {
    backgroundColor: "#16A34A",
    shadowColor: "#16A34A",
  },
  punchBtnOut: {
    backgroundColor: "#DC2626",
    shadowColor: "#DC2626",
  },
  punchBtnText: {
    fontSize: 12,
    fontWeight: "800",
    color: "#FFFFFF",
  },
});
