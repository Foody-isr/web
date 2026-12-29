import { isByWeight, itemDisplayPriceRange, weightEstimatePrice } from "./cart";
import { normalizeImageFraming } from "./imageFraming";
import { websiteMediaUrl } from "./websiteComponents";
import type { MenuData, MenuGroup, MenuItem, WebsiteConfig } from "./types";
import type { WebsiteHeader } from "./websiteHeader";

export type WebsiteOrderDesign = ReturnType<typeof normalizeWebsiteOrder>;

/** Uses the existing page theme for every service entry path, including preview. */
export function isBoutiqueOrder(config?: Pick<WebsiteConfig, "typography"> | null) {
  return config?.typography?.site?.template === "ordering-boutique";
}

/** Keeps mixed-case names as entered and softens all-caps labels on the storefront only. */
export function boutiqueLabel(name: string) {
  if (name !== name.toUpperCase()) return name;
  return name.slice(0, 1) + name.slice(1).toLowerCase();
}

/** Displays the currency after the amount, keeping cents for fractional prices. */
export function boutiquePrice(amount: number, symbol: string) {
  return `${amount.toFixed(2).replace(/\.00$/, "")}\u00a0${symbol}`;
}

/** Formats an order card without changing the selected option or its price. */
export function websiteOrderCardPrice(
  item: MenuItem,
  display: WebsiteOrderDesign["priceDisplay"],
  money: (amount: number) => string,
): string {
  if (isByWeight(item)) return money(weightEstimatePrice(item));
  const { min, max } = itemDisplayPriceRange(item);
  if (item.webStartingPriceOnly || display === "starting" || min === max) return money(min);
  return `${money(min)} – ${money(max)}`;
}

const orderColorStyles = ["default", "style-1", "style-2", "style-3", "style-4", "style-5", "style-6"] as const;

