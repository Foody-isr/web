"use client";
import { useOrderingTestRestaurant } from "@/hooks/useOrderingTestRestaurant";
import { FramedBackground } from "@/components/website-v3/FramedImage";

import { WebsiteOrderMenu } from "@/components/website-v3/WebsiteOrderMenu";
import { WebsiteFulfillmentRegion, WebsiteServiceBar } from "@/components/website-v3/WebsiteServiceBar";
import { WebsiteOrderEntry, WebsiteOrderLanguages, WebsitePreorderReminder } from "@/components/WebsiteOrderEntry";
import { ChatBubbleOvalLeftEllipsisIcon, ChevronDownIcon, ChevronLeftIcon } from "@heroicons/react/24/outline";
import { useDeliveryAvailability } from "@/hooks/useDeliveryAvailability";
import { WebsiteFulfillmentDialog } from "@/components/website-v3/WebsiteFulfillmentDialog";
import { boutiquePrice, isBoutiqueOrder, normalizeWebsiteOrder, websiteOrderCopy, websiteOrderMenus } from "@/lib/websiteOrder";
import { restaurantInfoLayout } from "@/lib/websiteHeader";
import { useWebsiteOrderStore, type WebsiteOrderSelection } from "@/store/useWebsiteOrderStore";
import { CategoryBanner } from "@/components/themed/CategoryBanner/CategoryBanner";
import { GroupTabs } from "@/components/CategoryTabs";
import { CategoryDrawer, CategorySidebar } from "@/components/CategorySidebar";
import { CartDrawer } from "@/components/CartDrawer";
import { AIOrderAssistant, AIProactivePrompt } from "@/components/AIOrderAssistant";
import { startOrderingJourney } from "@/lib/assistant-metrics";
import { reportAssistantMetric } from "@/lib/sentry";
import { ComboDetailsModal } from "@/components/ComboDetailsModal";
import { ComboProgressBar } from "@/components/ComboProgressBar";
import { AnimatePresence, motion } from "framer-motion";
import { GuestJoinModal } from "@/components/GuestJoinModal";
import { ItemModal } from "@/components/ItemModal";
import { MenuItemCard } from "@/components/MenuItemCard";
import { RestaurantHero } from "@/components/RestaurantHero";
import { resolveWebsiteOrderType, websiteFulfillmentRules, websiteOrderingAvailable } from "@/lib/websiteFulfillment";
import { ModeChip, formatBatchStatusInline } from "@/components/ModeChip";
import { InfoScreen } from "@/components/InfoScreen";
import { SessionBar } from "@/components/SessionBar";
import { SessionToast } from "@/components/SessionToast";
import { TableDrawer } from "@/components/TableDrawer";
import { PaymentModeSheet } from "@/components/PaymentModeSheet";
import { DineInOrderReadyPopup } from "@/components/DineInOrderReadyPopup";
import { SiteNavbar } from "@/components/SiteNavbar";
import { useMobileAppNavigation } from "@/components/website-v3/MobileExperience";
import { useMobileTabLoadedAt, useMobileTabState } from "@/components/mobile-experience/MobileTabPages";
import { useQuery } from "@tanstack/react-query";
import { preparedMenus, preparedPickupDates, scopeWebsiteMenus } from "@/lib/immediate-menu";
import { applyGroupBannerOverrides } from "@/lib/websiteV3Appearance";
import type { WebsiteV3Page } from "@/lib/websiteV3Api";
import { resolveSiteColorStyle, siteColorVariables } from "@/lib/siteColors";
import { contrastInk } from "@/lib/themes/contrastInk";
import { roleTextStyle } from "@/lib/themes/typography";
import { orderFulfillmentColorVariables } from "@/lib/websiteOrderColors";
import { useWebsiteCart } from "@/hooks/useWebsiteCart";
import { useCartOverlayNavigation } from "@/hooks/useCartOverlayNavigation";
import { SiteFooter } from "@/components/SiteFooter";
import { PoweredByFoody } from "@/components/PoweredByFoody";
import { SectionRenderer } from "@/components/sections/SectionRenderer";
import { AvailabilityBanner } from "@/components/AvailabilityBanner";
import { OrderDetailsModal, SchedulingIntent } from "@/components/OrderDetailsModal";
import { OrderDiscoveryRail } from "@/components/OrderDiscoveryRail";
import { useSchedulingConfig } from "@/hooks/useSchedulingConfig";
import { formatDateLabel, fulfillmentItemsFromCart, resolveSchedulingSelection, resolveDeliverySelection, deliveryModeForDate } from "@/lib/scheduling";
import {
  effectiveLeadMinutes,
  formatLeadDuration,
  isSlowerThanDefault,
} from "@/lib/fulfillment";
import { useI18n } from "@/lib/i18n";
import { useMenuLanguage } from "@/lib/menu-language";
import { MenuTranslateBanner } from "@/components/MenuTranslateBanner";
import { tField } from "@/lib/translations";
import { useRestaurantTheme } from "@/lib/restaurant-theme";
import { websiteItemAppearance } from "@/lib/websiteItemAppearance";
import { useIsMobileViewport } from "@/lib/themes/useViewMode";
import { currencySymbol } from "@/lib/constants";
import { checkRestaurantAvailability } from "@/lib/availability";
import {
  mapAdminSection,
  postEditorReady,
  useForceFooterPreview,
  usePreviewMode,
} from "@/lib/preview-mode";
import { hasLeadingVisibleHero } from "@/lib/websiteV3Rendering";
import { CartLine, MenuItem, MenuResponse, OrderType, Restaurant, ComboMenu, ComboCartSelection, WebsiteSection } from "@/lib/types";
import { orderAssistantCopy } from "@/lib/order-assistant-copy";
import {
  clampComboQuantity,
  firstChoiceStepIdx,
  initialBatchSelections,
  splitComboBatch,
  batchStepSizePicks,
  matchesComboSize,
} from "@/lib/combo/batch";
import { effectivePerItemCap } from "@/lib/combo/shape";
import { isStepItemSoldOut, soldOutStepItemIds } from "@/lib/combo/availability";
import { useCartStore } from "@/store/useCartStore";
import { useTableSession } from "@/store/useTableSession";
import { ORDER_PAGE_NAV_SIDE } from "@/lib/navLayout";
import { createOrder, initSessionPayment, fetchBatchFulfillmentConfig, fetchMenu, IMMEDIATE_GROUP_ID } from "@/services/api";
import { BatchFulfillmentConfigResponse, OrderPayload, SchedulingTimeSlot } from "@/lib/types";
import { SessionPaymentMode } from "@/services/api";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Fragment, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useElementHeight, usePublishHeight, useStuck } from "@/lib/useStickyChrome";
import {
  isCategorySidebarOnLeft,
  normalizeCategoryNavigation,
  usesCategorySidebar,
  type CategoryNavigationConfig,
} from "@/lib/categoryNavigation";
import {
  orderDiscoveryPlacement,
  orderDiscoverySections,
} from "@/lib/orderDiscovery";

type Props = {
  menu: MenuResponse;
  mobileMenuScope?: { menuIds: number[]; appearance: Pick<WebsiteV3Page["appearance_overrides"], "group_banners"> };
  restaurant: Restaurant;
  initialOrderType: OrderType;
  tableId?: string;
  sessionId?: string;
  /** When set (YYYY-MM-DD), the operator is previewing the carte for a future
   *  date. View-only: a banner is shown and checkout/order placement is blocked
   *  so a preview can never turn into a real order. */
  previewDate?: string;
  /** Website Builder preview is always view-only, even without a preview date. */
  builderPreview?: boolean;
  /** Canonical V3 page identity and sections. Omitted by legacy order routes. */
  pageSlug?: string;
  pageSections?: WebsiteSection[];
  showFooter?: boolean;
  /** Page-level layout for customer-facing menu groups. */
  categoryNavigation?: CategoryNavigationConfig;
  websiteOrder?: unknown;
  beforeMenu?: ReactNode;
};

