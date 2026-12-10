import { effectiveOptionPrice, lineUnitPrice } from "./cart";
import { modifierAtPosition } from "./modifier-selection";
import { MODIFIER_OPERATORS } from "./modifierOperator";
import { optionPositions, selectedOptionSnapshots } from "./option-selection";
import type { CartLine, MenuItem, MenuItemModifier } from "./types";
import type { AIChatResponse, AIChoice, AIPairing } from "@/services/api";

/** Present a separately itemized part of a meal beside its verified partner, preserving its exact cart choice. */
export function groupMealPairings(reply: AIChatResponse): AIChatResponse {
  const cards = reply.suggested_items ?? [];
  if (reply.selection !== "together" || cards.length < 2 || !reply.pairings?.length) return reply;
  const byId = new Map(cards.map((card, index) => [card.id, { card, index }]));
  if (byId.size !== cards.length) return reply;

  type Link = {
    offer: AIPairing;
    source: number;
    companion: number;
    priority: number;
    index: number;
  };
  const candidates = new Map<string, Link>();
  for (const offer of reply.pairings) {
    const source = byId.get(offer.source_id);
    const companion = offer.item && byId.get(offer.item.id)?.card;
    if (!source?.card.choice || !companion?.choice || !companion.available || source.card.id === companion.id)
      continue;
    if (companion.pairing_item_id || (source.card.pairing_item_id && source.card.pairing_item_id !== companion.id))
      continue;
    const priority = source.card.pairing_item_id === companion.id ? 3 : offer.chef ? 2 : 1;
    const key = [Math.min(source.card.id, companion.id), Math.max(source.card.id, companion.id)].join("/");
    const other = candidates.get(key);
    // A restaurant can serve A with B and B with A. Prefer its stated serving format, then the meal's order.
    if (other) {
      const preferCurrentDirection =
        Boolean(offer.format) !== Boolean(other.offer.format) ? Boolean(offer.format) : source.index < other.index;
      if (other.priority > priority || (other.priority === priority && !preferCurrentDirection)) continue;
    }
    candidates.set(key, {
      offer,
      source: source.card.id,
      companion: companion.id,
      priority,
      index: source.index,
    });
  }
  const links = [...candidates.values()];
  // An equally good claim by a different dish (or by another side) has no unique pairing.
  const matches = links.filter(
    (link) =>
      !links.some(
        (other) =>
          other !== link &&
          other.priority >= link.priority &&
          (other.source === link.source ||
            other.source === link.companion ||
            other.companion === link.source ||
            other.companion === link.companion),
      ),
  );
  if (!matches.length) return reply;
  const sources = new Map(matches.map((link) => [link.source, link.companion]));
  const companions = new Set(sources.values());
  return {
    ...reply,
    suggested_items: cards
      .filter((card) => !companions.has(card.id))
      .map((card) => (sources.has(card.id) ? { ...card, pairing_item_id: sources.get(card.id) } : card)),
    pairings: reply.pairings.map((offer) =>
      offer.item && sources.get(offer.source_id) === offer.item.id
        ? { ...offer, item: byId.get(offer.item.id)!.card }
        : offer,
    ),
  };
}

/** Resolve checkout snapshots from the current published item, including repeated choices. */
export function proposalLine(item: MenuItem, choice: AIChoice, id: string, menuId?: number): CartLine | undefined {
  if (Number(item.id) !== choice.item_id || !Number.isInteger(choice.quantity) || choice.quantity < 1) return;
  const set = item.optionSets?.find((group) => group.selectionRole !== "identity");
  const variant = set?.options.find(
    (v) =>
      v.id === choice.variant_id &&
      v.isActive &&
      !v.isComboOnly &&
      v.availabilityState !== "sold_out" &&
      v.availabilityState !== "hidden",
  );
  if ((set && !variant) || (choice.variant_id && !variant)) return;
  const modifiers: MenuItemModifier[] = [];
  for (const picked of choice.modifiers ?? []) {
    const group = item.modifierSets?.find((g) => g.modifiers?.some((m) => Number(m.id) === picked.modifier_id));
    const mod = (group?.modifiers ?? item.modifiers)?.find(
      (m) => Number(m.id) === picked.modifier_id && m.isActive !== false && !m.hideOnline,
    );
    if (!picked.applied || !mod) return;
    const operator = MODIFIER_OPERATORS.find((op) => op === picked.operator);
    if (picked.operator && !operator) return;
    const snapshot = picked.selection_index
      ? modifierAtPosition(
          mod,
          picked.selection_index,
          [group?.displayName || group?.name, picked.selection_index].join(" "),
        )
      : mod;
    modifiers.push({ ...snapshot, operator, note: picked.note });
  }
  const positions = optionPositions(item, variant ? [variant.id] : []);
  const selected: Record<string, number> = {};
  const notes: Record<string, string> = {};
  for (const opt of choice.options ?? []) {
    const key = [opt.option_set_id, opt.selection_index].join("@");
    selected[key] = opt.option_id;
    if (opt.note) notes["identity-" + key] = opt.note;
  }
  const options = selectedOptionSnapshots(positions, selected, notes);
  if (options.length !== (choice.options?.length ?? 0)) return;
  return {
    id,
    item,
    sourceMenuId: menuId,
    quantity: choice.quantity,
    modifiers,
    optionSelections: options,
    selectedVariantId: variant?.id,
    selectedVariantName: variant?.name,
    selectedVariantPrice: variant && effectiveOptionPrice(item, variant),
    selectedVariantNote: choice.variant_note,
  };
}

/** Fold an included modifier pairing into its own dish exactly as checkout will price it. */
export function withPairingModifier(line: CartLine, offer?: AIPairing): CartLine | undefined {
  if (!offer?.modifier_id) return line;
  const mod = [
    ...(line.item.modifiers ?? []),
    ...(line.item.modifierSets ?? []).flatMap((set) => set.modifiers ?? []),
  ].find((m) => Number(m.id) === offer.modifier_id && m.isActive !== false && !m.hideOnline);
  if (!mod) return;
  const modifiers = (line.modifiers ?? []).filter(
    (m) => !offer.remove_ids?.includes(Number(m.catalogModifierId ?? m.id)),
  );
  const next = {
    ...line,
    modifiers: [...modifiers, mod],
    assistantModifier: { id: offer.modifier_id, name: offer.name, imageUrl: offer.image_url },
  };
  return (Math.round(lineUnitPrice(next) * 100) - Math.round(lineUnitPrice(line) * 100)) * line.quantity ===
    offer.price_minor
    ? next
    : undefined;
}