/** Normalizes page-local menu design without changing restaurant fulfillment rules. */
export function normalizeWebsiteOrder(value: unknown, bothServices = true) {
  const source =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const serviceFirst = source.choose_before_menu === true;
  const bool = (key: string, fallback = true) =>
    typeof source[key] === "boolean" ? (source[key] as boolean) : fallback;
  const choice = <T extends string>(
    key: string,
    values: readonly T[],
    fallback: T,
  ): T =>
    values.includes(String(source[key]) as T)
      ? (String(source[key]) as T)
      : fallback;
  const text = (
    prefix: string,
    fallback: "inherit",
  ) => ({
    style: choice(
      `${prefix}_style`,
      [
        "inherit",
        "title-1",
        "title-2",
        "title-3",
        "title-4",
        "paragraph-1",
        "paragraph-2",
        "paragraph-3",
      ],
      fallback,
    ),
    alignment: choice(
      `${prefix}_alignment`,
      ["start", "center", "end"],
      "start",
    ),
    caps: bool(`${prefix}_caps`, false),
    weight: choice(
      `${prefix}_weight`,
      ["regular", "semibold", "bold"],
      String(source[`${prefix}_style`] ?? fallback).startsWith("title")
        ? "semibold"
        : "regular",
    ),
  });
  const color = (key: string) =>
    typeof source[key] === "string" && /^#[\da-f]{6}$/i.test(source[key])
      ? (source[key] as string)
      : undefined;
  const pixels = (key: string, fallback: number, maximum: number) => {
    const value = source[key];
    const numeric = typeof value === "number" || (typeof value === "string" && value.trim() !== "") ? Number(value) : NaN;
    return Number.isFinite(numeric) ? Math.max(0, Math.min(maximum, numeric)) : fallback;
  };
  const optionalPixels = (key: string, maximum: number) => {
    const value = pixels(key, Number.NaN, maximum);
    return Number.isFinite(value) ? value : undefined;
  };
  const layout = choice(
    "layout",
    ["list", "grid", "cards", "text", "single", "rows", "gallery"],
    serviceFirst ? "gallery" : "list",
  );
  const mobileItemLayout = choice(
    "mobile_item_layout",
    ["inherit", "carousel"],
    serviceFirst && layout === "gallery" ? "carousel" : "inherit",
  );
  const scroll = source.fulfillment_scroll;
  const fulfillmentScroll: WebsiteHeader["fulfillment"]["scroll"] | undefined =
    scroll === "inherit" || scroll === "sticky" || scroll === "none" ? scroll : undefined;
  return {
    colorPreset: choice("color_preset", ["site", "wolt"], "site"),
    categoryGap: pixels("category_gap", 20, 80),
    categorySpacing: pixels("category_spacing", 48, 160),
    categoryText: text("category", "inherit"),
    categoryTitleText: text("category_title", "inherit"),
    itemTitleText: text("item_title", "inherit"),
    itemPriceText: text("item_price", "inherit"),
    itemDescriptionText: text("item_description", "inherit"),
    layout,
    columns: Math.min(4, Math.max(1, Math.floor(Number(source.columns) || (serviceFirst ? 3 : 2)))),
    contentWidth: choice("content_width", ["standard", "wide"], "standard"),
    categoryShape: choice(
      "category_shape",
      ["plain", "underline", "rounded", "pill"],
      serviceFirst ? "underline" : source.card_style === "filled" ? "pill" : "plain",
    ),
    stickyCategories: bool("sticky_categories"),
    showAvailabilityFilter: bool("show_availability_filter", !serviceFirst),
    background:
      typeof source.background === "string" &&
      /^#[\da-f]{6}$/i.test(source.background)
        ? source.background
        : undefined,
    colorStyle: choice(
      "color_style",
      [
        "default",
        "light",
        "dark",
        "accent",
        "surface",
        "soft",
        "style-1",
        "style-2",
        "style-3",
        "style-4",
        "style-5",
        "style-6",
      ],
      "default",
    ),
    backgroundKind: choice(
      "background_kind",
      ["style", "color", "gradient", "image"],
      "style",
    ),
    backgroundEnd:
      typeof source.background_end === "string" &&
      /^#[\da-f]{6}$/i.test(source.background_end)
        ? source.background_end
        : "#ffffff",
    backgroundImage: websiteMediaUrl(source.background_image) ?? undefined,
    categoryAlignment: choice(
      "category_alignment",
      ["start", "center", "end"],
      "start",
    ),
    categoryCaps: bool("category_caps", false),
    categoryBackground: bool("category_background", false),
    itemAspectRatio: choice(
      "item_aspect_ratio",
      ["1/1", "3/2", "2/3", "4/3", "3/4", "16/9", "9/16"],
      "16/9",
    ),
    itemImageFit: choice("item_image_fit", ["cover", "contain"], "cover"),
    itemLayout: choice("item_layout", ["standard", "cover"], "standard"),
    itemWidth: choice("item_width", ["compact", "standard", "wide"], "standard"),
    itemRadius: choice("item_radius", ["square", "soft", "rounded"], "soft"),
    itemColorStyle: choice("item_color_style", ["default", "style-1", "style-2", "style-3", "style-4", "style-5", "style-6"], "default"),
    showCategories: bool("show_categories"),
    showSearch: bool("show_search", !serviceFirst),
    showCategoryTitles: bool("show_category_titles"),
    showImages: bool("show_images"),
    showItemTitles: bool("show_item_titles"),
    showPrices: bool("show_prices"),
    priceDisplay: choice("price_display", ["range", "starting"], "range"),
    showBadges: bool("show_badges"),
    showDescriptions: bool("show_descriptions", false),
    showPortions: bool("show_portions"),
    imageRatio: choice(
      "image_ratio",
      ["square", "landscape", "wide", "portrait"],
      "square",
    ),
    imageFit: choice("image_fit", ["cover", "contain"], "cover"),
    imagePosition: choice("image_position", ["auto", "left", "right"], "auto"),
    imageSize: choice("image_size", ["default", "small", "medium", "large"], "default"),
    itemSpacing: optionalPixels("item_spacing", 80),
    rowPadding: optionalPixels("row_padding", 48),
    descriptionLines: choice("description_lines", ["default", "1", "2", "3", "all"], "default"),
    pricePlacement: choice("price_placement", ["after_description", "bottom"], source.card_style === "filled" ? "bottom" : "after_description"),
    cardBorder: choice("card_border", ["none", "line", "separator"], "none"),
    cardRadius: choice("card_radius", ["square", "soft", "rounded"], "square"),
    cardStyle: choice("card_style", ["plain", "filled"], "plain"),
    cardBackground: color("card_background"),
    cardTitleColor: color("card_title_color"),
    cardDescriptionColor: color("card_description_color"),
    cardPriceColor: color("card_price_color"),
    cardBorderColor: color("card_border_color"),
    imageRadius: choice(
      "image_radius",
      ["square", "soft", "rounded"],
      "square",
    ),
    itemAction: choice("item_action", ["none", "cutout", "button"], serviceFirst && (layout === "gallery" || mobileItemLayout === "carousel") ? "button" : "none"),
    showBanner: bool("show_banner"),
    bannerHeight: choice(
      "banner_height",
      ["small", "medium", "large"],
      "medium",
    ),
    showTitle: bool("show_title", false),
    showFulfillment: bool("show_fulfillment"),
    fulfillmentScroll,
    entry: serviceFirst && bothServices ? "choice" as const : bool("prompt_on_entry") ? "modal" as const : "menu" as const,
    mobileHeaderLayout: choice("mobile_header_layout", ["standard", "compact"], serviceFirst ? "compact" : "standard"),
    mobileHeaderColorStyle: choice("mobile_header_color_style", orderColorStyles, "default"),
    fulfillmentPanels: bool("fulfillment_panels", serviceFirst),
    preorderReminder: bool("preorder_reminder", serviceFirst),
    mobileItemLayout,
    headerSearchPlacement: choice("header_search_placement", ["inherit", "menu", "hidden"], serviceFirst ? "menu" : "inherit"),
    hideHeaderCart: bool("hide_header_cart", serviceFirst),
    infoInMenu: bool("info_in_menu", serviceFirst),
    languageInMenu: bool("language_in_menu", serviceFirst),
    itemImageFrames: Object.fromEntries(Object.entries(source.item_image_frames && typeof source.item_image_frames === "object" && !Array.isArray(source.item_image_frames) ? source.item_image_frames : {}).flatMap(([id, value]) => { const framing = normalizeImageFraming(value); return /^\d+$/.test(id) && framing ? [[id, framing]] : []; })) as Record<string, NonNullable<ReturnType<typeof normalizeImageFraming>>>,
    modalCover: bool("modal_cover"),
    modalCoverUrl: websiteMediaUrl(source.modal_cover_url) || undefined,
    modalCoverFraming: normalizeImageFraming(source.modal_cover_framing),
    backgroundImageFraming: normalizeImageFraming(source.background_image_framing),
    modalLogo: bool("modal_logo"),
    entryColorStyle: choice("entry_color_style", orderColorStyles, "default"),
    fulfillmentColorStyle: choice("fulfillment_color_style", orderColorStyles, "default"),
    stepColorStyles: {
      pickup: choice("pickup_step_color_style", orderColorStyles, "default"),
      delivery: choice("delivery_step_color_style", orderColorStyles, "default"),
    },
  };
}

