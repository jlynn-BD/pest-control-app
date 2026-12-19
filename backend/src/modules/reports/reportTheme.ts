// Shared look and wording for the inspection report PDF: company contact details,
// dates in the company's own time zone, and the severity colors.
import path from "node:path";
import { ASSETS_DIR } from "../../lib/pdfBrand";

export const MASCOT_PATH = path.join(ASSETS_DIR, "blue-duck-mascot.png");

export const COMPANY = {
  name: "Blue Duck Pest Control",
  phone: "(317) 779-2919",
  website: "blueduckpestcontrol.com",
  email: "hello@trustblueduck.com",
  area: "Indianapolis, Fishers, Noblesville, Carmel, Brownsburg and Greenwood",
};

// The server runs on UTC, so times are printed in the company's zone on purpose.
const timeZone = () => process.env.COMPANY_TIMEZONE || "America/Indiana/Indianapolis";

function format(iso: string | null | undefined, options: Intl.DateTimeFormatOptions): string {
  if (!iso) return "-";
  return new Intl.DateTimeFormat("en-US", { timeZone: timeZone(), ...options }).format(new Date(iso));
}
export const longDate = (iso: string | null | undefined) => format(iso, { month: "long", day: "numeric", year: "numeric" });
export const dateTime = (iso: string | null | undefined) =>
  format(iso, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" });
// Dates picked from a calendar (follow-up, deadline) have no time of day to convert.
// The year on the company's calendar, so a New Year's Eve inspection isn't filed under the next one.
export const reportYear = (inspection: { completedAt?: Date | null; startedAt?: Date | null; scheduledAt?: Date | null; createdAt: Date }) =>
  Number(new Intl.DateTimeFormat("en-US", { timeZone: timeZone(), year: "numeric" }).format(inspection.completedAt ?? inspection.startedAt ?? inspection.scheduledAt ?? inspection.createdAt));

export const calendarDate = (iso: string) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" }).format(new Date(iso));

export const reportNumber = (inspectionId: string) => `BD-${inspectionId.replace(/-/g, "").slice(0, 8).toUpperCase()}`;

export const SEVERITY: Record<string, { label: string; color: string; fill: string; rank: number }> = {
  CRITICAL: { label: "Critical", color: "#9B1C12", fill: "#FBE3E1", rank: 0 },
  HIGH: { label: "High", color: "#B03024", fill: "#FBE3E1", rank: 1 },
  MEDIUM: { label: "Medium", color: "#8F4700", fill: "#FFF0DC", rank: 2 },
  LOW: { label: "Low", color: "#006352", fill: "#E0F3EE", rank: 3 },
};
export const severityOf = (s: string) => SEVERITY[s] ?? SEVERITY.LOW;
