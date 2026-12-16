import assert from "node:assert/strict";
import test from "node:test";

import { fulfillmentItemsFromCart, resolveSchedulingSelection } from "@/lib/scheduling";
import type { CartLine } from "@/lib/types";

test("fulfillmentItemsFromCart aggregates regular lines and expanded combo selections", () => {
  const lines = [
    {
      id: "regular",
      item: { id: "10", name: "Cookie", price: 10, groupId: "1" },
      quantity: 2,
    },
    {
      id: "combo",
      item: { id: "20", name: "Box", price: 40, groupId: "1" },
      quantity: 2,
      comboId: 20,
      comboSelections: [],
      comboOrderBatch: [
        [{ stepId: 1, stepName: "Cake", menuItemId: 30, menuItemName: "Cake", quantity: 1, priceDelta: 0 }],
        [
          { stepId: 1, stepName: "Cake", menuItemId: 30, menuItemName: "Cake", quantity: 1, priceDelta: 0 },
          { stepId: 2, stepName: "Cookie", menuItemId: 10, menuItemName: "Cookie", quantity: 2, priceDelta: 0 },
        ],
      ],
    },
  ] satisfies CartLine[];

  const result = fulfillmentItemsFromCart(lines).sort((a, b) => Number(a.itemId) - Number(b.itemId));
  assert.deepEqual(result, [
    { itemId: "10", quantity: 4 },
    { itemId: "20", quantity: 2 },
    { itemId: "30", quantity: 2 },
  ]);
});

test("a slower cart retires an early slot without advancing a customer's later choice", () => {
  const morning = { scheduledFor: "2026-10-14", selectedSlot: { start: "09:00", end: "09:30" } };
  const afternoon = { start: "15:00", end: "15:30" };
  const later = { start: "17:00", end: "17:30" };
  const slots = { "2026-10-14": [afternoon, later] };
  assert.deepEqual(resolveSchedulingSelection(slots, morning), { scheduledFor: morning.scheduledFor, selectedSlot: afternoon });
  const requested = { scheduledFor: morning.scheduledFor, selectedSlot: later };
  assert.deepEqual(resolveSchedulingSelection(slots, requested), requested);
  assert.deepEqual(resolveSchedulingSelection({"2026-10-14": [later, afternoon]}, morning), { scheduledFor: morning.scheduledFor, selectedSlot: afternoon });
  assert.deepEqual(resolveSchedulingSelection({"2026-10-14": [later, afternoon]}, requested), requested);
  assert.equal(resolveSchedulingSelection({}, morning), null);
  assert.equal(resolveSchedulingSelection(slots, { ...morning, scheduledFor: "2026-10-15" }), null);
});

test("removing the limiting article reveals the first slot independently of the retained choice", () => {
  const selected = { scheduledFor: "2026-10-14", selectedSlot: { start: "12:00", end: "12:30" } };
  const slots = { "2026-10-15": [], "2026-10-14": [{ start: "17:00", end: "17:30" }, selected.selectedSlot, { start: "09:00", end: "09:30" }] };
  assert.deepEqual(resolveSchedulingSelection(slots, selected), selected);
  assert.deepEqual(resolveSchedulingSelection(slots), { scheduledFor: "2026-10-14", selectedSlot: { start: "09:00", end: "09:30" } });
  assert.equal(resolveSchedulingSelection({}), null);
  // No silent move to an earlier day when the chosen day disappears.
  assert.equal(resolveSchedulingSelection(slots, { ...selected, scheduledFor: "2026-10-16" }), null);
});

test("same-day estimates retain the chosen day while future dates retain exact slots", async () => {
  const { resolveDeliverySelection, deliveryModeForDate } = await import("@/lib/scheduling");
  const estimate = { start: "14:30", end: "18:00" };
  const futureSlot = { start: "10:00", end: "11:00" };
  const calendar = { delivery_mode: "customer" as const, slots_by_date: {"2026-11-02":[estimate],"2026-11-03":[futureSlot]},require_prepayment:true,lead_time_minutes:180,delivery_day_policies:{"2026-11-02":{mode:"restaurant" as const,estimated_windows:[estimate]}} };
  const previous = {scheduledFor:"2026-11-02",selectedSlot:{start:"16:00",end:"18:00"}};
  assert.deepEqual(resolveDeliverySelection(calendar,previous),{scheduledFor:previous.scheduledFor,selectedSlot:estimate});
  assert.equal(deliveryModeForDate(calendar,previous.scheduledFor),"restaurant");
  assert.equal(deliveryModeForDate(calendar,"2026-11-03"),"customer");
  assert.deepEqual(resolveDeliverySelection(calendar,{scheduledFor:"2026-11-03",selectedSlot:futureSlot}),{scheduledFor:"2026-11-03",selectedSlot:futureSlot});
  delete (calendar.slots_by_date as Record<string,unknown>)["2026-11-02"];
  assert.equal(resolveDeliverySelection(calendar,previous),null,"an unavailable day must not silently move to another day");
});


test("delivery submission omits estimate hours only for the date-only override", async () => {
 const {deliveryWindowForOrder}=await import("@/lib/scheduling");
 const selection={scheduledFor:'2026-11-02',selectedSlot:{start:'14:30',end:'18:00'}};
 const base={delivery_mode:'customer' as const,slots_by_date:{'2026-11-02':[selection.selectedSlot]},require_prepayment:true,lead_time_minutes:180};
 assert.equal(deliveryWindowForOrder({...base,delivery_day_policies:{'2026-11-02':{mode:'restaurant'}}},selection),undefined);
 for(const mode of ['customer','restaurant','automatic'] as const)assert.deepEqual(deliveryWindowForOrder({...base,delivery_mode:mode},selection),selection.selectedSlot);
 assert.deepEqual(deliveryWindowForOrder(undefined,selection),selection.selectedSlot,'pickup keeps its selected window');
});

test("day-only delivery preserves the chosen day even when its hours change", async () => {
  const { resolveDeliverySelection, deliveryWindowForOrder } = await import("@/lib/scheduling");
  const original = { scheduledFor: "2026-12-18", selectedSlot: { start: "15:00", end: "16:00" } };
  const earlier = { start: "09:00", end: "10:00" };
  const available = { "2026-12-17": [earlier], "2026-12-18": [earlier] };
  const calendar = { delivery_mode: "customer" as const, slots_by_date: available, require_prepayment: false, lead_time_minutes: 0 };
  const selected = { scheduledFor: original.scheduledFor, selectedSlot: earlier };
  assert.deepEqual(resolveDeliverySelection(calendar, original, true), selected);
  assert.deepEqual(resolveSchedulingSelection(available, original, true), selected);
  assert.equal(resolveSchedulingSelection({ "2026-12-17": [earlier] }, original, true), null);
  assert.equal(deliveryWindowForOrder(calendar, selected, true), undefined);
  assert.equal(deliveryWindowForOrder(undefined, selected, true), undefined);
  assert.deepEqual(deliveryWindowForOrder(calendar, selected), earlier);
});

test("confirmation uses the local weekday, even on the other side of midnight", async () => {
  const { formatOrderDay } = await import("@/lib/scheduling");
  const instant = "2026-12-16T23:30:00Z";
  assert.equal(formatOrderDay(instant, "fr", "Europe/Paris"), "jeudi 17 décembre 2026");
  assert.match(formatOrderDay(instant, "en", "UTC"), /Wednesday/);
  assert.equal(formatOrderDay(instant, "fr", "invalid"), "");
  assert.equal(formatOrderDay(undefined, "fr"), "");
});