type WebsiteOrderGroup = MenuGroup & { items: MenuItem[] };

/** Places groups under visible parents, in menu order, with paths to each group with items. */
export function websiteOrderBranches(groups: WebsiteOrderGroup[]) {
  const byId = new Map(groups.map((group) => [group.id, group]));
  const children = new Map<string | undefined, WebsiteOrderGroup[]>();
  for (const group of groups) {
    const parent = group.parentId && byId.has(group.parentId) ? group.parentId : undefined;
    const siblings = children.get(parent) ?? [];
    siblings.push(group);
    children.set(parent, siblings);
  }
  const visited = new Set<string>();
  function branch(group: WebsiteOrderGroup) {
    const sections: { group: WebsiteOrderGroup; path: WebsiteOrderGroup[] }[] = [];
    function walk(current: WebsiteOrderGroup, path: WebsiteOrderGroup[]) {
      if (visited.has(current.id)) return;
      visited.add(current.id);
      if (current.items.length) sections.push({ group: current, path });
      for (const child of children.get(current.id) ?? []) walk(child, [...path, child]);
    }
    walk(group, []);
    return { group, sections };
  }
  const branches = (children.get(undefined) ?? []).map(branch);
  // Legacy cyclic data still has a reachable entry point for every visible item.
  for (const group of groups) if (!visited.has(group.id)) branches.push(branch(group));
  return branches.filter(({ sections }) => sections.length);
}

