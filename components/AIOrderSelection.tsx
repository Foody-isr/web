"use client";

import { useEffect, useRef, useState } from "react";
import { AIOrderCard } from "@/components/AIOrderCard";
import { assistantAccessories, assistantCartChoice } from "@/lib/assistant-cart";
import { lineUnitPrice } from "@/lib/cart";
import { cartItemQuantityLimit } from "@/lib/cart-availability";
import type { OrderAssistantCopy } from "@/lib/order-assistant-copy";
import type { CartLine, MenuItem } from "@/lib/types";
import { fetchAIOrderAdvice, type AIAdviceNeeds, type AIChoice, type AIOrderScope, type AIPairing, type AISuggestedItem } from "@/services/api";
import { useCartStore } from "@/store/useCartStore";

const minor = (value: number) => Math.round(value * 100);

export type OpenAssistantItem = (item: MenuItem, quantity: number, link?: CartLine["assistantPairing"]) => void;

type Props = {
  sourceLineId?: string;
  scope: AIOrderScope;
  item: AISuggestedItem;
  needs?: AIAdviceNeeds;
  pairings: AIPairing[];
  getItem: (id: number) => MenuItem | undefined;
  copy: OrderAssistantCopy;
  money: (value: number) => string;
  canAdd: boolean;
  open: boolean;
  archived: boolean;
  hasSkipped: boolean;
  onSkip: () => void;
  onMenu: () => void;
  onConfigure: OpenAssistantItem;
  onReplace?: () => void;
  onShare?: () => Promise<void>;
  onPairingEvent: (type: "shown" | "accepted") => void;
  shared?: boolean;
};

function currentLine(lines: CartLine[], id: number, menuId?: number) {
  return lines.find(line => (line.comboId ?? Number(line.item.id)) === id &&
    (line.sourceMenuId == null || line.sourceMenuId === menuId));
}

function safeAdd(scope: AIOrderScope, product: MenuItem, price: number, count: number, link?: CartLine["assistantPairing"]) {
  const cart = useCartStore.getState();
  if (cart.restaurantId !== scope.restaurantId || minor(product.price) !== minor(price) ||
      cartItemQuantityLimit(product, cart.lines) < count) {
    return false;
  }
  cart.addItem(product, count, undefined, undefined, undefined, undefined, undefined, undefined, undefined, scope.menuId, link);
  return useCartStore.getState().lines !== cart.lines;
}

