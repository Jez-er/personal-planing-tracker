import { ZONE } from "../src/time/kyiv.ts";

const dateTime = new Intl.DateTimeFormat("uk-UA", { dateStyle: "medium", timeStyle: "short", timeZone: ZONE });
const dayFormat = new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const integer = new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 0 });

export const formatDateTime = (at: Date) => dateTime.format(at);
export const formatDay = (day: string) => dayFormat.format(new Date(`${day}T00:00:00Z`));
export const formatNumber = (n: number) => integer.format(n);

export function formatDuration(minutes: number): string {
  const total = Math.round(minutes);
  const [h, m] = [Math.floor(total / 60), total % 60];
  return [h ? `${formatNumber(h)} год` : "", m || !h ? `${m} хв` : ""].filter(Boolean).join(" ");
}