/** Projects public items and retains their visible ancestors for category navigation. */
export function websiteOrderMenus(
  menus: MenuData[],
  query = "",
  availableOnly = false,
) {
  const needle = query.trim().toLocaleLowerCase();
  return menus
    .filter((menu) => !menu.tour)
    .map((menu) => {
      const itemsByGroup = new Map<string, MenuItem[]>();
      for (const item of menu.items) {
        if (item.comboOnly || item.availabilityState === "hidden" || (availableOnly && !websiteItemAvailable(item))) continue;
        if (needle && !`${item.name} ${item.description ?? ""} ${Object.values(item.translations ?? {}).map((value) => JSON.stringify(value)).join(" ")}`.toLocaleLowerCase().includes(needle)) continue;
        const id = String(item.groupId);
        const items = itemsByGroup.get(id) ?? [];
        items.push(item);
        itemsByGroup.set(id, items);
      }
      const byId = new Map(menu.groups.map((group) => [String(group.id), group]));
      const retained = new Set<string>();
      for (const id of itemsByGroup.keys()) {
        let group = byId.get(id);
        while (group && !retained.has(String(group.id))) {
          retained.add(String(group.id));
          group = group.parentId ? byId.get(group.parentId) : undefined;
        }
      }
      return {
        ...menu,
        groups: menu.groups.filter((group) => retained.has(String(group.id)))
          .map((group) => ({ ...group, id: String(group.id), items: itemsByGroup.get(String(group.id)) ?? [] })),
      };
    })
    .filter((menu) => menu.groups.length > 0);
}

/** Keeps the same availability gate as the existing order item cards. */
export function websiteItemAvailable(item: MenuItem) {
  return (
    item.available !== false &&
    item.availabilityState !== "sold_out" &&
    item.availabilityState !== "hidden" &&
    !item.comboOnly
  );
}

