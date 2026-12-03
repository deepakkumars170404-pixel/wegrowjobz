/** Returns YYYY-MM-DD strictly in IST (Asia/Kolkata, UTC+05:30). */
export function getISTDate(dateInput?: Date | number | string, offsetDays = 0): string {
  const baseMs = dateInput !== undefined ? new Date(dateInput).getTime() : Date.now();
  const safeMs = isNaN(baseMs) ? Date.now() : baseMs;
  const istMs = safeMs + 19800000 + offsetDays * 86400000;
  return new Date(istMs).toISOString().split("T")[0];
}

/** Returns YYYY-MM strictly in IST (Asia/Kolkata, UTC+05:30). */
export function getISTMonth(dateInput?: Date | number | string): string {
  return getISTDate(dateInput).slice(0, 7);
}