export function OrderExperience({
  menu: initialMenu,
  mobileMenuScope,
  restaurant: initialRestaurant,
  initialOrderType,
  tableId,
  sessionId,
  previewDate,
  builderPreview = false,
  pageSlug,
  pageSections,
  showFooter = false,
  categoryNavigation,
  websiteOrder,
  beforeMenu,
}: Props) {
  const restaurant = useOrderingTestRestaurant(initialRestaurant, builderPreview || !!previewDate);
  const router = useRouter();
  const openLocalCart = useCartOverlayNavigation();
  const searchParams = useSearchParams();
  const { t, direction, locale } = useI18n();
  const appNavigation = useMobileAppNavigation();
  const tabLoadedAt = useMobileTabLoadedAt();
  const watchPrepared = !!initialMenu.hasPreparedGroups && !builderPreview && !previewDate;
  const liveMenu = (tabLoadedAt !== undefined || watchPrepared) && !builderPreview && !previewDate;
  const menuQuery = useQuery({
    queryKey: ["mobile-order-menu", restaurant.id, pageSlug],
    queryFn: async () => {
      const fresh = await fetchMenu(String(restaurant.id));
      return mobileMenuScope
        ? scopeWebsiteMenus(applyGroupBannerOverrides(fresh, mobileMenuScope.appearance), mobileMenuScope.menuIds)
        : fresh;
    },
    enabled: liveMenu,
    initialData: liveMenu ? initialMenu : undefined,
    initialDataUpdatedAt: tabLoadedAt,
    staleTime: watchPrepared ? 0 : 5 * 60_000,
    refetchInterval: watchPrepared ? 60_000 : false,
    retry: false,
  });
  const menu = liveMenu ? menuQuery.data ?? initialMenu : initialMenu;
  // Menu CONTENT resolves against the menu language (original by default,
  // guest-translatable via the Wolt-style banner); UI chrome keeps `locale`.
  const { menuLocale, configure: configureMenuLanguage } = useMenuLanguage();
  useEffect(() => {
    configureMenuLanguage(restaurant.id, restaurant.defaultLocale);
  }, [configureMenuLanguage, restaurant.id, restaurant.defaultLocale]);
  const setContext = useCartStore((s) => s.setContext);
  const addItem = useCartStore((s) => s.addItem);
  const addCombo = useCartStore((s) => s.addCombo);
  const lines = useCartStore((s) => s.lines);
  const fulfillmentItems = useMemo(() => fulfillmentItemsFromCart(lines), [lines]);
  const total = useCartStore((s) => s.total);

  const restaurantId = String(restaurant.id);
  const isDatePreview = !!previewDate;
  const isPreview = isDatePreview || builderPreview;

  const isTableOrder = initialOrderType === "dine_in" || !!tableId || !!sessionId;

  const entries = useMemo(
    () => (menu.menus ?? []).filter(entry => !entry.tour),
    [menu.menus]
  );

  const [activeEntryKey, setActiveEntryKey] = useMobileTabState<string | null>("order-menu",
    entries.length > 0 ? entries[0].entryKey : null
  );

  // `?? entries[0]`: activeEntryKey can go stale (a carte drops out on a
  // re-render), so always resolve to a real entry. activeEntry is null only when
  // there is nothing to browse at all.
  const activeEntry = useMemo(
    () => entries.find((m) => m.entryKey === activeEntryKey) ?? entries[0] ?? null,
    [entries, activeEntryKey]
  );
  const isWebsiteOrder = (websiteOrder !== undefined && !isTableOrder);
  const bothServices = restaurant.deliveryEnabled && restaurant.pickupEnabled;
  const websiteDesign = useMemo(() => normalizeWebsiteOrder(websiteOrder, bothServices), [websiteOrder, bothServices]);
  const websiteCopy = websiteOrderCopy(locale);
  const storedWebsiteSelection = useWebsiteOrderStore(state => state.selections[restaurantId]);
  const [previewWebsiteSelection, setPreviewWebsiteSelection] = useState<typeof storedWebsiteSelection | undefined>();
  const websiteSelection = isPreview ? previewWebsiteSelection : storedWebsiteSelection;
  const selectWebsiteOrder = useWebsiteOrderStore(state => state.select);
  const [websiteEntryOpen, setWebsiteEntryOpen] = useState(false);
  const [editingServiceMode, setEditingServiceMode] = useState(false);
  const [previewBrowsing, setPreviewBrowsing] = useState(false);
  const [previewEntry, setPreviewEntry] = useState(false);
  const [previewService, setPreviewService] = useState<WebsiteOrderSelection["orderType"] | null>(null);
  const [fulfillmentAnchor, setFulfillmentAnchor] = useState<HTMLElement | null>(null);
  const entryPrompted = useRef<string | null>(null);

  useEffect(() => {
    if (activeEntry && activeEntry.entryKey !== activeEntryKey) {
      setActiveEntryKey(activeEntry.entryKey);
    }
  }, [activeEntry, activeEntryKey, setActiveEntryKey]);
  // The real carte id behind the active entry, for the consumers that address
  // the menu itself (the AI assistant). Never a substitute for `activeEntryKey`.
  const activeMenuId = activeEntry?.id ?? null;

  const { config: themeConfig } = useRestaurantTheme();
  const boutique = isWebsiteOrder && isBoutiqueOrder(themeConfig);
  // Mobile falls back to the desktop choice when no override is published.
  const isMobileViewport = useIsMobileViewport();
  const cartInteraction = useWebsiteCart();
  const { open: cartOpen, setOpen: setCartOpen } = cartInteraction;
  // `||` (not `??`): the admin preview posts '' for "no mobile override".
  const layoutDefault: "compact" | "magazine" =
    (isMobileViewport ? themeConfig?.layoutDefaultMobile : null) ||
    themeConfig?.layoutDefault ||
    "magazine";
  // The order page keeps one universal compact navigation composition.
  const menuLayout: "list" | "grid" = layoutDefault === "magazine" ? "grid" : "list";
  const cartStyle = "bar-bottom" as "bar-bottom" | "fab-right" | "tab-right";
  const gridClass = menuLayout === "grid"
    ? "grid grid-cols-2 lg:grid-cols-3 gap-3"
    : "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4";

  // Theme is controlled by RestaurantThemeProvider via the new theme system

  // Table session state (for dine-in)
  const isDineIn = initialOrderType === "dine_in";
  const tableSession = useTableSession();
  const [showGuestJoin, setShowGuestJoin] = useState(false);
  const [tableDrawerOpen, setTableDrawerOpen] = useState(false);
  const [paymentModeOpen, setPaymentModeOpen] = useState(false);
  const [isPaymentLoading, setIsPaymentLoading] = useState(false);
  // Batch fulfillment config — fetched once on mount when batch mode is on.
  // Drives the batch pill in the hero + the summary at checkout. Null when
  // batch is disabled.
  const [batchConfig, setBatchConfig] = useState<BatchFulfillmentConfigResponse | null>(null);
  useEffect(() => {
    if (!restaurant.batchFulfillmentEnabled) {
      setBatchConfig(null);
      return;
    }
    fetchBatchFulfillmentConfig(restaurant.id).then(setBatchConfig).catch(() => setBatchConfig(null));
  }, [restaurant.id, restaurant.batchFulfillmentEnabled]);

  const schedulingSurfacesEnabled = !!restaurant.schedulingEnabled && !restaurant.batchFulfillmentEnabled;

  // The preparation badge, computed here so MenuItemCard stays presentational.
  //
  // Silent in batch mode on purpose: there the carte already hides what the
  // current lot cannot bake (menu.applyLeadTimeFilter), so everything on screen
  // is orderable and the badge would only restate the collection day.
  const leadBadgeFor = useCallback(
    (item: MenuItem): string | undefined => {
      if (restaurant.batchFulfillmentEnabled) return undefined;
      if (!isSlowerThanDefault(item, restaurant)) return undefined;
      const duration = formatLeadDuration(effectiveLeadMinutes(item, restaurant), t);
      return t("leadTimeBadge").replace("{duration}", duration);
    },
    [restaurant, t]
  );

  // The modal is a detail view, so unlike the grid it states the promise for
  // ANY item that carries one, baseline included — one line the customer reads
  // once, not a badge repeated across every card.
  const leadNoteFor = useCallback(
    (item: MenuItem | null | undefined): string | undefined => {
      if (!item || !schedulingSurfacesEnabled) return undefined;
      if (item.preparationSchedule) return t("preparationItemCalendar");
      const minutes = effectiveLeadMinutes(item, restaurant);
      return minutes > 0 ? t("leadTimePreparation").replace("{duration}", formatLeadDuration(minutes, t)) : t("preparationItemZero");
    },
    [restaurant, schedulingSurfacesEnabled, t]
  );

  // Initialize table session for dine-in orders
  useEffect(() => {
    if (isDineIn && sessionId) {
      tableSession.initialize(sessionId).then(() => {
        // Show join modal if guest hasn't registered yet
        const state = useTableSession.getState();
        if (!state.guestId) {
          setShowGuestJoin(true);
        }
      });
    }
    return () => {
      if (isDineIn) tableSession.disconnect();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDineIn, sessionId]);

  // For dine-in, order type is fixed. For pickup/delivery, allow switching
  const rules = websiteFulfillmentRules({...restaurant, websiteConfig: themeConfig ?? restaurant.websiteConfig});
  const [requestedOrderType, setOrderType] = useState<OrderType>(initialOrderType);
  const websiteOrderingOpen = websiteOrderingAvailable(restaurant);
  const serviceFirst = isWebsiteOrder && websiteDesign.entry === "choice" && rules.canChooseOnMenu;
  const browsing = isPreview ? previewBrowsing : searchParams.get("browse") === "1";
  const catalogueMode = serviceFirst && websiteSelection?.cataloguePage === (pageSlug ?? "order") &&
    (isPreview || browsing || searchParams.get("service") === websiteSelection.orderType) && rules.modes.includes(websiteSelection.orderType)
    ? websiteSelection.orderType : undefined;
  const browsingWithoutService = serviceFirst && browsing && !catalogueMode;
  const dedicatedCatalogue = Boolean(catalogueMode) || browsingWithoutService;
  const choosingService = isPreview
    ? previewEntry && !dedicatedCatalogue
    : serviceFirst && websiteOrderingOpen && !dedicatedCatalogue;
  const promptOnEntry = websiteDesign.entry === "modal" && rules.canChooseOnMenu;
  const requestedService = isPreview ? previewService : searchParams.get("fulfillment");
  const pendingService = choosingService && (requestedService === "pickup" || requestedService === "delivery") && rules.modes.includes(requestedService)
    ? requestedService : null;
  const lockedMode = serviceFirst ? catalogueMode : undefined;
  const orderType = resolveWebsiteOrderType(restaurant, lockedMode ?? requestedOrderType);
  const canOpenWebsiteFulfillment = isPreview || websiteOrderingOpen;

  // About / Info screen (slide-in from the right) — triggered by the
  // "Plus →" pill on the hero.
  const [infoScreenOpen, setInfoScreenOpen] = useState(false);

  // Order Details modal
  const [orderDetailsOpen, setOrderDetailsOpen] = useState(false);
  useEffect(() => {
    if (!choosingService) return;
    setWebsiteEntryOpen(false);
    setEditingServiceMode(false);
    setOrderDetailsOpen(false);
    setFulfillmentAnchor(null);
  }, [choosingService]);
  useEffect(() => {
    if (!canOpenWebsiteFulfillment) {
      setWebsiteEntryOpen(false);
      setEditingServiceMode(false);
      setOrderDetailsOpen(false);
      setPreviewService(null);
    }
  }, [canOpenWebsiteFulfillment]);

  const [localSchedulingIntent, setSchedulingIntent] = useState<SchedulingIntent | null>(
    isWebsiteOrder && !isPreview ? websiteSelection?.schedulingIntent ?? null : null,
  );
  const storedSchedulingIntent = catalogueMode
    ? websiteSelection?.schedulingIntent ?? null
    : browsingWithoutService ? null : localSchedulingIntent;
  const deliveryAvailability = useDeliveryAvailability(restaurantId, websiteSelection?.address ?? "", websiteSelection?.addressSelection, fulfillmentItems, (isWebsiteOrder && !isPreview) && orderType === "delivery");
  const dateOnly = orderType === "delivery" && restaurant.websiteConfig?.checkoutConfig?.delivery?.date_only === true;
  const routeCalendar = orderType === "delivery" ? deliveryAvailability.data?.schedule : undefined;
  const schedulingIntent = routeCalendar ? resolveDeliverySelection(routeCalendar, storedSchedulingIntent, dateOnly) : rules.canChooseTime ? storedSchedulingIntent : null;
  const [scheduleAdjusted, setScheduleAdjusted] = useState(false);
  const pickupDates = useMemo(() => {
    if (!isWebsiteOrder || isPreview || menuQuery.isError || lines.length || restaurant.batchFulfillmentEnabled) return;
    const dates = preparedPickupDates(activeEntry);
    return Object.keys(dates).length ? dates : undefined;
  }, [activeEntry, isWebsiteOrder, isPreview, lines.length, menuQuery.isError, restaurant.batchFulfillmentEnabled]);
  const cartSchedule = useSchedulingConfig(restaurant, orderType, fulfillmentItems, (isWebsiteOrder && !isPreview) && lines.length > 0);
  // Before an explicit selection, use an actual item calendar to show bookable
  // receiving days. Never change the existing basket or the address resolver.
  const firstOffer = orderType === "dine_in" ? undefined : activeEntry?.items.find(item => item.preparedOffer?.[orderType]);
  const offerSchedule = useSchedulingConfig(restaurant, orderType,
    firstOffer ? [{ itemId:firstOffer.id, quantity:1 }] : [],
    !!firstOffer && !lines.length && !schedulingIntent && !routeCalendar && isWebsiteOrder && !isPreview);
  const preparedSlots = routeCalendar?.slots_by_date ?? (lines.length ? cartSchedule.data?.slotsByDate : !schedulingIntent ? offerSchedule.data?.slotsByDate : undefined);
  // Cart promises come from the same item/quantity-aware resolver as checkout.
  const firstCartSlot = lines.length > 0 && !dateOnly && !routeCalendar && cartSchedule.data?.enabled && !cartSchedule.isFetching && !cartSchedule.isError ? resolveSchedulingSelection(cartSchedule.data.slotsByDate) : null;
  const cartLeadSummary = firstCartSlot ? {
    headline: `${t("preparationFirstSlot")} ${formatDateLabel(firstCartSlot.scheduledFor, locale)} · ${firstCartSlot.selectedSlot.start} – ${firstCartSlot.selectedSlot.end}`,
    detail: cartSchedule.data?.constrainedBy?.name,
  } : undefined;
  const earlierCartSlot = firstCartSlot && storedSchedulingIntent && `${firstCartSlot.scheduledFor} ${firstCartSlot.selectedSlot.start}` < `${storedSchedulingIntent.scheduledFor} ${storedSchedulingIntent.selectedSlot.start}` ? firstCartSlot : null;
  useEffect(() => {
    if ((!lines.length || choosingService || routeCalendar || !storedSchedulingIntent || !cartSchedule.data || cartSchedule.isFetching || cartSchedule.isError || !isWebsiteOrder || isPreview)) return;
    const next = cartSchedule.data.enabled ? resolveSchedulingSelection(cartSchedule.data.slotsByDate, storedSchedulingIntent, dateOnly) : null;
    if (JSON.stringify(next) === JSON.stringify(storedSchedulingIntent)) return;
    setSchedulingIntent(next);
    setScheduleAdjusted(true);
    if (orderType !== "dine_in") selectWebsiteOrder(restaurantId, { ...websiteSelection, orderType, schedulingIntent: next });
  }, [lines.length, choosingService, dateOnly, routeCalendar, cartSchedule.data, cartSchedule.isFetching, cartSchedule.isError, storedSchedulingIntent, isWebsiteOrder, isPreview, orderType, restaurantId, selectWebsiteOrder, websiteSelection]);

  useEffect(() => {
    if ((serviceFirst || !isWebsiteOrder || isPreview) || !websiteOrderingOpen || entryPrompted.current === restaurantId) return;
    entryPrompted.current = restaurantId;
    if (websiteSelection && (websiteSelection.orderType === "pickup" ? restaurant.pickupEnabled : restaurant.deliveryEnabled)) setOrderType(websiteSelection.orderType);
    else if (!browsing && promptOnEntry) setWebsiteEntryOpen(true);
  }, [serviceFirst, browsing, isWebsiteOrder, isPreview, restaurantId, websiteSelection, promptOnEntry, websiteOrderingOpen]);

  // Check what order types are enabled (not necessarily open)
  const pickupEnabled = restaurant.pickupEnabled;
  const deliveryEnabled = restaurant.deliveryEnabled;

  const canSwitchOrderType =
    (initialOrderType !== "dine_in") && pickupEnabled && deliveryEnabled;

  // When the owner enables "choose order type at checkout" (Website builder →
  // Commande), the order page's fulfilment chip becomes read-only: no Modifier
  // button, no arrow, not tappable. The customer picks pickup/delivery on the
  // checkout page instead (which already exposes an order-type switcher).
  const orderTypeLocked = !!restaurant.websiteConfig?.checkoutConfig?.lock_order_type;

  // In the foodyadmin builder's footer tab, the order page is loaded in an
  // iframe (?preview=1) to preview the site-wide footer. Accept draft sections
  // from the editor parent and feed them to <SiteFooter> so footer edits show
  // live, mirroring RestaurantLanding's preview wiring.
  const footerPreviewActive = usePreviewMode();
  // Only the footer tab forces the footer open. Every other preview obeys the
  // page's own footer mode, so "Masqué" is truthful in the builder.
  const footerPreviewForced = useForceFooterPreview();
  const [footerOverride, setFooterOverride] = useState<WebsiteSection[] | null>(null);
  useEffect(() => {
    if (footerPreviewActive) postEditorReady();
  }, [footerPreviewActive]);
  useEffect(() => {
    function onDraft(e: MessageEvent) {
      if (e.data?.type === "foody-draft-state" && e.data.state?.sections) {
        setFooterOverride(e.data.state.sections.map(mapAdminSection));
      }
    }
    window.addEventListener("message", onDraft);
    return () => window.removeEventListener("message", onDraft);
  }, []);

  // Builder-authored marketing sections for the order page (page slug "order"),
  // rendered above the menu. Reuses the footer preview override so draft edits
  // live-preview without a second message listener.
  const canonicalPageSlug = pageSlug ?? "order";
  const orderPageSections = footerOverride
    ? footerOverride.filter((section) => section.page === canonicalPageSlug)
    : pageSections ??
      (restaurant.websiteSections ?? []).filter(
        (section) => section.page === canonicalPageSlug,
      );
  const canonicalFooterSections = pageSections?.some(
    (section) => section.sectionType === "footer",
  )
    ? pageSections
    : undefined;
  const discoverySections = orderDiscoverySections(orderPageSections);
  const standardOrderPageSections = orderPageSections.filter(
    (section) => section.sectionType !== "order_discovery",
  );

  // Check if restaurant is open for current order type. Batch (scheduled bulk
  // order) mode bypasses regular hours for pickup/delivery — orders flow into
  // the next fulfillment batch and the cutoff is enforced at checkout.
  const currentAvailability = checkRestaurantAvailability(
    restaurant,
    orderType
  );

  // A website customer may build a scheduled order after selecting a server-provided slot.
  const isRestaurantOpen =
    ((currentAvailability.isOpen || (isWebsiteOrder && !!schedulingIntent) ||
      (browsingWithoutService && (rules.canChooseTime || rules.modes.some(mode => checkRestaurantAvailability(restaurant, mode).isOpen))))) &&
    !restaurant.rushMode &&
    !restaurant.ordersPaused;

  useEffect(() => {
    setContext(restaurantId, menu.currency);
  }, [restaurantId, menu.currency, setContext]);

  // Stable ref for handleGroupClick — lets earlier-declared callbacks
  // (startCombo) call it without running into block-scope ordering issues.
  const groupClickRef = useRef<(id: string) => void>(() => {});

  // Combo state — browse-to-build mode
  const [activeCombo, setActiveCombo] = useState<ComboMenu | null>(null);
  // Entry-modal state — every combo tap opens the unified details modal first
  // (hero image + description). Fixed combos add straight to cart from there;
  // custom combos launch the menu-walking step drawer via startCombo.
  const [detailsCombo, setDetailsCombo] = useState<ComboMenu | null>(null);
  const [comboStepIdx, setComboStepIdx] = useState(0);
  // Aggregated combo builder: ONE selections array for the whole batch, and a
  // multiplier N that scales every step's required pick count. The guest fills
  // one pass ("Salads 0/9" for a 3-pick step at N=3); at finalize the picks are
  // split into N per-combo arrays (splitComboBatch) and stored on one cart line.
  const [comboSelections, setComboSelections] = useState<ComboCartSelection[]>([]);
  // How many of this combo the guest is building in one aggregated batch.
  const [comboMultiplier, setComboMultiplier] = useState(1);
  const [comboProgressHeight, setComboProgressHeight] = useState(0);
  // When true, the auto-advance effect skips one cycle (user manually tapped a step pill)
  const manualStepNav = useRef(false);

  // -- Combo mode helpers --
  const isComboMode = activeCombo !== null;

  /** Set of MenuItem.id strings eligible for the CURRENT combo step */
  const comboEligibleIds = useMemo<Set<string>>(() => {
    if (!activeCombo) return new Set();
    const step = activeCombo.steps[comboStepIdx];
    if (!step) return new Set();
    return new Set(step.items.map((si) => String(si.menuItemId)));
  }, [activeCombo, comboStepIdx]);

  /** MenuItem.id strings the CURRENT step offers but that are out of stock.
   *  The server stamps each step entry with its own state, pinned size included,
   *  so a salad whose 250g pool is empty lands here even though the salad itself
   *  still has 500g on the carte. */
  const comboSoldOutIds = useMemo<Set<string>>(
    () => soldOutStepItemIds(activeCombo?.steps[comboStepIdx]),
    [activeCombo, comboStepIdx]
  );

  /** Map of MenuItem.id → pick count for the CURRENT step */
  const comboPicksByItem = useMemo<Map<string, number>>(() => {
    const m = new Map<string, number>();
    if (!activeCombo) return m;
    const step = activeCombo.steps[comboStepIdx];
    if (!step) return m;
    comboSelections
      .filter((s) => s.stepId === step.id)
      .forEach((s) => m.set(String(s.menuItemId), (m.get(String(s.menuItemId)) || 0) + s.quantity));
    return m;
  }, [activeCombo, comboStepIdx, comboSelections]);

  /** Set of MenuItem.id strings reachable through the regular browse-to-build
   *  flow. Items in this set render as cards in the menu grid; items outside
   *  it are 'off-carte' for the combo wizard and need their own selection
   *  surface (the "Also in this step" row on the progress bar). */

  /** Step items for the CURRENT step that aren't reachable through the menu
   *  grid. Currently empty: the admin UI flags items off-carte with the explicit
   *  warning "N'apparaîtront à aucun client", which is a customer-facing
   *  contract — surfacing those items here would contradict it. Re-enable per
   *  item once the server distinguishes "off-carte by exclusion" from
   *  "intentionally combo-include-anyway" with a positive flag. */
  const offCarteStepItems = useMemo(() => [] as never[], []);

  const startCombo = useCallback((combo: ComboMenu, quantity: number) => {
    const n = clampComboQuantity(quantity);
    const startIdx = firstChoiceStepIdx(combo);

    setActiveCombo(combo);
    setComboMultiplier(n);
    setComboStepIdx(startIdx);
    setComboSelections(initialBatchSelections(combo, n));

    // The website catalogue owns its anchors and sticky navigation measurement.
    if (isWebsiteOrder) return;

    // Scroll to the group of the start step's eligible items.
    const startStep = combo.steps[startIdx];
    if (startStep && startStep.items.length > 0) {
      const eligibleIds = new Set(startStep.items.map((si) => String(si.menuItemId)));
      const catCounts = new Map<string, number>();
      for (const item of menu.items) {
        if (eligibleIds.has(item.id)) {
          catCounts.set(item.groupId, (catCounts.get(item.groupId) || 0) + 1);
        }
      }
      let bestCat = "";
      let bestCount = 0;
      for (const [catId, count] of catCounts) {
        if (count > bestCount) { bestCat = catId; bestCount = count; }
      }
      if (bestCat) {
        setTimeout(() => groupClickRef.current(bestCat), 100);
      }
    }
  }, [menu.items, isWebsiteOrder]);

  const cancelCombo = useCallback(() => {
    setActiveCombo(null);
    setComboStepIdx(0);
    setComboSelections([]);
    setComboMultiplier(1);
  }, []);

  // Item-fly animation: a ghost of the tapped item streaks into the live count
  // badge in the progress drawer, so the customer sees the pick register.
  const [flyGhosts, setFlyGhosts] = useState<
    Array<{ key: number; src: string; left: number; top: number; width: number; height: number; dx: number; dy: number }>
  >([]);
  const ghostKey = useRef(0);
  const flyItemToBadge = useCallback((menuItemId: number) => {
    if (typeof window === "undefined") return;
    const srcEl = document.querySelector(
      `[data-combo-item-id="${menuItemId}"] img`
    ) as HTMLImageElement | null;
    const target = document.getElementById("combo-count-target");
    if (!srcEl || !target) return;
    const s = srcEl.getBoundingClientRect();
    const tg = target.getBoundingClientRect();
    if (s.width === 0 || tg.width === 0) return;
    const key = ++ghostKey.current;
    setFlyGhosts((g) => [
      ...g,
      {
        key,
        src: srcEl.currentSrc || srcEl.src,
        left: s.left,
        top: s.top,
        width: s.width,
        height: s.height,
        dx: tg.left + tg.width / 2 - (s.left + s.width / 2),
        dy: tg.top + tg.height / 2 - (s.top + s.height / 2),
      },
    ]);
  }, []);

  // Variant picker for combo mode: when an item has options, show a quick picker
  const [comboVariantPicker, setComboVariantPicker] = useState<{
    item: MenuItem;
    stepItem: { menuItemId: number; optionId?: number | null; priceDelta: number };
    stepItems: Array<{ menuItemId: number; optionId?: number | null; priceDelta: number }>;
    stepId: number;
    stepName: string;
  } | null>(null);

  const addComboSelectionWithVariant = useCallback(
    (stepId: number, stepName: string, menuItemId: number, priceDelta: number,
     displayName: string, optionId: number | null, size?: { id: number; sizeId?: number; name: string }) => {
      const stepTotalPicks = comboSelections
        .filter((s) => s.stepId === stepId)
        .reduce((sum, s) => sum + s.quantity, 0);
      const step = activeCombo?.steps.find((s) => s.id === stepId);
      if (step && stepTotalPicks >= step.maxPicks * comboMultiplier) return;

      if (step?.variantRules?.length) {
        const rule = size && step.variantRules.find(row => matchesComboSize(row, size));
        if (!rule) return;
        if (rule.maxPicks > 0) {
          const usedAtSize = batchStepSizePicks(comboSelections, stepId, rule.variantLabel, rule.sizeId);
          if (usedAtSize >= rule.maxPicks * comboMultiplier) return;
        }
      }

      // Per-item cap: an item may be picked at most N times in the step
      // (across sizes) — an itemLimits override wins over the step default.
      if (step) {
        const perItemCap = effectivePerItemCap(step, menuItemId);
        if (perItemCap > 0) {
          const usedForItem = comboSelections
            .filter((s) => s.stepId === stepId && s.menuItemId === menuItemId)
            .reduce((sum, s) => sum + s.quantity, 0);
          if (usedForItem >= perItemCap * comboMultiplier) return;
        }
      }

      // Fly a ghost of the tapped item into the count badge.
      flyItemToBadge(menuItemId);

      setComboSelections((prev) => {
        const matchKey = (s: typeof prev[0]) =>
          s.stepId === stepId && s.menuItemId === menuItemId && (s.optionId ?? null) === optionId;
        const existing = prev.find(matchKey);
        if (existing) {
          return prev.map((s) => matchKey(s) ? { ...s, quantity: s.quantity + 1 } : s);
        }
        return [
          ...prev,
          {
            stepId,
            stepName,
            menuItemId,
            menuItemName: displayName,
            optionId,
            optionName: size?.name,
            sizeId: size?.sizeId,
            quantity: 1,
            priceDelta,
          },
        ];
      });
    },
    [activeCombo, comboMultiplier, comboSelections, flyItemToBadge, setComboSelections]
  );

  const handleComboItemTap = useCallback(
    (item: MenuItem) => {
      if (!activeCombo) return;
      const step = activeCombo.steps[comboStepIdx];
      if (!step) return;

      // Find ALL step items for this menu item (there may be multiple with
      // different optionIds), keeping only the ones still in stock — a salad
      // offered in 250g and 500g stays tappable on its remaining size.
      const matchingStepItems = step.items.filter(
        (si) => String(si.menuItemId) === item.id && !isStepItemSoldOut(si)
      );
      if (matchingStepItems.length === 0) return;

      // Gather all item options for name resolution
      const allItemOpts = (item.optionSets ?? []).filter(os => os.selectionRole !== "identity").flatMap((os) => os.options ?? []).filter((o) => o.isActive);

      // If only one step item and it has a specific optionId → add directly (no picker needed)
      if (matchingStepItems.length === 1 && matchingStepItems[0].optionId) {
        const si = matchingStepItems[0];
        const opt = allItemOpts.find((o) => o.id === si.optionId);
        const displayName = opt ? `${item.name} - ${opt.name}` : item.name;
        addComboSelectionWithVariant(step.id, step.name, si.menuItemId, si.priceDelta, displayName, si.optionId!, opt);
        return;
      }

      // If only one step item with no optionId and item has no options → add directly
      if (matchingStepItems.length === 1 && !matchingStepItems[0].optionId && allItemOpts.length === 0) {
        const si = matchingStepItems[0];
        addComboSelectionWithVariant(step.id, step.name, si.menuItemId, si.priceDelta, item.name, null);
        return;
      }

      // Multiple options configured in combo step, or item has options → show picker
      setComboVariantPicker({
        item,
        stepItem: matchingStepItems[0],
        stepItems: matchingStepItems,
        stepId: step.id,
        stepName: step.name,
      });
    },
    [activeCombo, comboStepIdx, addComboSelectionWithVariant]
  );

  /** Remove one pick of an item from the current combo step */
  const handleComboItemRemove = useCallback(
    (item: MenuItem) => {
      if (!activeCombo) return;
      const step = activeCombo.steps[comboStepIdx];
      if (!step) return;

      const menuItemId = Number(item.id);
      setComboSelections((prev) => {
        const existing = prev.find(
          (s) => s.stepId === step.id && s.menuItemId === menuItemId
        );
        if (!existing) return prev;
        if (existing.quantity <= 1) {
          // Remove entirely
          return prev.filter(
            (s) => !(s.stepId === step.id && s.menuItemId === menuItemId)
          );
        }
        // Decrement
        return prev.map((s) =>
          s.stepId === step.id && s.menuItemId === menuItemId
            ? { ...s, quantity: s.quantity - 1 }
            : s
        );
      });
    },
    [activeCombo, comboStepIdx, setComboSelections]
  );

  /** Finalize the aggregated batch: split the picks into N per-combo arrays and
   *  add ONE "Combo ×N" cart line carrying the split as its order batch. */
  const completeCombo = useCallback(() => {
    if (!activeCombo) return;
    const n = comboMultiplier;
    const orderBatch = splitComboBatch(activeCombo, comboSelections, n);
    addCombo(activeCombo.id, activeCombo.name, activeCombo.price, comboSelections, n, orderBatch, (activeMenuId ?? undefined));
    cancelCombo();
  }, [activeCombo, activeMenuId, comboMultiplier, comboSelections, addCombo, cancelCombo]);

  /** Fixed combos: build the bundle once, multiply, add ONE "Combo ×N" line. */
  const addFixedCombos = useCallback(
    (comboId: number, comboName: string, comboPrice: number, selections: ComboCartSelection[], quantity: number) => {
      const n = clampComboQuantity(quantity);
      // Aggregate the fixed bundle (each selection ×n) and split it back into n copies.
      const aggregated = selections.map((s) => ({ ...s, quantity: s.quantity * n }));
      // activeCombo is null on the fixed-combo entry path (fixed combos add
      // straight from the modal, never starting the builder), so the else
      // branch (n identical copies) always runs here; the splitComboBatch
      // branch is defensive only.
      const combo: ComboMenu | null = activeCombo;
      const orderBatch = combo
        ? splitComboBatch(combo, aggregated, n)
        : Array.from({ length: n }, () => selections.map((s) => ({ ...s })));
      addCombo(comboId, comboName, comboPrice, aggregated, n, orderBatch, (activeMenuId ?? undefined));
    },
    [activeCombo, activeMenuId, addCombo],
  );

  /** Central click handler — routes to combo or item detail */
  const handleItemClick = useCallback(
    (item: MenuItem) => {
      if (isComboMode) {
        // In combo mode, only eligible items respond
        if (comboEligibleIds.has(item.id)) {
          handleComboItemTap(item);
        }
        return;
      }
      // combo_only items shouldn't open detail outside combo mode
      if (item.comboOnly) return;

      // Combo-type items → open the unified details modal first (hero image +
      // description). The modal decides fixed (add to cart) vs custom (start the
      // step drawer) internally, so every combo gets the same product-style entry.
      if (item.itemType === 'combo' && item.comboSteps && item.comboSteps.length > 0) {
        const asComboMenu: ComboMenu = {
          id: Number(item.id),
          name: item.name,
          description: item.description,
          price: item.price,
          imageUrl: item.imageUrl,
          isActive: true,
          sortOrder: 0,
          steps: item.comboSteps,
          allowQuantity: item.comboAllowQuantity,
        };
        setDetailsCombo(asComboMenu);
        return;
      }

      // Every item tap opens the detail modal — even when there are no
      // modifiers or variants. The customer sees the big image and full
      // description, then commits via the modal's "Add to cart" button.
      setSelectedItem(item);
    },
    [isComboMode, comboEligibleIds, handleComboItemTap]
  );

  const websiteEntries = useMemo(() => {
    if (!isWebsiteOrder || isPreview || !websiteOrderingOpen || browsingWithoutService || choosingService || isComboMode ||
      (routeCalendar && !schedulingIntent) || menuQuery.isError) return entries;
    return preparedMenus(entries, {
      service: orderType,
      scheduledFor: schedulingIntent?.scheduledFor,
      immediate: !restaurant.preordersOnly && currentAvailability.isOpen && !routeCalendar && !dateOnly,
      deliveryAllowed: !!deliveryAvailability.data?.deliverable && !deliveryAvailability.isError,
      slots: preparedSlots,
    });
  }, [isWebsiteOrder, isPreview, websiteOrderingOpen, browsingWithoutService, choosingService, isComboMode, routeCalendar, schedulingIntent, menuQuery.isError, entries, orderType, restaurant.preordersOnly, currentAvailability.isOpen, dateOnly, deliveryAvailability.data?.deliverable, deliveryAvailability.isError, preparedSlots]);

  const activeMenuGroups = useMemo(() => {
    if (!menu.menus?.length) return menu.categories;
    if (!activeEntry) return [];
    return activeEntry.groups;
  }, [menu.categories, menu.menus, activeEntry]);

  const activeMenuItems = useMemo(() => {
    if (!menu.menus?.length) return menu.items;
    if (!activeEntry) return [];
    return activeEntry.items;
  }, [menu.items, menu.menus, activeEntry]);

  // The exact ids the guest can see right now — sent to the AI assistant as a
  // hard allowlist so it can only ever suggest/order from the active carte.
  const visibleItemIds = useMemo(
    () => activeMenuItems.map((i) => Number(i.id)).filter((n) => Number.isFinite(n)),
    [activeMenuItems]
  );

  const [activeGroup, setActiveGroup] = useState<string>("");
  const [selectedItem, setSelectedItem] = useState<MenuItem | null>(null);
  const interactivePreview = useRef(false);
  useEffect(() => {
    if (!builderPreview || !isWebsiteOrder) return;
    const syncOrderPreview = () => {
      const isInteractive = document.documentElement.dataset.websiteEditor === "preview";
      const enteringPreview = isInteractive && !interactivePreview.current;
      interactivePreview.current = isInteractive;
      if (!isInteractive || enteringPreview) setPreviewBrowsing(false);
      const dialog = document.documentElement.dataset.websiteOrderDialog;
      const service = dialog === "pickup" || dialog === "delivery" ? dialog : null;
      const entryPreview = dialog === "entry" || service !== null;
      setPreviewEntry(isInteractive ? serviceFirst : entryPreview);
      if (isInteractive) {
        if (enteringPreview) setPreviewService(null);
        if (enteringPreview && serviceFirst) {
          setPreviewWebsiteSelection(undefined);
          setWebsiteEntryOpen(false);
        } else if (enteringPreview && promptOnEntry) {
          setPreviewWebsiteSelection(undefined);
          setWebsiteEntryOpen(true);
        }
        return;
      }
      if (entryPreview || dialog === "fulfillment") setPreviewWebsiteSelection(undefined);
      setPreviewService(service);
      setOrderDetailsOpen(false);
      setWebsiteEntryOpen(dialog === "fulfillment");
      setSelectedItem(dialog === "item" ? websiteOrderMenus(entries).flatMap(menu => menu.groups.flatMap(group => group.items))[0] ?? null : null);
    };
    syncOrderPreview();
    window.addEventListener("foody:website-order-preview", syncOrderPreview);
    return () => window.removeEventListener("foody:website-order-preview", syncOrderPreview);
  }, [builderPreview, isWebsiteOrder, entries, serviceFirst, promptOnEntry]);
  useEffect(() => {
    const itemId = searchParams.get("item");
    if (!itemId) return;
    if (!menu.menus?.length) {
      const found = menu.items.find((i) => i.id === itemId);
      if (found) setSelectedItem(found);
      return;
    }
    const entry = entries.find((m) => m.items.some((i) => i.id === itemId));
    if (!entry) return;
    selectEntry(entry.entryKey);
    setSelectedItem(entry.items.find((i) => i.id === itemId) ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiNudgeOpen, setAiNudgeOpen] = useState(false);
  const [openAssistantAfterService, setOpenAssistantAfterService] = useState(false);
  const [assistantPicker, setAssistantPicker] = useState<{ quantity: number; link?: CartLine["assistantPairing"] } | null>(null);
  const cartFromAssistant = useRef(false);
  const aiNudgedRef = useRef(false);
  const aiOpenRef = useRef(false);
  useEffect(() => {
    if (!isPreview) startOrderingJourney(restaurantId, orderType);
  }, [isPreview, restaurantId, orderType]);
  useEffect(() => {
    aiOpenRef.current = aiOpen;
  }, [aiOpen]);

  // Show the menu invitation immediately or
  // after a delay (only if the cart is still empty), per restaurant settings.
  useEffect(() => {
    if (!restaurant.aiAssistantEnabled || isPreview) return;
    const trigger = restaurant.aiAssistantTrigger ?? "manual";
    if (trigger === "manual") return;

    const key = `foody-ai-nudged-${restaurantId}`;
    try {
      if (sessionStorage.getItem(key)) return;
    } catch {
      // sessionStorage unavailable — fall through, the ref still guards re-fires
    }

    const fire = () => {
      if (aiNudgedRef.current || aiOpenRef.current) return;
      if (useCartStore.getState().lines.length > 0) return; // guest already started
      aiNudgedRef.current = true;
      try {
        sessionStorage.setItem(key, "1");
      } catch {
        /* ignore */
      }
      setAiNudgeOpen(true);
    };

    const delayMs =
      trigger === "delay" ? Math.max(0, restaurant.aiAssistantTriggerDelay ?? 45) * 1000 : 600;
    const id = window.setTimeout(fire, delayMs);
    return () => window.clearTimeout(id);
  }, [
    restaurant.aiAssistantEnabled,
    restaurant.aiAssistantTrigger,
    restaurant.aiAssistantTriggerDelay,
    restaurantId,
    isPreview,
  ]);
  const [searchQuery, setSearchQuery] = useState("");
  const [isScrolling, setIsScrolling] = useState(false);
  const [justAddedId, setJustAddedId] = useState<string | number | null>(null);

  const selectEntry = useCallback((entryKey: string) => {
    setActiveEntryKey(entryKey);
    setActiveGroup("");
    setSearchQuery("");
  }, [setActiveEntryKey]);

  // Auto-clear the "just added" flash after animation completes
  useEffect(() => {
    if (justAddedId == null) return;
    const t = setTimeout(() => setJustAddedId(null), 1200);
    return () => clearTimeout(t);
  }, [justAddedId]);

  // Refs for group sections
  const sectionRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const observerRef = useRef<IntersectionObserver | null>(null);

  // The page pins exactly one element at the top: a host holding the carte tabs
  // and the category tabs. One host means the two bars can never disagree on an
  // offset, and its measured bottom edge is the single number every "clear the
  // sticky header" calculation uses (scroll-to-group, the scroll spy, and the
  // anchors' scroll margin), instead of the three hardcoded ones it replaces.
  const chromeRef = useRef<HTMLDivElement>(null);
  const chromeHeight = useElementHeight(chromeRef);
  const { stuck: chromeStuck, offset: chromeTop } = useStuck(chromeRef);
  const mobileOrderHeaderRef = useRef<HTMLElement>(null);
  const mobileOrderHeaderHeight = useElementHeight(mobileOrderHeaderRef);
  // How much of the viewport top the pinned chrome covers, plus a little air so
  // a section title never sits flush against the tabs.
  const chromeOffset = chromeTop + chromeHeight + 12;

  const itemsByGroup = useMemo(
    () =>
      activeMenuItems.reduce<Record<string, MenuItem[]>>((acc, item) => {
        acc[item.groupId] = acc[item.groupId] ? [...acc[item.groupId], item] : [item];
        return acc;
      }, {}),
    [activeMenuItems]
  );

  // Filter items based on search. Match against both the source name/description
  // and the localized values, so a Hebrew-speaking guest typing in Hebrew finds
  // items even when the source language is English (and vice versa).
  const filteredItems = useMemo(() => {
    if (!searchQuery) return null;
    const query = searchQuery.toLowerCase();
    return activeMenuItems.filter((item) => {
      const localizedName = tField(item, "name", locale).toLowerCase();
      const localizedDesc = tField(item, "description", locale).toLowerCase();
      return (
        item.name.toLowerCase().includes(query) ||
        item.description?.toLowerCase().includes(query) ||
        localizedName.includes(query) ||
        localizedDesc.includes(query)
      );
    });
  }, [activeMenuItems, searchQuery, locale]);

  // Set up section ref
  const setSectionRef = useCallback((id: string, el: HTMLDivElement | null) => {
    if (el) {
      sectionRefs.current.set(id, el);
    } else {
      sectionRefs.current.delete(id);
    }
  }, []);

  // Handle group click - scroll to section
  const handleGroupClick = useCallback((groupId: string) => {
    setIsScrolling(true);
    setActiveGroup(groupId);
    setSearchQuery("");

    const section = sectionRefs.current.get(groupId);
    if (section) {
      const elementPosition = section.getBoundingClientRect().top;
      const offsetPosition = elementPosition + window.pageYOffset - chromeOffset;

      window.scrollTo({
        top: offsetPosition,
        behavior: "smooth"
      });

      // Reset scrolling flag after animation
      setTimeout(() => setIsScrolling(false), 800);
    }
  }, [chromeOffset]);
  groupClickRef.current = handleGroupClick;

  /**
   * Given a combo step index, find the group with the most eligible items
   * and scroll to it. Used by both manual step-tap and auto-advance.
   */
  const scrollToStepGroup = useCallback(
    (idx: number) => {
      if (!activeCombo || isWebsiteOrder) return;
      const step = activeCombo.steps[idx];
      if (!step || step.items.length === 0) return;

      const eligibleIds = new Set(step.items.map((si) => String(si.menuItemId)));
      const catCounts = new Map<string, number>();
      for (const item of menu.items) {
        if (eligibleIds.has(item.id)) {
          catCounts.set(item.groupId, (catCounts.get(item.groupId) || 0) + 1);
        }
      }
      if (catCounts.size === 0) return;
      let bestCat = "";
      let bestCount = 0;
      for (const [catId, count] of catCounts) {
        if (count > bestCount) {
          bestCat = catId;
          bestCount = count;
        }
      }
      if (bestCat) {
        setTimeout(() => handleGroupClick(bestCat), 50);
      }
    },
    [activeCombo, menu.items, handleGroupClick, isWebsiteOrder]
  );

  /** Switch to a combo step and scroll to its group */
  const handleComboStepTap = useCallback(
    (idx: number) => {
      manualStepNav.current = true;
      setComboStepIdx(idx);
      scrollToStepGroup(idx);
    },
    [scrollToStepGroup]
  );

  /**
   * Auto-advance: when the current combo step is full, move to the next step
   * after a short delay. Uses useEffect so it always sees fresh state
   * (avoids stale-closure bugs with setTimeout inside callbacks).
   */
  useEffect(() => {
    // Skip auto-advance when the user manually navigated to a completed step
    // (e.g. tapping step 1 pill to edit picks). Reset the flag for next cycle.
    if (manualStepNav.current) {
      manualStepNav.current = false;
      return;
    }
    if (!activeCombo) return;
    const step = activeCombo.steps[comboStepIdx];
    if (!step) return;

    const picks = comboSelections
      .filter((s) => s.stepId === step.id)
      .reduce((sum, s) => sum + s.quantity, 0);

    if (picks >= step.maxPicks * comboMultiplier) {
      const nextIdx = comboStepIdx + 1;
      if (nextIdx < activeCombo.steps.length) {
        const timer = setTimeout(() => {
          setComboStepIdx(nextIdx);
          scrollToStepGroup(nextIdx);
        }, 350);
        return () => clearTimeout(timer);
      }
    }
  }, [activeCombo, comboStepIdx, comboSelections, comboMultiplier, scrollToStepGroup]);

  // Categories with items (filter empty categories)
  const groupsWithItems = useMemo(() => {
    return activeMenuGroups.filter((g) => (itemsByGroup[g.id]?.length ?? 0) > 0);
  }, [activeMenuGroups, itemsByGroup]);
  const discoveryPlacements = useMemo(() => {
    const visibleGroupIds = groupsWithItems.map((group) => String(group.id));
    return discoverySections.map((section) => ({
      section,
      placement: orderDiscoveryPlacement(section, visibleGroupIds),
    }));
  }, [discoverySections, groupsWithItems]);
  const resolvedCategoryNavigation = normalizeCategoryNavigation(
    categoryNavigation,
  );
  const useSidebarNavigation = usesCategorySidebar(
    resolvedCategoryNavigation,
    groupsWithItems.length,
  );
  const sidebarOnLeft = isCategorySidebarOnLeft(
    resolvedCategoryNavigation.side,
    direction,
  );

  // Set up intersection observer for scroll-based group selection
  useEffect(() => {
    if (searchQuery) return; // Don't observe when searching

    const options = {
      root: null,
      // Discount the band the pinned chrome covers, so the group the spy calls
      // active is the one actually visible below it.
      rootMargin: `-${Math.round(chromeOffset)}px 0px -60% 0px`,
      threshold: 0
    };

    observerRef.current = new IntersectionObserver((entries) => {
      if (isScrolling) return; // Don't update during programmatic scroll

      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          const id = entry.target.getAttribute("data-group-id");
          if (id) {
            setActiveGroup(id);
          }
        }
      });
    }, options);

    // Observe all sections
    sectionRefs.current.forEach((el) => {
      observerRef.current?.observe(el);
    });

    return () => {
      observerRef.current?.disconnect();
    };
  }, [searchQuery, isScrolling, groupsWithItems, chromeOffset]);

  const handleAddToCart = (
    item: MenuItem,
    quantity: number,
    note?: string,
    modifiers?: MenuItem["modifiers"],
    selectedVariantId?: number,
    selectedVariantName?: string,
    selectedVariantPrice?: number,
    selectedVariantNote?: string,
    optionSelections?: import("@/lib/types").OptionSelection[],
  ) => {
    const priorLines = useCartStore.getState().lines;
    addItem(item, quantity, note, modifiers, selectedVariantId, selectedVariantName, selectedVariantPrice, selectedVariantNote, optionSelections, (item.groupId === IMMEDIATE_GROUP_ID) ? undefined : activeMenuId ?? undefined, assistantPicker?.link);
    if (item.preparedFor && !schedulingIntent && orderType !== "dine_in" && useCartStore.getState().lines !== priorLines &&
        (restaurant.preordersOnly || !currentAvailability.isOpen || item.preparedFor !== item.preparedOffer?.today || dateOnly)) {
      const slot = preparedSlots?.[item.preparedFor]?.[0];
      if (slot) {
        const next = { scheduledFor:item.preparedFor, selectedSlot:slot };
        setSchedulingIntent(next);
        selectWebsiteOrder(restaurantId, {...websiteSelection,orderType,schedulingIntent:next});
      }
    }
    if (assistantPicker?.link && useCartStore.getState().lines !== priorLines) reportAssistantMetric("accepted", orderType);
    setJustAddedId(item.id);
  };

  // Direct dine-in order (no prepayment) — skip checkout entirely
  const isDineInNoPrepay = isDineIn && !restaurant.requireDineInPrepayment;
  const [isPlacingOrder, setIsPlacingOrder] = useState(false);
  // Confirm just succeeded — drives the cart-to-table fly animation and the
  // brief in-drawer success state. Increments per confirm so the SessionBar
  // replays the motion each time.
  const [confirmedTick, setConfirmedTick] = useState(0);
  const [cartSuccess, setCartSuccess] = useState(false);

  const placeOrderDirect = async () => {
    if (isPreview) return; // view-only preview: never place a real order
    if (isPlacingOrder || lines.length === 0) return;
    setIsPlacingOrder(true);
    try {
      const { guestId, guestName } = useTableSession.getState();
      const payload: OrderPayload = {
        restaurantId,
        tableId,
        sessionId,
        guestId: guestId || undefined,
        guestName: guestName || undefined,
        orderType: "dine_in",
        customerName: guestName || undefined,
        items: lines.filter((l) => !l.comboId).map((line) => ({
          itemId: line.item.id,
          sourceMenuId:line.sourceMenuId,
          quantity: line.quantity,
          note: line.note,
          selectedVariantId: line.selectedVariantId,
          selectedVariantNote: line.selectedVariantNote,
          optionSelections: line.optionSelections,
          modifiers: line.modifiers?.map((m) => ({ modifierId: m.catalogModifierId ?? m.id, selectionIndex: m.selectionIndex, applied: true, note: m.note })),
        })),
        combos: lines.filter((l) => l.comboId && l.comboSelections).map((line) => ({
          comboItemId: line.comboId!,
          sourceMenuId:line.sourceMenuId,
          selections: line.comboSelections!.map((sel) => ({
            stepId: sel.stepId,
            menuItemId: sel.menuItemId,
            optionId: sel.optionId,
            quantity: sel.quantity,
            notes: sel.notes,
          })),
        })),
        paymentMethod: "pay_later",
        paymentRequired: false,
      };

      await createOrder(payload);

      // Refresh table session so other guests see the new order
      if (sessionId) {
        await useTableSession.getState().refreshOrders();
      }

      // Choreographed handoff:
      //  0ms    — show "Sent to kitchen" in the drawer (success state)
      //  1100ms — start closing the drawer AND trigger the fly animation on
      //           the SessionBar (drawer slides down, revealing the bar; the
      //           cart side is still visible since we haven't cleared yet)
      //  2000ms — fly is done, clear the cart so the cart side collapses and
      //           the table pill takes full width with the new order count.
      setCartSuccess(true);
      setTimeout(() => {
        setCartOpen(false);
        setCartSuccess(false);
        setConfirmedTick((n) => n + 1);
        setTimeout(() => {
          useCartStore.getState().clear();
        }, 900);
      }, 1100);
    } catch (err: any) {
      alert(err?.message || "Failed to place order");
    } finally {
      setIsPlacingOrder(false);
    }
  };

  const hasExplicitMode = rules.modes.some(mode => mode === searchParams.get("type"));
  const choosingOnMenu = websiteDesign.entry === "menu" && rules.canChooseOnMenu && !websiteSelection && !hasExplicitMode;
  const startCheckout = () => {
    if (isPreview) return; // view-only preview: checkout is disabled
    // Continuing from the mini-cart ends the assistant visit. A later click in the cart must not reopen it.
    cartFromAssistant.current = false;
    setCartOpen(false);
    const checkoutParams = new URLSearchParams({
      restaurantId,
      orderType,
      pageSlug: canonicalPageSlug,
      ...(lockedMode && { service: lockedMode }),
      ...((browsing || (choosingOnMenu && rules.canChooseMode)) && { browse: "1" }),
      ...(tableId && { tableId }),
      ...(sessionId && { sessionId }),
      ...(schedulingIntent && {
        isScheduled: "true",
        scheduledFor: schedulingIntent.scheduledFor,
        scheduledPickupWindowStart: schedulingIntent.selectedSlot.start,
        scheduledPickupWindowEnd: schedulingIntent.selectedSlot.end,
      }),
    });
    const href = `/order/${isWebsiteOrder ? "cart" : "checkout"}?${checkoutParams.toString()}`;
    if (isWebsiteOrder && openLocalCart?.(href)) return;
    router.push(href, { scroll: !isWebsiteOrder });
  };

  const totalAmount = total();
  const totalItems = lines.reduce((sum, line) => sum + line.quantity, 0);
  const openCart = (event?: React.MouseEvent<HTMLElement>) => {
    event?.currentTarget.focus({ preventScroll: true });
    if (isWebsiteOrder) {
      startCheckout();
    } else {
      setCartOpen(true);
    }
  };

  const isDineInSessionActive = isDineIn && tableSession.status === "active";

  // The bottom docks (cart dock, dine-in Smart Dock) are fixed, so the document
  // ends on a spacer of their measured height. That keeps the last menu item
  // reachable and lands the footer's bottom edge exactly on the dock's top edge.
  // The reserve is held while the cart has items, because the dock also
  // unmounts for modals and the cart drawer, and collapsing the page under an
  // overlay would move the scroll position out from under the customer.
  const cartDockRef = useRef<HTMLDivElement>(null);
  usePublishHeight(cartDockRef, "--bottom-dock-h", totalItems > 0 && !isDineInSessionActive);

  // Batch (bulk) restaurants split the old combined chip in two, Wolt-style:
  // the fulfilment week reads as plain text in the hero info line ("Ouvre
  // Mercredi 22:00 …"), and the order type gets its own button. That button is
  // a normal clickable order-type selector when the type is chosen on the menu
  // (lock_order_type = false) and a non-clickable display when it's chosen at
  // checkout (lock_order_type = true). Non-batch restaurants are unaffected.
  const batchEnabled =
    !!restaurant.batchFulfillmentEnabled &&
    !!batchConfig?.enabled &&
    !!batchConfig.fulfillmentDays?.[0];
  const batchInlineMode = batchEnabled;
  // Prefix the week with "Pré-commande" so customers read this as preorder-only,
  // not "closed" (batch mode replaces normal opening hours).
  const batchDate = batchInlineMode && batchConfig
    ? formatBatchStatusInline(batchConfig, locale, t("opensAt") || "Opens")
    : undefined;
  const batchInlineStatus = batchDate !== undefined ? `${t("preOrder") || "Pre-order"} · ${batchDate}` : undefined;

  // The order-type selector shows only when the customer can pick the type on
  // the menu page. When it's locked to checkout we hide it entirely (the week
  // still shows in the info line). When shown it's always clickable — except
  // dine-in, whose chip is fixed table identity (you can't switch mode from a
  // QR scan).
  const showOrderChip = isDineIn || !orderTypeLocked;
  const modeChipTableLabel =
    isDineIn && tableSession.status === "active"
      ? tableSession.tableName ||
        (tableSession.tableCode ? `${t("table") || "Table"} ${tableSession.tableCode}` : undefined)
      : undefined;
  const modeChipOnTap =
    isDineIn ? undefined : () => setOrderDetailsOpen(true);

  const compactMobileHeader = !boutique && websiteDesign.mobileHeaderLayout === "compact" &&
    (dedicatedCatalogue || (isPreview && serviceFirst && !choosingService));
  const catalogueHeader = !boutique && (dedicatedCatalogue || compactMobileHeader);
  const showMobileOrderHeader = isWebsiteOrder && appNavigation;
  const headingMode = lockedMode ?? (compactMobileHeader && isPreview ? orderType : undefined);
  const hasSharedHeader = isWebsiteOrder && Boolean(themeConfig?.navLayout?.header);
  const hasWebsiteHeader = hasSharedHeader || catalogueHeader;
  const headerSettings = themeConfig?.navLayout?.header;
  const restaurantHeader = headerSettings?.layout === "restaurant" && hasSharedHeader;
  const separateServiceBar = boutique || appNavigation || catalogueHeader || (restaurantHeader && websiteDesign.fulfillmentPanels &&
    (!headerSettings.restaurant.info_enabled || restaurantInfoLayout(headerSettings.restaurant, rules.canChooseOnMenu) !== "modern"));
  const fulfillmentScroll = appNavigation ? "inherit"
    : websiteDesign.fulfillmentScroll ?? headerSettings?.fulfillment?.scroll ?? "inherit";
  const stickyServiceBar = fulfillmentScroll === "sticky";
  const openLocation = (event?: React.MouseEvent<HTMLElement>) => {
    setFulfillmentAnchor(event?.currentTarget ?? null);
    setWebsiteEntryOpen(true);
  };
  const changeCatalogueMode = (event?: React.MouseEvent<HTMLElement>) => {
    setEditingServiceMode(true);
    openLocation(event);
  };
  const returnToModeChoice = () => {
    if (isPreview) {
      setPreviewWebsiteSelection(undefined);
      setPreviewService(null);
      setPreviewBrowsing(false);
      setPreviewEntry(true);
      return;
    }
    const url = new URL(window.location.href);
    for (const key of ["service", "browse", "fulfillment", "item"]) url.searchParams.delete(key);
    url.hash = "";
    window.history.pushState(null, "", url);
    window.scrollTo(0, 0);
  };
  const catalogueHeading = <>
    {canOpenWebsiteFulfillment && serviceFirst && <button type="button" aria-label={websiteCopy.backToService} onClick={returnToModeChoice}>
      <ChevronLeftIcon aria-hidden="true" />
    </button>}
    <h1 style={roleTextStyle("orderCatalogueTitle", "clamp(1.625rem, 8.25vw, 2.0625rem)", "body", 800, "none", "currentColor")}>
      {headingMode === "pickup" ? websiteCopy.cataloguePickup : headingMode === "delivery" ? websiteCopy.delivery : websiteCopy.catalogueTitle}
    </h1>
  </>;
  const orderActions: NonNullable<Parameters<typeof SiteNavbar>[0]["orderActions"]> = {
    compact: catalogueHeader,
    fulfillmentScroll,
    searchPlacement: websiteDesign.headerSearchPlacement,
    hideCart: websiteDesign.hideHeaderCart,
    menu: websiteDesign.languageInMenu ? <WebsiteOrderLanguages /> : undefined,
    onInfo: websiteDesign.infoInMenu ? () => setInfoScreenOpen(true) : undefined,
    mobileCatalogue: compactMobileHeader ? {
      heading: showMobileOrderHeader ? null : <div className="website-catalogue-mobile-heading">{catalogueHeading}</div>,
      onChangeMode: canOpenWebsiteFulfillment ? changeCatalogueMode : undefined,
      onInfo: !websiteDesign.infoInMenu ? () => setInfoScreenOpen(true) : undefined,
    } : undefined,
  };
  const scheduledDate = schedulingIntent ? formatDateLabel(schedulingIntent.scheduledFor, locale) : undefined;
  const scheduledTime = dateOnly ? undefined : schedulingIntent && routeCalendar && deliveryModeForDate(routeCalendar, schedulingIntent.scheduledFor) === "restaurant"
    ? t("deliverySlotPending") : schedulingIntent?.selectedSlot.start;
  const scheduledLabel = scheduledDate ? [scheduledDate, scheduledTime].filter(Boolean).join(" · ") : undefined;
  const preorder = websiteDesign.preorderReminder && storedSchedulingIntent ? scheduledLabel : undefined;
  const openTime = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (routeCalendar || !websiteSelection && !websiteDesign.fulfillmentPanels) openLocation(event);
    else {
      setFulfillmentAnchor(event.currentTarget);
      setOrderDetailsOpen(true);
    }
  };
  const deliveryAddress = websiteSelection?.address
    ? [websiteSelection.address, websiteSelection.addressSelection?.city].filter(Boolean).join(", ") : undefined;
  const serviceTime = scheduledLabel ?? (restaurant.batchFulfillmentEnabled ? batchInlineStatus || t("preOrder")
    : restaurant.preordersOnly ? t("scheduleOrder") : cartLeadSummary?.headline || (rules.canChooseTime && !isRestaurantOpen ? t("scheduleOrder") : websiteCopy.asap));
  const showServiceControls = isWebsiteOrder && (!browsingWithoutService || boutique) && (websiteDesign.showFulfillment || headingMode) && (pickupEnabled || deliveryEnabled);
  const showSummary = boutique && showServiceControls && rules.canChooseOnMenu;
  const serviceControls = showServiceControls && !showSummary ? (
    <WebsiteServiceBar
      location={choosingOnMenu && rules.canChooseMode ? websiteCopy.chooseMode : (orderType === "delivery"
        ? deliveryAddress ? `${websiteCopy.deliveryTo} ${deliveryAddress}` : choosingOnMenu ? `${websiteCopy.delivery} · ${websiteCopy.checkAddress}` : websiteCopy.delivery
        : `${websiteCopy.pickupAt} ${restaurant.address || restaurant.name}`)}
      locationLabel={websiteCopy.change}
      time={serviceTime}
      timeLabel={websiteCopy.schedule}
      infoLabel={websiteCopy.info}
      status={!isRestaurantOpen ? restaurant.rushMode || restaurant.ordersPaused ? t("rushTitle") : t("closedTitle") : undefined}
      panels={websiteDesign.fulfillmentPanels}
      compactSummary={compactMobileHeader ? {
        location: orderType === "delivery"
          ? { lead: websiteCopy.addressField, detail: deliveryAddress }
          : { lead: restaurant.name, detail: restaurant.address !== restaurant.name ? restaurant.address : undefined },
        time: scheduledDate ? { lead: scheduledDate, detail: scheduledTime } : undefined,
      } : undefined}
      preorder={preorder ? websiteCopy.preorderReminder : undefined}
      onLocation={canOpenWebsiteFulfillment && rules.canChooseOnMenu && rules.canChooseLocation ? openLocation : undefined}
      onTime={canOpenWebsiteFulfillment && (routeCalendar ? routeCalendar.delivery_mode === "customer" : rules.canChooseOnMenu && rules.canChooseTime) ? openTime : undefined}
      onInfo={!websiteDesign.infoInMenu || !hasWebsiteHeader || appNavigation ? () => setInfoScreenOpen(true) : undefined}
    />
  ) : undefined;
  const sharedOrderCover = !restaurantHeader && hasWebsiteHeader && headerSettings?.background?.mode === "transparent";
  const catalogueColors = compactMobileHeader && websiteDesign.mobileHeaderColorStyle !== "default"
    ? resolveSiteColorStyle(themeConfig?.customPalette, websiteDesign.mobileHeaderColorStyle) : undefined;
  const headerColors = compactMobileHeader && headerSettings
    ? resolveSiteColorStyle(themeConfig?.customPalette, headerSettings.color_style) : undefined;
  const headerBackground = headerSettings?.background?.mode === "color" ? headerSettings.background.color : undefined;
  const catalogueBackground = catalogueColors?.background || headerBackground || headerColors?.background || themeConfig?.navbarColor;
  const orderHeroStyle = {
    "--order-banner-height": !websiteDesign.showBanner ? "0px" : websiteDesign.bannerHeight === "small" ? "240px" : websiteDesign.bannerHeight === "large" ? "520px" : "360px",
    // The category bar and its anchors share the live height of the installed app's title.
    ...(showMobileOrderHeader ? { "--nav-sticky-h": `${isDatePreview ? 0 : mobileOrderHeaderHeight}px` } : {}),
    ...(compactMobileHeader ? {
      "--catalogue-background": catalogueBackground || "var(--order-journey-accent)",
      "--catalogue-ink": catalogueColors?.title || (catalogueBackground ? contrastInk(catalogueBackground) : "var(--text)"),
      "--catalogue-field-background": catalogueColors?.menu?.card_background || "var(--surface)",
      "--catalogue-field-ink": catalogueColors?.menu?.card_title || "var(--text)",
    } : undefined),
  } as React.CSSProperties;
  const startAssistant = () => {
    setAiNudgeOpen(false);
    if (browsingWithoutService && canOpenWebsiteFulfillment) {
      setOpenAssistantAfterService(true);
      changeCatalogueMode();
    } else {
      setAiOpen(true);
    }
  };
  const closeFulfillment = () => {
    setOpenAssistantAfterService(false);
    setWebsiteEntryOpen(false);
    setEditingServiceMode(false);
    setFulfillmentAnchor(null);
    if (!pendingService) return;
    if (isPreview) setPreviewService(null);
    else if (window.history.state?.foodyServiceStep === canonicalPageSlug) window.history.back();
    else {
      const url = new URL(window.location.href);
      url.searchParams.delete("fulfillment");
      window.history.replaceState(null, "", url);
      window.scrollTo(0, 0);
    }
  };
  const browseMenu = () => {
    if (isPreview) {
      setPreviewBrowsing(true);
      return;
    }
    const url = new URL(window.location.href);
    url.searchParams.delete("fulfillment");
    url.searchParams.delete("service");
    url.searchParams.set("browse", "1");
    window.history.pushState(null, "", url);
    window.scrollTo(0, 0);
  };
  const chooseService = (mode: WebsiteOrderSelection["orderType"]) => {
    if (isPreview) setPreviewService(mode);
    else {
      const url = new URL(window.location.href);
      url.searchParams.delete("service");
      url.searchParams.set("fulfillment", mode);
      window.history.pushState({ foodyServiceStep: canonicalPageSlug }, "", url);
      window.scrollTo(0, 0);
    }
  };
  const fulfillmentMode = pendingService ?? lockedMode ?? (orderType === "delivery" ? "delivery" : "pickup");
  const fixedServiceMode = pendingService ?? (editingServiceMode ? undefined : lockedMode);
  const fulfillmentSurface = pendingService ?? "edit";
  const fulfillmentKey = isPreview
    ? `${fulfillmentSurface}:${restaurant.websiteConfig?.checkoutConfig?.offer_sign_in !== false}`
    : fulfillmentSurface;
  const fulfillmentDialog = isWebsiteOrder && <WebsiteFulfillmentDialog
    key={fulfillmentKey} step={pendingService !== null}
    preview={isPreview} accountAccess={!isPreview}
    arrival={promptOnEntry && !fulfillmentAnchor && !websiteSelection}
    open={(choosingService ? pendingService !== null : websiteEntryOpen) && canOpenWebsiteFulfillment && rules.canChooseOnMenu}
    restaurant={restaurant} design={websiteDesign} fixedMode={fixedServiceMode} skipIntro={editingServiceMode}
    anchor={websiteDesign.fulfillmentPanels ? fulfillmentAnchor : null} editing={!choosingService && !!websiteSelection && websiteDesign.fulfillmentPanels}
    selection={browsingWithoutService || pendingService && pendingService !== websiteSelection?.orderType
      ? { orderType: fulfillmentMode }
      : { orderType: fulfillmentMode, address: websiteSelection?.address, addressSelection: websiteSelection?.addressSelection, schedulingIntent }}
    cartItems={fulfillmentItems}
    pickupDates={pickupDates}
    onClose={closeFulfillment}
    onInfo={() => { if (!pendingService) closeFulfillment(); setInfoScreenOpen(true); }}
    onConfirm={value => {
      if (fixedServiceMode && value.orderType !== fixedServiceMode) return;
      const selection = pendingService || dedicatedCatalogue ? { ...value, cataloguePage: canonicalPageSlug } : value;
      setOrderType(value.orderType);
      setSchedulingIntent(value.schedulingIntent ?? null);
      setScheduleAdjusted(false);
      if (isPreview) {
        setPreviewService(null);
        setPreviewWebsiteSelection(selection);
      } else {
        selectWebsiteOrder(restaurantId, selection);
        if (openAssistantAfterService) {
          setOpenAssistantAfterService(false);
          setAiOpen(true);
        }
        if (pendingService || editingServiceMode) {
          const url = new URL(window.location.href);
          url.searchParams.delete("fulfillment");
          url.searchParams.set("service", value.orderType);
          window.history.replaceState(null, "", url);
          if (pendingService) window.scrollTo(0, 0);
        }
      }
    }}
  />;
  const needsMode = rules.canChooseMode && !websiteSelection && (browsingWithoutService || !hasExplicitMode);
  const fulfillmentDate = locale === "fr" ? batchDate?.replace(/\b1 (?=[a-zéû])/, "1ᵉʳ ") : batchDate;
  const preorderDate = fulfillmentDate && (batchConfig?.orderingOpen || batchConfig?.orderingMode === "manual")
    ? `${websiteCopy.preorderFor} ${locale === "fr" ? fulfillmentDate.toLowerCase() : fulfillmentDate}`
    : batchInlineStatus;
  const serviceTitle = needsMode ? (fulfillmentDate ? t("preOrder") : websiteCopy.chooseService) : orderType === "delivery" ? websiteCopy.delivery : websiteCopy.pickup;
  const serviceAction = needsMode ? websiteCopy.chooseMode : orderType === "delivery"
    ? deliveryAddress ? websiteCopy.verifiedAddress : websiteCopy.checkAddress
    : websiteCopy.pickupAt + " " + (restaurant.address || restaurant.name);
  const headerFulfillment = showSummary ? (
    <button type="button" className="boutique-service website-service-location"
      disabled={!canOpenWebsiteFulfillment} aria-haspopup="dialog"
      onClick={rules.canChooseMode && serviceFirst ? changeCatalogueMode : openLocation}>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 5h12a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3Zm2-3v6m8-6v6M3 11h18M7 15h1m4 0h1" />
      </svg>
      <span>
        <strong>{serviceTitle} · {scheduledLabel || fulfillmentDate || serviceTime}</strong>
        <u>{!canOpenWebsiteFulfillment ? t("rushTitle") : serviceAction}</u>
      </span>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m9 5 7 7-7 7" /></svg>
    </button>
  ) : catalogueHeader ? (
    <div className="website-catalogue-summary">
      <div className="website-catalogue-mode" data-mode-selected={headingMode ? true : undefined}>
        <button type="button" aria-haspopup="dialog" disabled={!canOpenWebsiteFulfillment}
          onClick={changeCatalogueMode}>
          {headingMode === "pickup" || headingMode === "delivery" ? websiteCopy[headingMode] : websiteCopy.chooseMode}<ChevronDownIcon aria-hidden="true" />
        </button>
      </div>
      {serviceControls}
    </div>
  ) : serviceControls;

  if (choosingService) {
    const entryColors = resolveSiteColorStyle(themeConfig?.customPalette, websiteDesign.entryColorStyle);
    const entryStyle = pendingService
      ? orderFulfillmentColorVariables(themeConfig?.customPalette, websiteDesign, pendingService)
      : entryColors ? siteColorVariables(entryColors) : undefined;
    return (
      <main className="website-storefront website-order-start" data-boutique={boutique || undefined} dir={direction}>
        <SiteNavbar restaurant={restaurant} activeKey={pageSlug} pageType="shopping" hideFulfillment
          onCart={startCheckout} onFulfillment={openLocation}
          orderActions={boutique ? orderActions : { ...orderActions, mobileCatalogue: undefined, compact: true, searchPlacement: "hidden", hideCart: true }} />
        <div className="website-order-start-content" style={entryStyle}>
          {(!pendingService || boutique) && <WebsiteOrderEntry onChoose={chooseService} onBrowse={browseMenu}
            heading={boutique ? websiteCopy.chooseService : undefined} date={boutique ? preorderDate : undefined} />}
          {pendingService && fulfillmentDialog}
          {!pendingService && beforeMenu}
        </div>
        <InfoScreen open={infoScreenOpen} onClose={() => setInfoScreenOpen(false)} restaurant={restaurant} orderType={fulfillmentMode} />
      </main>
    );
  }
  return (
    <main className={`flex min-h-screen flex-col bg-[var(--bg-page)] ${isWebsiteOrder ? "website-storefront" : ""}${catalogueHeader ? " website-service-catalogue" : ""}`}
      data-boutique={boutique || undefined}
      data-menu-width={isWebsiteOrder ? websiteDesign.contentWidth : undefined}
      data-mobile-header={compactMobileHeader ? "compact" : undefined} data-date-preview={isDatePreview || undefined}
      dir={direction} style={hasWebsiteHeader || showMobileOrderHeader ? orderHeroStyle : undefined}>
      {/* Future-week preview banner (view-only). Sticky above everything so the
          operator always knows they're looking at a future date, not live. */}
      {isDatePreview && previewDate && (
        <div className="sticky top-0 z-[60] bg-amber-500 text-black px-4 py-2 text-center text-sm font-semibold shadow-md">
          {(t("previewBannerForDate") || "Preview — menu for {date}").replace(
            "{date}",
            formatDateLabel(previewDate, locale)
          )}
          <span className="font-normal opacity-80">
            {" "}· {t("previewOrderingDisabled") || "Ordering is disabled"}
          </span>
        </div>
      )}
      {/* Shared site header. Category navigation below only controls the menu. */}
      {isWebsiteOrder ? <>
        {!catalogueHeader && sharedOrderCover && websiteDesign.showBanner && restaurant.coverUrl && <div aria-hidden="true" className="website-order-backdrop" style={{isolation: "isolate", backgroundImage: restaurant.coverFraming ? undefined : `url(${JSON.stringify(restaurant.coverUrl)})`}}><FramedBackground src={restaurant.coverUrl} framing={restaurant.coverFraming} /></div>}
        {hasWebsiteHeader && <SiteNavbar restaurant={restaurant} activeKey={pageSlug} pageType="shopping" onCart={startCheckout} cartInteraction={cartInteraction} onFulfillment={() => { if (canOpenWebsiteFulfillment) openLocation(); }} hideFulfillment fulfillmentContent={separateServiceBar ? undefined : headerFulfillment} batchConfig={batchConfig} orderActions={orderActions} />}
        {showMobileOrderHeader && (
          <header ref={mobileOrderHeaderRef} className="website-catalogue-mobile-heading mobile-order-header">
            {catalogueHeading}
          </header>
        )}
        {separateServiceBar && hasWebsiteHeader && headerFulfillment && (
          <WebsiteFulfillmentRegion sticky={stickyServiceBar} data-editor-region="order-fulfillment" className="website-fulfillment-bar">
            {headerFulfillment}
          </WebsiteFulfillmentRegion>
        )}
        {!restaurantHeader && !catalogueHeader && <div data-editor-region="order-banner" className="website-order-banner" data-height={websiteDesign.showBanner ? websiteDesign.bannerHeight : "none"}
        style={!sharedOrderCover && websiteDesign.showBanner && restaurant.coverUrl ? {isolation: "isolate", backgroundImage: restaurant.coverFraming ? undefined : `url(${JSON.stringify(restaurant.coverUrl)})`} : undefined}>
        {!sharedOrderCover && websiteDesign.showBanner && restaurant.coverUrl && <FramedBackground src={restaurant.coverUrl} framing={restaurant.coverFraming} />}
        {!hasWebsiteHeader && <SiteNavbar restaurant={restaurant} activeKey={pageSlug} pageType="shopping" overHero={websiteDesign.showBanner && Boolean(restaurant.coverUrl)} onCart={startCheckout} cartInteraction={cartInteraction} onFulfillment={() => { if (canOpenWebsiteFulfillment) setWebsiteEntryOpen(true); }} hideFulfillment />}
        {websiteDesign.showTitle && (showMobileOrderHeader
          ? <h2 data-restaurant-identity>{restaurant.name}</h2>
          : <h1 data-restaurant-identity>{restaurant.name}</h1>)}
        {!hasWebsiteHeader && !stickyServiceBar && headerFulfillment && <div data-editor-region="order-fulfillment" className="website-fulfillment-bar">{headerFulfillment}</div>}
      </div>}
      {!hasWebsiteHeader && stickyServiceBar && headerFulfillment && (
        <WebsiteFulfillmentRegion sticky data-editor-region="order-fulfillment" className="website-fulfillment-bar">
          {headerFulfillment}
        </WebsiteFulfillmentRegion>
      )}
      </> : (
      <SiteNavbar
        restaurant={restaurant}
        activeKey={pageSlug}
        pageType="shopping"
        overHero={hasLeadingVisibleHero(standardOrderPageSections, true)}
        hideCta
        sideOverride={ORDER_PAGE_NAV_SIDE}
      />
      )}

      {/* Builder-authored marketing sections above the menu (hero, cards, text). */}
      {standardOrderPageSections.length > 0 && (
        <SectionRenderer sections={standardOrderPageSections} restaurant={restaurant} />
      )}
      {beforeMenu}

      {/* Restaurant Hero */}
      {!isWebsiteOrder && <RestaurantHero
        restaurant={restaurant}
        orderType={orderType}
        compact
        canSwitchOrderType={canSwitchOrderType}
        onOrderTypeChange={setOrderType}
        onOpenInfo={() => setInfoScreenOpen(true)}
        batchConfig={batchConfig}
        schedulingLabel={
          schedulingIntent
            ? scheduledLabel
            : undefined
        }
        batchInlineStatus={batchInlineStatus}
        webOrderChip={
          (showOrderChip ? (
                <ModeChip
                  inline
                  orderType={orderType}
                  tableLabel={modeChipTableLabel}
                  onTap={modeChipOnTap}
                />
              ) : undefined)
        }
      />}

      {!lockedMode && restaurant.chainSlug && (restaurant.chainBranchCount ?? 0) > 1 &&
        !(websiteDesign.fulfillmentPanels && orderType === "pickup" && serviceControls && canOpenWebsiteFulfillment && rules.canChooseOnMenu) && (
        <div className="relative z-[4] mx-auto -mt-2 max-w-[1920px] px-4 pb-3 sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={() => {
              const query = new URLSearchParams({ type: orderType, lang: locale });
              router.push(`/c/${encodeURIComponent(restaurant.chainSlug!)}/order?${query.toString()}`);
            }}
            className="inline-flex items-center gap-2 rounded-full border border-[var(--divider)] bg-[var(--surface)] px-4 py-2 text-sm font-bold text-[var(--brand)] shadow-sm transition hover:border-[var(--brand)] focus:outline-none focus:ring-2 focus:ring-[var(--brand)]/35"
          >
            <span aria-hidden="true">⌖</span>
            {locale === "fr" ? "Changer de succursale" : locale === "he" ? "החלפת סניף" : "Change branch"}
          </button>
        </div>
      )}

      {!isWebsiteOrder && showOrderChip && (
        <div className="sm:hidden">
          <ModeChip
            orderType={orderType}
            tableLabel={modeChipTableLabel}
            onTap={modeChipOnTap}
          />
        </div>
      )}

      {/* About / Info screen — slide-in panel triggered by hero "Plus →" */}
      <InfoScreen
        open={infoScreenOpen}
        onClose={() => setInfoScreenOpen(false)}
        restaurant={restaurant}
        orderType={orderType}
      />

      {fulfillmentDialog}
      {earlierCartSlot && <div role="status" className="px-6 py-3 text-sm space-y-2"><p>{t("preparationEarlierAvailable")}</p><button type="button" className="underline" onClick={() => {
        setSchedulingIntent(earlierCartSlot); setScheduleAdjusted(false);
        if (orderType !== "dine_in") selectWebsiteOrder(restaurantId, { ...websiteSelection, orderType, schedulingIntent: earlierCartSlot });
      }}>{t("preparationChooseFirst")} · {formatDateLabel(earlierCartSlot.scheduledFor, locale)} {earlierCartSlot.selectedSlot.start}</button></div>}
      {scheduleAdjusted && <p role="status" className="px-6 py-3 text-sm text-[var(--brand)]">{t("fulfillmentSlotAdjusted")}</p>}
      {storedSchedulingIntent && cartSchedule.isError && <p role="alert" className="px-6 py-3 text-sm">{websiteCopy.scheduleError} <button type="button" className="underline" onClick={() => void cartSchedule.refetch()}>{websiteCopy.retry}</button></p>}
      {/* The scheduling dialog preserves the existing server-owned availability rules. */}
      <OrderDetailsModal
        open={orderDetailsOpen && (isWebsiteOrder ? canOpenWebsiteFulfillment && rules.canChooseOnMenu && rules.canChooseTime : true)}
        website={isWebsiteOrder}
        immediateServiceOpen={currentAvailability.isOpen}
        websiteAddress={websiteSelection?.address}
        websiteDesign={websiteDesign}
        anchor={websiteDesign.fulfillmentPanels ? fulfillmentAnchor : null}
        onChangeLocation={isWebsiteOrder && (!lockedMode || lockedMode === "delivery") ? () => {setOrderDetailsOpen(false); openLocation();} : undefined}
        onClose={() => { setOrderDetailsOpen(false); setFulfillmentAnchor(null); }}
        restaurant={restaurant}
        currency={menu.currency}
        orderType={orderType}
        initialSchedulingIntent={schedulingIntent}
        cartLineSaleModes={lines.map((l) => l.item.immediateSaleMode ?? "")}
        cartItems={fulfillmentItems}
        pickupDates={pickupDates}
        onConfirm={(newOrderType, intent) => {
          setOrderType(newOrderType);
          setSchedulingIntent(intent);
          setScheduleAdjusted(false);
          if (isWebsiteOrder && newOrderType !== "dine_in") {
            const selection = { ...websiteSelection, orderType: newOrderType, schedulingIntent: intent };
            if (isPreview) setPreviewWebsiteSelection(selection);
            else selectWebsiteOrder(restaurantId, selection);
          }
        }}
      />

      {restaurant.orderingTestAccessExpiresAt && <p role="status" className="mx-4 mt-4 rounded-xl border border-[var(--brand)] px-4 py-3 text-sm">{t("orderingTestAccessActive")} <bdi>{new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" }).format(new Date(restaurant.orderingTestAccessExpiresAt))}</bdi></p>}
      {/* Availability Banner - shows when restaurant is closed */}
      {!isWebsiteOrder && !isRestaurantOpen && (
        <AvailabilityBanner restaurant={restaurant} serviceType={orderType} />
      )}
      {/* Batch-mode info now lives in the hero pill (RestaurantHero) — keeps
          the page from stacking yet another horizontal band before the menu. */}

      {/* Expired session banner */}
      {isDineIn && tableSession.status === "expired" && (
        <div className="mx-4 mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-center">
          <div className="text-3xl mb-2">⏰</div>
          <h3 className="font-bold text-amber-800">
            {t("sessionEnded") || "This table session has ended"}
          </h3>
          <p className="text-sm text-amber-600 mt-1">
            {t("sessionEndedDesc") || "The table has been closed. You can still browse the menu."}
          </p>
          <button
            onClick={() => router.push(`/r/${restaurant.slug}`)}
            className="mt-3 px-5 py-2 text-sm font-semibold rounded-full text-white hover:opacity-90 transition-opacity"
            style={{ background: "var(--brand)" }}
          >
            {t("backToMenu") || "Back to menu"}
          </button>
        </div>
      )}

      {isWebsiteOrder ? <WebsiteOrderMenu menus={websiteEntries} activeEntryKey={activeEntryKey} onSelectMenu={selectEntry} design={websiteDesign} onSelect={handleItemClick} restaurant={restaurant} sections={orderPageSections}
        showBack={appNavigation && !catalogueHeader}
        languageInMenu={hasWebsiteHeader && !appNavigation && websiteDesign.languageInMenu}
        notice={preorder && <WebsitePreorderReminder key={`${orderType}:${schedulingIntent?.scheduledFor}:${schedulingIntent?.selectedSlot.start}`} slot={preorder} />}
        comboBottomInset={comboProgressHeight}
        comboSelection={activeCombo ? {
          stepKey: `${activeCombo.id}-${comboStepIdx}`,
          eligibleIds: comboEligibleIds,
          soldOutIds: comboSoldOutIds,
          picksByItem: comboPicksByItem,
          onRemove: handleComboItemRemove,
        } : undefined}
      /> : <>
      {/* Sticky chrome — the page's single pinned element. It parks under the
          navbar's measured height, which is 0 whenever the owner's navigation
          mode makes the bar float or hides it (the shopping default), so no
          empty band is ever reserved above the tabs. */}
      <div
        ref={chromeRef}
        className="sticky z-40"
        style={{ top: "var(--nav-sticky-h, 0px)" }}
      >
        {entries.length > 1 && (
          <div className="overflow-x-auto bg-[var(--surface)] border-b border-[var(--divider)]">
            <div className="flex gap-0 min-w-max">
              {entries.map((m) => (
                <button
                  key={m.entryKey}
                  onClick={() => selectEntry(m.entryKey)}
                  className={`px-5 py-3 text-sm font-medium transition-colors whitespace-nowrap border-b-2 ${
                    activeEntryKey === m.entryKey
                      ? "border-[var(--brand)] text-[var(--brand)]"
                      : "border-transparent text-[var(--text)] opacity-70 hover:opacity-100"
                  }`}
                >
                  {m.name}
                </button>
              ))}
            </div>
          </div>
        )}

        {!useSidebarNavigation ? (
        <GroupTabs
          groups={groupsWithItems}
          activeId={activeGroup}
          onSelect={handleGroupClick}
          onSearch={setSearchQuery}
          restaurantName={restaurant.name}
          backHref={`/r/${encodeURIComponent(restaurant.slug || String(restaurant.id))}`}
          stuck={chromeStuck}
        />
        ) : (
          <CategoryDrawer
            groups={groupsWithItems}
            activeId={activeGroup}
            query={searchQuery}
            onSelect={handleGroupClick}
            onSearch={setSearchQuery}
            restaurantName={restaurant.name}
          />
        )}
      </div>

      {/* Wolt-style menu translation offer / toggle — rounded card right below
          the categories bar, aligned on the order-type chip rail. Shows only
          when the UI language differs from the menu's source language. */}
      <MenuTranslateBanner />

      {/* Menu Content */}
      <section
        className={useSidebarNavigation
          ? "px-4 py-6 sm:px-6 lg:px-12 xl:grid xl:grid-cols-[16rem_minmax(0,1fr)] xl:items-start xl:gap-8"
          : "px-4 py-6 sm:px-6 lg:px-12"}
      >
        {useSidebarNavigation ? (
          <CategorySidebar
            groups={groupsWithItems}
            activeId={activeGroup}
            query={searchQuery}
            onSelect={handleGroupClick}
            onSearch={setSearchQuery}
            restaurantName={restaurant.name}
            stickyTop={chromeOffset}
            className={sidebarOnLeft ? "xl:order-1" : "xl:order-2"}
          />
        ) : null}
        <div
          className={useSidebarNavigation
            ? sidebarOnLeft
              ? "min-w-0 xl:order-2"
              : "min-w-0 xl:order-1"
            : undefined}
        >
        {/* Search Results */}
        {searchQuery && filteredItems && (
          <div className="mb-8">
            <div className="section-header">
              <h2 className="section-title">
                {t("searchResults") || "Search Results"}
              </h2>
              <p className="section-subtitle">
                {filteredItems.length} {t("itemsFound") || "items found"} &quot;{searchQuery}&quot;
              </p>
            </div>
            
            {filteredItems.length > 0 ? (
              <div className={gridClass}>
                {filteredItems.map((item) => (
                  <MenuItemCard
                    key={item.id}
                    item={item}
                    layout={menuLayout}
                    onSelect={handleItemClick}
                    isNew={item.tags?.includes("new")}
                    comboEligible={isComboMode && comboEligibleIds.has(item.id)}
                    comboPickCount={comboPicksByItem.get(item.id) || 0}
                    comboInactive={isComboMode && !comboEligibleIds.has(item.id)}
                    comboSoldOut={isComboMode && comboSoldOutIds.has(item.id)}
                    onComboRemove={isComboMode ? handleComboItemRemove : undefined}
                    justAdded={justAddedId === item.id}
                    leadBadge={leadBadgeFor(item)}
                  />
                ))}
              </div>
            ) : (
              <div className="text-center py-16">
                <div className="w-20 h-20 mx-auto rounded-full bg-[var(--surface-subtle)] flex items-center justify-center mb-4">
                  <svg className="w-10 h-10 text-[var(--text-soft)]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                  </svg>
                </div>
                <p className="text-[var(--text-muted)] text-lg">
                  {t("noItemsFound") || "No items found"}
                </p>
                <button
                  onClick={() => setSearchQuery("")}
                  className="mt-4 font-medium hover:underline"
                  style={{ color: "var(--brand)" }}
                >
                  {t("clearSearch") || "Clear search"}
                </button>
              </div>
            )}
          </div>
        )}

        {/* All Menu Sections - Scrollable */}
        {!searchQuery && (
          <div>
            {/* Group Sections — banner's own my-6 controls vertical spacing so
                it stays symmetric above and below. */}
            {groupsWithItems.map((group) => {
              const groupItems = itemsByGroup[group.id] ?? [];
              const groupId = String(group.id);
              const discoveryBefore = discoveryPlacements.filter(
                ({ placement }) =>
                  placement.mode === "between_groups" &&
                  placement.groupId === groupId &&
                  placement.edge === "before",
              );
              const discoveryAfter = discoveryPlacements.filter(
                ({ placement }) =>
                  placement.mode === "between_groups" &&
                  placement.groupId === groupId &&
                  placement.edge === "after",
              );
              const discoveryInside = discoveryPlacements.filter(
                ({ placement }) =>
                  placement.mode === "inside_group" &&
                  placement.groupId === groupId,
              );

              const discoveryRail = (section: WebsiteSection) => (
                <OrderDiscoveryRail
                  key={section.id}
                  section={section}
                  restaurant={restaurant}
                  desktopGap={menuLayout === "grid" ? "compact" : "regular"}
                />
              );

              return (
                <Fragment key={group.id}>
                  {!isComboMode
                    ? discoveryBefore.map(({ section }) => discoveryRail(section))
                    : null}
                  <div
                    ref={(el) => setSectionRef(group.id, el)}
                    data-group-id={group.id}
                    style={{ scrollMarginTop: chromeOffset }}
                  >
                    <CategoryBanner
                      name={tField(group, "name", menuLocale)}
                      description={group.description}
                      imageUrl={group.imageUrl}
                      focalX={group.focalX}
                      focalY={group.focalY}
                      design={group.bannerDesign}
                      groupId={group.id}
                    />
                    <div className={gridClass}>
                      {groupItems.map((item, itemIndex) => (
                        <Fragment key={item.id}>
                          <MenuItemCard
                            item={item}
                            layout={menuLayout}
                            onSelect={handleItemClick}
                            isNew={item.tags?.includes("new")}
                            comboEligible={isComboMode && comboEligibleIds.has(item.id)}
                            comboPickCount={comboPicksByItem.get(item.id) || 0}
                            comboInactive={isComboMode && !comboEligibleIds.has(item.id)}
                            comboSoldOut={isComboMode && comboSoldOutIds.has(item.id)}
                            onComboRemove={isComboMode ? handleComboItemRemove : undefined}
                            justAdded={justAddedId === item.id}
                            leadBadge={leadBadgeFor(item)}
                          />
                          {!isComboMode
                            ? discoveryInside
                                .filter(
                                  ({ placement }) =>
                                    itemIndex ===
                                    Math.min(
                                      placement.insertAfterItems - 1,
                                      groupItems.length - 1,
                                    ),
                                )
                                .map(({ section }) => discoveryRail(section))
                            : null}
                        </Fragment>
                      ))}
                    </div>
                  </div>
                  {!isComboMode
                    ? discoveryAfter.map(({ section }) => discoveryRail(section))
                    : null}
                </Fragment>
              );
            })}
          </div>
        )}
        </div>
      </section>

      </>}

      {/* Legacy order routes keep the customer footer hidden. Canonical pages
          opt in and may provide their own footer section; otherwise SiteFooter
          falls back to the restaurant-wide footer. The builder's footer tab
          previews against this page, so it forces the footer open explicitly
          rather than by merely being in preview. */}
      {(footerPreviewForced || showFooter) && (
        <SiteFooter
          restaurant={restaurant}
          sectionsOverride={footerOverride ?? canonicalFooterSections}
        />
      )}

      {/* Outside the footer gate on purpose: this page hides its footer more
          often than any other, and it is the page every guest sees. */}
      <PoweredByFoody restaurantSlug={restaurant.slug} />

      {/* Item Modal */}
      <ItemModal
        websiteDesign={isWebsiteOrder ? websiteDesign : undefined}
        previewMode={isWebsiteOrder && isPreview}
        orderingAvailable={!isWebsiteOrder || (isRestaurantOpen && !isPreview)}
        item={selectedItem}
        initialQuantity={assistantPicker?.quantity}
        restaurantName={restaurant.name}
        leadNote={leadNoteFor(selectedItem)}
        onClose={() => {
          setSelectedItem(null);
          if (assistantPicker) {
            setAssistantPicker(null);
            setAiOpen(true);
          }
          if (typeof window !== "undefined") {
            const url = new URL(window.location.href);
            if (url.searchParams.has("item") || url.searchParams.has("lang")) {
              url.searchParams.delete("item");
              url.searchParams.delete("lang");
              window.history.replaceState(null, "", url.pathname + url.search + url.hash);
            }
          }
        }}
        onAdd={handleAddToCart}
      />

      {/* Combo Variant Picker — quick bottom sheet to pick a variant when tapping an item with options in combo mode */}
      {comboVariantPicker && (
        <div className="fixed inset-0 z-[65] flex items-end sm:items-center justify-center"
          onKeyDown={(event) => { if (event.key === "Escape") setComboVariantPicker(null); }}
          style={isWebsiteOrder ? websiteItemAppearance(websiteDesign, themeConfig?.customPalette) : undefined}>
          <div className="absolute inset-0 bg-black/50" onClick={() => setComboVariantPicker(null)} />
          <div data-website-item={isWebsiteOrder ? true : undefined} className={`${isWebsiteOrder ? "website-item-dialog" : ""} relative w-full sm:max-w-sm bg-[var(--surface-elevated)] rounded-t-3xl sm:rounded-2xl overflow-hidden shadow-xl max-h-[90dvh] overflow-y-auto`}
            role="dialog" aria-modal="true" aria-label={comboVariantPicker.item.name} dir={direction}>
            <div className="px-5 pt-5 pb-3">
              <h3 className="text-lg font-bold text-[var(--text)]">
                {comboVariantPicker.item.name}
              </h3>
              <p className="text-sm text-[var(--text-secondary)] mt-1">
                {t("chooseVariant") || "Choose an option"}
              </p>
            </div>
            <div className="px-3 pb-3">
              {(() => {
                const { item, stepItems, stepId, stepName } = comboVariantPicker;
                const allItemOpts = (item.optionSets ?? []).filter(os => os.selectionRole !== "identity").flatMap((os) => os.options ?? []).filter((o) => o.isActive);
                // If step items have specific optionIds, only show those; otherwise show all item options
                const configuredOptionIds = stepItems.filter((si) => si.optionId).map((si) => si.optionId!);
                let visibleOpts = configuredOptionIds.length > 0
                  ? allItemOpts.filter((o) => configuredOptionIds.includes(o.id))
                  : allItemOpts;

                // Per-size caps: only sizes covered by a rule are selectable, and
                // each shows its remaining quota / disables once its max is hit.
                const step = activeCombo?.steps.find((s) => s.id === stepId);
                const rules = step?.variantRules ?? [];
                const ruleFor = (option: { name: string; sizeId?: number }) =>
                  rules.find(rule => matchesComboSize(rule, option));
                if (rules.length > 0) {
                  visibleOpts = visibleOpts.filter((o) => !!ruleFor(o));
                }

                return visibleOpts.map((opt) => {
                  const si = stepItems.find((s) => s.optionId === opt.id) || stepItems[0];
                  const rule = ruleFor(opt);
                  const remaining = rule && rule.maxPicks > 0
                    ? rule.maxPicks * comboMultiplier - batchStepSizePicks(comboSelections, stepId, rule.variantLabel, rule.sizeId)
                    : null;
                  // Sizes the guest chooses herself (no pinned optionId) are gated
                  // by the item's per-size stock; pinned entries were already
                  // dropped upstream when their size ran out.
                  const sizeSoldOut = opt.availabilityState === "sold_out";
                  const disabled = sizeSoldOut || (remaining != null && remaining <= 0);
                  return (
                    <button
                      data-item-part="option"
                      key={opt.id}
                      autoFocus={opt.id === visibleOpts[0]?.id}
                      disabled={disabled}
                      onClick={() => {
                        const displayName = `${item.name} - ${opt.name}`;
                        addComboSelectionWithVariant(stepId, stepName, si.menuItemId, si.priceDelta, displayName, opt.id, opt);
                        setComboVariantPicker(null);
                      }}
                      className="w-full flex items-center justify-between px-4 py-3.5 rounded-xl hover:bg-[var(--surface-subtle)] transition-colors text-start disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
                    >
                      <span className="flex items-center gap-2">
                        <span className="text-sm font-medium text-[var(--text-primary)]">{opt.name}</span>
                        {sizeSoldOut ? (
                          <span className="text-xs text-[var(--text-secondary)]">{t("soldOut")}</span>
                        ) : remaining != null && (
                          <span className="text-xs text-[var(--text-secondary)]">
                            {disabled
                              ? (t("comboSizeFull") || "Limit reached")
                              : (t("comboSizeRemaining") || "{n} left").replace("{n}", String(remaining))}
                          </span>
                        )}
                      </span>
                      <span className="text-sm text-[var(--text-secondary)]">
                        {currencySymbol(menu.currency)}{(opt.onlinePrice ?? opt.price).toFixed(2)}
                      </span>
                    </button>
                  );
                });
              })()}
            </div>
            <div className="px-5 pb-5">
              <button
                onClick={() => setComboVariantPicker(null)}
                className="w-full text-center text-sm font-medium text-[var(--text-secondary)] py-2.5 rounded-xl hover:bg-[var(--surface-subtle)] transition-colors"
              >
                {t("cancel")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Combo Progress Bar — floating above menu during combo mode */}
      {activeCombo && (
        <ComboProgressBar
          websiteDesign={isWebsiteOrder ? websiteDesign : undefined}
          onHeightChange={setComboProgressHeight}
          combo={activeCombo}
          currentStepIdx={comboStepIdx}
          selections={comboSelections}
          currency={menu.currency}
          multiplier={comboMultiplier}
          onCancel={cancelCombo}
          onComplete={completeCombo}
          onStepTap={handleComboStepTap}
          offCarteStepItems={offCarteStepItems}
          picksByItem={comboPicksByItem}
          onPickStepItem={(si) =>
            addComboSelectionWithVariant(
              activeCombo.steps[comboStepIdx].id,
              activeCombo.steps[comboStepIdx].name,
              si.menuItemId,
              si.priceDelta,
              si.menuItem?.name ?? '',
              si.optionId ?? null
            )
          }
          onRemoveStepItem={(si) => {
            const step = activeCombo.steps[comboStepIdx];
            if (!step) return;
            setComboSelections((prev) => {
              const existing = prev.find(
                (s) => s.stepId === step.id && s.menuItemId === si.menuItemId
              );
              if (!existing) return prev;
              if (existing.quantity <= 1) {
                return prev.filter(
                  (s) => !(s.stepId === step.id && s.menuItemId === si.menuItemId)
                );
              }
              return prev.map((s) =>
                s.stepId === step.id && s.menuItemId === si.menuItemId
                  ? { ...s, quantity: s.quantity - 1 }
                  : s
              );
            });
          }}
        />
      )}

      {/* Unified combo entry modal — hero image + description, then a body that
          differs by combo shape: fixed combos show "What's included" + Add to
          cart; custom combos show a step preview + "Build your combo" which
          launches the step drawer. Front door for every combo tap. */}
      <ComboDetailsModal
        websiteDesign={isWebsiteOrder ? websiteDesign : undefined}
        combo={detailsCombo}
        initialQuantity={assistantPicker?.quantity}
        currency={menu.currency}
        onClose={() => {
          setDetailsCombo(null);
          setAssistantPicker(null);
        }}
        onStartCustom={startCombo}
        onAddFixed={addFixedCombos}
      />

      {/* Flying item ghosts — animate from the tapped card into the count badge. */}
      <AnimatePresence>
        {flyGhosts.map((g) => (
          <motion.img
            key={g.key}
            src={g.src}
            alt=""
            aria-hidden
            initial={{ x: 0, y: 0, scale: 1, opacity: 1 }}
            animate={{ x: g.dx, y: g.dy, scale: 0.18, opacity: 0 }}
            transition={{ duration: 0.55, ease: [0.4, 0, 0.2, 1] }}
            onAnimationComplete={() =>
              setFlyGhosts((arr) => arr.filter((x) => x.key !== g.key))
            }
            style={{
              position: "fixed",
              left: g.left,
              top: g.top,
              width: g.width,
              height: g.height,
              borderRadius: 12,
              objectFit: "cover",
              zIndex: 75,
              pointerEvents: "none",
            }}
          />
        ))}
      </AnimatePresence>

      {/* Cart Drawer */}
      <CartDrawer
        open={cartOpen}
        websiteMode={isWebsiteOrder}
        cartInteraction={cartInteraction}
        restaurantId={restaurantId}
        isolatePreview={builderPreview}
        onClose={() => {
          setCartOpen(false);
          if (cartFromAssistant.current) {
            cartFromAssistant.current = false;
            setAiOpen(true);
          }
        }}
        currency={menu.currency}
        onCheckout={startCheckout}
        minimumOrderDelivery={restaurant.minimumOrderDelivery ?? 0}
        orderType={orderType}
        previewMode={isPreview}
        leadSummary={cartLeadSummary}
        {...(isDineInNoPrepay ? {
          confirmLabel: t("sendToKitchen") || "Send to kitchen",
          onConfirmOrder: placeOrderDirect,
          isSubmitting: isPlacingOrder,
          successState: cartSuccess,
        } : {})}
      />

      {/* Session bar (dine-in only). Two parts with very different jobs:
            • Presence strip (always while session is active) — table identity,
              who's at the table, what's been sent. Small, neutral, secondary.
            • Cart bar (when items in cart) — big brand-color CTA. The single
              primary action whenever the cart has anything.
          The visual weight contrast ("small gray = context, big colored =
          action") is what removes the "what's the cart, what's the table"
          confusion. Replaces the legacy top TableContextBar and bar-bottom
          floating cart. */}
      {isDineInSessionActive && (
        <SessionBar
          currency={menu.currency}
          onOpenTable={() => setTableDrawerOpen(true)}
          onOpenCart={() => isRestaurantOpen && setCartOpen(true)}
          flyTrigger={confirmedTick}
          disabled={!isRestaurantOpen}
        />
      )}

      {/* Status-change toast — fires for own-order intermediate transitions
          (accepted, in_kitchen). The "ready" transition keeps the existing
          full-screen DineInOrderReadyPopup, which is a heavier signal. */}
      {isDineIn && <SessionToast />}

      {/* Floating Cart Button (hidden when item modal, order‑details modal,
          combo mode, or the dine-in SessionBar is active) */}
      {totalItems > 0 && !cartOpen && !selectedItem && !isComboMode && !orderDetailsOpen && !websiteEntryOpen && !infoScreenOpen && !isDineInSessionActive && (
        isWebsiteOrder ? (
          <div className="website-cart-dock" ref={cartDockRef}>
            <button
              type="button"
              onClick={openCart}
              disabled={isPreview}
              className="commerce-primary gap-3 shadow-lg disabled:opacity-50"
            >
              {boutique ? <>
                <span>{websiteCopy.cartLink} · <span className="website-cart-count">{totalItems}</span></span>
                <bdi>{boutiquePrice(totalAmount, currencySymbol(menu.currency))}</bdi>
              </> : <>
              <span className="website-cart-count">{totalItems}<span className="sr-only"> {t("items")}</span></span>
              <span className="flex-1 text-center">{t("viewOrder")}</span>
              <span className="tabular-nums">{currencySymbol(menu.currency)}{totalAmount.toFixed(2)}</span>
              </>}
            </button>
          </div>
        ) : cartStyle === "fab-right" ? (
          <button
            onClick={() => isRestaurantOpen && setCartOpen(true)}
            disabled={!isRestaurantOpen}
            className={`fixed bottom-6 right-6 rtl:right-auto rtl:left-6 z-50 w-14 h-14 rounded-full text-white shadow-lg flex items-center justify-center ${!isRestaurantOpen ? "opacity-50 cursor-not-allowed" : "hover:scale-105 active:scale-95"} transition-transform`}
            style={{ background: "var(--brand)" }}
            title={!isRestaurantOpen ? "Restaurant is currently closed" : ""}
          >
            <div className="relative">
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 100 4 2 2 0 000-4z" />
              </svg>
              <span
                className="absolute -top-2 -right-2 w-5 h-5 rounded-full bg-white text-xs font-bold flex items-center justify-center"
                style={{ color: "var(--brand)" }}
              >
                {totalItems}
              </span>
            </div>
          </button>
        ) : cartStyle === "tab-right" ? (
          <button
            onClick={() => isRestaurantOpen && setCartOpen(true)}
            disabled={!isRestaurantOpen}
            className={`fixed top-1/2 -translate-y-1/2 right-0 rtl:right-auto rtl:left-0 z-50 text-white py-4 px-2 rounded-l-xl rtl:rounded-l-none rtl:rounded-r-xl shadow-lg flex flex-col items-center gap-1 ${!isRestaurantOpen ? "opacity-50 cursor-not-allowed" : "hover:px-3"} transition-all`}
            style={{ background: "var(--brand)" }}
            title={!isRestaurantOpen ? "Restaurant is currently closed" : ""}
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 100 4 2 2 0 000-4z" />
            </svg>
            <span className="text-xs font-bold">{totalItems}</span>
            <span className="text-[10px] font-medium">{currencySymbol(menu.currency)}{totalAmount.toFixed(2)}</span>
          </button>
        ) : (
          /* Default: bar-bottom — docked, opaque footer (Wolt-style) that
             stays flush to the bottom edge so menu content scrolls underneath
             and never overlaps it. */
          <div className="cart-dock" ref={cartDockRef}>
            <button
              onClick={() => isRestaurantOpen && setCartOpen(true)}
              disabled={!isRestaurantOpen}
              className={`cart-dock-button ${!isRestaurantOpen ? "opacity-50 cursor-not-allowed" : ""}`}
              title={!isRestaurantOpen ? "Restaurant is currently closed" : ""}
            >
              <div className="flex items-center justify-between w-full">
                <div className="flex items-center gap-3">
                  <span className="w-7 h-7 rounded-full bg-white/20 text-white text-sm font-bold flex items-center justify-center">
                    {totalItems}
                  </span>
                  <span className="font-bold">{t("showItems") || "Show items"}</span>
                </div>
                <span className="font-bold">{currencySymbol(menu.currency)}{totalAmount.toFixed(2)}</span>
              </div>
            </button>
          </div>
        )
      )}

      {/* AI ordering assistant launcher — placed opposite the cart, lifted
          above the bottom cart dock when it's showing so they never overlap. */}
      {restaurant.aiAssistantEnabled && !isPreview && !selectedItem && !isComboMode && !orderDetailsOpen && !aiOpen && !aiNudgeOpen && !cartOpen && (
        <button
          onClick={startAssistant}
          className="fixed start-3 z-50 inline-flex min-h-11 max-w-[calc(100vw-6rem)] items-center gap-2 !rounded-full border border-[#486750] bg-[#1a2d26] px-4 text-sm font-bold text-[#f3f6ed] shadow-lg hover:bg-[#2a4535] focus-visible:outline-offset-2 sm:start-6"
          style={{
            // Rides on the dock's measured height, so it clears whichever dock
            // is showing (cart bar or dine-in Smart Dock) and drops back down
            // to the plain margin when none is.
            bottom: "calc(1.5rem + var(--bottom-dock-h, 0px))",
          }}
          aria-label={orderAssistantCopy(locale).title}
        >
          <ChatBubbleOvalLeftEllipsisIcon aria-hidden className="size-5 shrink-0" /><span>{orderAssistantCopy(locale).title}</span>
        </button>
      )}

      {restaurant.aiAssistantEnabled && !isPreview && (
        <AIProactivePrompt
          open={aiNudgeOpen && !aiOpen && !cartOpen && !selectedItem && !isComboMode && !orderDetailsOpen}
          service={browsingWithoutService ? "browse" : orderType}
          restaurantName={restaurant.name}
          onAccept={startAssistant}
          onDismiss={() => setAiNudgeOpen(false)}
        />
      )}

      {restaurant.aiAssistantEnabled && !isPreview && (
        <AIOrderAssistant
          key={`${restaurantId}:${activeMenuId}:${orderType}:${sessionId ?? ""}:${locale}`}
          open={aiOpen}
          onClose={() => setAiOpen(false)}
          onCart={() => {
            cartFromAssistant.current = true;
            setAiOpen(false);
            setCartOpen(true);
          }}
          onConfigure={(item, quantity, link) => {
            setAiOpen(false);
            setAssistantPicker({ quantity, link });
            handleItemClick(item);
          }}
          restaurantId={restaurantId}
          restaurantName={restaurant.name}
          orderType={orderType}
          tableLabel={modeChipTableLabel}
          browsingMenu={browsingWithoutService}
          currency={menu.currency}
          menuId={activeMenuId ?? undefined}
          visibleItemIds={visibleItemIds}
          items={activeMenuItems}
          orderingAvailable={isRestaurantOpen && !isComboMode}
          sessionId={isDineIn && tableSession.status === "active" ? sessionId : undefined}
          guestId={isDineIn && tableSession.status === "active" ? tableSession.guestId ?? undefined : undefined}
        />
      )}

      {/* Table Session - Guest Join Modal */}
      {isDineIn && (
        <GuestJoinModal
          open={showGuestJoin}
          onJoin={async (name, emoji) => {
            await tableSession.joinSession(name, emoji);
            setShowGuestJoin(false);
          }}
        />
      )}

      {/* Table Session - Drawer */}
      {isDineIn && (
        <TableDrawer
          open={tableDrawerOpen}
          onClose={() => setTableDrawerOpen(false)}
          showPayButton={!restaurant.requireDineInPrepayment}
          onPayNow={() => {
            setTableDrawerOpen(false);
            setPaymentModeOpen(true);
          }}
          menuItems={menu.items}
          serviceMode={restaurant.serviceMode}
        />
      )}

      {/* Payment Mode Selection Sheet */}
      {isDineIn && (
        <PaymentModeSheet
          open={paymentModeOpen}
          onClose={() => setPaymentModeOpen(false)}
          isLoading={isPaymentLoading}
          tipsEnabled={restaurant.tipsEnabled ?? true}
          myUnpaidTotal={
            tableSession.orders
              .filter((o) => o.guest_id === tableSession.guestId && o.payment_status !== "paid" && !["served", "cancelled", "rejected"].includes(o.status))
              .reduce((sum, o) => sum + (o.total_amount || 0), 0)
          }
          tableTotal={
            tableSession.orders
              .filter((o) => o.payment_status !== "paid" && !["served", "cancelled", "rejected"].includes(o.status))
              .reduce((sum, o) => sum + (o.total_amount || 0), 0)
          }
          guestCount={tableSession.guests.length}
          onConfirm={async (mode: SessionPaymentMode, splitCount?: number, tipAmount?: number) => {
            if (!sessionId) return;
            setIsPaymentLoading(true);
            try {
              const result = await initSessionPayment(sessionId, restaurantId, {
                mode,
                guestId: tableSession.guestId || undefined,
                splitCount,
                tipAmount,
              });
              if (result.paymentUrl) {
                window.location.href = result.paymentUrl;
              } else if (result.error) {
                console.error("Payment error:", result.error);
              }
            } catch (e) {
              console.error("Failed to initiate session payment:", e);
            } finally {
              setIsPaymentLoading(false);
            }
          }}
        />
      )}

      {/* Order-ready popup for dine-in (fires via WebSocket even when drawer is closed) */}
      {isDineIn && <DineInOrderReadyPopup />}

      {/* Reserve the fixed cart or dine-in dock so the footer's bottom edge
          lands exactly at the dock's top edge. */}
      <div style={{ height: "var(--bottom-dock-h, 0px)" }} aria-hidden />
    </main>
  );
}