const copy = {
  en: {
    quantity: "Quantity",
    decrease: "Decrease quantity",
    increase: "Increase quantity",
    notAvailable: "Not available",
    categories: "Categories",
    subcategories: "Subgroups in {group}",
    all: "All items",
    availabilityFilter: "Availability filter",
    available: "Available items",
    search: "Search",
    pickup: "Pickup",
    delivery: "Delivery",
    pickupTitle: "Pickup at the restaurant",
    chooseService: "Delivery or pickup?",
    serviceQuestion: "How to order?",
    deliveryHint: "Check whether we deliver to your address and see the delivery fee.",
    preorderFor: "Preorder for",
    cartLink: "View my cart",
    verifiedAddress: "Address verified · Edit",
    startOrder: "How would you like to order?",
    chooseMode: "Choose pickup or delivery",
    catalogueTitle: "Menu",
    cataloguePickup: "Pickup",
    changeMode: "Change order method",
    pickupCard: "Pick up at the restaurant",
    deliveryCard: "Get it delivered to your address",
    backToService: "Back to order options",
    preorderReminder: "Preorder in progress",
    preorderCheckDate: "Check the date and time before placing your order.",
    pickupWhen: "Pickup time",
    noPickupTimes: "No pickup times are currently available.",
    loadingTimes: "Loading pickup times…",
    address: "Enter delivery address",
    addressField: "Delivery address",
    view: "View menu",
    browseMenu: "View menu without choosing",
    checkAddress: "Check my address",
    deliveryQuestion: "Where should we deliver?",
    checkDelivery: "Check delivery",
    confirmPickup: "Confirm pickup",
    confirmDelivery: "Confirm address",
    update: "Update changes",
    change: "Change",
    info: "Store info",
    close: "Close",
    outside: "This address is outside our delivery area.",
    unresolved:
      "Enter a complete address so we can check delivery availability.",
    failure: "Unable to check this address. Please try again.",
    checking: "Checking…",
    pickupAt: "Pickup from",
    deliveryTo: "Deliver to",
    noResults: "No items found",
    changeBranch: "Choose another location",
    searchBranch: "Search by location or address",
    branchError: "Unable to load pickup locations.",
    noBranches: "No matching pickup locations.",
    branchCartWarning: "Changing location will empty your current cart.",
    schedule: "Schedule order",
    pickupTime: "Pickup time",
    deliveryTime: "Delivery time",
    scheduleError: "Unable to load available times.",
    retry: "Try again",
    noMinimum: "No minimum",
    asap: "As soon as possible",
    noTimes: "There are no times available for the selected date.",
  },
  fr: {
    quantity: "Quantité",
    decrease: "Diminuer la quantité",
    increase: "Augmenter la quantité",
    notAvailable: "Indisponible",
    categories: "Catégories",
    subcategories: "Sous-groupes de {group}",
    all: "Tous les articles",
    availabilityFilter: "Filtre de disponibilité",
    available: "Articles disponibles",
    search: "Rechercher",
    pickup: "Retrait",
    delivery: "Livraison",
    pickupTitle: "Retrait sur place",
    chooseService: "Livraison ou retrait ?",
    serviceQuestion: "Comment commander ?",
    deliveryHint: "Vérifiez si votre adresse est desservie et consultez les frais de livraison.",
    preorderFor: "Précommande du",
    cartLink: "Voir mon panier",
    verifiedAddress: "Adresse vérifiée · Modifier",
    startOrder: "Comment souhaitez-vous commander ?",
    chooseMode: "Choisir retrait ou livraison",
    catalogueTitle: "La carte",
    cataloguePickup: "À emporter",
    changeMode: "Changer de mode",
    pickupCard: "À retirer au restaurant",
    deliveryCard: "Livrée à votre adresse",
    backToService: "Retour au choix du mode",
    preorderReminder: "Précommande en cours",
    preorderCheckDate: "Vérifiez la date et l’heure avant de passer commande.",
    pickupWhen: "Retrait prévu",
    noPickupTimes: "Aucun créneau de retrait n’est disponible pour le moment.",
    loadingTimes: "Chargement des créneaux de retrait…",
    address: "Saisir l’adresse de livraison",
    addressField: "Adresse de livraison",
    view: "Voir le menu",
    browseMenu: "Voir la carte sans choisir",
    checkAddress: "Vérifier mon adresse",
    deliveryQuestion: "Où souhaitez-vous être livré ?",
    checkDelivery: "Vérifier la livraison",
    confirmPickup: "Confirmer le retrait",
    confirmDelivery: "Confirmer l’adresse",
    update: "Enregistrer les modifications",
    change: "Modifier",
    info: "Infos sur l’établissement",
    close: "Fermer",
    outside: "Cette adresse se trouve hors de notre zone de livraison.",
    unresolved: "Saisissez une adresse complète pour vérifier la livraison.",
    failure: "Impossible de vérifier cette adresse. Réessayez.",
    checking: "Vérification…",
    pickupAt: "Retrait à",
    deliveryTo: "Livraison à",
    noResults: "Aucun article trouvé",
    changeBranch: "Choisir un autre établissement",
    searchBranch: "Rechercher par nom ou adresse",
    branchError: "Impossible de charger les points de retrait.",
    noBranches: "Aucun point de retrait ne correspond.",
    branchCartWarning: "Changer d’établissement videra le panier actuel.",
    schedule: "Programmer la commande",
    pickupTime: "Heure de retrait",
    deliveryTime: "Heure de livraison",
    scheduleError: "Impossible de charger les créneaux.",
    retry: "Réessayer",
    noMinimum: "Aucun minimum",
    asap: "Dès que possible",
    noTimes: "Aucun créneau disponible pour la date sélectionnée.",
  },
  he: {
    quantity: "כמות",
    decrease: "הפחתת הכמות",
    increase: "הגדלת הכמות",
    notAvailable: "לא זמין",
    categories: "קטגוריות",
    subcategories: "קבוצות משנה בתוך {group}",
    all: "כל הפריטים",
    availabilityFilter: "סינון לפי זמינות",
    available: "פריטים זמינים",
    search: "חיפוש",
    pickup: "איסוף",
    delivery: "משלוח",
    pickupTitle: "איסוף עצמי מהמסעדה",
    chooseService: "משלוח או איסוף?",
    serviceQuestion: "איך להזמין?",
    deliveryHint: "בדקו אם ניתן לשלוח לכתובת שלכם ומה עלות המשלוח.",
    preorderFor: "הזמנה מראש ליום",
    cartLink: "צפייה בסל שלי",
    verifiedAddress: "הכתובת אומתה · שינוי",
    startOrder: "איך תרצו להזמין?",
    chooseMode: "בחירת איסוף או משלוח",
    catalogueTitle: "התפריט",
    cataloguePickup: "איסוף עצמי",
    changeMode: "שינוי אופן ההזמנה",
    pickupCard: "איסוף עצמי מהמסעדה",
    deliveryCard: "משלוח לכתובת שלכם",
    backToService: "חזרה לבחירת אופן ההזמנה",
    preorderReminder: "הזמנה מראש",
    preorderCheckDate: "בדקו את התאריך והשעה לפני ביצוע ההזמנה.",
    pickupWhen: "מועד האיסוף",
    noPickupTimes: "אין כרגע מועדי איסוף זמינים.",
    loadingTimes: "טוען מועדי איסוף…",
    address: "הזינו כתובת למשלוח",
    addressField: "כתובת למשלוח",
    view: "הצגת תפריט",
    browseMenu: "צפייה בתפריט בלי לבחור",
    checkAddress: "בדיקת הכתובת שלי",
    deliveryQuestion: "לאן לשלוח את ההזמנה?",
    checkDelivery: "בדיקת אפשרות משלוח",
    confirmPickup: "אישור האיסוף",
    confirmDelivery: "אישור הכתובת",
    update: "עדכון השינויים",
    change: "שינוי",
    info: "פרטי הסניף",
    close: "סגירה",
    outside: "הכתובת מחוץ לאזור המשלוחים.",
    unresolved: "הזינו כתובת מלאה לבדיקת המשלוח.",
    failure: "לא ניתן לבדוק את הכתובת. נסו שוב.",
    checking: "בודקים…",
    pickupAt: "איסוף מ־",
    deliveryTo: "משלוח ל־",
    noResults: "לא נמצאו פריטים",
    changeBranch: "בחירת סניף אחר",
    searchBranch: "חיפוש לפי שם סניף או כתובת",
    branchError: "לא ניתן לטעון את סניפי האיסוף.",
    noBranches: "לא נמצאו סניפי איסוף מתאימים.",
    branchCartWarning: "מעבר לסניף אחר ירוקן את סל הקניות הנוכחי.",
    schedule: "תזמון הזמנה",
    pickupTime: "שעת האיסוף",
    deliveryTime: "שעת המשלוח",
    scheduleError: "לא ניתן לטעון את השעות הזמינות.",
    retry: "נסו שוב",
    noMinimum: "ללא מינימום",
    asap: "בהקדם האפשרי",
    noTimes: "אין שעות זמינות לתאריך שנבחר.",
  },
};

/** Resolves public ordering copy through the existing website locale. */
export function websiteOrderCopy(locale: string) {
  return copy[locale as keyof typeof copy] ?? copy.en;
}
