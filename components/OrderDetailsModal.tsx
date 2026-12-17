"use client";

import { isDesktopPanel, useWebsitePanelAnchor, useWebsitePanelDismiss } from "@/lib/useWebsitePanelAnchor";
import { FramedBackground } from "@/components/website-v3/FramedImage";

import { SchedulingFields } from "@/components/SchedulingFields";
import { resolveSchedulingSelection } from "@/lib/scheduling";
import { requiresPreorderCalendar } from "@/lib/websiteFulfillment";

import { websiteOrderCopy, type WebsiteOrderDesign } from "@/lib/websiteOrder";
import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Restaurant, OrderType, SchedulingConfigResponse, SchedulingTimeSlot, BatchFulfillmentConfigResponse, BatchFulfillmentDayInfo, FulfillmentCartItem } from "@/lib/types";
import { fetchSchedulingConfig, fetchBatchFulfillmentConfig } from "@/services/api";
import { formatDateLabel, formatWeekday } from "@/lib/scheduling";
import { useI18n, useCurrency } from "@/lib/i18n";
import { useResolvedTheme } from "@/lib/themes/useResolvedTheme";
import { orderFulfillmentColorVariables } from "@/lib/websiteOrderColors";
import type { CSSProperties } from "react";

export type SchedulingIntent = {
  scheduledFor: string;        // "YYYY-MM-DD"
  selectedSlot: SchedulingTimeSlot; // { start, end }
};

type ModalView = "main" | "schedule";

/**
 * The window a batch fulfillment day offers for this order type, or null when the
 * day does not serve it at all — a lot can be collectable on Thursday but only
 * deliverable on Friday, and such a day must not be offered for the wrong type.
 */
function batchWindowFor(
  day: BatchFulfillmentDayInfo,
  orderType: OrderType
): SchedulingTimeSlot | null {
  const window = orderType === "delivery" ? day.deliveryWindow : day.pickupWindow;
  return window ? { start: window.start, end: window.end } : null;
}

type Props = {
  anchor?: HTMLElement | null;
  website?: boolean;
  websiteAddress?: string;
  websiteDesign?: WebsiteOrderDesign;
  immediateServiceOpen?: boolean;
  onChangeLocation?: () => void;
  open: boolean;
  onClose: () => void;
  restaurant: Restaurant;
  currency: string;
  /** Currently active order type shown in the info bar. */
  orderType: OrderType;
  /** Pre-existing scheduling selection (e.g. carried over from a previous open). */
  initialSchedulingIntent?: SchedulingIntent | null;
  /** The immediate-sale mode of each cart line ('' | 'surplus' | 'standalone').
   *  Used to detect a "Disponible maintenant" cart, which is fulfilled same-day
   *  and skips the batch collection-day picker. */
  cartLineSaleModes?: string[];
  /** Cart projection used by the server to resolve the slowest product and
   * whether counted finished stock can satisfy every line immediately. */
  cartItems?: FulfillmentCartItem[];
  pickupDates?: Record<string, string>;
  /** Called when the user taps Done/Confirm. */
  onConfirm: (orderType: OrderType, intent: SchedulingIntent | null) => void;
};

