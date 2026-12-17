import assert from 'node:assert/strict';
import { test } from 'node:test';
import { preparedPickupDates } from '../immediate-menu';
import { resolveSchedulingSelection } from '../scheduling';
import { fetchSchedulingConfig } from '@/services/api';
import type { MenuData, MenuItem } from '../types';

const today = '2026-12-17';
const tomorrow = '2026-12-18';
const evening = { start: '19:30', end: '20:00' };
const noon = { start: '12:00', end: '12:30' };
const offer = { today, group_name: 'Ready', dates: [today], pickup: true, delivery: true };
const cake: MenuItem = { id: '12', name: 'Cake', price: 20, groupId: '3', preparedOffer: offer };
const menu: MenuData = { entryKey: 'one', id: 1, name: 'Menu', groups: [{ id: '3', name: 'Bakery' }], categories: [], items: [cake] };

test('only visible pickup offers in the selected menu can extend the date picker', () => {
  const items: MenuItem[] = [
    { ...cake, preparedOffer: { ...offer, pickup: false } }, { ...cake, available: false },
    { ...cake, groupId: 'absent' }, { ...cake, comboOnly: true }, { ...cake, availabilityState: 'sold_out' },
  ];
  assert.deepEqual(preparedPickupDates({ ...menu, items }), {});
  assert.deepEqual(preparedPickupDates({ ...menu, items: [...items, cake, { ...cake, id: '13' }] }), { [today]: cake.id });
});

test('empty pickup can choose today after production closes without losing a later choice', async t => {
  const requested: (string | null)[] = [];
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  globalThis.fetch = async url => {
    const items = new URL(String(url), 'https://example.invalid').searchParams.get('items');
    requested.push(items);
    const slots = items ? { [today]: [evening], [tomorrow]: [evening], '2026-12-19': [noon] } : { [tomorrow]: [noon] };
    return Response.json({ enabled: true, prepared_stock_applied: !!items, slots_by_date: slots });
  };
  const dates = preparedPickupDates(menu);
  const result = await fetchSchedulingConfig('1', '', '', 'pickup', [], dates);
  assert.deepEqual(requested, [null, '12:1']);
  assert.deepEqual(result.slotsByDate, { [today]: [evening], [tomorrow]: [noon] });
  assert.equal(resolveSchedulingSelection(result.slotsByDate)?.scheduledFor, today);
  const later = { scheduledFor: tomorrow, selectedSlot: noon };
  assert.deepEqual(resolveSchedulingSelection(result.slotsByDate, later), later);
  requested.length = 0;
  await fetchSchedulingConfig('1', '', '', 'delivery', [], dates);
  await fetchSchedulingConfig('1', '', '', 'pickup', [{ itemId: '16', quantity: 2 }], dates);
  await fetchSchedulingConfig('1', '', '', 'pickup', [], { [tomorrow]: cake.id });
  assert.deepEqual(requested, [null, '16:2', null]);
});

test('expired stock, closed days and disabled schedules never create a pickup date', async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  for (const [enabled, applied, hasSlot] of [[true, false, true], [true, true, false], [false, true, true]]) {
    globalThis.fetch = async url => Response.json({
      enabled, prepared_stock_applied: applied,
      slots_by_date: String(url).includes('items=') && hasSlot ? { [today]: [evening] } : {},
    });
    const result = await fetchSchedulingConfig('1', '', '', 'pickup', [], preparedPickupDates(menu));
    assert.deepEqual(result.slotsByDate, {});
  }
});
