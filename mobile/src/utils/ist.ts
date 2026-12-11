/** Returns YYYY-MM-DD strictly in IST (Asia/Kolkata, UTC+05:30). */
export function getISTDate(dateInput?: Date | number | string, offsetDays = 0): string {
  const baseMs = dateInput !== undefined ? new Date(dateInput).getTime() : Date.now();
  const safeMs = isNaN(baseMs) ? Date.now() : baseMs;
  const istMs = safeMs + 19800000 + offsetDays * 86400000;
  return new Date(istMs).toISOString().split("T")[0];
}

/** Formats time with seconds strictly in IST (e.g. "12:04:15 AM"). */
export function formatISTTimeSec(dateInput?: Date | number): string {
  const d = dateInput !== undefined ? new Date(dateInput) : new Date();
  const ist = new Date(d.getTime() + 19800000);
  let h = ist.getUTCHours();
  const m = String(ist.getUTCMinutes()).padStart(2, "0");
  const s = String(ist.getUTCSeconds()).padStart(2, "0");
  const ap = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return `${h}:${m}:${s} ${ap}`;
}
