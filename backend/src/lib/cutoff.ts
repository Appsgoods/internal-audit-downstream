export function toIsoDateUTC(year: number, month1: number, day: number) {
  return `${year}-${String(month1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function previousPeriod(year: number, month1: number) {
  const d = new Date(Date.UTC(year, month1 - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function getCutoffWindow(period: string) {
  const [year, month] = period.split("-").map(Number);
  if (!year || !month || month < 1 || month > 12) throw new Error("Periode cut-off tidak valid");
  const periodStart = toIsoDateUTC(year, month, 1);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const periodEnd = toIsoDateUTC(year, month, lastDay);
  // Akhir hari periode pada zona Asia/Jakarta (UTC+7) = 23:59:59.999 WIB.
  const cutoffEnd = new Date(Date.parse(`${periodEnd}T23:59:59.999+07:00`)).toISOString();
  return { periodStart, periodEnd, cutoffEnd };
}

export function getJakartaDateParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type: string) => parts.find((item) => item.type === type)?.value || "";
  return { year: Number(part("year")), month: Number(part("month")), day: part("day") };
}
