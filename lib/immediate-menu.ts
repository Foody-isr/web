import type { CartLine, MenuData, MenuGroup, MenuItem, MenuResponse, OrderType, SchedulingTimeSlot } from './types';

export const IMMEDIATE_GROUP_ID = 'immediate-now';

/** Keep the global immediate section on the first selected website carte, even
 * when the page excludes the API's first carte. Never invent an unselected carte. */
export function scopeWebsiteMenus(menu: MenuResponse, selectedIds: number[]): MenuResponse {
  const original = menu.menus ?? [];
  const selected = original.filter(entry=>selectedIds.includes(entry.id));
  const immediate = original.flatMap(entry=>entry.groups).find(group=>group.id===IMMEDIATE_GROUP_ID);
  if (!immediate || !selected.length) return {...menu, menus:selected};
  const items = original.flatMap(entry=>entry.items).filter(item=>item.groupId===IMMEDIATE_GROUP_ID);
  const clean = selected.map(entry=>({...entry,groups:entry.groups.filter(group=>group.id!==IMMEDIATE_GROUP_ID),categories:entry.categories.filter(group=>group.id!==IMMEDIATE_GROUP_ID),items:entry.items.filter(item=>item.groupId!==IMMEDIATE_GROUP_ID)}));
  clean[0] = {...clean[0],groups:[immediate,...clean[0].groups],categories:[immediate,...clean[0].categories],items:[...items,...clean[0].items]};
  return {...menu,menus:clean};
}

type PreparedContext = {
  service: OrderType;
  scheduledFor?: string;
  immediate: boolean;
  deliveryAllowed: boolean;
  slots?: Record<string, SchedulingTimeSlot[]>;
};

/** Project only bookable ready items in their own published carte. A selected
 * date always wins; an address calendar can only narrow the published dates. */
export function preparedMenus(menus: MenuData[], context: PreparedContext): MenuData[] {
  const {service, scheduledFor, slots, immediate, deliveryAllowed} = context;
  if (service === 'dine_in' || (service === 'delivery' && !deliveryAllowed)) return menus;
  return menus.map(menu => {
    const groups = new Map<string, MenuGroup>();
    const items: MenuItem[] = [];
    const seen = new Set<string>();
    for (const item of menu.items) {
      const offer = item.preparedOffer;
      if (!offer || !offer[service] || seen.has(item.id) || item.comboOnly || item.available === false ||
          item.availabilityState === 'sold_out' || item.availabilityState === 'hidden' ||
          item.groupId === IMMEDIATE_GROUP_ID || !menu.groups.some(group => group.id === item.groupId)) continue;
      const day = scheduledFor ?? (immediate && offer.dates.includes(offer.today)
        ? offer.today : offer.dates.find(date => slots?.[date]?.length));
      if (!day || !offer.dates.includes(day) || (slots && !slots[day]?.length && !(immediate && !scheduledFor && day === offer.today))) continue;
      const name = offer.group_name;
      const groupId = 'prepared-' + encodeURIComponent(name) + '-' + day;
      groups.set(groupId, {id: groupId, name, preparedFor: day});
      items.push({...item, groupId, preparedFor: day});
      seen.add(item.id);
    }
    if (!items.length) return menu;
    const all = [...groups.values(), ...menu.groups];
    return {...menu, groups: all, categories: all, items: [...items, ...menu.items]};
  });
}

/** A ready line stays bound to its receiving day across cart and address edits. */
export function preparedLineChanged(line: CartLine, current: MenuItem | undefined, service: OrderType, receiving?: string | null) {
  const day = line.item.preparedFor;
  if (!day) return false;
  const offer = current?.preparedOffer;
  return !offer || service === 'dine_in' || !offer[service] || !offer.dates.includes(day) || (receiving ?? offer.today) !== day;
}
