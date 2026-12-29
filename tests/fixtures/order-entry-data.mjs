// Public, synthetic storefronts for server-rendered entry-modal regression tests.
export function orderEntryResponse(path, searchParams) {
  if (path === '/api/v1/public/restaurants/by-domain/pwa-nav-foody-fixture.vercel.app') return { slug: '49012' };
  const menuRestaurantId = searchParams.get('restaurant_id') ?? '';
  if (path === '/api/v1/public/menu' && /^(?:4900[1-9]|4901[0-6])$/.test(menuRestaurantId)) {
    const sandwich = { id: 1, name: 'Demo sandwich', price: 12, group_id: 1, is_active: true, availability_state: 'in_stock' };
    const items = menuRestaurantId === '49010' || Number(menuRestaurantId) >= 49014
      ? Array.from({ length: 5 }, (_, index) => ({
        ...sandwich, id: index + 1, name: `Petit-déjeuner ${index + 1}`, image_url: '/assets/placeholder-item.svg',
      }))
      : [sandwich];
    const groups = [{ id: 1, name: 'Sandwiches', items }];
    if (menuRestaurantId === '49012') {
      groups.push(
        { id: 2, name: 'Pâtisseries', items: Array.from({ length: 5 }, (_, index) => ({
          ...sandwich, id: index + 2, group_id: 2, name: `Brioche ${index + 1}`, image_url: '/assets/placeholder-item.svg',
        })) },
        { id: 3, name: 'Boissons', items: [{ ...sandwich, id: 7, group_id: 3, name: 'Café' }] },
      );
    }
    return { currency: 'ILS', menus: [{ id: 1, name: 'Menu', groups }] };
  }
  const match = path.match(/^\/api\/v1\/public\/restaurants\/(4900[1-9]|4901[0-6])(?:\/(.*))?$/);
  if (!match) return undefined;
  const id = Number(match[1]);
  const testAccess = id === 49004;
  const installedAppFixture = id === 49012;
  const boutique = id >= 49014;
  const themed = id === 49010 || installedAppFixture || boutique;
  const menuFirst = id === 49013 || id === 49014;
  const serviceFirst = id >= 49009 && !menuFirst && id !== 49016;
  const restaurant = {
    id, name: 'Entry Demo', slug: String(id), address: '1 Test Street', currency: 'ILS', timezone: 'Asia/Jerusalem',
    pickup_enabled: !menuFirst && id !== 49006, delivery_enabled: true, batch_fulfillment_enabled: !serviceFirst, preorders_only: true,
    scheduling_enabled: serviceFirst,
    ...(id === 49011 ? { ai_assistant_enabled: true, ai_assistant_trigger: 'manual' } : {}),
    ...(serviceFirst ? { chain_slug: "entry-fixture", chain_branch_count: 2 } : {}),
    orders_paused: id === 49001 || testAccess, rush_mode: id === 49002,
    ...(testAccess ? { ordering_test_access_expires_at: new Date(Date.now() + 3600_000).toISOString() } : {}),
    opening_hours_config: Object.fromEntries(['pickup','delivery','dine_in'].map(service => [service, Object.fromEntries(['sunday','monday','tuesday','wednesday','thursday','friday','saturday'].map(day => [day,{closed:true,open:'00:00',close:'00:00'}]))])),
    website_config: { checkout_config: { lock_order_type: menuFirst, ...(boutique || [49007, 49011, 49013].includes(id) ? { offer_sign_in: false } : [49008, 49009].includes(id) ? { offer_sign_in: true } : {}) }, ...(themed ? {
      custom_palette: { bg: "#fff8ed", ink: "#2c251a", accent: "#35594a", color_styles: { version: 1, default: "style-1", styles: [
        ...(boutique ? [{
          id: "style-1", background: "#faf8f6", title: "#362412", paragraph: "#23180a",
          solid_button: menuFirst ? "#136642" : "#964718",
          menu: { card_title: "#1c2132", card_price: "#963843", active_text: "#26339a" },
          item_detail: { price: "#123498", button_background: "#814783", button_text: "#ffdca3" },
        }] : []),
        { id: "style-2", background: "#fcf0dc", title: "#3d2a1f", solid_button: "#8f412b" },
      ] } },
      typography: { site: { headingFont: "Manrope", bodyFont: "Inter" }, roles: { navigation: { sizeMult: 1.2, weight: 800 } } },
      nav_layout: { header: {
        version: 1, color_style: "default", background: { mode: "color", color: "#b0cbbb" },
        ...(boutique ? {
          icons: { cart: true, color: "#344d27" },
          logo: {
            type: "image", image: "/logo-icon.svg", text: "", size: 44, link: { kind: "home" },
          },
        } : {}),
        navigation: { color: "#654432", links: [
          { id: "menu", label: "La carte du café", target: { kind: "order", value: "" } },
          { id: "contact", label: "Contacter le café", target: { kind: "email", value: "demo@example.com" } },
        ] },
        button: { enabled: true, text: "Commander", link: { kind: "order", value: "" } },
      }, ...(installedAppFixture ? { mobile_experience: {
        version: 1,
        navigation: { enabled: true, items: [
          ...['home', 'order', 'more', 'orders'].map(target => ({ id: target, target, placement: 'bar' })),
          { id: 'orders-more', target: 'orders', placement: 'more', group: 'account' },
        ] },
        more: { groups: [{ id: 'account', title: { fr: 'Mon compte', en: 'My account', he: 'החשבון שלי' } }] },
      } } : {}) },
    } : {}), ...(id === 49005 ? {
      theme_id: 'custom', pairing_id: 'modern-sans',
      custom_palette: { mode: 'dark', bg: '#702012', ink: '#ffffff', surface: '#7b3024', accent: '#ead05f' },
      typography: { site: { buttonShape: 'pill' } },
    } : {}) },
  };
  const page = {
    id: 1, restaurant_id: id, slug: 'order', title: 'Menu', type: 'order', sort_order: 0, nav_visible: true, is_default: true, is_homepage: !installedAppFixture,
    seo: {}, sections: [], settings: { menu_ids: [1] },
    appearance_overrides: { foody_renderer_version: 1, website_order: { prompt_on_entry: !menuFirst, show_fulfillment: true, show_banner: false, show_title: true,
      ...(serviceFirst ? { choose_before_menu: true } : {}), ...(installedAppFixture ? { show_search: true } : {}), ...(themed ? {
        entry_color_style: "style-2", layout: "list", content_width: "wide", columns: 3, card_style: "filled",
        image_position: "right", image_size: "medium",
        ...(!installedAppFixture ? { mobile_item_layout: "carousel" } : {}),
        ...(boutique ? {
          layout: "grid", columns: 2, item_action: "button", category_shape: "underline",
          mobile_item_layout: "inherit", mobile_header_layout: "standard", fulfillment_panels: false,
          hide_header_cart: false, delivery_step_color_style: "style-2",
        } : {}),
      } : {}) },
      ...(themed ? { typography: { ...(boutique ? { site: { template: "ordering-boutique" } } : {}), roles: { orderEntryTitle: { font: "Georgia", sizeMult: 1.2, weight: 600 }, orderEntryOption: { sizeMult: 1.1 } } } } : {}),
    },
    created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
  };
  const suffix = match[2];
  if (!suffix) return { restaurant };
  if (suffix === 'website-pages') {
    const sections = Array.from({ length: 10 }, (_, index) => ({
      id: index + 1, restaurant_id: id, page_id: 2, page: 'home', section_type: 'text', sort_order: index,
      is_visible: true, layout: 'default', content: { body: 'Contenu de démonstration' }, settings: {},
      created_at: page.created_at, updated_at: page.updated_at,
    }));
    const home = { ...page, id: 2, slug: 'home', title: 'Accueil', type: 'landing', is_default: false, is_homepage: true, settings: {}, sections };
    return { pages: installedAppFixture ? [home, page] : [page] };
  }
  if (suffix.startsWith('website-pages/')) return { page };
  if (suffix === 'batch-fulfillment-config') return { enabled: true, ordering_open: true, fulfillment_days: [{ date: '2030-10-11', day_name: 'Friday', pickup_window: { start: '10:00', end: '12:00' }, delivery_window: { start: '08:00', end: '15:00' } }] };
  if (suffix === 'address-autocomplete/config') return { available: false, enabled: false };
  if (serviceFirst && suffix === 'scheduling-config') return { enabled: true, immediate_available: false, slots_by_date: {
    '2030-10-11': [{ start: '10:00', end: '10:30' }, { start: '10:30', end: '11:00' }],
    '2030-10-12': [{ start: '11:00', end: '11:30' }],
  } };
  return {};
}
