import type { Locale } from "@/lib/i18n";
import type { CartLine, DeliveryCalendar, FulfillmentCartItem, SchedulingTimeSlot } from "@/lib/types";

export type SchedulingSelection = { scheduledFor: string; selectedSlot: SchedulingTimeSlot };

/** Retains a valid selection or finds the next offered slot, never moving a
 * customer's requested collection earlier when a cart change retires it. */
export function resolveSchedulingSelection(slotsByDate: Record<string, SchedulingTimeSlot[]>, previous?: SchedulingSelection | null, dateOnly = false): SchedulingSelection | null {
  if (dateOnly && previous) {
    const day = previous.scheduledFor;
    return resolveSchedulingSelection({ [day]: slotsByDate[day] ?? [] });
  }
  if (previous && slotsByDate[previous.scheduledFor]?.some(slot => slot.start === previous.selectedSlot.start && slot.end === previous.selectedSlot.end)) return previous;
  for (const date of Object.keys(slotsByDate).sort()) {
    for (const slot of [...slotsByDate[date]].sort((a, b) => a.start.localeCompare(b.start))) {
      if (previous && `${date} ${slot.start}` < `${previous.scheduledFor} ${previous.selectedSlot.start}`) continue;
      return { scheduledFor: date, selectedSlot: slot };
    }
  }
  return null;
}

/** Use server-local per-date rules; an estimate can change without changing the chosen day. */
export function deliveryModeForDate(calendar: DeliveryCalendar, date?: string | null) {
  return date ? calendar.delivery_day_policies?.[date]?.mode ?? calendar.delivery_mode : calendar.delivery_mode;
}

/** Keep a requested delivery day explicit after cart/address changes. */
export function resolveDeliverySelection(calendar: DeliveryCalendar, previous?: SchedulingSelection | null, dateOnly = false): SchedulingSelection | null {
  if (calendar.delivery_mode !== 'customer') return resolveSchedulingSelection(calendar.slots_by_date);
  if (!previous) return resolveSchedulingSelection(calendar.slots_by_date);
  const slots = calendar.slots_by_date[previous.scheduledFor];
  if (!slots?.length) return null;
  if (dateOnly || deliveryModeForDate(calendar, previous.scheduledFor) === 'restaurant') return {scheduledFor: previous.scheduledFor, selectedSlot: slots[0]};
  const next = resolveSchedulingSelection(calendar.slots_by_date, previous);
  return next?.scheduledFor === previous.scheduledFor ? next : null;
}

/** Encode a date-only override while retaining legacy zone window validation. */
export function deliveryWindowForOrder(calendar: DeliveryCalendar | undefined, selection: SchedulingSelection | null, dateOnly = false): SchedulingTimeSlot | undefined {
  if (!selection || dateOnly) return undefined;
  if (calendar?.delivery_mode === 'customer' && deliveryModeForDate(calendar, selection.scheduledFor) === 'restaurant') return undefined;
  return selection.selectedSlot;
}

/** Builds the compact cart projection used by the public availability resolver.
 * Combo products and their selected components are included so the promise shown
 * before checkout is the same one the server validates when creating the order. */
export function fulfillmentItemsFromCart(lines: CartLine[]): FulfillmentCartItem[] {
  const quantities = new Map<string, number>();
  const add = (id: string | number, quantity: number) => {
    const key = String(id);
    quantities.set(key, (quantities.get(key) ?? 0) + Math.max(1, quantity));
  };

  for (const line of lines) {
    add(line.item.id, line.quantity);
    if (!line.comboId || !line.comboSelections) continue;
    const batches = line.comboOrderBatch ?? [line.comboSelections];
    for (const selections of batches) {
      for (const selection of selections) add(selection.menuItemId, selection.quantity);
    }
  }

  return Array.from(quantities, ([itemId, quantity]) => ({ itemId, quantity }));
}

