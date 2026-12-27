import assert from "node:assert/strict";
import test from "node:test";
import { fetchMenu } from "../../services/api";
import { effectiveOptionPrice } from "../cart";
import { websiteOrderCardPrice } from "../websiteOrder";

test("only the chosen article shows its lowest online price, preserving size prices", async (t) => {
  const sizes = [
    { id: 1, name: "Large", price: 65, online_price: 70 },
    { id: 2, name: "Small", price: 30, online_price: 35 },
    { id: 3, name: "Hidden", price: 10, is_active: false },
  ];
  const items = [true, false, undefined].map((value, id) => ({
    id, name: "Demo", price: 0, web_starting_price_only: value,
    option_sets: [{ id: 1, name: "Size", options: sizes }],
  }));
  t.mock.method(globalThis, "fetch", async () => Response.json({
    menus: [{ id: 1, name: "Demo", groups: [{ id: 2, name: "Demo", items }] }],
  }));
  const { items: [small, regular, legacy] } = await fetchMenu("1");
  assert.equal(websiteOrderCardPrice(small, "range", String), "35");
  assert.equal(websiteOrderCardPrice(regular, "range", String), "35 – 70");
  assert.equal(websiteOrderCardPrice(legacy, "range", String), "35 – 70");
  assert.equal(websiteOrderCardPrice(regular, "starting", String), "35");
  assert.deepEqual(small.optionSets![0].options.map(option => effectiveOptionPrice(small, option)), [70, 35]);
  assert.equal(websiteOrderCardPrice({ ...small, pricingMode: "by_weight", pricePerKg: 100, estimatedWeightGrams: 200 }, "range", String), "20");
  assert.equal(websiteOrderCardPrice({ ...legacy, price: 14, optionSets: [] }, "range", String), "14");
});
