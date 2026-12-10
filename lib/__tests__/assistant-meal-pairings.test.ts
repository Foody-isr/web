import assert from "node:assert/strict";
import { test } from "node:test";
import type { AIChatResponse, AIPairing, AISuggestedItem } from "../../services/api";
import { groupMealPairings } from "../assistant-proposal";

function card(id: number): AISuggestedItem {
  return {
    id,
    name: String(id),
    price: 10,
    available: true,
    description: "",
    choice: { item_id: id, quantity: 1 },
  };
}

const dish = card(1),
  side = card(2),
  other = card(3);
function offer(source: AISuggestedItem, target: AISuggestedItem): AIPairing {
  return {
    key: source.id + "/" + target.id,
    source_id: source.id,
    item: target,
    name: target.name,
    reason: "",
    price_minor: 1000,
    alcohol_free: true,
    chef: true,
  };
}

function meal(cards: AISuggestedItem[], offers: AIPairing[]): AIChatResponse {
  return {
    selection: "together",
    suggested_items: cards,
    pairings: offers,
    message: "Bon appétit !",
  };
}

test("an included, itemized companion keeps its quoted quantity and configuration exactly once", () => {
  const configured = {
    ...side,
    price: 13,
    choice: {
      item_id: side.id,
      quantity: 2,
      variant_id: 41,
      options: [
        {
          option_set_id: 71,
          option_id: 3,
          selection_index: 1,
          note: "Fresh ginger",
        },
      ],
    },
  };
  const response = meal([configured, other, dish], [offer(dish, side), offer(other, card(4))]);
  const result = groupMealPairings(response);
  assert.deepEqual(result.suggested_items, [other, { ...dish, pairing_item_id: side.id }]);
  assert.equal(result.pairings?.[0].item, configured);
  assert.equal(result.pairings?.[0].price_minor, 1000);
  assert.equal(groupMealPairings(result), result);
  assert.deepEqual(response.suggested_items, [configured, other, dish]);
});

test("two-way house pairings use their serving direction even if the drink is listed first", () => {
  const result = groupMealPairings(
    meal([side, dish], [offer(side, dish), { ...offer(dish, side), format: "Glass" }]),
  );
  assert.deepEqual(result.suggested_items, [{ ...dish, pairing_item_id: side.id }]);
});

test("a choice of alternatives, an unselected side, and ambiguous group pairings stay independent", () => {
  const alternatives = {
    ...meal([dish, side], [offer(dish, side)]),
    selection: "choose_one" as const,
  };
  for (const response of [
    alternatives,
    meal([dish, other], [offer(dish, side)]),
    meal([dish, other, side], [offer(dish, side), offer(other, side)]),
    meal([dish, other, side], [offer(dish, other), offer(dish, side)]),
    meal([dish, { ...side, choice: undefined }], [offer(dish, side)]),
  ]) {
    assert.equal(groupMealPairings(response), response);
  }
});

test("an explicitly named pairing takes precedence over a competing offer", () => {
  const chosen = { ...dish, pairing_item_id: side.id };
  const result = groupMealPairings(meal([other, chosen, side], [offer(other, side), offer(dish, side)]));
  assert.deepEqual(result.suggested_items, [other, chosen]);
});