/** Validate recommendation actions, then use ordinary Foody cart and item actions. */
export function AIOrderSelection({
  scope, item, sourceLineId, needs, pairings, getItem, copy, money, canAdd, open, archived, hasSkipped, onSkip,
  onMenu, onConfigure, onReplace, onShare, shared, onPairingEvent,
}: Props) {
  const lines = useCartStore(state => state.lines);
  const source = sourceLineId ? lines.find(line => line.id === sourceLineId) : currentLine(lines, item.id, scope.menuId);
  const accessories = assistantAccessories(lines, item.id, source);
  const [offers, setOffers] = useState(pairings);
  const [onlyAlcoholFree, setOnlyAlcoholFree] = useState(false);
  const [offerIndex, setOfferIndex] = useState(0);
  const [comparePairings, setComparePairings] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [unavailable, setUnavailable] = useState(false);
  const busyRef = useRef(false);
  const action = useRef<AbortController | null>(null);
  const seen = useRef(new Set<string>());
  const configuredOffers = offers.filter(offer => !onlyAlcoholFree || offer.alcohol_free);
  const offer = configuredOffers[offerIndex];
  const showOffers = !hasSkipped && (!accessories.length || comparePairings);
  const displayedOffer = showOffers ? offer : undefined;

  useEffect(() => () => action.current?.abort(), []);
  useEffect(() => {
    setOffers(pairings);
    setOfferIndex(0);
  }, [pairings]);
  useEffect(() => {
    if (!open || hasSkipped || !displayedOffer || seen.current.has(displayedOffer.key)) return;
    seen.current.add(displayedOffer.key);
    onPairingEvent("shown");
  }, [open, hasSkipped, displayedOffer, onPairingEvent]);

  useEffect(() => {
    if (!open || hasSkipped || !source || !canAdd) return;
    const controller = new AbortController();
    const ids = pairings.filter(pairing => !pairing.chef && pairing.item).map(pairing => pairing.item!.id).slice(0, 3);
    void fetchAIOrderAdvice(scope, {
      choice: assistantCartChoice(source),
      cart: lines.map(assistantCartChoice),
      needs,
      suggested_pairing_ids: ids,
    }, controller.signal).then(data => {
      if (controller.signal.aborted) return;
      setOffers((data.pairings ?? []).map(pairing => ({
        ...pairing,
        reason: pairing.reason || pairings.find(initial => initial.key === pairing.key)?.reason || "",
      })));
    }).catch(() => {
      if (!controller.signal.aborted) setOffers([]);
    });
    return () => controller.abort();
  }, [open, hasSkipped, source, lines, pairings, needs, scope, canAdd]);

  async function perform(work: (signal: AbortSignal) => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(undefined);
    const controller = new AbortController();
    action.current = controller;
    try {
      await work(controller.signal);
    } catch {
      if (!controller.signal.aborted) setError(copy.changed);
    } finally {
      if (!controller.signal.aborted) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  }

  async function addItem() {
    if (!canAdd) {
      onMenu();
      return;
    }
    await perform(async signal => {
      const product = getItem(item.id);
      const count = item.quantity ?? 1;
      if (!product) throw new Error("menu changed");
      const cart = useCartStore.getState().lines;
      const fresh = await fetchAIOrderAdvice(scope, {
        choice: { item_id: item.id, quantity: count },
        cart: cart.map(assistantCartChoice),
        needs,
      }, signal).catch(error => {
        if (!signal.aborted && error?.status === 409) setUnavailable(true);
        throw error;
      });
      if (signal.aborted) return;
      if (!fresh.can_add || cart !== useCartStore.getState().lines) throw new Error("cart or settings changed");
      if (!fresh.item.quick_add) {
        onConfigure(product, count);
        return;
      }
      if (minor(fresh.item.price) !== minor(item.price) || !safeAdd(scope, product, fresh.item.price, count)) {
        throw new Error("price or quantity changed");
      }
    });
  }

  async function accept(offer: AIPairing) {
    await perform(async signal => {
      const cart = useCartStore.getState().lines;
      const main = sourceLineId ? cart.find(line => line.id === sourceLineId) : currentLine(cart, item.id, scope.menuId);
      const choice: AIChoice = main ? assistantCartChoice(main) : { item_id: item.id, quantity: 0 };
      const fresh = await fetchAIOrderAdvice(scope, {
        choice, needs, cart: cart.map(assistantCartChoice),
        suggested_pairing_ids: !offer.chef && offer.item ? [offer.item.id] : [],
      }, signal);
      if (signal.aborted) return;
      const pairing = fresh.pairings?.find(candidate => candidate.key === offer.key);
      if (!fresh.can_add || !pairing || pairing.price_minor !== offer.price_minor || cart !== useCartStore.getState().lines) {
        throw new Error("pairing or cart changed");
      }

      if (pairing.item) {
        const product = getItem(pairing.item.id);
        if (!product || currentLine(cart, pairing.item.id, scope.menuId)) throw new Error("cart or menu changed");
        const link = { sourceItemId: item.id, sourceLineId: main?.id, pairingKey: pairing.key };
        if (!pairing.item.quick_add) {
          onConfigure(product, 1, link);
          return;
        }
        if (!safeAdd(scope, product, pairing.item.price, 1, link)) throw new Error("no quantity available");
      } else if (pairing.modifier_id && main) {
        const product = getItem(item.id);
        const options = [...(product?.modifiers ?? []), ...(product?.modifierSets ?? []).flatMap(set => set.modifiers ?? [])];
        const modifier = options.find(candidate => Number(candidate.id) === pairing.modifier_id);
        if (!modifier) throw new Error("modifier unavailable");
        const modifiers = (main.modifiers ?? []).filter(mod => !pairing.remove_ids?.includes(Number(mod.catalogModifierId ?? mod.id)));
        const next: CartLine = {
          ...main, modifiers: [...modifiers, modifier],
          assistantModifier: { id: pairing.modifier_id, name: pairing.name, imageUrl: pairing.image_url },
        };
        if (minor(lineUnitPrice(next) - lineUnitPrice(main)) * main.quantity !== pairing.price_minor) {
          throw new Error("modifier pricing changed");
        }
        useCartStore.getState().replaceItem(main.id, next);
        if (useCartStore.getState().lines === cart) throw new Error("cart change rejected");
      } else {
        throw new Error("no addable choice");
      }
      onPairingEvent("accepted");
    });
  }

  const currentItem = source ? { ...item, price: lineUnitPrice(source), quantity: source.quantity } : item;
  return <AIOrderCard
    item={{ ...currentItem, available: currentItem.available && !unavailable }}
    archived={archived} copy={copy} orderType={scope.orderType} money={money} canAdd={canAdd} inCart={Boolean(source)}
    busy={busy} error={error} accessories={accessories} pairing={displayedOffer}
    showPairingFilters={showOffers && (offers.length > 0 || onlyAlcoholFree)}
    showComparePairings={!hasSkipped && !comparePairings && accessories.length > 0 && offers.length > 0}
    alcoholFree={onlyAlcoholFree} highlightVegan={needs?.vegan}
    onAdd={() => void addItem()} onAccept={pairing => void accept(pairing)}
    onRemove={lineId => useCartStore.getState().removeItem(lineId)}
    onNext={() => setOfferIndex(index => index + 1)}
    onComparePairings={() => { setComparePairings(true); setOfferIndex(0); }}
    onAlcoholFree={() => { setOnlyAlcoholFree(value => !value); setOfferIndex(0); }}
    onSkip={onSkip} onReplace={onReplace}
    onShare={onShare ? () => void perform(async () => onShare()) : undefined} shared={shared}
  />;
}
