"use client";

import { optionPositions, optionSelectionsValid, selectedOptionSnapshots } from "@/lib/option-selection";

import { ModifierChoicePicker } from "@/components/ModifierChoicePicker";
import { modifierAtPosition, modifierPositionCount } from "@/lib/modifier-selection";
import { ProductPhotoGallery } from "@/components/ProductPhotoGallery";
import { productPhotos } from "@/lib/productPhotos";
import { CustomerNoteField } from "@/components/CustomerNoteField";
import { customerNoteValid } from "@/lib/customer-note";
import { boutiqueLabel, boutiquePrice, isBoutiqueOrder, websiteOrderCopy, type WebsiteOrderDesign } from "@/lib/websiteOrder";
import { CartLine, MenuItem, MenuItemModifier } from "@/lib/types";
import { AnimatePresence, motion, useDragControls } from "framer-motion";
import { FramedImage as Image } from "@/components/website-v3/FramedImage";
import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n, useCurrency } from "@/lib/i18n";
import { useMenuLanguage } from "@/lib/menu-language";
import { tField } from "@/lib/translations";
import { modalPortionLabel } from "@/lib/portion";
import { effectiveOptionPrice, formatEstimatedWeight, formatModifierLabel, isByWeight, modifiersDelta, weightEstimatePrice } from "@/lib/cart";
import { VerbPalette } from "@/components/VerbPalette";
import { ShareButton } from "@/components/ShareButton";
import { buildItemShareText } from "@/lib/share";
import { useResolvedTheme } from "@/lib/themes/useResolvedTheme";
import { websiteItemAppearance } from "@/lib/websiteItemAppearance";
import { useCartStore } from "@/store/useCartStore";
import { cartItemQuantityLimit } from "@/lib/cart-availability";
import {
  enabledOperators,
  ModifierOperatorValue,
  operatorDisplayName,
  operatorPriceDelta,
} from "@/lib/modifierOperator";

type Props = {
  /** Cart editing starts from the visitor’s existing choices. */
  initialLine?: CartLine;
  initialQuantity?: number;
  confirmLabel?: string;
  websiteDesign?: WebsiteOrderDesign;
  orderingAvailable?: boolean;
  /** Shows the normal action styling without allowing editor previews to mutate the cart. */
  previewMode?: boolean;
  /** Presents the existing product controls in the bottom of a containing dialog. */
  embedded?: boolean;

  cartRestaurantId?: string;
  item?: MenuItem | null;
  restaurantName: string;
  onClose: () => void;
  /** Returning false keeps the item open if the customer declines a cart change. */
  onAdd: (item: MenuItem, quantity: number, note?: string, modifiers?: MenuItemModifier[], selectedVariantId?: number, selectedVariantName?: string, selectedVariantPrice?: number, selectedVariantNote?: string, optionSelections?: import("@/lib/types").OptionSelection[]) => void | boolean;
  /** Pre-formatted preparation promise, e.g. "48 h de préparation · au plus tôt
   *  jeudi 6 août". Composed by the caller (which owns the restaurant baseline
   *  and the slot map) so this component stays presentational. */
  leadNote?: string;
};

type DisplayGroup = {
  presentation?: "auto" | "list" | "characters";
  key: string;
  displayName: string;
  isRequired: boolean;
  minSelections: number;
  maxSelections: number; // 0 = unlimited
  singleChoice: boolean;
  freeQuantity: number;
  extraPrice: number;
  /** When true, the group shows the conversational verb palette. */
  useConversational: boolean;
  enabledVerbs: string[];
  modifiers: MenuItemModifier[];
};

// Height of the image hero inside the scroll content. The sticky title bar
// fades in once the user has scrolled past most of this.
const IMAGE_HEIGHT_PX = 280;

/**
 * Full-screen item detail modal (Wolt-style).
 *
 *   ┌─────────────────────────────────────┐
 *   │  [✕]                                │   floating close, dark over image
 *   │                                     │
 *   │          [item photo]               │   scrolls with the page
 *   │                                     │
 *   ├─────────────────────────────────────┤
 *   │  Name · portion · price             │
 *   │  Description                        │
 *   │                                     │   one scroll container
 *   │  SUPPLÉMENTS                        │   section title (plain text)
 *   │  ○ Item                       +₪5   │   row, transparent bg
 *   │  ● Item (selected)            +₪5   │   row, brand-tinted bg
 *   │  ...                                │
 *   ├─────────────────────────────────────┤
 *   │  [ − 1 + ] [ Add to cart · ₪79 ]    │   sticky footer
 *   └─────────────────────────────────────┘
 *
 * After the user scrolls past the image, a sticky title bar fades in at the
 * top showing the item name — matching the Wolt pattern in the screenshot.
 */
