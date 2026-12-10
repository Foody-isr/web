import type { CartLine } from "@/lib/types";
import type { AIChoice } from "@/services/api";

/** Describe current selections without sending customer notes or fulfillment details. */
export function assistantCartChoice(line: CartLine): AIChoice {
  return {
    item_id: line.comboId ?? Number(line.item.id),
    quantity: line.quantity,
    variant_id: line.selectedVariantId,
    modifiers: line.modifiers?.map(mod => ({
      modifier_id: Number(mod.catalogModifierId ?? mod.id),
      selection_index: mod.selectionIndex,
      applied: true,
      operator: mod.operator,
    })),
    options: line.optionSelections?.map(option => ({
      option_set_id: option.optionSetId,
      option_id: option.optionId,
      selection_index: option.selectionIndex,
    })),
  };
}

/** Return only the real cart selections that belong in this product composition. */
export function assistantAccessories(lines: CartLine[], itemId: number, source?: CartLine) {
  const accessories = lines.filter(line => {
    const link = line.assistantPairing;
    return link?.sourceItemId === itemId && (!link.sourceLineId || link.sourceLineId === source?.id);
  }).map(line => ({
    id: line.id, name: line.item.name, imageUrl: line.item.imageUrl, quantity: line.quantity,
  }));
  const modifier = source?.assistantModifier;
  if (modifier && source?.modifiers?.some(mod => Number(mod.catalogModifierId ?? mod.id) === modifier.id)) {
    accessories.push({ id: `modifier-${modifier.id}`, name: modifier.name, imageUrl: modifier.imageUrl, quantity: source.quantity });
  }
  return accessories;
}

/** Send guest-authored choice notes only to checkout validation, never to the model. */
export function assistantQuoteChoice(line: CartLine): AIChoice {
  const choice = assistantCartChoice(line);
  return { ...choice, variant_note: line.selectedVariantNote,
    modifiers: choice.modifiers?.map((m, i) => ({ ...m, note: line.modifiers?.[i].note })),
    options: choice.options?.map((o, i) => ({ ...o, note: line.optionSelections?.[i].note })),
  };
}