export function OrderDetailsModal({
  open,
  anchor,
  website = false,
  websiteAddress,
  websiteDesign,
  immediateServiceOpen = true,
  onChangeLocation,
  onClose,
  restaurant,
  currency,
  orderType: initialOrderType,
  initialSchedulingIntent,
  cartLineSaleModes = [],
  cartItems = [],
  pickupDates,
  onConfirm,
}: Props) {
  const { money } = useCurrency();
  const { config } = useResolvedTheme();
  const { t, locale } = useI18n();
  const websiteDialog = useRef<HTMLDialogElement>(null);
  useWebsitePanelAnchor(websiteDialog, anchor, open && website);
  useWebsitePanelDismiss(websiteDialog, anchor, open && website, onClose);
  const websiteCopy = websiteOrderCopy(locale);
  useEffect(() => {
    const node = websiteDialog.current;
    if (open && website) {
      if (isDesktopPanel(anchor)) node?.show();
      else node?.showModal();
    }
    else node?.close();
    return () => { node?.close(); };
  }, [open, website, anchor]);
  const [view, setView] = useState<ModalView>("main");
  const [localOrderType, setLocalOrderType] = useState<OrderType>(initialOrderType);
  const dateOnly = localOrderType === "delivery" && restaurant.websiteConfig?.checkoutConfig?.delivery?.date_only === true;
  const [when, setWhen] = useState<"now" | "schedule">(
    initialSchedulingIntent ? "schedule" : "now"
  );

  // Batch fulfillment state. batchDay is the collection day the customer picked
  // ("YYYY-MM-DD"); null until the config lands and a default is chosen.
  const [batchConfig, setBatchConfig] = useState<BatchFulfillmentConfigResponse | null>(null);
  const [configurationError, setConfigurationError] = useState(false);
  const [retryRequest, setRetryRequest] = useState(0);
  const [batchLoading, setBatchLoading] = useState(false);
  const [batchDay, setBatchDay] = useState<string | null>(
    initialSchedulingIntent?.scheduledFor ?? null
  );

  // Schedule sub-view state
  const [schedulingConfig, setSchedulingConfig] = useState<SchedulingConfigResponse | null>(null);
  const [schedulingLoading, setSchedulingLoading] = useState(false);
  const [scheduledFor, setScheduledFor] = useState<string | null>(
    initialSchedulingIntent?.scheduledFor ?? null
  );
  const [selectedSlot, setSelectedSlot] = useState<SchedulingTimeSlot | null>(
    initialSchedulingIntent?.selectedSlot ?? null
  );
  const cartItemsKey = cartItems.map((item) => `${item.itemId}:${item.quantity}`).sort().join(",");

  // Reset to a clean state every time the modal is opened
  useEffect(() => {
    if (!open) return;
    setView("main");
    setConfigurationError(false);
    setBatchLoading(false);
    setSchedulingLoading(false);
    setLocalOrderType(initialOrderType);
    setWhen(initialSchedulingIntent ? "schedule" : "now");
    setScheduledFor(initialSchedulingIntent?.scheduledFor ?? null);
    setSelectedSlot(initialSchedulingIntent?.selectedSlot ?? null);
    setSchedulingConfig(null);
    setBatchConfig(null);
    setBatchDay(initialSchedulingIntent?.scheduledFor ?? null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Fetch batch fulfillment config when batch mode is enabled
  useEffect(() => {
    if (!open || !restaurant.batchFulfillmentEnabled) return;
    if (localOrderType !== "pickup" && localOrderType !== "delivery") return;
    let active = true;
    setBatchConfig(null);
    setConfigurationError(false);
    setBatchLoading(true);
    fetchBatchFulfillmentConfig(String(restaurant.id), localOrderType, cartItems)
      .then(config => { if (active) setBatchConfig(config); })
      .catch(() => { if (active) setConfigurationError(true); })
      .finally(() => { if (active) setBatchLoading(false); });
    return () => { active = false; };
  // cartItemsKey deliberately represents the cart instead of the array identity.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, restaurant.id, restaurant.batchFulfillmentEnabled, localOrderType, cartItemsKey, retryRequest]);

  // Resolve scheduling as soon as the modal opens. Besides populating the
  // calendar, this tells us whether the current cart may genuinely be ordered
  // now (including finished-stock exceptions).
  useEffect(() => {
    if (!open) return;
    if ((localOrderType !== "pickup" && localOrderType !== "delivery") || !restaurant.schedulingEnabled) return;

    let active = true;
    setSchedulingConfig(null);
    setConfigurationError(false);
    setSchedulingLoading(true);
    fetchSchedulingConfig(String(restaurant.id), "", "", localOrderType, cartItems, pickupDates)
      .then((cfg) => {
        if (!active) return;
        setSchedulingConfig(cfg);
        if (dateOnly || restaurant.preordersOnly || !cfg.immediateAvailable) setWhen("schedule");
        // Keep a previous choice only while the server still offers it for this cart/service.
        const intent = resolveSchedulingSelection(cfg.slotsByDate, scheduledFor && selectedSlot ? { scheduledFor, selectedSlot } : null, dateOnly);
        setScheduledFor(intent?.scheduledFor ?? null);
        setSelectedSlot(intent?.selectedSlot ?? null);
      })
      .catch(() => { if (active) setConfigurationError(true); })
      .finally(() => { if (active) setSchedulingLoading(false); });
    return () => { active = false; };
  // cartItemsKey deliberately represents the cart instead of the array identity.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, restaurant.id, restaurant.schedulingEnabled, restaurant.schedulingMaxDaysAhead, dateOnly, localOrderType, cartItemsKey, pickupDates, retryRequest]);

  const isBatchMode = !!restaurant.batchFulfillmentEnabled && (localOrderType === "pickup" || localOrderType === "delivery");
  const showSchedulingOption = !isBatchMode && (localOrderType === "pickup" || localOrderType === "delivery") && !!restaurant.schedulingEnabled;

  // Only the days of the lot that actually serve this order type are offered: a day
  // configured for delivery alone must never be presented to someone collecting.
  const eligibleBatchDays = useMemo(
    () =>
      batchConfig
        ? batchConfig.fulfillmentDays.filter((d) => batchWindowFor(d, localOrderType) !== null)
        : [],
    [batchConfig, localOrderType]
  );

  // Keep the picked day valid. The config arrives asynchronously, and switching
  // between delivery and pickup can retire the day that was selected. Falling back
  // to the first eligible day mirrors what the server does when we send nothing.
  useEffect(() => {
    if (!isBatchMode || eligibleBatchDays.length === 0) return;
    if (batchDay && eligibleBatchDays.some((d) => d.date === batchDay)) return;
    setBatchDay(eligibleBatchDays[0].date);
  }, [isBatchMode, batchDay, eligibleBatchDays]);

  const selectedBatchDay = eligibleBatchDays.find((d) => d.date === batchDay) ?? null;

  // A "Disponible maintenant" cart: every line is an immediate-sale item in its
  // current window (standalone always, surplus once the cutoff has passed). Such
  // a cart is same-day and skips the batch collection-day picker entirely.
  const orderingClosed = !!batchConfig && !batchConfig.orderingOpen;
  const legacyImmediateCart =
    cartLineSaleModes.length > 0 &&
    cartLineSaleModes.every((m) => m === "standalone" || (m === "surplus" && orderingClosed));
  const requiresCalendar = requiresPreorderCalendar(restaurant, localOrderType);
  const cartIsImmediate = !requiresCalendar && (batchConfig?.immediateAvailable === true || legacyImmediateCart);
  const immediateUnavailable = showSchedulingOption && (dateOnly || requiresCalendar || schedulingConfig?.immediateAvailable === false);

  const handleOrderTypeChange = (type: OrderType) => {
    setLocalOrderType(type);
    setConfigurationError(false);
    setBatchLoading(false);
    setSchedulingLoading(false);
    // Reset scheduling state when switching type so config is re-fetched for the new type
    setWhen("now");
    setScheduledFor(null);
    setSelectedSlot(null);
    setSchedulingConfig(null);
    setBatchConfig(null);
  };

  const availableDates = schedulingConfig
    ? Object.keys(schedulingConfig.slotsByDate).sort()
    : [];

  const availableSlots =
    scheduledFor && schedulingConfig
      ? (schedulingConfig.slotsByDate[scheduledFor] ?? [])
      : [];

  const handleDateChange = (date: string) => {
    setScheduledFor(date);
    const slots = schedulingConfig?.slotsByDate[date] ?? [];
    setSelectedSlot(slots.length ? slots[0] : null);
  };

  const canConfirmSchedule = scheduledFor !== null && selectedSlot !== null;

  const handleDone = () => {
    if (cartIsImmediate) {
      // Same-day immediate sale: no scheduling, no batch day.
      onConfirm(localOrderType, null);
    } else if (isBatchMode) {
      // Batch orders are always scheduled — the only question is which day of the
      // lot. Sending the day lets the server honour it instead of defaulting to the
      // first one; the server re-validates it against the live cycle either way.
      const window = selectedBatchDay ? batchWindowFor(selectedBatchDay, localOrderType) : null;
      onConfirm(
        localOrderType,
        selectedBatchDay && window
          ? { scheduledFor: selectedBatchDay.date, selectedSlot: window }
          : null
      );
    } else if (when === "schedule" && showSchedulingOption && canConfirmSchedule) {
      onConfirm(localOrderType, { scheduledFor: scheduledFor!, selectedSlot: selectedSlot! });
    } else {
      onConfirm(localOrderType, null);
    }
    onClose();
  };

  if (website) {
    const waiting = schedulingLoading || batchLoading;
    const compact = !!websiteDesign?.chooseBeforeMenu && !!anchor;
    const canOrderNow = immediateServiceOpen && !immediateUnavailable;
    const hasTimingChange = when === "now" ? !!initialSchedulingIntent :
      scheduledFor !== initialSchedulingIntent?.scheduledFor || selectedSlot?.start !== initialSchedulingIntent?.selectedSlot.start || selectedSlot?.end !== initialSchedulingIntent?.selectedSlot.end;
    const canConfirm = !waiting && !configurationError && (isBatchMode ? cartIsImmediate || Boolean(batchConfig?.orderingOpen && selectedBatchDay) : when === "schedule" ? canConfirmSchedule : canOrderNow) &&
      (!compact || isBatchMode || hasTimingChange);
    return <dialog ref={websiteDialog} className="website-fulfillment-dialog website-schedule-dialog" data-panel={websiteDesign?.fulfillmentPanels && !!anchor || undefined} data-compact-schedule={compact || undefined} style={orderFulfillmentColorVariables(config?.customPalette, websiteDesign) as CSSProperties} aria-labelledby="website-schedule-title" onCancel={onClose}>
      {websiteDesign?.modalCover && !anchor && (websiteDesign.modalCoverUrl || restaurant.coverUrl) && <div className="website-fulfillment-cover" style={{position: "relative", isolation: "isolate", backgroundImage: websiteDesign.modalCoverFraming ? undefined : `url(${JSON.stringify(websiteDesign.modalCoverUrl || restaurant.coverUrl)})`}}>
        <FramedBackground src={(websiteDesign.modalCoverUrl || restaurant.coverUrl)!} framing={websiteDesign.modalCoverFraming} />
        {websiteDesign.modalLogo && restaurant.logoUrl && <img src={restaurant.logoUrl} alt={restaurant.name} />}
      </div>}
      <div className="website-schedule-heading">
        {!compact && onChangeLocation && <button type="button" className="website-scheduling-location" onClick={onChangeLocation}>{localOrderType === "pickup" ? websiteCopy.pickupAt : websiteCopy.deliveryTo} {localOrderType === "delivery" ? websiteAddress : restaurant.address || restaurant.name}<span aria-hidden="true">✎</span></button>}
        <h2 id="website-schedule-title">{dateOnly ? t("deliveryChooseDay") : compact ? localOrderType === "delivery" ? websiteCopy.deliveryTime : websiteCopy.pickupTime : websiteCopy.schedule}</h2>
        {compact ? <button type="button" className="website-schedule-close" aria-label={websiteCopy.close} onClick={onClose}>×</button> :
          <p>{localOrderType === "delivery" && restaurant.minimumOrderDelivery ? t("minimumOrderInfo") + " " + money(restaurant.minimumOrderDelivery) : websiteCopy.noMinimum}</p>}
      </div>
      <div className="website-schedule-options">
        {configurationError ? <p role="alert">{websiteCopy.scheduleError} <button className="underline" onClick={() => setRetryRequest(value => value + 1)}>{websiteCopy.retry}</button></p> : waiting ? <p role="status">{t("loading")}</p> : isBatchMode && !cartIsImmediate ? eligibleBatchDays.length ? eligibleBatchDays.map(day => <label key={day.date}><input type="radio" name="website-day" checked={batchDay === day.date} onChange={() => setBatchDay(day.date)} /><span>{formatWeekday(day.date, locale)} · {formatDateLabel(day.date, locale)}{!dateOnly && <small>{batchWindowFor(day, localOrderType)?.start} – {batchWindowFor(day, localOrderType)?.end}</small>}</span></label>) : <p>{t("noFulfillmentDays")}</p> : <>
          {canOrderNow && <label><input type="radio" name="website-time" checked={when === "now"} onChange={() => setWhen("now")} /><span>{websiteCopy.asap}</span></label>}
          {availableDates.length > 0 && <>
            {(!compact || canOrderNow || when !== "schedule") && <label><input type="radio" name="website-time" checked={when === "schedule"} onChange={() => setWhen("schedule")} /><span>{t(dateOnly ? "deliveryChooseDay" : "chooseATime")}</span></label>}
            {when === "schedule" && <SchedulingFields dateOnly={dateOnly} slotsByDate={schedulingConfig!.slotsByDate} selection={scheduledFor && selectedSlot ? { scheduledFor, selectedSlot } : null} list={websiteDesign?.fulfillmentPanels} onChange={value => { setScheduledFor(value.scheduledFor); setSelectedSlot(value.selectedSlot); }} />}
          </>}
          {!canOrderNow && availableDates.length === 0 && <p>{websiteCopy.noTimes}</p>}
        </>}
      </div>
      <div className="website-schedule-footer">{!compact && <button type="button" className="website-schedule-close" aria-label={websiteCopy.close} onClick={onClose}>×</button>}<button type="button" className="website-view-menu" disabled={!canConfirm} onClick={handleDone}>{websiteDesign?.fulfillmentPanels ? websiteCopy.update : websiteCopy.change}</button></div>
    </dialog>;
  }

  return (
    <AnimatePresence>
      {open && (
        <>
          {/* Backdrop */}
          <motion.div
            key="backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm"
            onClick={onClose}
          />

          {/* Bottom sheet */}
          <motion.div
            key="sheet"
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", damping: 30, stiffness: 300 }}
            onClick={(e) => e.stopPropagation()}
            className="fixed bottom-0 left-0 right-0 z-50 bg-[var(--surface)] rounded-t-3xl overflow-hidden h-[92vh] flex flex-col"
          >
            {view === "main" ? (
              /* ── MAIN VIEW ── */
              <>
                {/* Header */}
                <div className="flex items-center justify-between px-6 pt-6 pb-4">
                  <h2 className="text-xl font-bold text-[var(--text)]">{t("orderDetails")}</h2>
                  <button
                    onClick={onClose}
                    className="w-8 h-8 flex items-center justify-center rounded-full bg-[var(--surface-subtle)] text-[var(--text-muted)] hover:bg-[var(--divider)] transition"
                    aria-label="Close"
                  >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>

                {/* Order type tab toggle — always shown for non-dine-in */}
                {(restaurant.deliveryEnabled || restaurant.pickupEnabled) && (
                  <div className="px-6 pb-4">
                    <div className="flex rounded-2xl bg-[var(--surface-subtle)] p-1 gap-1">
                      {restaurant.deliveryEnabled && (
                        <button
                          onClick={() => handleOrderTypeChange("delivery")}
                          className={`flex-1 flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-semibold transition ${
                            localOrderType === "delivery"
                              ? "bg-[var(--surface)] text-[var(--text)] shadow-sm"
                              : "text-[var(--text-muted)]"
                          }`}
                        >
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16V6a1 1 0 00-1-1H4a1 1 0 00-1 1v10a1 1 0 001 1h1m8-1a1 1 0 01-1 1H9m4-1V8a1 1 0 011-1h2.586a1 1 0 01.707.293l3.414 3.414a1 1 0 01.293.707V16a1 1 0 01-1 1h-1m-6-1a1 1 0 001 1h1M5 17a2 2 0 104 0m-4 0a2 2 0 114 0m6 0a2 2 0 104 0m-4 0a2 2 0 114 0" />
                          </svg>
                          {t("delivery")}
                        </button>
                      )}
                      {restaurant.pickupEnabled && (
                        <button
                          onClick={() => handleOrderTypeChange("pickup")}
                          className={`flex-1 flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-semibold transition ${
                            localOrderType === "pickup"
                              ? "bg-[var(--surface)] text-[var(--text)] shadow-sm"
                              : "text-[var(--text-muted)]"
                          }`}
                        >
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z" />
                          </svg>
                          {t("pickup")}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Minimum order info for delivery */}
                {localOrderType === "delivery" && (restaurant.minimumOrderDelivery ?? 0) > 0 && (
                  <div className="mx-6 mb-4 flex items-center gap-2 rounded-xl bg-amber-500/10 px-4 py-3 text-sm">
                    <svg className="w-4 h-4 text-amber-500 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    <span className="text-amber-700 font-medium">
                      {t("minimumOrderInfo")} {money(restaurant.minimumOrderDelivery)}
                    </span>
                  </div>
                )}

                <div className="h-px bg-[var(--divider)] mx-6" />

                {/* Batch fulfillment info — replaces "When?" when batch mode is active */}
                {isBatchMode ? (
                  <div className="px-6 pt-5 pb-2">
                    <p className="text-base font-bold text-[var(--text)] mb-3">{t("fulfillmentInfo")}</p>
                    {batchLoading ? (
                      <div className="text-center text-[var(--text-muted)] animate-pulse py-4">
                        {t("loadingFulfillmentSchedule")}
                      </div>
                    ) : cartIsImmediate ? (
                      <div className="rounded-2xl border-2 border-emerald-500 bg-emerald-500/5 p-4">
                        <p className="font-semibold text-emerald-700">{t("immediatePickupToday")}</p>
                      </div>
                    ) : batchConfig && !batchConfig.orderingOpen ? (
                      <div className="rounded-2xl border-2 border-amber-500 bg-amber-500/5 p-4">
                        <p className="font-semibold text-amber-700">{t("orderingCurrentlyClosed")}</p>
                        <p className="text-sm text-[var(--text-muted)] mt-1">
                          {t("nextOrderingWindowSoon")}
                        </p>
                      </div>
                    ) : eligibleBatchDays.length > 0 ? (
                      <div className="space-y-3">
                        {eligibleBatchDays.length > 1 && (
                          <p className="text-sm text-[var(--text-muted)]">
                            {localOrderType === "delivery" ? t("chooseDeliveryDay") : t("choosePickupDay")}
                          </p>
                        )}
                        {eligibleBatchDays.map((day) => {
                          const window = batchWindowFor(day, localOrderType);
                          const isSelected = day.date === batchDay;
                          return (
                            <button
                              key={day.date}
                              type="button"
                              onClick={() => setBatchDay(day.date)}
                              aria-pressed={isSelected}
                              className={`w-full flex items-center gap-4 p-4 rounded-2xl border-2 transition text-left ${
                                isSelected
                                  ? "border-blue-500 bg-blue-500/5"
                                  : "border-[var(--divider)] bg-[var(--surface)]"
                              }`}
                            >
                              <span
                                className={`w-6 h-6 rounded-full border-2 flex items-center justify-center flex-shrink-0 ${
                                  isSelected ? "border-blue-500" : "border-[var(--text-muted)]"
                                }`}
                              >
                                {isSelected && <span className="w-3 h-3 rounded-full bg-blue-500 block" />}
                              </span>
                              <div className="flex-1">
                                <p className="font-semibold text-[var(--text)]">
                                  {formatWeekday(day.date, locale)} · {formatDateLabel(day.date, locale)}
                                </p>
                                {window && (
                                  <p className="text-sm text-[var(--text-muted)]">
                                    {!dateOnly && <>{localOrderType === "delivery" ? t("deliveryWindow") : t("pickupWindow")}: {window.start} – {window.end}</>}
                                  </p>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="text-center text-[var(--text-muted)] py-4">
                        {batchConfig?.constrainedBy
                          ? t("noEligibleFulfillmentDays")
                              .replace("{item}", batchConfig.constrainedBy.name)
                              .replace("{hours}", String(Math.ceil(batchConfig.constrainedBy.leadTimeMinutes / 60)))
                          : t("noFulfillmentDays")}
                      </div>
                    )}
                  </div>
                ) : (
                  /* When? — Standard scheduling options */
                  <div className="px-6 pt-5 pb-2">
                    <p className="text-base font-bold text-[var(--text)] mb-3">{t("when")}</p>

                    {/* Standard */}
                    <button
                      onClick={() => {
                        if (!immediateUnavailable) setWhen("now");
                      }}
                      disabled={immediateUnavailable}
                      className={`w-full flex items-center gap-4 p-4 rounded-2xl border-2 transition mb-3 ${
                        when === "now"
                          ? "border-blue-500 bg-blue-500/5"
                          : "border-[var(--divider)] bg-[var(--surface)]"
                      } ${immediateUnavailable ? "opacity-50 cursor-not-allowed" : ""}`}
                    >
                      <span
                        className={`w-6 h-6 rounded-full border-2 flex items-center justify-center flex-shrink-0 ${
                          when === "now" ? "border-blue-500" : "border-[var(--text-muted)]"
                        }`}
                      >
                        {when === "now" && <span className="w-3 h-3 rounded-full bg-blue-500 block" />}
                      </span>
                      <div className="text-left">
                        <p className="font-semibold text-[var(--text)]">{t("standard")}</p>
                        <p className="text-sm text-[var(--text-muted)]">
                          {localOrderType === "delivery" ? "25-35 min" : "10-15 min"}
                        </p>
                      </div>
                    </button>

                    {immediateUnavailable && schedulingConfig && (
                      <div className="mb-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-[var(--text)]">
                        <p className="font-semibold">{t(requiresCalendar ? "preorderCalendarRequired" : "cartNeedsPreparation")}</p>
                        <p className="mt-1 text-[var(--text-muted)]">
                          {requiresCalendar && schedulingConfig.leadTimeMinutes === 0 ? t("chooseDateCta") : schedulingConfig.constrainedBy
                            ? t("cartNeedsPreparationItem")
                                .replace("{item}", schedulingConfig.constrainedBy.name)
                                .replace("{hours}", String(Math.ceil(schedulingConfig.constrainedBy.leadTimeMinutes / 60)))
                            : t("cartNeedsPreparationDefault").replace("{hours}", String(Math.ceil(schedulingConfig.leadTimeMinutes / 60)))}
                        </p>
                      </div>
                    )}

                    {/* Schedule (pickup + scheduling enabled only) */}
                    {showSchedulingOption && (
                      <button
                        onClick={() => {
                          setWhen("schedule");
                          setView("schedule");
                        }}
                        className={`w-full flex items-center gap-4 p-4 rounded-2xl border-2 transition ${
                          when === "schedule"
                            ? "border-amber-500 bg-amber-500/5"
                            : "border-[var(--divider)] bg-[var(--surface)]"
                        }`}
                      >
                        <span
                          className={`w-6 h-6 rounded-full border-2 flex items-center justify-center flex-shrink-0 ${
                            when === "schedule" ? "border-amber-500" : "border-[var(--text-muted)]"
                          }`}
                        >
                          {when === "schedule" && (
                            <span className="w-3 h-3 rounded-full bg-amber-500 block" />
                          )}
                        </span>
                        <div className="text-left flex-1">
                          <p className="font-semibold text-[var(--text)]">{t("schedule")}</p>
                          <p className="text-sm text-[var(--text-muted)]">
                            {when === "schedule" && scheduledFor && selectedSlot
                              ? dateOnly ? formatDateLabel(scheduledFor,locale) : `${formatDateLabel(scheduledFor)} · ${selectedSlot.start} – ${selectedSlot.end}`
                              : t(dateOnly ? "deliveryChooseDay" : "chooseATime")}
                          </p>
                        </div>
                        <svg className="w-4 h-4 text-[var(--text-muted)]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                        </svg>
                      </button>
                    )}
                  </div>
                )}

                {configurationError && <p role="alert" className="px-6">{websiteCopy.scheduleError} <button className="underline" onClick={() => setRetryRequest(value => value + 1)}>{websiteCopy.retry}</button></p>}

                {/* Done */}
                <div className="px-6 pt-4 pb-8">
                  <button
                    onClick={handleDone}
                    disabled={
                      configurationError || schedulingLoading || batchLoading ||
                      (requiresCalendar && (isBatchMode ? !batchConfig?.enabled : !schedulingConfig?.enabled || !canConfirmSchedule || when !== "schedule")) ||
                      (!cartIsImmediate && isBatchMode && batchConfig !== null && !batchConfig.orderingOpen) ||
                      (!cartIsImmediate && isBatchMode && batchConfig !== null && eligibleBatchDays.length === 0) ||
                      (!isBatchMode && when === "schedule" && !canConfirmSchedule)
                    }
                    className="w-full py-4 rounded-2xl bg-brand text-white font-bold text-base shadow-lg shadow-brand/25 hover:bg-brand-dark transition disabled:opacity-50"
                  >
                    {t("done")}
                  </button>
                </div>
              </>
            ) : (
              /* ── SCHEDULE VIEW ── */
              <>
                {/* Header */}
                <div className="flex items-center justify-between px-6 pt-6 pb-2">
                  <button
                    onClick={() => setView("main")}
                    className="w-10 h-10 flex items-center justify-center rounded-full border-2 border-amber-500 text-amber-500 hover:bg-amber-500/10 transition"
                    aria-label="Back"
                  >
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M15 19l-7-7 7-7" />
                    </svg>
                  </button>
                  <button
                    onClick={onClose}
                    className="w-8 h-8 flex items-center justify-center rounded-full bg-[var(--surface-subtle)] text-[var(--text-muted)] hover:bg-[var(--divider)] transition"
                    aria-label="Close"
                  >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>

                <div className="px-6 pb-4">
                  <h2 className="text-xl font-bold text-[var(--text)]">{t("schedule")}</h2>
                </div>

                {schedulingLoading ? (
                  <div className="px-6 py-10 text-center text-[var(--text-muted)] animate-pulse">
                    {t("loadingAvailableSlots")}
                  </div>
                ) : availableDates.length === 0 && !schedulingLoading ? (
                  <div className="px-6 py-10 text-center text-[var(--text-muted)]">
                    {t("noAvailableSlots")}
                  </div>
                ) : (
                  <div className="px-6 py-2 flex gap-4">
                    {/* Day dropdown */}
                    <div className="flex-1">
                      <label className="block text-xs font-semibold text-[var(--text-muted)] mb-2 uppercase tracking-wide">
                        {t("day")}
                      </label>
                      <div className="relative">
                        <select
                          value={scheduledFor ?? ""}
                          onChange={(e) => handleDateChange(e.target.value)}
                          className="w-full px-4 py-4 border-2 border-[var(--divider)] rounded-2xl bg-[var(--surface)] text-[var(--text)] font-semibold text-sm appearance-none focus:outline-none focus:border-brand"
                        >
                          {availableDates.map((date) => (
                            <option key={date} value={date}>
                              {formatDateLabel(date)}
                            </option>
                          ))}
                        </select>
                        <svg className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-muted)] pointer-events-none" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                        </svg>
                      </div>
                    </div>

                    {/* Time dropdown */}
                    {!dateOnly && <div className="flex-1">
                      <label className="block text-xs font-semibold text-[var(--text-muted)] mb-2 uppercase tracking-wide">
                        {t("time")}
                      </label>
                      <div className="relative">
                        <select
                          value={selectedSlot?.start ?? ""}
                          onChange={(e) => {
                            const slot = availableSlots.find((s) => s.start === e.target.value);
                            if (slot) setSelectedSlot(slot);
                          }}
                          disabled={availableSlots.length === 0}
                          className="w-full px-4 py-4 border-2 border-[var(--divider)] rounded-2xl bg-[var(--surface)] text-[var(--text)] font-semibold text-sm appearance-none focus:outline-none focus:border-brand disabled:opacity-50"
                        >
                          {availableSlots.map((slot) => (
                            <option key={slot.start} value={slot.start}>
                              {slot.start}
                            </option>
                          ))}
                        </select>
                        <svg className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-muted)] pointer-events-none" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                        </svg>
                      </div>
                    </div>}
                  </div>
                )}

                {/* Confirm */}
                <div className="px-6 pt-4 pb-8">
                  <button
                    onClick={() => { if (canConfirmSchedule) setView("main"); }}
                    disabled={!canConfirmSchedule}
                    className="w-full py-4 rounded-2xl bg-brand text-white font-bold text-base shadow-lg shadow-brand/25 hover:bg-brand-dark transition disabled:opacity-50"
                  >
                    {t("confirm")}
                  </button>
                </div>
              </>
            )}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