export function ItemModal({ initialLine, initialQuantity = 1, confirmLabel, item, restaurantName, onClose, onAdd, leadNote, websiteDesign, orderingAvailable = true, previewMode = false, embedded = false, cartRestaurantId }: Props) {
  const { money: formatMoney, symbol } = useCurrency();
  const { config: themeConfig, resolved: resolvedTheme } = useResolvedTheme();
  const boutique = websiteDesign && !embedded && isBoutiqueOrder(themeConfig);
  const money: typeof formatMoney = (amount, options) => boutique && amount != null && !options
    ? boutiquePrice(amount, symbol) : formatMoney(amount, options);
  const websiteStyle = websiteDesign ? websiteItemAppearance(websiteDesign, {
    ...resolvedTheme?.theme.tokens.colors, ...themeConfig?.customPalette,
  }) : undefined;
  const coverLayout = !websiteDesign || websiteDesign.itemLayout === "cover";
  const { t, direction, locale } = useI18n();
  const { menuLocale } = useMenuLanguage();
  const label = item ? tField(item, "name", menuLocale) : "";
  const itemName = boutique ? boutiqueLabel(label) : label;
  const photos = item ? productPhotos(item) : [];
  const itemDescription = item ? tField(item, "description", menuLocale) : "";
  const shareText = item ? buildItemShareText(menuLocale, itemName, restaurantName) : "";
  const notesEnabled = item?.allowNotes === true;
  const [qty, setQty] = useState(1);
  const cartLines = useCartStore((state) => state.lines);
  const matchesCart = useCartStore(state => !cartRestaurantId || (state.restaurantId === cartRestaurantId));
  const maxQuantity = item ? cartItemQuantityLimit(item, matchesCart ? cartLines : [], initialLine?.id) : 0;
  const [note, setNote] = useState("");
  const [choiceNotes, setChoiceNotes] = useState<Record<string, string>>({});
  const [selectedModifiers, setSelectedModifiers] = useState<Record<string, boolean>>({});
  // Per-modifier chosen verb (conversational sets only).
  const [selectedOperators, setSelectedOperators] = useState<Record<string, ModifierOperatorValue>>({});
  // Per-group currently-armed verb.
  const [armedVerbs, setArmedVerbs] = useState<Record<string, ModifierOperatorValue>>({});
  const [selectedVariants, setSelectedVariants] = useState<Record<number, number>>({});
  const [identityChoices, setIdentityChoices] = useState<Record<string, number>>({});

  const scrollRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLDivElement>(null);
  const websiteDialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if ((!websiteDesign && !embedded) || !item) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const node = websiteDialogRef.current;
    const controls = () => Array.from(node?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea, select, a[href]') ?? []).filter(element => element.offsetParent !== null && !element.closest("[inert]"));
    controls()[0]?.focus({preventScroll: true});
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key === "Escape") { event.preventDefault(); onClose(); }
      if (event.key !== "Tab") return;
      const list = controls(), first = list[0], last = list[list.length - 1];
      if (!first) { event.preventDefault(); return; }
      if (event.shiftKey && (document.activeElement === first || !node?.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || !node?.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); previous?.focus({preventScroll:true}); };
  }, [websiteDesign, embedded, item, onClose]);
  const [titleStuck, setTitleStuck] = useState(false);

  // Swipe-to-dismiss — Wolt-style. We use a manual `dragControls` because the
  // modal hosts a scrollable container; framer-motion's default drag listener
  // would intercept all pointer events and break native scrolling.
  //
  // Rules for starting a drag:
  //   1. Never on interactive controls (buttons, inputs, radios, etc.)
  //   2. Always-drag zones (image + drag handle) trigger drag regardless of
  //      scroll position — swiping down on the photo is unambiguously a
  //      dismiss intent. This fixes items with lots of modifiers where the
  //      customer is usually scrolled past scrollTop=0.
  //   3. Below the always-drag zones, require scrollTop ≤ 4 (small tolerance
  //      for sub-pixel rounding) so we don't hijack legitimate scrolling.
  const dragControls = useDragControls();
  const maybeStartDrag = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (
      target.closest(
        'button, input, textarea, select, a, [role="button"], [data-no-drag]',
      )
    ) {
      return;
    }
    if (target.closest('[data-drag-zone="any"]')) {
      dragControls.start(e);
      return;
    }
    if (scrollRef.current && scrollRef.current.scrollTop > 4) return;
    dragControls.start(e);
  };

  // Pin the sheet's own scroll to the top. The sheet clips its content with
  // `overflow-hidden`, but an overflow-hidden box is still *programmatically*
  // scrollable: tapping a modifier focuses its `sr-only` <input>, and the
  // browser scrolls the nearest scrollable ancestor to bring it into view. On
  // items with a long option list that ancestor is the sheet itself, so the
  // whole flex column is shoved upward — the footer floats into the middle and
  // a large empty void opens below it (the "modal goes blank after selecting"
  // bug). Only the inner list (scrollRef) should ever scroll; keep the sheet at 0.
  const pinSheetScroll = (e: React.UIEvent<HTMLDivElement>) => {
    if (e.currentTarget.scrollTop !== 0) e.currentTarget.scrollTop = 0;
  };

  useEffect(() => {
    if (item) {
      setQty(initialLine?.quantity ?? initialQuantity);
      setNote(initialLine?.note ?? "");
      setChoiceNotes(Object.fromEntries([
        ...(initialLine?.optionSelections ?? []).map(selection => [`identity-${selection.optionSetId}@${selection.selectionIndex}`, selection.note ?? ""]),
        ...(initialLine?.modifiers ?? []).map(modifier => [`mod-${modifier.id}`, modifier.note ?? ""]),
        ...(initialLine?.selectedVariantId ? [[`opt-${initialLine.selectedVariantId}`, initialLine.selectedVariantNote ?? ""]] : []),
      ]));
      setSelectedModifiers(Object.fromEntries((initialLine?.modifiers ?? []).map(modifier => [modifier.id, true])));
      setSelectedOperators(Object.fromEntries((initialLine?.modifiers ?? []).filter(modifier => modifier.operator).map(modifier => [modifier.id, modifier.operator!])));
      setArmedVerbs({});
      const defaults: Record<number, number> = {};
      for (const os of (item.optionSets ?? []).filter(set => set.selectionRole !== "identity")) {
        if (os.selectionRole !== "identity" && os.options.length > 0) {
          defaults[os.id] = os.options.find(option => option.id === initialLine?.selectedVariantId)?.id ?? os.options[0].id;
        }
      }
      setSelectedVariants(defaults);
      setIdentityChoices(Object.fromEntries((initialLine?.optionSelections ?? []).map(s => [`${s.optionSetId}@${s.selectionIndex}`, s.optionId])));
      setTitleStuck(false);
    }
  }, [item, initialLine, initialQuantity]);

  // Watch scroll inside the modal body — when the image has mostly scrolled
  // off, raise the sticky title bar.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !item || embedded) return;
    const onScroll = () => {
      setTitleStuck(el.scrollTop > Math.max(32, (imageRef.current?.offsetHeight ?? 0) - 64));
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [item, embedded]);

  // Lock body scroll + disable native overscroll while the modal is open.
  // On iOS Safari, without this a downward swipe from the top of the modal
  // bubbles to the page and triggers pull-to-refresh instead of our drag
  // dismiss. `overscroll-behavior: none` on <html> stops the page from
  // hijacking the gesture; `overflow: hidden` on <body> stops background
  // scrolling.
  useEffect(() => {
    if (!item || embedded) return;
    const html = document.documentElement;
    const body = document.body;
    const prev = {
      bodyOverflow: body.style.overflow,
      bodyTouchAction: body.style.touchAction,
      htmlOverscroll: html.style.overscrollBehaviorY,
    };
    body.style.overflow = "hidden";
    body.style.touchAction = "none";
    html.style.overscrollBehaviorY = "none";
    return () => {
      body.style.overflow = prev.bodyOverflow;
      body.style.touchAction = prev.bodyTouchAction;
      html.style.overscrollBehaviorY = prev.htmlOverscroll;
    };
  }, [item, embedded]);

  // Unified group representation. Legacy direct modifiers and Square-compatible
  // modifier sets are merged into one list so render + validation handle both.
  const displayGroups = useMemo<DisplayGroup[]>(() => {
    if (!item) return [];
    const groups: DisplayGroup[] = [];

    const legacyActive = (item.modifiers ?? []).filter((m) => m.isActive !== false);
    const byCategory: Record<string, MenuItemModifier[]> = {};
    for (const m of legacyActive) {
      const key = m.category?.trim() || "Modifiers";
      (byCategory[key] ??= []).push(m);
    }
    for (const [name, mods] of Object.entries(byCategory)) {
      const required = mods.some((m) => m.isRequired);
      const singleChoice = mods.some((m) => (m.maxSelection ?? 0) === 1);
      groups.push({
        key: `legacy:${name}`,
        displayName: name,
        isRequired: required,
        minSelections: required ? 1 : 0,
        maxSelections: singleChoice ? 1 : 0,
        singleChoice,
        freeQuantity: mods[0]?.freeQuantity ?? 0,
        extraPrice: mods[0]?.extraPrice ?? 0,
        useConversational: false,
        enabledVerbs: [],
        modifiers: mods,
      });
    }

    for (const set of item.modifierSets ?? []) {
      const setMods: MenuItemModifier[] = (set.modifiers ?? [])
        .filter((m) => m.isActive !== false && !m.hideOnline)
        .map((m) => ({
          id: m.id,
          name: m.name,
          action: m.action,
          priceDelta: m.priceDelta,
          isActive: true,
          customerNote: m.customerNote,
          translations: m.translations ?? null,
        }));
      if (setMods.length === 0 && !set.selectionConfig) continue;
      const singleChoice = !set.allowMultiple || set.maxSelections === 1;
      const required = set.isRequired || set.minSelections > 0;
      // The modifier set's displayName/name lives on the source-locale columns,
      // with per-locale overrides on its translations map. Prefer displayName
      // when present (it carries its own translations on the same map).
      const useDisplayName = !!set.displayName?.trim();
      const setLabel = useDisplayName
        ? tField(set, "display_name", menuLocale, set.displayName)
        : tField(set, "name", menuLocale, set.name);
      const config = set.selectionConfig;
      const count = modifierPositionCount(config, Object.values(selectedVariants), selectedModifiers);
      const repeated = !!config?.choices.some(choice => choice.count > 1);
      for (let position = 0; position < count; position++) {
        const label = repeated ? `${setLabel} ${position + 1}` : setLabel;
        groups.push({
          key: `set:${set.id}:${position}`,
          displayName: label,
          isRequired: repeated || required,
          minSelections: repeated ? 1 : set.minSelections,
          maxSelections: repeated ? 1 : set.maxSelections,
          singleChoice: repeated || singleChoice,
          presentation: config?.presentation,
          freeQuantity: 0, extraPrice: 0,
          useConversational: !!set.useConversational,
          enabledVerbs: set.enabledVerbs ?? [],
          modifiers: repeated ? setMods.map(m => modifierAtPosition(m, position + 1, label)) : setMods,
        });
      }
    }
    return groups;
  }, [item, menuLocale, selectedVariants, selectedModifiers]);

  const pruningItem = useRef<MenuItem | null | undefined>(null);
  useEffect(() => {
    if (pruningItem.current !== item) { pruningItem.current = item; return; }
    const visible = new Set(displayGroups.flatMap(group => group.modifiers.map(m => m.id)));
    setSelectedModifiers(prev => Object.keys(prev).some(id => prev[id] && !visible.has(id))
      ? Object.fromEntries(Object.entries(prev).filter(([id]) => visible.has(id))) : prev);
    setChoiceNotes(prev => Object.keys(prev).some(key => key.startsWith("mod-") && !visible.has(key.slice(4)))
      ? Object.fromEntries(Object.entries(prev).filter(([key]) => !key.startsWith("mod-") || visible.has(key.slice(4)))) : prev);
  }, [item, displayGroups]);

  const pickedModifiers = useMemo(
    () =>
      displayGroups.flatMap((g) =>
        g.modifiers
          .filter((m) => selectedModifiers[m.id])
          .map((m) =>
            g.useConversational
              ? {
                  ...m,
                  operator:
                    selectedOperators[m.id] ??
                    enabledOperators(g.enabledVerbs)[0],
                }
              : m,
          )
          .map((m) => ({
            ...m,
            note: m.customerNote?.enabled ? choiceNotes[`mod-${m.id}`]?.trim() : undefined,
          })),
      ),
    [displayGroups, selectedModifiers, selectedOperators, choiceNotes]
  );

  const modifiersTotal = useMemo(() => modifiersDelta(pickedModifiers), [pickedModifiers]);

  // By-weight items show a display-only estimate (price_per_kg × grams / 1000).
  // The server recomputes the real charge from the actual weight at order time.
  const byWeight = !!item && isByWeight(item);
  const weightEstimate = useMemo(
    () => (item && byWeight ? weightEstimatePrice(item) : 0),
    [item, byWeight],
  );

  const optionBasePrice = useMemo(() => {
    if (!item) return 0;
    if (byWeight) return weightEstimate;
    for (const os of (item.optionSets ?? []).filter(set => set.selectionRole !== "identity")) {
      const selId = selectedVariants[os.id];
      const option = os.options.find((o) => o.id === selId);
      if (option) {
        return effectiveOptionPrice(item, option);
      }
    }
    return item.price;
  }, [item, byWeight, weightEstimate, selectedVariants]);

  const unitPrice = useMemo(() => optionBasePrice + modifiersTotal, [optionBasePrice, modifiersTotal]);

  const resolvedVariant = useMemo(() => {
    if (!item) return undefined;
    for (const os of (item.optionSets ?? []).filter(set => set.selectionRole !== "identity")) {
      const selId = selectedVariants[os.id];
      const option = os.options.find((o) => o.id === selId);
      if (option) {
        return { customerNote: option.customerNote, id: option.id, name: option.name, price: effectiveOptionPrice(item, option) };
      }
    }
    return undefined;
  }, [item, selectedVariants]);

  // Serving-size line under the title. Follows the selected size option so it
  // never contradicts the customer's choice; falls back to the item-level
  // portion for items without a multi-option size set. Empty when unconfigured.
  const titlePortion = useMemo(
    () => (item ? modalPortionLabel(item, menuLocale, selectedVariants) : ""),
    [item, menuLocale, selectedVariants],
  );

  const missingRequiredGroups = useMemo(() => {
    const missing: string[] = [];
    for (const g of displayGroups) {
      if (!g.isRequired) continue;
      const count = g.modifiers.filter((m) => selectedModifiers[m.id]).length;
      const min = Math.max(g.minSelections, 1);
      if (count < min) missing.push(g.key);
    }
    return missing;
  }, [displayGroups, selectedModifiers]);

  const identityPositions = useMemo(() => item ? optionPositions(item, Object.values(selectedVariants)) : [], [item, selectedVariants]);
  const pickedOptions = useMemo(() => selectedOptionSnapshots(identityPositions, identityChoices, choiceNotes), [identityPositions, identityChoices, choiceNotes]);
  const identityValid = optionSelectionsValid(identityPositions, identityChoices, choiceNotes);
  useEffect(() => {
    const visible = new Set(identityPositions.map(position => position.key));
    setIdentityChoices(previous => {
      const next = Object.fromEntries(Object.entries(previous).filter(([key]) => visible.has(key)));
      return Object.keys(next).length === Object.keys(previous).length ? previous : next;
    });
  }, [identityPositions]);

  const stockAvailable = qty <= maxQuantity;
  const notesValid = pickedModifiers.every((modifier) => customerNoteValid(modifier.customerNote, modifier.note))
    && customerNoteValid(resolvedVariant?.customerNote, choiceNotes[`opt-${resolvedVariant?.id}`]);
  const canAdd = identityValid && notesValid && (orderingAvailable || previewMode) && stockAvailable && missingRequiredGroups.length === 0;

  const toggleModifier = (group: DisplayGroup, id: string) => {
    if (group.useConversational) {
      applyVerb(group, id);
      return;
    }
    setSelectedModifiers((prev) => {
      if (group.singleChoice) {
        const next: Record<string, boolean> = { ...prev };
        for (const m of group.modifiers) next[m.id] = false;
        next[id] = !prev[id];
        return next;
      }
      const willEnable = !prev[id];
      if (willEnable && group.maxSelections > 0) {
        const count = group.modifiers.filter((m) => prev[m.id]).length;
        if (count >= group.maxSelections) return prev;
      }
      return { ...prev, [id]: !prev[id] };
    });
  };

  // Conversational tap: apply the group's armed verb to the modifier. Tapping
  // an already-applied modifier with the same verb removes it; a different verb
  // changes it (Square interaction).
  const applyVerb = (group: DisplayGroup, id: string) => {
    const armed =
      armedVerbs[group.key] ?? enabledOperators(group.enabledVerbs)[0];
    const isSelected = !!selectedModifiers[id];
    const currentOp = selectedOperators[id];

    if (isSelected && currentOp === armed) {
      setSelectedModifiers((p) => ({ ...p, [id]: false }));
      setSelectedOperators((p) => {
        const n = { ...p };
        delete n[id];
        return n;
      });
      return;
    }
    if (group.singleChoice) {
      setSelectedModifiers((p) => {
        const n = { ...p };
        for (const m of group.modifiers) n[m.id] = false;
        n[id] = true;
        return n;
      });
      setSelectedOperators((p) => {
        const n = { ...p };
        for (const m of group.modifiers) delete n[m.id];
        n[id] = armed;
        return n;
      });
      return;
    }
    if (!isSelected && group.maxSelections > 0) {
      const count = group.modifiers.filter((m) => selectedModifiers[m.id]).length;
      if (count >= group.maxSelections) return;
    }
    setSelectedModifiers((p) => ({ ...p, [id]: true }));
    setSelectedOperators((p) => ({ ...p, [id]: armed }));
  };

  const quantityControl = (
    <div data-item-part="quantity" className="flex items-center gap-0 bg-[var(--surface-subtle)] rounded-full">
      <button
        type="button"
        className="w-10 h-10 rounded-full flex items-center justify-center text-[var(--text-soft)] hover:bg-[var(--divider)] active:scale-95 transition font-bold text-lg disabled:opacity-40 disabled:cursor-not-allowed"
        onClick={() => setQty(Math.max(1, qty - 1))}
        aria-label={websiteDesign ? websiteOrderCopy(locale).decrease : "Decrease"}
        disabled={Boolean(websiteDesign) && qty <= 1}
      >
        −
      </button>
      {websiteDesign ? (
        <input type="number" min={1} max={Number.isFinite(maxQuantity) ? maxQuantity : undefined} step={1}
          aria-label={websiteOrderCopy(locale).quantity} className="website-item-quantity" value={qty}
          onChange={(event) => setQty(Math.max(1, Math.min(maxQuantity, Math.floor(Number(event.target.value) || 1))))} />
      ) : (
        <span className="font-bold min-w-[32px] text-center text-[15px] text-[var(--text-primary)] tabular-nums">{qty}</span>
      )}
      <button
        type="button"
        className="w-10 h-10 rounded-full flex items-center justify-center text-[var(--text-soft)] hover:bg-[var(--divider)] active:scale-95 transition font-bold text-lg disabled:opacity-40 disabled:cursor-not-allowed"
        disabled={qty >= maxQuantity}
        onClick={() => setQty(Math.min(maxQuantity, qty + 1))}
        aria-label={websiteDesign ? websiteOrderCopy(locale).increase : "Increase"}
      >
        +
      </button>
    </div>
  );

  return (
    <AnimatePresence>
      {item && (
        <motion.div
          className={`inset-0 z-50 flex items-end justify-center ${embedded ? "absolute bg-black/30" : `fixed sm:items-center ${coverLayout ? "bg-black/60 backdrop-blur-sm" : "bg-black/40"}`}`}
          style={websiteStyle}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
        >
          <motion.div
            initial={{ y: "100%", opacity: 0.6 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: "100%", opacity: 0 }}
            transition={{ type: "spring", damping: 28, stiffness: 320 }}
            drag={embedded ? false : "y"}
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.6 }}
            dragMomentum={false}
            onDragEnd={(_, info) => {
              // Snappier threshold than the previous 120/600 — feels closer
              // to Wolt and forgives small "is this enough?" moments.
              if (info.offset.y > 80 || info.velocity.y > 450) {
                onClose();
              }
            }}
            onPointerDown={embedded ? undefined : maybeStartDrag}
            onClick={(e) => e.stopPropagation()}
            onScroll={pinSheetScroll}
            ref={websiteDialogRef}
            data-website-item={websiteDesign ? true : undefined}
            data-boutique-sheet={boutique || undefined}
            data-item-layout={websiteDesign?.itemLayout}
            data-has-image={embedded ? undefined : !websiteDesign || photos.length > 0}
            role="dialog" aria-modal="true" aria-label={itemName}
            className={`${websiteDesign ? "website-item-dialog" : "carte-text"} relative bg-[var(--surface)] w-full overflow-hidden shadow-2xl flex flex-col ${embedded ? "max-h-[72%] !rounded-t-2xl" : `h-[100dvh] sm:h-auto sm:max-h-[92vh] ${websiteDesign ? "" : "sm:max-w-lg sm:rounded-3xl"}`}`}
            dir={direction}
          >
            {/* Drag handle — visible affordance AND a generous always-drag
                tap zone (16px tall) at the top of the modal. Always sits
                above the sticky title so it works at any scroll position. */}
            <div
              data-drag-zone="any"
              hidden={embedded || !coverLayout}
              className="absolute top-0 inset-x-0 z-30 h-5 flex items-start justify-center pt-2"
              style={{ touchAction: "none" }}
            >
              <div className="w-10 h-1 rounded-full bg-white/55 shadow-[0_1px_2px_rgba(0,0,0,0.25)] pointer-events-none" />
            </div>
            {/* Sticky title bar — fades in after the user scrolls past the
                image. Wolt pattern: the item identity travels with the page. */}
            <div
              hidden={!titleStuck}
              className={`absolute top-0 inset-x-0 z-20 transition-all duration-200 ${
                titleStuck
                  ? "opacity-100 translate-y-0"
                  : "opacity-0 -translate-y-2 pointer-events-none"
              }`}
            >
              <div className="bg-[var(--surface)] border-b border-[var(--divider)] flex items-center gap-3 px-4 h-14 shadow-[0_4px_12px_-8px_rgba(0,0,0,0.15)]">
                <div className="flex-1 min-w-0 text-center">
                  <h3 className="font-bold text-[15px] text-[var(--text-primary)] truncate">
                    {itemName}
                  </h3>
                </div>
                <button
                  onClick={onClose}
                  className="w-9 h-9 rounded-full bg-[var(--surface-subtle)] hover:bg-[var(--divider)] flex items-center justify-center text-[var(--text-primary)] transition active:scale-[0.96]"
                  aria-label={t("close") || "Close"}
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2.2} viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            </div>

            {/* Floating close button over the image — only visible while the
                image is in view, so it never collides with the sticky bar. */}
            <button
              hidden={titleStuck}
              onClick={onClose}
              data-item-part="close"
              className={`absolute ${embedded ? "top-2 end-3" : "top-4 end-4"} z-20 w-11 h-11 rounded-full bg-black/50 backdrop-blur-md flex items-center justify-center text-white hover:bg-black/65 transition active:scale-[0.96] ${
                titleStuck ? "opacity-0 pointer-events-none" : "opacity-100"
              }`}
              aria-label={t("close") || "Close"}
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2.2} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>

            {embedded && (
              <div className="flex min-h-[60px] shrink-0 items-center border-b border-[var(--divider)] ps-5 pe-16 py-3">
                <h3 className="min-w-0 truncate text-base font-bold">{itemName}</h3>
              </div>
            )}

            {/* Single scroll container — image and content scroll together. */}
            <div
              ref={scrollRef}
              data-item-scroll
              className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
            >
              {boutique && <h3 className="boutique-item-name">{itemName}</h3>}
              {/* A single photo keeps swipe-to-dismiss. A gallery owns horizontal
                  gestures and allows vertical scrolling inside the sheet. */}
              {!embedded && (!websiteDesign || photos.length > 0) && <div
                ref={imageRef}
                data-item-part="image"
                data-drag-zone="any"
                className="relative w-full flex-shrink-0 bg-[var(--surface-subtle)]"
                style={websiteDesign ? {aspectRatio: websiteDesign.itemAspectRatio, touchAction: photos.length > 1 ? "pan-y" : "none"} : { height: IMAGE_HEIGHT_PX, touchAction: photos.length > 1 ? "pan-y" : "none" }}
              >
                <ProductPhotoGallery key={item.id + photos.join("|")} images={photos} renderImage={(url, index) => <Image
                  framing={index === 0 ? websiteDesign?.itemImageFrames[item.id] : undefined} src={url}
                  alt={itemName}
                  fill
                  className="pointer-events-none"
                  style={{objectFit: websiteDesign?.itemImageFit ?? "cover"}}
                  sizes="(max-width: 639px) 100vw, 720px"
                  priority
                />} />
              </div>}

              {/* Content */}
              <div data-item-part="content" className={`px-5 pb-6 ${embedded ? "pt-3" : "pt-5"}`}>
                {/* Product identity stays separate from secondary details. */}
                {!embedded && !boutique && <div className="flex items-start gap-3">
                  <h3 className="min-w-0 flex-1 break-words text-[26px] font-extrabold text-[var(--text-primary)] tracking-tight leading-tight">
                    {itemName}
                  </h3>
                  {websiteDesign && !previewMode && (
                    <ShareButton itemId={item.id} lang={menuLocale} text={shareText} title={itemName} compact />
                  )}
                </div>}
                {!embedded && titlePortion && (
                  <p data-item-part="portion" className="text-[13px] font-semibold text-[var(--text-soft)] mt-1.5 tabular-nums">
                    {titlePortion}
                  </p>
                )}
                {!websiteDesign && itemDescription && (
                  <p className="text-[14px] text-[var(--text-soft)] mt-2 leading-relaxed">
                    {itemDescription}
                  </p>
                )}

                {/* Unit price; website purchase controls stay together in the footer. */}
                {(!embedded || byWeight) && <div className={`flex items-center justify-between ${websiteDesign ? "mt-2" : "mt-5"}`}>
                  {byWeight && item ? (
                    <div>
                      {/* Per-kg rate is the real price; the estimate is context. */}
                      <p data-item-part="price" className="text-[22px] font-extrabold text-brand tabular-nums">
                        {money(item.pricePerKg ?? 0, { decimals: 0, grouped: true })}
                        <span className="text-[13px] font-semibold text-[var(--text-soft)] ms-1">
                          {t("perKgUnit")}
                        </span>
                      </p>
                      {(() => {
                        const w = formatEstimatedWeight(item.estimatedWeightGrams ?? 0, locale);
                        return (
                          <p className="text-[13px] text-[var(--text-soft)] tabular-nums mt-0.5">
                            {`≈ ${money(Math.round(unitPrice), { decimals: 0, grouped: true })} · ~${w.value} ${t(w.isKg ? "unitKg" : "unitG")}`}
                          </p>
                        );
                      })()}
                    </div>
                  ) : (
                    <div>
                      <p data-item-part="price" className="text-[22px] font-extrabold text-brand tabular-nums">
                        {money(unitPrice)}
                      </p>
                    </div>
                  )}
                  {!websiteDesign && quantityControl}
                </div>}

                {websiteDesign && itemDescription && !embedded && (
                  <p data-item-part="description" className="text-[14px] text-[var(--text-soft)] mt-3 leading-relaxed whitespace-pre-line break-words">
                    {itemDescription}
                  </p>
                )}

                {/* Preparation promise. Plain text on purpose: the sheet pins
                    its own scrollTop (see pinSheetScroll), so anything focusable
                    added here would drag the footer back into the middle of the
                    sheet the first time it is tapped. */}
                {leadNote && (
                  <p className="mt-2 text-[13px] font-medium text-amber-600 leading-relaxed">
                    ⏱ {leadNote}
                  </p>
                )}

                {/* By-weight note. The price above is an estimate; the server
                    recomputes the real charge from the actual weighed portion. */}
                {byWeight && (
                  <p className="mt-2 text-[13px] text-[var(--text-soft)] leading-relaxed">
                    {t("byWeightNote")}
                  </p>
                )}

                {/* Variant / Option Sets — clean list pattern */}
                {(item.optionSets ?? []).filter(set => set.selectionRole !== "identity").map((os) => (
                  <SectionList
                    key={`os-${os.id}`}
                    title={tField(os, "name", menuLocale, os.name)}
                    badge={null}
                  >
                    {os.options.length > 6 ? <>
                      <ModifierChoicePicker label={tField(os, "name", menuLocale, os.name)}
                        modifiers={os.options.map(o => ({ id: String(o.id), name: o.name, translations: o.translations, action: "add", priceDelta: effectiveOptionPrice(item, o) }))}
                        descriptions={Object.fromEntries(os.options.map(o => [String(o.id), tField(o, "portion", menuLocale).trim()]))}
                        absolutePrices selectedId={String(selectedVariants[os.id])}
                        onSelect={id => setSelectedVariants(prev => ({ ...prev, [os.id]: Number(id) }))} />
                      {resolvedVariant && os.options.some(o => o.id === resolvedVariant.id) && <CustomerNoteField config={resolvedVariant.customerNote}
                        value={choiceNotes[`opt-${resolvedVariant.id}`] ?? ""} onChange={value => setChoiceNotes(prev => ({ ...prev, [`opt-${resolvedVariant.id}`]: value }))} />}
                    </> : os.options.map((o) => {
                      const checked = selectedVariants[os.id] === o.id;
                      const oPrice = o.onlinePrice ?? o.price;
                      const oPortion = tField(o, "portion", menuLocale).trim();
                      return (
                        <div key={o.id} data-item-part="option-entry" className="border-b border-[var(--divider)] last:border-b-0">
                          <ChoiceRow
                            mode="radio"
                            checked={checked}
                            label={tField(o, "name", menuLocale, o.name)}
                            sublabel={oPortion || undefined}
                            deltaLabel={oPrice > 0 ? money(oPrice) : ""}
                            deltaTone="muted"
                            onSelect={() =>
                              setSelectedVariants((prev) => ({ ...prev, [os.id]: o.id }))
                            }
                            inputName={`os-${os.id}`}
                          />
                          {checked && resolvedVariant?.id === o.id && (
                            <CustomerNoteField
                              config={o.customerNote}
                              value={choiceNotes[`opt-${o.id}`] ?? ""}
                              onChange={(value) => setChoiceNotes((prev) => ({ ...prev, [`opt-${o.id}`]: value }))}
                            />
                          )}
                        </div>
                      );
                    })}
                  </SectionList>
                ))}

                {identityPositions.map(position => {
                  const { set, index, key } = position;
                  const label = `${tField(set, "name", menuLocale, set.name)}${position.repeated ? ` ${index}` : ""}`;
                  const selected = set.options.find(option => option.id === identityChoices[key]);
                  const choose = (id?: number) => {
                    setIdentityChoices(previous => {
                      const next = { ...previous };
                      if (id == null) delete next[key];
                      else next[key] = id;
                      return next;
                    });
                    if (identityChoices[key] !== id) setChoiceNotes(previous => ({ ...previous, [`identity-${key}`]: "" }));
                  };
                  return <SectionList key={`identity-${key}`} title={label} badge={<span>{t(position.required ? "required" : "optional")}</span>}>
                    {set.selectionConfig?.presentation === "characters" || set.selectionConfig?.presentation !== "list" && set.options.length > 6 ?
                      <ModifierChoicePicker label={label} characters={set.selectionConfig?.presentation === "characters"}
                        modifiers={set.options.map(option => ({ id: String(option.id), name: option.name, translations: option.translations, action: "add", priceDelta: 0 }))}
                        selectedId={selected ? String(selected.id) : undefined} onSelect={id => choose(Number(id))} />
                      : set.options.map(option => <ChoiceRow key={option.id} mode="radio" checked={selected?.id === option.id}
                        label={tField(option, "name", menuLocale, option.name)} deltaLabel="" deltaTone="muted" onSelect={() => choose(option.id)} inputName={`identity-${key}`} />)}
                    {!position.required && selected && <div className="px-3 pb-3"><button type="button"
                      aria-label={`${t('clearChoice')} — ${label}`} onClick={() => choose()}
                      className="min-h-11 text-sm underline underline-offset-4">{t('clearChoice')}</button></div>}
                    {selected && <CustomerNoteField config={selected.customerNote} value={choiceNotes[`identity-${key}`] ?? ""}
                      onChange={value => setChoiceNotes(previous => ({ ...previous, [`identity-${key}`]: value }))} />}
                  </SectionList>;
                })}

                {/* Modifier groups */}
                {displayGroups.map((g) => {
                  const isMissing = missingRequiredGroups.includes(g.key);
                  const hasFreeQuota = g.freeQuantity > 0;
                  const selectedInGroup = g.modifiers.filter((m) => selectedModifiers[m.id]).length;
                  const subtitle = (() => {
                    if (g.singleChoice) return null;
                    if (g.maxSelections > 0) {
                      return `${t("chooseUpTo") || "Choose up to"} ${g.maxSelections}${
                        selectedInGroup > 0 ? ` · ${selectedInGroup} ${t("selected") || "selected"}` : ""
                      }`;
                    }
                    return selectedInGroup > 0
                      ? `${selectedInGroup} ${t("selected") || "selected"}`
                      : null;
                  })();
                  return (
                    <SectionList
                      key={g.key}
                      title={g.displayName}
                      badge={
                        g.isRequired ? (
                          <span
                            className={`text-[10px] font-bold tracking-wide uppercase px-2 py-0.5 rounded-full ${
                              isMissing
                                ? "bg-red-50 text-red-600 ring-1 ring-red-200"
                                : "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                            }`}
                          >
                            {t("required") || "Required"}
                          </span>
                        ) : hasFreeQuota ? (
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-soft)]">
                            {g.freeQuantity} {t("includedFree") || "included"}
                            {g.extraPrice > 0
                              ? ` · +${money(g.extraPrice)} ${t("each") || "each"}`
                              : ""}
                          </span>
                        ) : null
                      }
                      subtitle={subtitle}
                      missing={isMissing}
                    >
                      {g.useConversational && (
                        <div className="p-3 bg-[var(--surface)] border-b border-[var(--divider)]">
                          <VerbPalette
                            operators={enabledOperators(g.enabledVerbs)}
                            armed={
                              armedVerbs[g.key] ??
                              enabledOperators(g.enabledVerbs)[0]
                            }
                            onArm={(op) =>
                              setArmedVerbs((p) => ({ ...p, [g.key]: op }))
                            }
                          />
                        </div>
                      )}
                      {(g.presentation === "characters" || g.singleChoice && g.modifiers.length > 6 && g.presentation !== "list") && !g.useConversational ? (
                        <ModifierChoicePicker
                          label={g.displayName}
                          modifiers={g.modifiers}
                          selectedId={g.modifiers.find(m => selectedModifiers[m.id])?.id}
                          characters={g.presentation === "characters"}
                          onSelect={id => { if (!selectedModifiers[id]) toggleModifier(g, id); }}
                        />
                      ) : g.modifiers.map((modifier, idx) => {
                        const checked = !!selectedModifiers[modifier.id];
                        const convOp = g.useConversational
                          ? selectedOperators[modifier.id] ??
                            armedVerbs[g.key] ??
                            enabledOperators(g.enabledVerbs)[0]
                          : undefined;
                        let deltaLabel = "";
                        let deltaTone: "muted" | "free" = "muted";
                        if (hasFreeQuota) {
                          if (checked) {
                            const before = g.modifiers.filter(
                              (m, i) => i < idx && selectedModifiers[m.id],
                            ).length;
                            if (before < g.freeQuantity) {
                              deltaLabel = t("free") || "Free";
                              deltaTone = "free";
                            } else {
                              deltaLabel = `+${money(g.extraPrice)}`;
                            }
                          } else if (selectedInGroup < g.freeQuantity) {
                            deltaLabel = t("free") || "Free";
                            deltaTone = "free";
                          } else {
                            deltaLabel = `+${money(g.extraPrice)}`;
                          }
                        } else if (g.useConversational) {
                          const d = operatorPriceDelta(modifier, convOp);
                          if (d !== 0) deltaLabel = `+${money(d)}`;
                        } else {
                          const delta = modifier.priceDelta ?? 0;
                          if (delta !== 0) {
                            deltaLabel = `${delta > 0 ? "+" : ""}${money(delta)}`;
                          }
                        }
                        return (
                          <div key={modifier.id} data-item-part="option-entry" className="border-b border-[var(--divider)] last:border-b-0">
                            <ChoiceRow
                              mode={g.singleChoice ? "radio" : "checkbox"}
                              checked={checked}
                              label={
                                g.useConversational && checked && convOp
                                  ? operatorDisplayName(
                                      convOp,
                                      (
                                        tField(modifier, "name", menuLocale) ||
                                        modifier.name ||
                                        ""
                                      ).trim(),
                                      menuLocale,
                                    )
                                  : formatModifierLabel({ ...modifier, selectionGroupName: undefined }, menuLocale)
                              }
                              sublabel={
                                !g.useConversational &&
                                modifier.action === "remove"
                                  ? t("removeFromRecipe") || "Remove from recipe"
                                  : undefined
                              }
                              deltaLabel={deltaLabel}
                              deltaTone={deltaTone}
                              onSelect={() => toggleModifier(g, modifier.id)}
                              inputName={g.singleChoice ? `mod-${g.key}` : undefined}
                            />
                            {checked && (
                              <CustomerNoteField
                                config={modifier.customerNote}
                                value={choiceNotes[`mod-${modifier.id}`] ?? ""}
                                onChange={(value) => setChoiceNotes((prev) => ({ ...prev, [`mod-${modifier.id}`]: value }))}
                              />
                            )}
                          </div>
                        );
                      })}
                      {(g.presentation === "characters" || g.singleChoice && g.modifiers.length > 6 && g.presentation !== "list") && !g.useConversational && g.modifiers.filter(m => selectedModifiers[m.id]).map(m => (
                        <CustomerNoteField key={m.id} config={m.customerNote} value={choiceNotes[`mod-${m.id}`] ?? ""} onChange={value => setChoiceNotes(prev => ({ ...prev, [`mod-${m.id}`]: value }))} />
                      ))}
                    </SectionList>
                  );
                })}

                {notesEnabled && (
                  <div className="mt-6">
                    <label className="block text-[11px] font-bold uppercase tracking-[0.12em] text-[var(--text-soft)] mb-2">
                      {t("notes") || "Special instructions"}
                    </label>
                    <textarea
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      className="w-full px-4 py-3 rounded-2xl border border-[var(--divider)] bg-[var(--surface)] text-[var(--text-primary)] text-[14px] resize-none focus:outline-none focus:border-brand transition placeholder:text-[var(--text-soft)]"
                      placeholder={t("notesPlaceholder")}
                      rows={2}
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Sticky footer */}
            <div
              data-item-part="footer"
              className="flex-shrink-0 p-4 bg-[var(--surface)] border-t border-[var(--divider)]"
              style={{ paddingBottom: "max(16px, env(safe-area-inset-bottom, 0px))" }}
            >
              <div className="flex items-center gap-3">
                {websiteDesign && quantityControl}
                {boutique && !previewMode && <ShareButton itemId={item.id} lang={menuLocale} text={shareText} title={itemName} compact />}
                {!websiteDesign && coverLayout && !previewMode && item && (
                  <ShareButton
                    itemId={item.id}
                    lang={menuLocale}
                    text={shareText}
                    title={itemName}
                  />
                )}
                <button
                  data-item-part="add"
                  onClick={() => {
                    if (!canAdd || previewMode) return;
                    // By-weight items carry no variant, so we pass the display
                    // estimate through the price slot the cart already supports
                    // (lineUnitPrice reads selectedVariantPrice when > 0). The
                    // server stays authoritative and recomputes at order time.
                    const added = onAdd(
                      item,
                      qty,
                      note,
                      pickedModifiers,
                      resolvedVariant?.id,
                      resolvedVariant?.name,
                      resolvedVariant?.price ?? (byWeight && weightEstimate > 0 ? weightEstimate : undefined),
                      resolvedVariant?.customerNote?.enabled ? choiceNotes[`opt-${resolvedVariant.id}`]?.trim() : undefined,
                      pickedOptions,
                    );
                    if (added !== false) onClose();
                  }}
                  disabled={!canAdd}
                  aria-disabled={previewMode || undefined}
                  className={`min-w-0 flex-1 py-4 rounded-full font-bold text-[15px] transition flex flex-wrap items-center justify-center gap-x-2 gap-y-0 ${
                    canAdd
                      ? "bg-brand text-white hover:bg-brand-dark active:scale-[0.99]"
                      : "bg-[var(--surface-subtle)] text-[var(--text-soft)] cursor-not-allowed"
                  }`}
                  style={
                    canAdd && !websiteDesign
                      ? {
                          boxShadow:
                            "0 10px 24px -8px color-mix(in srgb, var(--brand) 55%, transparent)",
                        }
                      : undefined
                  }
                >
                  {canAdd ? (
                    <>
                      <span>{confirmLabel ?? t("addToCart")}</span>
                      {(!websiteDesign || boutique) && <span className="opacity-50">·</span>}
                      <span className="tabular-nums">{money(unitPrice * qty)}</span>
                    </>
                  ) : (
                    <span>{!orderingAvailable ? websiteOrderCopy(locale).notAvailable : !stockAvailable ? t("soldOut") : !notesValid ? t("customerNoteMissing") : t("selectRequired") || "Please select required options"}</span>
                  )}
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* ────────────────────────── Section List ─────────────────────────────── */

function SectionList({
  title,
  badge,
  subtitle,
  missing,
  children,
}: {
  title: string;
  badge?: React.ReactNode;
  subtitle?: string | null;
  missing?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-6">
      <div className="flex items-center gap-2 mb-2 px-1">
        <h4
          data-item-part="options-heading"
          data-required-missing={!!missing}
          className={`text-[11px] font-extrabold uppercase tracking-[0.14em] ${
            missing ? "text-red-600" : "text-[var(--text-soft)]"
          }`}
        >
          {title}
        </h4>
        {badge}
      </div>
      {subtitle && (
        <p className="text-[12px] text-[var(--text-soft)] mb-2 px-1">{subtitle}</p>
      )}
      <div data-item-part="option-list" className="rounded-2xl overflow-hidden">{children}</div>
    </section>
  );
}

/* ─────────────────────────── Choice Row ──────────────────────────────── */

function ChoiceRow({
  mode,
  checked,
  label,
  sublabel,
  deltaLabel,
  deltaTone,
  onSelect,
  inputName,
}: {
  mode: "radio" | "checkbox";
  checked: boolean;
  label: string;
  sublabel?: string;
  deltaLabel: string;
  deltaTone: "muted" | "free";
  onSelect: () => void;
  inputName?: string;
}) {
  // Each row carries its own background so selection state is visible without
  // relying on :hover (which sticks on touch devices and was producing the
  // inconsistent shading the customer saw). Selected = brand-tinted, idle =
  // plain surface, with a hairline between rows.
  return (
    <label
      data-item-part="option"
      data-selected={checked}
      className={`group flex items-center gap-3 px-4 py-3.5 cursor-pointer transition-colors border-b border-[var(--divider)] last:border-b-0 ${
        checked
          ? "bg-[color-mix(in_srgb,var(--brand)_8%,var(--surface))]"
          : "bg-[var(--surface)] hover:bg-[var(--surface-subtle)]"
      }`}
    >
      <div
        data-item-part="selection"
        className={`flex-shrink-0 w-5 h-5 ${
          mode === "radio" ? "rounded-full" : "rounded-md"
        } border-2 flex items-center justify-center transition ${
          checked ? "bg-brand border-brand" : "border-[var(--divider)] bg-[var(--surface)]"
        }`}
      >
        {checked &&
          (mode === "radio" ? (
            <div className="w-2 h-2 rounded-full bg-white" />
          ) : (
            <svg className="w-3 h-3 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3.2} d="M5 13l4 4L19 7" />
            </svg>
          ))}
      </div>
      <input
        type={mode}
        name={inputName}
        checked={checked}
        onChange={onSelect}
        className="sr-only"
      />
      <div className="flex-1 min-w-0">
        <p className="font-semibold text-[14.5px] text-[var(--text-primary)] truncate">
          {label}
        </p>
        {sublabel && (
          <p className="text-[12px] text-[var(--text-soft)] mt-0.5 truncate">{sublabel}</p>
        )}
      </div>
      {deltaLabel && (
        <span
          className={`text-[13px] font-bold tabular-nums flex-shrink-0 ${
            deltaTone === "free" ? "text-emerald-600" : "text-[var(--text-soft)]"
          }`}
        >
          {deltaLabel}
        </span>
      )}
    </label>
  );
}
