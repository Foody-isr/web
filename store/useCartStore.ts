"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { useWebsiteOrderStore } from "./useWebsiteOrderStore";
import { CartLine, ComboCartSelection, MenuItem, MenuItemModifier } from "@/lib/types";
import { lineTotal } from "@/lib/cart";
import { cartItemQuantityLimit } from "@/lib/cart-availability";
import { reportCommerceEvent } from "@/lib/sentry";
import { recordOrderingFirstAdd } from "@/lib/assistant-metrics";

type CartStore = {
  restaurantId?: string;
  currency: string;
  lines: CartLine[];

  setContext: (restaurantId: string, currency: string) => void;

  addItem: (
    item: MenuItem,
    quantity: number,
    note?: string,
    modifiers?: MenuItemModifier[],
    selectedVariantId?: number,
    selectedVariantName?: string,
    selectedVariantPrice?: number,
    selectedVariantNote?: string,
    optionSelections?: import("@/lib/types").OptionSelection[],
    sourceMenuId?: number,
    assistantPairing?: CartLine["assistantPairing"]
  ) => void;
  /** Append a fully verified meal only while the quoted cart snapshot is current. */
  addMeal: (restaurantId: string, previous: CartLine[], additions: CartLine[]) => boolean;
  addCombo: (
    comboId: number,
    comboName: string,
    comboPrice: number,
    selections: ComboCartSelection[],
    quantity?: number,
    orderBatch?: ComboCartSelection[][],
    sourceMenuId?: number
  ) => void;
  updateQuantity: (lineId: string, quantity: number) => void;
  /** Atomically replaces an edited line while preserving its cart identity. */
  replaceItem: (lineId: string, line: Omit<CartLine, "id">) => void;
  removeItem: (lineId: string) => void;
  clear: () => void;
  total: () => number;
};

/** Allocate stable line IDs so proposed accompaniments can refer to their dish. */
export const createLineId = () => {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `line-${Date.now()}-${Math.random().toString(16).slice(2)}`;
};

/** Preserve ordinary carts across upgrades and discard lines bound to a retired sales menu. */
export function migrateGuestCart(persisted: unknown) {
  const { tourId, tourSlug, ...cart } = (persisted ?? {}) as CartStore & { tourId?: number; tourSlug?: string };
  return tourId != null || tourSlug ? { ...cart, lines: [] } : cart;
}

export const useCartStore = create<CartStore>()(
  persist(
    (set, get) => ({
      restaurantId: undefined,
      currency: "USD",
      lines: [],
      setContext: (restaurantId, currency) =>
        set((state) => {
          if (state.restaurantId && state.restaurantId !== restaurantId) {
            return { restaurantId, currency, lines: [] };
          }
          return { restaurantId, currency };
        }),
      addItem: (item, quantity, note, modifiers, selectedVariantId, selectedVariantName, selectedVariantPrice, selectedVariantNote, optionSelections, sourceMenuId, assistantPairing) => {
        const previous = get().lines;
        set((state) => {
          const nextQuantity = Math.min(Math.floor(quantity), cartItemQuantityLimit(item, state.lines));
          if (!Number.isFinite(nextQuantity) || nextQuantity <= 0) return {};
          const nextLine: CartLine = {
            id: createLineId(),
            item,
            sourceMenuId,
            ...(assistantPairing && { assistantPairing }),
            quantity: nextQuantity,
            note,
            modifiers,
            selectedVariantId,
            selectedVariantName,
            selectedVariantPrice,
            selectedVariantNote,
            optionSelections,
          };
          return { lines: [...state.lines, nextLine] };
        });
        const lines = get().lines;
        if (lines === previous) reportCommerceEvent('cart.add_failed');
        else if (previous.length === 0) reportCommerceEvent('cart.item_added');
      },
      addMeal: (restaurantId, previous, additions) => {
        if (!additions.length) return false;
        const state = get();
        if (state.restaurantId !== restaurantId || state.lines !== previous) return false;
        const next = [...previous];
        for (const line of additions) {
          if (!Number.isInteger(line.quantity) || line.quantity < 1 || next.some(existing => existing.id === line.id) ||
              line.quantity > cartItemQuantityLimit(line.item, next)) return false;
          next.push(line);
        }
        set({ lines: next });
        if (!previous.length) reportCommerceEvent('cart.item_added');
        return true;
      },
      addCombo: (comboId, comboName, comboPrice, selections, quantity = 1, orderBatch, sourceMenuId) => {
        const wasEmpty = get().lines.length === 0;
        set((state) => {
          const n = Math.max(1, Math.floor(quantity) || 1);
          const comboItem: MenuItem = {
            id: `combo-${comboId}`,
            name: comboName,
            price: comboPrice,
            groupId: "__combo__",
            itemType: "combo",
          };
          const extraDelta = selections.reduce(
            (sum, s) => sum + s.priceDelta * s.quantity,
            0
          );
          // Bake the full batch price into the line; keep line.quantity = 1 so cart
          // totals (unitPrice × quantity) are not double-counted.
          comboItem.price = comboPrice * n + extraDelta;
          const nextLine: CartLine = {
            id: createLineId(),
            item: comboItem,
            quantity: 1,
            comboId,
            sourceMenuId,
            comboName,
            comboSelections: selections,
            ...(orderBatch && orderBatch.length > 1 ? { comboOrderBatch: orderBatch } : {}),
          };
          return { lines: [...state.lines, nextLine] };
        });
        if (wasEmpty) reportCommerceEvent('cart.item_added');
      },
      updateQuantity: (lineId, quantity) =>
        set((state) => {
          if (!Number.isFinite(quantity)) return {};
          return {
            lines: state.lines.map((line) => {
              if (line.id !== lineId) return line;
              const limit = line.comboId != null ? Infinity : cartItemQuantityLimit(line.item, state.lines, lineId);
              return { ...line, quantity: Math.min(Math.floor(quantity), limit) };
            }).filter((line) => line.quantity > 0),
          };
        }),
      replaceItem: (lineId, line) =>
        set((state) => {
          const limit = line.comboId != null ? Infinity : cartItemQuantityLimit(line.item, state.lines, lineId);
          const quantity = Math.min(Math.floor(line.quantity), limit);
          if (!Number.isFinite(quantity) || quantity <= 0) return {};
          return {
            lines: state.lines.map(current => current.id === lineId ? {
              ...line,
              sourceMenuId: line.sourceMenuId ?? current.sourceMenuId,
              assistantPairing: line.assistantPairing ?? current.assistantPairing,
              assistantModifier: line.assistantModifier ?? current.assistantModifier,
              quantity, id: lineId,
            } : current),
          };
        }),
      removeItem: (lineId) =>
        set((state) => ({ lines: state.lines.filter((line) => line.id !== lineId) })),
      clear: () => {
        const { restaurantId } = get();
        if (restaurantId) useWebsiteOrderStore.getState().clearRestaurant(restaurantId);
        set({ lines: [] });
      },
      total: () => get().lines.reduce((sum, line) => sum + lineTotal(line), 0)
    }),
    {
      name: "foody-cart",
      version: 2,
      migrate: migrateGuestCart,
    }
  )
);

// Dropping the last line or changing restaurants ends this cart's address scope.
useCartStore.subscribe((next, previous) => {
  if (next.restaurantId && next.lines.length > 0 && previous.lines.length === 0) {
    recordOrderingFirstAdd(next.restaurantId);
  }
  if (previous.restaurantId && (previous.restaurantId !== next.restaurantId || (previous.lines.length > 0 && next.lines.length === 0))) {
    useWebsiteOrderStore.getState().clearRestaurant(previous.restaurantId);
  }
});
