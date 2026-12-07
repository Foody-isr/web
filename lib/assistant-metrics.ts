import type { OrderType } from "@/lib/types";
import { reportAssistantMetric } from "@/lib/sentry";

type Journey = { mode: OrderType; started: number; assisted: boolean; firstAdd: boolean };
const current = new Map<string, Journey>();
const lifetime = 30 * 60_000;
const storageKey = (restaurantId: string) => `foody-order-journey-${restaurantId}`;

function getJourney(restaurantId: string): Journey | undefined {
  const active = current.get(restaurantId);
  if (active) return active;
  if (typeof window === "undefined") return;
  try {
    const stored = sessionStorage.getItem(storageKey(restaurantId));
    if (!stored) return;
    const candidate = JSON.parse(stored) as Journey;
    if (Number.isFinite(candidate.started) && ["dine_in", "pickup", "delivery"].includes(candidate.mode)) {
      current.set(restaurantId, candidate);
      return candidate;
    }
  } catch { /* The in-memory journey works with browser storage disabled. */ }
}

function updateJourney(restaurantId: string, value: Journey) {
  current.set(restaurantId, value);
  try { sessionStorage.setItem(storageKey(restaurantId), JSON.stringify(value)); } catch { /* Optional visit persistence. */ }
}

/** Count an ordering visit once within a tab and measurement window. */
export function startOrderingJourney(restaurantId: string, mode: OrderType) {
  const previous = getJourney(restaurantId);
  if (previous && Date.now() - previous.started < lifetime) {
    if (previous.mode !== mode) updateJourney(restaurantId, { ...previous, mode });
    return;
  }
  updateJourney(restaurantId, { mode, started: Date.now(), assisted: false, firstAdd: false });
  reportAssistantMetric("visit");
}

/** Attribute the visit to the assistant after the guest opens it. */
export function recordAssistantOpened(restaurantId: string, mode: OrderType) {
  startOrderingJourney(restaurantId, mode);
  const visit = getJourney(restaurantId);
  if (visit && !visit.assisted) {
    updateJourney(restaurantId, { ...visit, assisted: true });
    reportAssistantMetric("opened");
  }
}

/** Report the first actual Foody cart addition without catalog or chat data. */
export function recordOrderingFirstAdd(restaurantId: string) {
  const visit = getJourney(restaurantId);
  if (!visit || visit.firstAdd || Date.now() - visit.started >= lifetime) return;
  updateJourney(restaurantId, { ...visit, firstAdd: true });
  reportAssistantMetric("first_add", visit.mode, visit.assisted, Date.now() - visit.started);
}

/** The checkout stores only this optional attribution for aggregated sales analysis. */
export function usedOrderingAssistant(restaurantId: string): boolean {
  const visit = getJourney(restaurantId);
  return Boolean(visit?.assisted && Date.now() - visit.started < lifetime);
}

/** Count a created order once per measured visit, independently of its subsequent payment status. */
export function recordOrderingConversion(restaurantId: string) {
  const visit = getJourney(restaurantId);
  if (!visit || Date.now() - visit.started >= lifetime) return;
  reportAssistantMetric("ordered", undefined, visit.assisted);
  current.delete(restaurantId);
  try { sessionStorage.removeItem(storageKey(restaurantId)); } catch { /* No persistent visit. */ }
}
