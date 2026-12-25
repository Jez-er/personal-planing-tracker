import { ZONE } from "./time/kyiv.ts";

const dateTime = new Intl.DateTimeFormat("uk-UA", { dateStyle: "medium", timeStyle: "short", timeZone: ZONE });
const time = new Intl.DateTimeFormat("uk-UA", { hour: "2-digit", minute: "2-digit", timeZone: ZONE });
const dayFull = new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const dayShort = new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "short", timeZone: "UTC" });
const weekday = new Intl.DateTimeFormat("uk-UA", { weekday: "long", timeZone: "UTC" });
const month = new Intl.DateTimeFormat("uk-UA", { month: "long", year: "numeric", timeZone: "UTC" });
const integer = new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 1 });
const percent = new Intl.NumberFormat("uk-UA", { style: "percent", maximumFractionDigits: 0 });
const plurals = new Intl.PluralRules("uk-UA");

const utc = (day: string) => new Date(`${day}T00:00:00Z`);

export const NO_DATA = "замало даних";
export const formatDateTime = (at: Date | number) => dateTime.format(at);
export const formatTime = (at: Date | number) => time.format(at);
export const formatDay = (day: string) => dayFull.format(utc(day));
export const formatDayShort = (day: string) => dayShort.format(utc(day));
export const formatWeekday = (day: string) => weekday.format(utc(day));
export const formatMonth = (day: string) => month.format(utc(day));
export const formatNumber = (n: number) => integer.format(n);
export const formatDecimal = (n: number) => decimal.format(n);
export const formatPercent = (share: number | null) => (share === null ? NO_DATA : percent.format(share));

/** Хвилини → «2 год 30 хв». */
export function formatDuration(minutes: number): string {
  const total = Math.round(Math.abs(minutes));
  const [h, m] = [Math.floor(total / 60), total % 60];
  const text = [h ? `${formatNumber(h)} год` : "", m || !h ? `${m} хв` : ""].filter(Boolean).join(" ");
  return minutes < 0 && total > 0 ? `−${text}` : text;
}

/** Зміна зі знаком: «+1 год», «−30 хв», «без змін». */
export function formatDelta(minutes: number): string {
  if (Math.round(minutes) === 0) return "без змін";
  return minutes > 0 ? `+${formatDuration(minutes)}` : formatDuration(minutes);
}

/** plural(3, "задача", "задачі", "задач") → «3 задачі». */
export function plural(n: number, one: string, few: string, many: string): string {
  const form = plurals.select(n);
  return `${formatNumber(n)} ${form === "one" ? one : form === "few" ? few : many}`;
}

export const pluralTasks = (n: number) => plural(n, "задача", "задачі", "задач");
export const pluralDays = (n: number) => plural(n, "день", "дні", "днів");
