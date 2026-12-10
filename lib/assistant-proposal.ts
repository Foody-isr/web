import { effectiveOptionPrice, lineUnitPrice } from "./cart";
import { modifierAtPosition } from "./modifier-selection";
import { MODIFIER_OPERATORS } from "./modifierOperator";
import { optionPositions, selectedOptionSnapshots } from "./option-selection";
import type { CartLine, MenuItem, MenuItemModifier } from "./types";
import type { AIChoice, AIPairing } from "@/services/api";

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