/** Returns a "YYYY-MM-DD" string that is `days` calendar days after `date`. */
export function addDays(date: Date, days: number): string {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

// Map our app locales to BCP-47 tags Intl understands.
const LOCALE_TAGS: Record<Locale, string> = {
  en: "en-US",
  fr: "fr-FR",
  he: "he-IL",
};

// "Today" / "Tomorrow" per locale — kept here so the date utils stay
// self-contained (no React context needed to format a date string).
const RELATIVE_DAY_LABELS: Record<Locale, { today: string; tomorrow: string }> = {
  en: { today: "Today", tomorrow: "Tomorrow" },
  fr: { today: "Aujourd'hui", tomorrow: "Demain" },
  he: { today: "היום", tomorrow: "מחר" },
};

function localeTag(locale: Locale): string {
  return LOCALE_TAGS[locale] ?? LOCALE_TAGS.en;
}

/**
 * Returns a human-readable label for a "YYYY-MM-DD" date string, localised to
 * `locale`: "Today", "Tomorrow", or e.g. "Mon, Feb 26" / "lun. 26 févr.".
 */
export function formatDateLabel(
  dateStr: string,
  locale: Locale = "en",
  opts?: { lowerRelative?: boolean }
): string {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const d = new Date(dateStr + "T00:00:00");
  const relative = RELATIVE_DAY_LABELS[locale] ?? RELATIVE_DAY_LABELS.en;
  // Relative words ("Today"/"Aujourd'hui") are capitalised for standalone use
  // (date chips). Inside a phrase ("Delivery today", "Livraison aujourd'hui")
  // they must be lowercased; weekday forms below are left untouched.
  const rel = (s: string) => (opts?.lowerRelative ? s.toLocaleLowerCase(localeTag(locale)) : s);
  if (d.getTime() === today.getTime()) return rel(relative.today);
  if (d.getTime() === tomorrow.getTime()) return rel(relative.tomorrow);
  return d.toLocaleDateString(localeTag(locale), { weekday: "short", month: "short", day: "numeric" });
}

/** Returns a complete standalone calendar date, e.g. "Vendredi 4 Septembre 2026". */
export function formatLongDateLabel(dateStr: string, locale: Locale = "en"): string {
  if (!dateStr) return "";
  const tag = localeTag(locale);
  const d = new Date(`${dateStr}T12:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  const formatted = d.toLocaleDateString(tag, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  return formatted.replace(/\p{L}+/gu, (word) => word.charAt(0).toLocaleUpperCase(tag) + word.slice(1));
}

/**
 * Returns a localised day + time label for an ISO instant, e.g. "Today 18:00"
 * or "ven. 17 juil. 11:30". Used for a delivery tour's cutoff, which is an
 * instant (not a calendar day) and is very often today or tomorrow: a round is
 * routinely opened at 11am for the same evening.
 */
export function formatCutoffLabel(
  iso: string,
  locale: Locale = "en",
  opts?: { lowerRelative?: boolean }
): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  // Local calendar day of the instant — NOT `toISOString().slice(0, 10)`, which
  // is UTC and would name the wrong day for a late-evening cutoff.
  const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
  const time = d.toLocaleTimeString(localeTag(locale), { hour: "2-digit", minute: "2-digit" });
  return `${formatDateLabel(dateStr, locale, opts)} ${time}`;
}

/** Returns the localised full weekday name (e.g. "Friday" / "vendredi") for a "YYYY-MM-DD" date. */
export function formatWeekday(dateStr: string, locale: Locale = "en"): string {
  const d = new Date(dateStr + "T00:00:00");
  return d.toLocaleDateString(localeTag(locale), { weekday: "long" });
}

/** Format the creation instant in restaurant time, independently of the delivery day. */
export function formatOrderDay(instant: string | undefined, locale: Locale, timezone?: string): string {
  if (!instant || !Number.isFinite(Date.parse(instant))) return "";
  try {
    return new Intl.DateTimeFormat(localeTag(locale), {
      timeZone: timezone || "UTC", dateStyle: "full",
    }).format(new Date(instant));
  } catch (error) {
    if (error instanceof RangeError) return "";
    throw error;
  }
}
