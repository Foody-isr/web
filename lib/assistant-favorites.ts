import type { AIRememberedDish } from "@/services/api";

const occasions = new Set(["general", "group", "pairing", "light", "discovery", "dessert"]);
const key = (restaurantId: string) => `foody-assistant-favorites:${restaurantId}`;

/** Read the dishes a guest explicitly saved in this browser for this restaurant. */
export function readAssistantFavorites(restaurantId: string): AIRememberedDish[] {
  const stored = window.localStorage.getItem(key(restaurantId));
  if (!stored) return [];
  const values: unknown = JSON.parse(stored);
  if (!Array.isArray(values)) return [];
  return values.filter((value): value is AIRememberedDish => value && Number.isSafeInteger(value.item_id) &&
    value.item_id > 0 && occasions.has(value.occasion)).slice(-12);
}

/** Remember or forget a dish, keeping the twelve most recent explicit choices. */
export function updateAssistantFavorites(restaurantId: string, choice?: AIRememberedDish, save = false): AIRememberedDish[] {
  if (!choice) {
    window.localStorage.removeItem(key(restaurantId));
    return [];
  }
  const next = readAssistantFavorites(restaurantId).filter(item => item.item_id !== choice.item_id);
  if (save) next.push(choice);
  const kept = next.slice(-12);
  if (kept.length) window.localStorage.setItem(key(restaurantId), JSON.stringify(kept));
  else window.localStorage.removeItem(key(restaurantId));
  return kept;
}
