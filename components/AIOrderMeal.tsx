"use client";

import { useCallback, useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { AIOrderCard } from "./AIOrderCard";
import { AIOrderSelection, type OpenAssistantItem } from "./AIOrderSelection";
import { ItemModal } from "./ItemModal";
import { assistantQuoteChoice } from "@/lib/assistant-cart";
import { proposalLine, withPairingModifier } from "@/lib/assistant-proposal";
import { formatModifierLabel, lineUnitPrice, formatSelectedVariantName } from "@/lib/cart";
import { useI18n } from "@/lib/i18n";
import { optionSelectionLabels } from "@/lib/option-selection";
import type { OrderAssistantCopy } from "@/lib/order-assistant-copy";
import type { CartLine, MenuItem } from "@/lib/types";
import {
  fetchAIOrderAdvice,
  type AIAdviceNeeds,
  type AIOrderScope,
  type AIPairing,
  type AISuggestedItem,
} from "@/services/api";
import { createLineId, useCartStore } from "@/store/useCartStore";

/** Editable selections retained when the guest asks to replace a different dish. */
export type MealDraft = {
  card: AISuggestedItem;
  product: MenuItem;
  line?: CartLine;
  drink?: CartLine;
  offers: AIPairing[];
  offerIndex: number;
  selected: boolean;
  alcoholFree: boolean;
  skipped: boolean;
};

type Props = {
  cards: AISuggestedItem[];
  kept?: Map<number, MealDraft>;
  onDraft?: (draft: MealDraft) => void;
  pairings?: Map<number, AIPairing[]>;
  getItem: (id: number) => MenuItem | undefined;
  needs?: AIAdviceNeeds;
  scope: AIOrderScope;
  copy: OrderAssistantCopy;
  money: (value: number) => string;
  restaurantName: string;
  archived: boolean;
  open: boolean;
  canAdd: boolean;
  onConfigure: OpenAssistantItem;
  onMenu: () => void;
  onReplace?: (item: AISuggestedItem) => void;
  onShare?: (item: AISuggestedItem) => Promise<void>;
  shared: number[];
  favorite: (item: AISuggestedItem) => ReactNode;
  onPairingEvent: (type: "shown" | "accepted") => void;
  confirmRef?: { current: (() => Promise<void>) | null };
};

const minor = (value: number) => Math.round(value * 100);

function offerFor(draft: MealDraft) {
  return draft.skipped
    ? undefined
    : draft.offers.filter((offer) => !draft.alcoholFree || offer.alcohol_free)[draft.offerIndex];
}

function pairingLine(offer: AIPairing | undefined, getItem: Props["getItem"], menuId?: number) {
  const product = offer?.item && getItem(offer.item.id);
  return product && offer?.item?.choice
    ? proposalLine(product, offer.item.choice, createLineId(), menuId)
    : undefined;
}

function pairingAmount(draft: MealDraft) {
  if (!draft.selected) return 0;
  return draft.drink
    ? minor(lineUnitPrice(draft.drink)) * draft.drink.quantity
    : (offerFor(draft)?.price_minor ?? 0);
}

function initialDraft(
  card: AISuggestedItem,
  product: MenuItem,
  offers: AIPairing[],
  getItem: Props["getItem"],
  menuId?: number,
): MealDraft {
  const index = offers.findIndex(
    (offer) => offer.item?.id === card.pairing_item_id && card.pairing_item_id != null,
  );
  const line = card.choice && proposalLine(product, card.choice, createLineId(), menuId);
  return {
    card,
    product,
    line: line && minor(lineUnitPrice(line)) === minor(card.price) ? line : undefined,
    drink: pairingLine(offers[index], getItem, menuId),
    offers,
    offerIndex: Math.max(0, index),
    selected: index >= 0,
    alcoholFree: false,
    skipped: false,
  };
}

/** Review, edit and atomically confirm one suggestion or a complete meal in the current conversation. */
export function AIOrderMeal({
  cards,
  kept,
  onDraft,
  pairings,
  getItem,
  needs,
  scope,
  copy,
  money,
  restaurantName,
  archived,
  open,
  canAdd,
  onConfigure,
  onMenu,
  onReplace,
  onShare,
  shared,
  favorite,
  onPairingEvent,
  confirmRef,
}: Props) {
  const { locale } = useI18n();
  const [drafts, setDrafts] = useState(() =>
    cards.flatMap((card) => {
      const product = getItem(card.id);
      return product
        ? [kept?.get(card.id) ?? initialDraft(card, product, pairings?.get(card.id) ?? [], getItem, scope.menuId)]
        : [];
    }),
  );
  const [committed, setCommitted] = useState(false);
  const [editing, setEditing] = useState<{ dishId: number; drink?: boolean }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  const seen = useRef(new Set<string>());
  const cartSubtotal = useCartStore((state) => state.total());
  const grouped = cards.length > 1;
  const editable = open && canAdd && !archived && !committed;
  const active = drafts.find((d) => d.card.id === editing?.dishId);
  const activeOffer = active && offerFor(active);
  const editProduct = editing?.drink && activeOffer?.item ? getItem(activeOffer.item.id) : active?.product;
  const ready =
    drafts.length === cards.length &&
    drafts.every((d) => d.line && (!d.selected || (offerFor(d) && (!offerFor(d)?.item || d.drink))));
  const subtotal = drafts.reduce(
    (sum, d) =>
      sum +
      (d.line ? minor(lineUnitPrice(d.line)) * d.line.quantity : minor(d.card.price) * (d.card.quantity ?? 1)) +
      pairingAmount(d),
    0,
  );
  const overBudget = !!needs?.budget_minor && minor(cartSubtotal) + subtotal > needs.budget_minor;

  useEffect(() => {
    if (!editable) return;
    for (const draft of drafts) {
      onDraft?.(draft);
      const offer = offerFor(draft);
      const key = draft.card.id + "/" + offer?.key;
      if (offer && !seen.current.has(key)) {
        seen.current.add(key);
        onPairingEvent("shown");
      }
    }
  }, [editable, drafts, onPairingEvent, onDraft]);
  useEffect(() => {
    setBusy(false);
    if (!open || archived) setEditing(undefined);
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [open, archived]);

  function change(id: number, changes: Partial<MealDraft>) {
    setError("");
    setDrafts((prev) => prev.map((d) => (d.card.id === id ? { ...d, ...changes } : d)));
  }

  const confirm = async () => {
    if (!editable || request.current || !ready || overBudget || editing) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      const cart = useCartStore.getState();
      const original = cart.lines;
      const additions: CartLine[] = [];
      // Each later quote includes earlier proposed lines, so shared stock and the
      // table budget are checked before the single cart mutation.
      for (const draft of drafts) {
        const line = draft.line!;
        const offer = draft.selected ? offerFor(draft) : undefined;
        const previous = [...original, ...additions].map(assistantQuoteChoice);
        const check = (choice: CartLine, cartLines = previous) =>
          fetchAIOrderAdvice(
            scope,
            {
              choice: assistantQuoteChoice(choice),
              verify_choice: true,
              cart: cartLines,
              needs,
              suggested_pairing_ids: offer?.item && !offer.chef ? [offer.item.id] : [],
            },
            controller.signal,
          );
        const fresh = await check(line);
        if (!fresh.can_add || !fresh.item.choice || minor(fresh.item.price) !== minor(lineUnitPrice(line)))
          throw Error();
        const valid =
          offer && fresh.pairings?.find((p) => p.key === offer.key && p.price_minor === offer.price_minor);
        if (offer && !valid) throw Error();
        const main = withPairingModifier(line, valid || undefined);
        if (!main) throw Error();
        if (valid?.modifier_id) {
          const changed = await check(main);
          if (!changed.can_add || !changed.item.choice || minor(changed.item.price) !== minor(lineUnitPrice(main)))
            throw Error();
        }
        additions.push(main);
        if (valid?.item) {
          const drink = draft.drink;
          if (!drink || Number(drink.item.id) !== valid.item.id) throw Error();
          const drinkQuote = await check(drink, [...previous, assistantQuoteChoice(main)]);
          if (
            !drinkQuote.can_add ||
            !drinkQuote.item.choice ||
            minor(drinkQuote.item.price) !== minor(lineUnitPrice(drink))
          )
            throw Error();
          additions.push({
            ...drink,
            assistantPairing: { sourceItemId: draft.card.id, sourceLineId: main.id, pairingKey: valid.key },
          });
        }
      }
      if (controller.signal.aborted) return;
      if (
        additions.reduce((sum, line) => sum + minor(lineUnitPrice(line)) * line.quantity, 0) !== subtotal ||
        !cart.addMeal(scope.restaurantId, original, additions)
      )
        throw Error();
      setCommitted(true);
      drafts.filter((d) => d.selected).forEach(() => onPairingEvent("accepted"));
    } catch {
      if (!controller.signal.aborted) setError(copy.changed);
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  };
  useEffect(() => {
    if (!confirmRef || !editable || committed) return;
    confirmRef.current = confirm;
    return () => {
      if (confirmRef.current === confirm) confirmRef.current = null;
    };
  });

  const closeEditor = useCallback(() => setEditing(undefined), []);
  const save: ComponentProps<typeof ItemModal>["onAdd"] = (
    product,
    quantity,
    note,
    modifiers,
    selectedVariantId,
    selectedVariantName,
    selectedVariantPrice,
    selectedVariantNote,
    optionSelections,
  ) => {
    if (!active || !editable || request.current) return false;
    const editingDrink = !!editing?.drink;
    const line: CartLine = {
      id: (editingDrink ? active.drink?.id : active.line?.id) ?? createLineId(),
      item: product,
      quantity,
      note,
      modifiers,
      selectedVariantId,
      selectedVariantName,
      selectedVariantPrice,
      selectedVariantNote,
      optionSelections,
      sourceMenuId: scope.menuId,
    };
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    void fetchAIOrderAdvice(
      scope,
      {
        choice: assistantQuoteChoice(line),
        verify_choice: true,
        needs,
        cart: useCartStore.getState().lines.map(assistantQuoteChoice),
        suggested_pairing_ids: active.offers.flatMap((o) => (!o.chef && o.item ? [o.item.id] : [])).slice(0, 3),
      },
      controller.signal,
    )
      .then((fresh) => {
        if (controller.signal.aborted) return;
        if (!fresh.can_add || !fresh.item.choice || minor(fresh.item.price) !== minor(lineUnitPrice(line)))
          throw Error();
        if (editingDrink) {
          change(active.card.id, { drink: line, selected: true });
          closeEditor();
          return;
        }
        const offers = fresh.pairings ?? [];
        const prior = offerFor(active);
        const index = offers.findIndex((o) => o.key === prior?.key && o.price_minor === prior.price_minor);
        change(active.card.id, {
          line,
          offers,
          offerIndex: Math.max(0, index),
          selected: active.selected && index >= 0,
          drink: index >= 0 ? active.drink : undefined,
          alcoholFree: false,
        });
        closeEditor();
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(copy.changed);
      })
      .finally(() => {
        if (request.current === controller) {
          request.current = null;
          setBusy(false);
        }
      });
    return false;
  };

  const message = error || (overBudget ? copy.overBudget : !ready ? copy.checkChoices : "");
  return (
    <div className="space-y-2">
      {grouped && !committed && (
        <button
          type="button"
          disabled={!editable || !ready || busy || overBudget}
          onClick={() => void confirm()}
          className="sticky top-0 z-[1] flex min-h-12 w-full items-center justify-between gap-2 rounded-xl bg-[#bce4dd] px-4 font-extrabold text-[#153238] disabled:opacity-60"
        >
          {copy.addMeal}
          <bdi className="tabular-nums">{money(subtotal / 100)}</bdi>
        </button>
      )}
      {committed && (
        <div
          role="status"
          className="flex min-h-11 items-center justify-between gap-2 text-sm font-semibold text-[#c4e6db]"
        >
          {copy.addedMeal}
        </div>
      )}
      {message && !committed && (
        <p role={error ? "alert" : "status"} className="text-sm text-[#ffe3b2]">
          {message}
        </p>
      )}
      {drafts.map((d) => {
        const { card, line } = d;
        const offer = offerFor(d);
        const included = !!offer && d.selected;
        const summary =
          line &&
          [
            formatSelectedVariantName(line, locale),
            ...(line.modifiers ?? []).map((m) => formatModifierLabel(m, locale)),
            ...optionSelectionLabels(line.optionSelections, locale),
            line.note,
          ]
            .filter(Boolean)
            .join(" · ");
        const accessory =
          included && offer
            ? [
                {
                  id: offer.key,
                  name: offer.name,
                  imageUrl: offer.image_url || offer.item?.image_url,
                  quantity: d.drink?.quantity ?? 1,
                },
              ]
            : [];
        const offers = d.offers.filter((p) => !d.alcoholFree || p.alcohol_free);
        function togglePair() {
          if (!offer || included) {
            change(card.id, { selected: false, drink: undefined });
            return;
          }
          const drink = pairingLine(offer, getItem, scope.menuId);
          if (offer.item && !drink) {
            setEditing({ dishId: card.id, drink: true });
            return;
          }
          change(card.id, { selected: true, drink });
        }
        return (
          <div key={card.id}>
            {committed ? (
              <AIOrderSelection
                scope={scope}
                item={card}
                sourceLineId={line?.id}
                needs={needs}
                pairings={d.offers}
                getItem={getItem}
                copy={copy}
                money={money}
                canAdd={canAdd}
                open={open}
                archived={archived}
                hasSkipped={d.skipped}
                onSkip={() => change(card.id, { skipped: true })}
                onMenu={onMenu}
                onConfigure={onConfigure}
                onShare={onShare && (() => onShare(card))}
                shared={shared.includes(card.id)}
                onPairingEvent={onPairingEvent}
              />
            ) : (
              <AIOrderCard
                item={{
                  ...card,
                  price: line ? lineUnitPrice(line) : card.price,
                  quantity: line?.quantity ?? card.quantity,
                }}
                copy={copy}
                orderType={scope.orderType}
                money={money}
                canAdd={canAdd}
                archived={archived}
                inCart={false}
                busy={busy}
                draft={{
                  pairAmount: pairingAmount(d),
                  pairSummary: d.drink
                    ? [
                        formatSelectedVariantName(d.drink, locale),
                        ...(d.drink.modifiers ?? []).map((m) => formatModifierLabel(m, locale)),
                        ...optionSelectionLabels(d.drink.optionSelections, locale),
                      ]
                        .filter(Boolean)
                        .join(" · ")
                    : undefined,
                  editPair:
                    included && offer?.item ? () => setEditing({ dishId: card.id, drink: true }) : undefined,
                  summary: line ? summary || copy.classic : copy.checkChoices,
                  selected: included,
                  ready: ready && !overBudget,
                  grouped,
                  edit: () => setEditing({ dishId: card.id }),
                  toggle: togglePair,
                }}
                accessories={accessory}
                pairing={offer}
                showPairingFilters={!d.skipped && d.offers.length > 0}
                showComparePairings={false}
                alcoholFree={d.alcoholFree}
                highlightVegan={needs?.vegan}
                onAdd={() => void confirm()}
                onAccept={togglePair}
                onRemove={() => change(card.id, { selected: false })}
                onNext={() =>
                  change(card.id, {
                    offerIndex: (d.offerIndex + 1) % Math.max(1, offers.length),
                    selected: false,
                    drink: undefined,
                  })
                }
                onComparePairings={() => change(card.id, { skipped: false })}
                onAlcoholFree={() =>
                  change(card.id, {
                    alcoholFree: !d.alcoholFree,
                    offerIndex: 0,
                    selected: false,
                    drink: undefined,
                  })
                }
                onSkip={() => change(card.id, { skipped: true, selected: false })}
                onReplace={onReplace && (() => onReplace(card))}
                onShare={
                  onShare &&
                  (() => {
                    void onShare(card).catch(() => setError(copy.changed));
                  })
                }
                shared={shared.includes(card.id)}
                favorite={favorite(card)}
              />
            )}
            {committed && favorite(card)}
          </div>
        );
      })}
      {active && editProduct && open && !archived && (
        <div className="text-[var(--text)]">
          <ItemModal
            embedded
            item={editProduct}
            restaurantName={restaurantName}
            cartRestaurantId={scope.restaurantId}
            initialLine={editing?.drink ? active.drink : active.line}
            initialQuantity={editing?.drink ? 1 : active.card.quantity}
            confirmLabel={copy.saveChoices}
            onClose={closeEditor}
            onAdd={save}
          />
          {error && (
            <p
              role="alert"
              className="absolute inset-x-4 top-4 z-[61] rounded-lg bg-[#533b2c] p-3 text-sm text-white"
            >
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
