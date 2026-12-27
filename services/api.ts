import { customerEmailHeaders, type StorefrontEmailContext } from "@/lib/storefront-email";
import { recordOrderingConversion, usedOrderingAssistant } from "@/lib/assistant-metrics";
import { assistantEventMediaType, readOrderAssistantStream } from "@/lib/order-assistant-stream";
import { IMMEDIATE_GROUP_ID, includePreparedPickupDates } from "@/lib/immediate-menu";
import { readOrderLifecycleV2, type OrderLifecycleV2Read } from '@/lib/order-lifecycle-v2';
import { checkedWalletCapabilities, checkedWalletAssertion, checkedGoogleWalletURL } from "@/lib/loyalty-wallet";
import { loyaltyCheckoutEnabled } from "@/lib/loyalty-checkout";
import { checkedOrderCredits, checkedLoyaltyRewards, checkedLoyaltyProgram, checkedLoyaltyMembership, checkedLoyaltyEnrollment } from "@/lib/loyalty";
import type { LoyaltyProgram, LoyaltyMembershipSnapshot, LoyaltyEnrollmentInput } from "@/lib/types";
import { normalizeCustomerPhone } from "@/lib/customer-phone";
import { readOrderLifecycle } from "@/lib/order-lifecycle";
import { mapCourierTracking } from "@/lib/courier-tracking";
import { runtimeFetch as fetch, runtimeApiOrigin } from '#foody-runtime-fetch';
import {
  commerceProvider, reportCommerceEvent, reportCommercePaymentLink,
  reportRequestFailure, responseTelemetry, type CommerceFailure, type CommerceProvider,
} from '@/lib/sentry';
import { browserApiOrigin } from '@/lib/api-origin';
import { confirmationItems } from "@/lib/order-summary";
import {
  BatchFulfillmentConfigResponse,
  FulfillmentCartItem,
  CourierTracking,
  MenuData,
  MenuItem,
  MenuResponse,
  ModifierSet,
  OrderDeliveryInfo,
  OrderPayload,
  OrderResponse,
  OrderSource,
  OrderStatus,
  OrderType,
  PaymentStatus,
  Restaurant,
  SchedulingConfigResponse,
  DeliveryCalendar,
  SchedulingTimeSlot,
  SessionGuest,
  TableOrder,
  TableAssistanceRequest,
  TableAssistanceType,
  TableSession,
  VerifoneWallet,
  WebsiteSection,
} from "@/lib/types";
import { CURRENCY_CODE } from "@/lib/constants";
import { mapWebsiteConfig } from "@/lib/websiteConfig";
import {
  normalizeCategoryNavigation,
  type CategoryNavigationConfig,
} from "@/lib/categoryNavigation";
const API_BASE = browserApiOrigin(process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8080");
const API_PREFIX = `${API_BASE}/api/v1`;
const PUBLIC_PREFIX = `${API_PREFIX}/public`;
const CUSTOMER_AUTH_PREFIX = "/api/customer-auth";
const CUSTOMER_API_PREFIX = "/api/customer-api";

export type ChainOrderBranch = {
  restaurantId: number;
  name: string;
  slug: string;
  address?: string;
  countryCode?: string;
  phone?: string;
  logoUrl?: string;
  latitude?: number;
  longitude?: number;
  timezone: string;
  openingHours?: string;
  openingHoursConfig?: Restaurant["openingHoursConfig"];
  pickupEnabled: boolean;
  deliveryEnabled: boolean;
  dineInEnabled: boolean;
  ordersPaused: boolean;
  isOpen: boolean;
  nextOpening?: string;
  shortDescription?: string;
};

export type ChainOrderEntry = {
  chain: {
    id: number;
    name: string;
    slug: string;
    logoUrl?: string;
    coverUrl?: string;
    defaultLocale: string;
    primaryRestaurantId?: number;
  };
  branches: ChainOrderBranch[];
};

type RawChainOrderBranch = {
  restaurant_id: number;
  name: string;
  slug: string;
  address?: string;
  country_code?: string;
  phone?: string;
  logo_url?: string;
  latitude?: number;
  longitude?: number;
  timezone?: string;
  opening_hours?: string;
  opening_hours_config?: Restaurant["openingHoursConfig"];
  pickup_enabled: boolean;
  delivery_enabled: boolean;
  dine_in_enabled: boolean;
  orders_paused: boolean;
  is_open: boolean;
  next_opening?: string;
  short_description?: string;
};

export type ResolvedChainOrderBranch = ChainOrderBranch & {
  distanceKm?: number;
  deliveryFee?: number;
  minimumOrder?: number;
};

export type ResolveChainOrderResult = {
  resolved: boolean;
  reason?: "address_unresolved" | "outside_zone";
  branches: ResolvedChainOrderBranch[];
};

function mapChainOrderBranch(branch: RawChainOrderBranch): ChainOrderBranch {
  return {
    restaurantId: branch.restaurant_id,
    name: branch.name,
    slug: branch.slug,
    address: branch.address,
    countryCode: branch.country_code || 'IL',
    phone: branch.phone,
    logoUrl: branch.logo_url,
    latitude: branch.latitude,
    longitude: branch.longitude,
    timezone: branch.timezone || "Asia/Jerusalem",
    openingHours: branch.opening_hours,
    openingHoursConfig: branch.opening_hours_config,
    pickupEnabled: branch.pickup_enabled,
    deliveryEnabled: branch.delivery_enabled,
    dineInEnabled: branch.dine_in_enabled,
    ordersPaused: branch.orders_paused,
    isOpen: branch.is_open,
    nextOpening: branch.next_opening,
    shortDescription: branch.short_description,
  };
}

/** Loads the complete public chain selector in one request. */
export async function fetchChainOrderEntry(
  idOrSlug: string,
  orderType: "pickup" | "delivery" = "pickup",
): Promise<ChainOrderEntry> {
  const res = await fetch(
    `${PUBLIC_PREFIX}/chains/${encodeURIComponent(idOrSlug)}/order-entry?order_type=${orderType}`,
    { cache: "no-store" },
  );
  const data = await handleResponse<{
    chain: {
      id: number;
      name: string;
      slug: string;
      logo_url?: string;
      cover_url?: string;
      default_locale?: string;
      primary_restaurant_id?: number;
    };
    branches: RawChainOrderBranch[];
  }>(res);
  return {
    chain: {
      id: data.chain.id,
      name: data.chain.name,
      slug: data.chain.slug,
      logoUrl: data.chain.logo_url,
      coverUrl: data.chain.cover_url,
      defaultLocale: data.chain.default_locale || "en",
      primaryRestaurantId: typeof data.chain.primary_restaurant_id === "number" ? data.chain.primary_restaurant_id : undefined,
    },
    branches: (data.branches ?? []).map(mapChainOrderBranch),
  };
}

/** Resolves the branches that can actually serve a pickup or delivery point. */
export async function resolveChainOrderBranches(
  idOrSlug: string,
  input: { orderType: "pickup" | "delivery"; address?: string; city?: string; latitude?: number; longitude?: number },
): Promise<ResolveChainOrderResult> {
  const res = await fetch(`${PUBLIC_PREFIX}/chains/${encodeURIComponent(idOrSlug)}/resolve-order-branch`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      order_type: input.orderType,
      address: input.address,
      city: input.city,
      latitude: input.latitude,
      longitude: input.longitude,
    }),
  });
  const data = await handleResponse<{
    resolved: boolean;
    reason?: "address_unresolved" | "outside_zone";
    branches: Array<RawChainOrderBranch & { distance_km?: number; delivery_fee?: number; minimum_order?: number }>;
  }>(res);
  return {
    resolved: data.resolved,
    reason: data.reason,
    branches: (data.branches ?? []).map((branch) => ({
      ...mapChainOrderBranch(branch),
      distanceKm: branch.distance_km,
      deliveryFee: branch.delivery_fee,
      minimumOrder: branch.minimum_order,
    })),
  };
}

/** Emits a privacy-safe rollout funnel event; failures never block ordering. */
export async function trackChainOrderEntryEvent(
  idOrSlug: string,
  input: { event: "view" | "branch_selected"; orderType: "pickup" | "delivery"; locale: string; restaurantId?: number },
): Promise<void> {
  const res = await fetch(`${PUBLIC_PREFIX}/chains/${encodeURIComponent(idOrSlug)}/order-entry-events`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      event: input.event,
      order_type: input.orderType,
      locale: input.locale,
      restaurant_id: input.restaurantId,
    }),
    keepalive: true,
  });
  if (!res.ok) throw new ApiError("Could not record chain event", res.status);
}

/** Synthetic group id for the "Disponible maintenant" (immediate-sale) section.
 *  Its items carry this as `groupId`; the checkout classifies a cart as immediate
 *  when every line is an immediate-sale item (see `isImmediateItem`). */
export { IMMEDIATE_GROUP_ID } from "@/lib/immediate-menu";

/** True when an item is sold through the immediate ("Disponible maintenant")
 *  channel right now. Standalone items always are; surplus items only once the
 *  batch ordering window has closed. Mirrors the server classifier so the web
 *  never lets a mixed / out-of-window cart reach checkout. */
export function isImmediateItem(
  item: { immediateSaleMode?: string } | undefined,
  orderingClosed: boolean,
): boolean {
  const mode = item?.immediateSaleMode ?? "";
  if (mode === "standalone") return true;
  if (mode === "surplus") return orderingClosed;
  return false;
}
const WS_BASE = typeof window === "undefined" ? (process.env.NEXT_PUBLIC_WS_BASE_URL ?? API_BASE.replace(/^http/, "ws")) : API_BASE.replace(/^http/, "ws");
const API_TOKEN = process.env.NEXT_PUBLIC_API_TOKEN;

export class ApiError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.status = status;
  }
}

async function handleResponse<T>(res: Response, commerce?: CommerceFailure): Promise<T> {
  if (!res.ok) {
    const raw = await res.text();
    let message = raw || "API error";
    // Try to extract a human-readable message from JSON error responses
    try {
      const parsed = JSON.parse(raw);
      message = parsed.details || parsed.message || parsed.error || raw;
    } catch {
      // Not JSON, use raw text
    }
    throw new ApiError(message, res.status);
  }
  try {
    return await res.json() as T;
  } catch (error) {
    if ((error as Error | null)?.name !== 'AbortError') {
      reportRequestFailure(commerce ? 'checkout' : 'api', 'invalid_response', {
        ...responseTelemetry(res.headers),
        commerce,
      });
    }
    throw error;
  }
}

async function commerceRequest<T>(url: string, options: RequestInit, failure: CommerceFailure) {
  const response = await fetch(url, options, failure);
  const data = await handleResponse<T>(response, failure);
  return { data, telemetry: responseTelemetry(response.headers) };
}

function recordChargeResult(
  data: { completed?: boolean; declined?: boolean },
  details: Parameters<typeof reportCommerceEvent>[1],
) {
  if (data?.declined === true) reportCommerceEvent('payment.declined', details);
  else if (data?.completed === true) reportCommerceEvent('payment.completed', details);
}

function authHeaders(): HeadersInit | undefined {
  return API_TOKEN ? { Authorization: `Bearer ${API_TOKEN}` } : undefined;
}

export type GuestAuthAccount = {
  id: number;
  email: string;
  name: string;
  picture?: string;
  phone?: string;
  email_verified?: boolean;
  // Saved delivery address (set from past delivery orders / edited in the admin),
  // used to autofill the checkout for returning signed-in guests.
  address?: string;
  city?: string;
  floor?: string;
  apt?: string;
  entry_code?: string;
  delivery_notes?: string;
};

/** Refresh the signed-in guest's account (e.g. phone backfilled from orders). */
export async function fetchMe(): Promise<GuestAuthAccount | null> {
  const res = await fetch(`${CUSTOMER_AUTH_PREFIX}/session`, {
    cache: "no-store",
    credentials: "same-origin",
  });
  if (!res.ok) return null;
  const data = await handleResponse<{ account: GuestAuthAccount }>(res);
  return data.account ?? null;
}

/** Exchange a Google ID token for a guest session. */
export async function googleLogin(
  idToken: string
): Promise<{ account: GuestAuthAccount }> {
  const res = await fetch(`${CUSTOMER_AUTH_PREFIX}/google`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify({ id_token: idToken }),
  });
  return handleResponse<{ account: GuestAuthAccount }>(res);
}

/** Redeems a code from the Google popup for a guest session through the Web gateway. */
export async function googleCodeLogin(code: string): Promise<{ account: GuestAuthAccount }> {
  const res = await fetch(`${CUSTOMER_AUTH_PREFIX}/google/code`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" },
    credentials: "same-origin",
    body: JSON.stringify({ code }),
  });
  return handleResponse<{ account: GuestAuthAccount }>(res);
}

/** Public SDK settings for the optional customer identity providers. */
export type CustomerSocialProviders = {
  google_oauth_popup?: boolean;
  facebook?: { app_id: string; api_version: string };
  apple?: { client_id: string; redirect_uri: string };
};

/** Loads public settings for configured social sign-in methods, never secrets. */
export async function fetchCustomerSocialProviders(): Promise<CustomerSocialProviders> {
  const response = await fetch(`${CUSTOMER_AUTH_PREFIX}/providers`, { cache: "no-store", credentials: "same-origin" });
  return handleResponse<CustomerSocialProviders>(response);
}

/** Starts a short-lived browser-bound SDK flow in the same-origin gateway. */
export async function startCustomerSocialSignIn(provider: "facebook" | "apple"): Promise<{ state: string; nonce: string; createdAt: number }> {
  const response = await fetch(`${CUSTOMER_AUTH_PREFIX}/social/${provider}/start`, { method: "POST", credentials: "same-origin" });
  return handleResponse(response);
}

/** Exchanges SDK credentials for an HttpOnly session through the same-origin gateway. */
export async function loginCustomerSocial(provider: "facebook" | "apple", input: { state: string; access_token?: string; code?: string; name?: string }): Promise<{ account: GuestAuthAccount }> {
  const response = await fetch(`${CUSTOMER_AUTH_PREFIX}/${provider}`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
  return handleResponse(response);
}

/** Creates or password-authenticates an isolated checkout account without an OTP. */
export async function enrollCheckoutAccount(input: { email: string; name: string; password: string }): Promise<{ account: GuestAuthAccount }> {
  const response = await fetch(`${CUSTOMER_AUTH_PREFIX}/checkout`, { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify(input) });
  return handleResponse<{ account: GuestAuthAccount }>(response);
}

export type VerifoneWalletCapabilities = {
  apple_pay?: boolean;
  google_pay?: {
    environment: "sandbox" | "production";
    merchant_name: string;
    gateway_merchant_id: string;
    merchant_id?: string;
  };
};

/** Loads public restaurant payment capabilities. */
export async function fetchPaymentCapabilities(restaurantId: string): Promise<{ enabled: boolean; hosted_signup_enabled: boolean; direct_card_enabled: boolean; direct_card_save_enabled?: boolean; verifone_card_flow?: "hosted" | "iframe" | "integrated"; wallets?: VerifoneWalletCapabilities }> {
  const response = await fetch(`${CUSTOMER_API_PREFIX}/payment-capabilities?restaurant_id=${encodeURIComponent(restaurantId)}`, { cache: "no-store" });
  return handleResponse(response);
}

export async function registerCustomerEmail(input: {
  email: string;
  name: string;
  password: string;
}, context?: StorefrontEmailContext): Promise<void> {
  const res = await fetch(`${CUSTOMER_AUTH_PREFIX}/email/register`, {
    method: "POST",
    headers: customerEmailHeaders(context),
    credentials: "same-origin",
    body: JSON.stringify(input),
  });
  await handleResponse<{ verification_required: boolean }>(res);
}

export async function resendCustomerVerificationCode(email: string, context?: StorefrontEmailContext): Promise<void> {
  const res = await fetch(`${CUSTOMER_AUTH_PREFIX}/email/resend`, {
    method: "POST",
    headers: customerEmailHeaders(context),
    credentials: "same-origin",
    body: JSON.stringify({ email }),
  });
  await handleResponse<{ verification_required: boolean }>(res);
}

export async function verifyCustomerEmail(
  email: string,
  code: string,
  context?: StorefrontEmailContext,
): Promise<{ account: GuestAuthAccount }> {
  const res = await fetch(`${CUSTOMER_AUTH_PREFIX}/email/verify`, {
    method: "POST",
    headers: customerEmailHeaders(context),
    credentials: "same-origin",
    body: JSON.stringify({ email, code }),
  });
  return handleResponse<{ account: GuestAuthAccount }>(res);
}

export async function loginCustomerEmail(
  email: string,
  password: string
): Promise<{ account: GuestAuthAccount }> {
  const res = await fetch(`${CUSTOMER_AUTH_PREFIX}/email/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify({ email, password }),
  });
  return handleResponse<{ account: GuestAuthAccount }>(res);
}

/** Requests the same private email ownership check for new and returning customers. */
export async function requestCustomerEmailCode(email: string, name?: string): Promise<void> {
  const res = await fetch(`${CUSTOMER_AUTH_PREFIX}/email/code`, {
    method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin",
    body: JSON.stringify({ email, name }),
  });
  await handleResponse<{ verification_required: boolean }>(res);
}

/** Opens a customer session only after verifying the one-time email code. */
export async function verifyCustomerEmailCode(email: string, code: string): Promise<{ account: GuestAuthAccount }> {
  const res = await fetch(`${CUSTOMER_AUTH_PREFIX}/email/code/verify`, {
    method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin",
    body: JSON.stringify({ email, code }),
  });
  return handleResponse<{ account: GuestAuthAccount }>(res);
}

export async function requestCustomerPasswordReset(email: string, context?: StorefrontEmailContext): Promise<void> {
  const res = await fetch(`${CUSTOMER_AUTH_PREFIX}/email/password/forgot`, {
    method: "POST",
    headers: customerEmailHeaders(context),
    credentials: "same-origin",
    body: JSON.stringify({ email }),
  });
  await handleResponse<{ accepted: boolean }>(res);
}

export async function resetCustomerPassword(input: {
  email: string;
  code: string;
  newPassword: string;
}, context?: StorefrontEmailContext): Promise<void> {
  const res = await fetch(`${CUSTOMER_AUTH_PREFIX}/email/password/reset`, {
    method: "POST",
    headers: customerEmailHeaders(context),
    credentials: "same-origin",
    body: JSON.stringify({
      email: input.email,
      code: input.code,
      new_password: input.newPassword,
    }),
  });
  if (!res.ok) await handleResponse<never>(res);
}

export type GuestOrderItem = {
  /** Read-only staff exception; guest selection rules are unchanged. */
  combo_substitution?: boolean;
  menu_item_id: number;
  name: string;
  quantity: number;
  selected_variant_id?: number;
  combo_item_id?: number;
  combo_name?: string;
};
export type GuestOrder = {
  id: number;
  restaurant_id: number;
  created_at: string;
  total: number;
  items: GuestOrderItem[];
  // Present for the full history view; omitted/ignored by the reorder sheet.
  receipt_token?: string;
  order_type?: OrderType;
  order_status?: OrderStatus;
  payment_status?: PaymentStatus;
  item_count?: number;

};

/**
 * The signed-in guest's recent orders (for reorder + the account history page).
 * Pass `restaurantId` to scope to one restaurant, or omit it for every
 * restaurant the guest has ordered from. `limit` defaults server-side to 10.
 */
export async function fetchMyOrders(
  restaurantId?: string,
  limit?: number
): Promise<GuestOrder[]> {
  const params = new URLSearchParams();
  if (restaurantId) params.set("restaurant_id", restaurantId);
  if (limit) params.set("limit", String(limit));
  const qs = params.toString();
  const res = await fetch(`${CUSTOMER_API_PREFIX}/me/orders${qs ? `?${qs}` : ""}`, {
    credentials: "same-origin",
    cache: "no-store",
  });
  const data = await handleResponse<{ orders: GuestOrder[] }>(res);
  return data.orders ?? [];
}

export async function fetchRestaurants() {
  // prefer public list; fallback to protected if token provided
  const url = API_TOKEN ? `${API_PREFIX}/restaurants` : `${PUBLIC_PREFIX}/restaurants`;
  const res = await fetch(url, { headers: authHeaders() });
  return handleResponse<{ restaurants: { id: number; name: string; slug?: string }[] }>(res);
}

/** Loads public restaurant settings, optionally cancelling an abandoned request. */
export async function fetchRestaurant(idOrSlug: string, signal?: AbortSignal): Promise<Restaurant> {
  const prefix = typeof window === "undefined" ? PUBLIC_PREFIX : CUSTOMER_API_PREFIX;
  const res = await fetch(`${prefix}/restaurants/${encodeURIComponent(idOrSlug)}`, {
    signal,
    cache: "no-store",
    next: { revalidate: 0 }
  });
  const data = await handleResponse<{ restaurant: any }>(res);
  return {
    id: data.restaurant.id,
    name: data.restaurant.name,
    slug: data.restaurant.slug,
    address: data.restaurant.address,
    countryCode: data.restaurant.country_code || 'IL',
    timezone: data.restaurant.timezone || undefined,
    logoUrl: data.restaurant.logo_url,
    coverUrl: data.restaurant.cover_url,
    coverDisplayMode: data.restaurant.cover_display_mode || "cover",
    coverFocalX: typeof data.restaurant.cover_focal_x === "number" ? data.restaurant.cover_focal_x : 50,
    coverFocalY: typeof data.restaurant.cover_focal_y === "number" ? data.restaurant.cover_focal_y : 50,
    backgroundColor: data.restaurant.background_color || undefined,
    description: data.restaurant.description,
    defaultLocale: data.restaurant.default_locale || undefined,
    currency: data.restaurant.currency || undefined,
    vatRate: typeof data.restaurant.vat_rate === "number" ? data.restaurant.vat_rate : undefined,
    onlinePaymentOnly: data.restaurant.online_payment_only ?? false,
    cashPaymentPolicy: data.restaurant.cash_payment_policy ?? 'trusted_only',
    cashCardGuaranteeRequired: data.restaurant.cash_card_guarantee_required === true,
    cashCardGuaranteeSupported: data.restaurant.cash_card_guarantee_supported === true,
    weightHoldBufferPercent: typeof data.restaurant.weight_hold_buffer_percent === "number" ? data.restaurant.weight_hold_buffer_percent : undefined,
    phone: data.restaurant.phone,
    openingHours: data.restaurant.opening_hours,
    openingHoursConfig: data.restaurant.opening_hours_config || undefined,
    calendarClosures: data.restaurant.calendar_closures ?? [],
    deliveryEnabled: data.restaurant.delivery_enabled ?? false,
    pickupEnabled: data.restaurant.pickup_enabled ?? true,
    dineInEnabled: data.restaurant.dine_in_enabled ?? true,
    cateringEnabled: data.restaurant.catering_enabled ?? false,
    cateringOnly: data.restaurant.catering_only ?? false,
    storiesNavigationAvailable:
      data.restaurant.stories_navigation_available === true,
    requireDineInPrepayment: data.restaurant.require_dine_in_prepayment ?? false,
    requirePickupPrepayment: data.restaurant.require_pickup_prepayment ?? true,
    requireDeliveryPrepayment: data.restaurant.require_delivery_prepayment ?? true,
    aiAssistantEnabled: data.restaurant.ai_assistant_enabled ?? false,
    aiAssistantTrigger: data.restaurant.ai_assistant_trigger || "manual",
    aiAssistantTriggerDelay: data.restaurant.ai_assistant_trigger_delay ?? 45,
    serviceMode: data.restaurant.service_mode || undefined,
    rushMode: data.restaurant.rush_mode ?? false,
    customDomain: data.restaurant.custom_domain || undefined,
    ordersPaused: data.restaurant.orders_paused ?? false,
    orderingTestAccessExpiresAt: data.restaurant.ordering_test_access_expires_at || undefined,
    tipsEnabled: data.restaurant.tips_enabled ?? true,
    otpMode: data.restaurant.otp_mode === 'required' ? 'required' : 'skip',
    preordersOnly: data.restaurant.preorders_only ?? false,
    schedulingEnabled: data.restaurant.scheduling_enabled ?? false,
    schedulingMinDaysAhead: data.restaurant.scheduling_min_days_ahead ?? 1,
    schedulingLeadTimeMinutes: data.restaurant.scheduling_lead_time_minutes ?? undefined,
    schedulingPreparationTimeBasis: data.restaurant.scheduling_preparation_time_basis ?? "elapsed",
    schedulingPreparationStartTime: data.restaurant.scheduling_preparation_start_time ?? "09:00",
    schedulingPreparationSplittable: data.restaurant.scheduling_preparation_splittable ?? false,
    schedulingMaxDaysAhead: data.restaurant.scheduling_max_days_ahead ?? 7,
    schedulingRequirePrepayment: data.restaurant.scheduling_require_prepayment ?? false,
    schedulingSlotDurationMinutes: data.restaurant.scheduling_slot_duration_minutes ?? 30,
    batchFulfillmentEnabled: data.restaurant.batch_fulfillment_enabled ?? false,
    minimumOrderDelivery: data.restaurant.minimum_order_delivery ?? 0,
    websiteConfig: mapWebsiteConfig(data.restaurant.website_config),
    googlePlacesApiKey: typeof data.restaurant.google_places_api_key === 'string' ? data.restaurant.google_places_api_key : '',
    chainId: typeof data.restaurant.chain_id === "number" ? data.restaurant.chain_id : undefined,
    chainSlug: data.restaurant.chain_slug || undefined,
    chainName: data.restaurant.chain_name || undefined,
    chainBranchCount: Number(data.restaurant.chain_branch_count ?? 0),
    chainPrimaryRestaurantId: typeof data.restaurant.chain_primary_restaurant_id === "number" ? data.restaurant.chain_primary_restaurant_id : undefined,
    websiteSections: Array.isArray(data.restaurant.website_sections)
      ? data.restaurant.website_sections.map((s: any) => ({
          id: s.id,
          sectionType: s.section_type,
          page: s.page || 'home',
          sortOrder: s.sort_order,
          isVisible: s.is_visible,
          layout: s.layout,
          content: s.content || {},
          settings: s.settings || {},
          translations: s.translations || undefined,
        }))
      : undefined,
  };
}

/** Maps raw modifier set objects from the API into typed [ModifierSet] values.
 *  Defensively filters out modifiers where hide_online is true (server already
 *  strips these from the public API, but we guard client-side as well).
 *  Sets where all modifiers are hidden are dropped entirely.
 */
function _mapModifierSets(rawSets: any[]): ModifierSet[] {
  const result: ModifierSet[] = [];
  for (const s of rawSets) {
    const modifiers = (s.modifiers || [])
      .map((m: any) => ({
        id: String(m.id ?? ""),
        name: m.name ?? "",
        action: ((m.action ?? "add") as string).toLowerCase() === "remove" ? "remove" as const : "add" as const,
        priceDelta: Number(m.price_delta ?? 0),
        isActive: m.is_active ?? true,
        isPreselected: !!(m.is_preselected ?? false),
        hideOnline: !!(m.hide_online ?? false),
        customerNote: m.customer_note,
        sortOrder: m.sort_order ?? 0,
        translations: m.translations || m.Translations || null,
      }))
      .filter((m: any) => m.isActive && !m.hideOnline);
    if (modifiers.length === 0) continue;
    result.push({
      id: String(s.id ?? ""),
      name: s.name ?? "",
      displayName: s.display_name ?? "",
      isRequired: !!(s.is_required ?? false),
      allowMultiple: s.allow_multiple ?? true,
      minSelections: Number(s.min_selections ?? 0),
      selectionConfig: s.selection_config ?? null,
      maxSelections: Number(s.max_selections ?? 0),
      hideOnReceipt: !!(s.hide_on_receipt ?? false),
      useConversational: !!(s.use_conversational ?? false),
      enabledVerbs: Array.isArray(s.enabled_verbs)
        ? s.enabled_verbs.map((v: any) => String(v))
        : [],
      sortOrder: Number(s.sort_order ?? 0),
      modifiers,
      translations: s.translations || s.Translations || null,
    });
  }
  return result;
}

function _mapCategories(rawCats: Array<{ id: number | string; name?: string; Name?: string; items?: any[]; Items?: any[]; translations?: any; Translations?: any }>) {
  const categories = rawCats.map((c: any) => ({
    id: String(c.id),
    parentId: c.parent_id ? String(c.parent_id) : undefined,
    name: c.name || c.Name || "Category",
    imageUrl: c.image_url || c.imageUrl || "",
    focalX: typeof c.banner_focal_x === "number" ? c.banner_focal_x : 50,
    focalY: typeof c.banner_focal_y === "number" ? c.banner_focal_y : 50,
    bannerDesign: c.banner_design ?? null,
    translations: c.translations || c.Translations || null,
  }));
  const items: MenuItem[] = rawCats.flatMap((c) =>
    (c.items || c.Items || []).map((item: any) => ({
      id: String(item.id),
      name: item.name || item.Name,
      description: item.description || item.Description,
      portion: item.portion || item.Portion || undefined,
      price: Number(item.price ?? item.Price ?? 0),
      pricingMode: item.pricing_mode === 'by_weight' ? 'by_weight' : 'standard',
      pricePerKg: Number(item.price_per_kg ?? 0),
      estimatedWeightGrams: Number(item.estimated_weight_grams ?? 0),
      webStartingPriceOnly: item.web_starting_price_only === true,
      imageUrl: item.image_url || item.imageUrl,
      imageUrls: Array.isArray(item.image_urls) ? item.image_urls : [],
      groupId: String(c.id),
      available: item.is_active ?? item.IsActive ?? true,
      availabilityState: item.availability_state || undefined,
      buildableCount: item.buildable_count ?? null,
      preparedOffer: item.prepared_offer ?? undefined,
      immediateSaleMode: item.immediate_sale_mode || '',
      preparationLeadTimeMinutes: item.preparation_lead_time_minutes ?? null,
      preparationSchedule: item.preparation_schedule ?? null,
      comboOnly: item.combo_only ?? false,
      allowNotes: item.allow_notes ?? null,
      comboAllowQuantity: item.combo_allow_quantity == null ? undefined : Boolean(item.combo_allow_quantity),
      itemType: item.item_type || 'food_and_beverage',
      translations: item.translations || item.Translations || null,
      comboSteps: (item.combo_steps || []).map((step: any) => ({
        id: Number(step.id),
        name: step.name || '',
        description: step.description || '',
        minPicks: Number(step.min_picks ?? 0),
        maxPicks: Number(step.max_picks ?? 0),
        sortOrder: Number(step.sort_order ?? 0),
        variantRules: (step.variant_rules || []).map((r: any) => ({
          variantLabel: r.variant_label || '',
          sizeId: r.size_id == null ? undefined : Number(r.size_id),
          minPicks: Number(r.min_picks ?? 0),
          maxPicks: Number(r.max_picks ?? 0),
        })),
        maxPerItem: Number(step.max_per_item ?? 0),
        itemLimits: (step.item_limits || []).map((l: any) => ({
          menuItemId: Number(l.menu_item_id),
          maxQty: Number(l.max_qty ?? 0),
        })),
        items: (step.items || []).map((si: any) => ({
          id: Number(si.id),
          menuItemId: Number(si.menu_item_id),
          optionId: si.option_id != null ? Number(si.option_id) : null,
          priceDelta: Number(si.price_delta ?? 0),
          menuItem: si.menu_item ? {
            id: Number(si.menu_item.id),
            name: si.menu_item.name || '',
            description: si.menu_item.description || '',
            price: Number(si.menu_item.price ?? 0),
            imageUrl: si.menu_item.image_url || '',
            availabilityState: si.menu_item.availability_state || undefined,
            buildableCount: si.menu_item.buildable_count ?? null,
          } : undefined,
        })),
      })),
      modifiers: (item.modifiers || item.Modifiers || [])
        .map((modifier: any) => {
          const actionRaw = (modifier.action ?? modifier.Action ?? "add").toString().toLowerCase();
          return {
            id: String(modifier.id ?? modifier.ID),
            name: modifier.name ?? modifier.Name ?? "Modifier",
            action: actionRaw === "remove" ? "remove" : ("add" as const),
            category: modifier.category ?? modifier.Category,
            priceDelta: Number(modifier.price_delta ?? modifier.PriceDelta ?? 0),
            isActive: modifier.is_active ?? modifier.IsActive ?? true,
            maxSelection: Number(modifier.max_selection ?? modifier.MaxSelection ?? 0),
            isRequired: !!(modifier.is_required ?? modifier.IsRequired ?? false),
            freeQuantity: Number(modifier.free_quantity ?? modifier.FreeQuantity ?? 0),
            extraPrice: Number(modifier.extra_price ?? modifier.ExtraPrice ?? 0),
            isPreselected: !!(modifier.is_preselected ?? false),
            hideOnline: !!(modifier.hide_online ?? false),
            customerNote: modifier.customer_note,
            translations: modifier.translations || modifier.Translations || null,
          };
        })
        .filter((modifier: any) => modifier.isActive !== false && !modifier.hideOnline),
      modifierSets: _mapModifierSets(item.modifier_sets || item.ModifierSets || []),
      optionSets: (item.option_sets || item.OptionSets || []).map((os: any) => ({
        selectionRole: os.selection_role,
        selectionConfig: os.selection_config,
        id: Number(os.id),
        name: os.name || '',
        sortOrder: Number(os.sort_order ?? 0),
        translations: os.translations || os.Translations || null,
        options: (os.options || [])
          .filter((o: any) => o.is_active !== false)
          .map((o: any) => ({
            id: Number(o.id),
            sizeId: o.size_id == null ? undefined : Number(o.size_id),
            name: o.name || '',
            price: Number(o.price ?? 0),
            onlinePrice: o.online_price != null ? Number(o.online_price) : null,
            portion: o.portion || o.Portion || undefined,
            customerNote: o.customer_note,
            isActive: o.is_active ?? true,
            sortOrder: Number(o.sort_order ?? 0),
            availabilityState: o.availability_state || undefined,
            translations: o.translations || o.Translations || null,
          })),
      })).filter((os: any) => os.options.length > 0),
    }))
  );
  return { categories, items };
}

/** Reads the default order page's category navigation without enabling V3 rendering. */
export async function fetchOrderCategoryNavigation(
  idOrSlug: string,
): Promise<CategoryNavigationConfig | undefined> {
  const endpoint = `${PUBLIC_PREFIX}/restaurants/${encodeURIComponent(idOrSlug)}/website-pages`;
  const response = await fetch(endpoint, { cache: "no-store" });
  if (response.status === 404) return undefined;
  if (!response.ok) {
    throw new ApiError(
      `Category navigation request failed (${response.status})`,
      response.status,
    );
  }

  const payload: unknown = await response.json();
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new ApiError("Invalid website pages response");
  }
  const pages = (payload as { pages?: unknown }).pages;
  if (!Array.isArray(pages)) {
    throw new ApiError("Invalid website pages response");
  }
  const page = pages.find((candidate) => {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
      return false;
    }
    const record = candidate as Record<string, unknown>;
    return record.type === "order" && record.is_default === true;
  }) as Record<string, unknown> | undefined;
  if (!page) return undefined;

  const appearance = page.appearance_overrides;
  if (!appearance || typeof appearance !== "object" || Array.isArray(appearance)) {
    return undefined;
  }
  const navigation = (appearance as Record<string, unknown>).category_navigation;
  return navigation === undefined
    ? undefined
    : normalizeCategoryNavigation(navigation);
}

export async function fetchMenu(
  restaurantId: string,
  previewDate?: string,
  featured?: "popular"
): Promise<MenuResponse> {
  // previewDate (YYYY-MM-DD) lets the restaurant operator preview the carte as it
  // will look on a future date (weekly rotation preview). It only changes which
  // items the server returns; the page renders preview as view-only.
  const params = new URLSearchParams({ restaurant_id: restaurantId });
  if (previewDate) params.set("preview_date", previewDate);
  if (featured) params.set("featured", featured);
  const res = await fetch(`${PUBLIC_PREFIX}/menu?${params.toString()}`, {
    cache: "no-store",
    next: { revalidate: 0 }
  });
  const data = await handleResponse<{
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    menus: Array<{ id: number; name: string; groups?: any[]; categories?: any[]; tour?: MenuData['tour'] }>;
    /** ISO 4217 code the menu is priced in. Absent on older API builds. */
    currency?: string;
    restaurant?: { currency?: string };
    popular_item_ids?: number[] | null;
    // Items sellable for same-day immediate pickup right now ("Disponible
    // maintenant"): surplus after the batch cutoff + standalone shop items, gated
    // by live count stock. Independent of the pre-order rotation/série filters.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    immediate_items?: any[];
    has_prepared_groups?: boolean;
  }>(res);

  const menus = (data.menus ?? []).filter(menu => !menu.tour).map((m) => {
    // Groups are the primary display structure. Fall back to categories (legacy) if no groups.
    const groupSource = m.groups ?? [];
    const catSource = m.categories ?? [];
    const source = groupSource.length > 0 ? groupSource : catSource;
    const { categories: groups, items } = _mapCategories(source);
    const entryKey = `menu-${m.id}`;
    return { entryKey, id: m.id, name: m.name, groups, categories: groups, items };
  });

  // "Disponible maintenant" — surface the immediate-sale items as a synthetic
  // group at the top of the first carte so they render (and are addable) even
  // when the pre-order window is closed. Kept out of the pre-order groups by the
  // server, so no item is duplicated.
  const rawImmediate = data.immediate_items ?? [];
  if (rawImmediate.length > 0 && menus.length > 0) {
    const { categories: immGroups, items: immItems } = _mapCategories([
      {
        id: IMMEDIATE_GROUP_ID,
        name: "Disponible maintenant",
        translations: {
          name: { en: "Available now", he: "זמין עכשיו", fr: "Disponible maintenant" },
        },
        items: rawImmediate,
      },
    ]);
    if (immGroups.length > 0) {
      const g = immGroups[0];
      menus[0] = {
        ...menus[0],
        groups: [g, ...menus[0].groups],
        categories: [g, ...menus[0].categories],
        items: [...immItems, ...menus[0].items],
      };
    }
  }

  // Flat lists for backward compat (single-menu rendering still works). They double
  // as a global lookup-by-id table; a carte shared by several menus would otherwise
  // repeat its items and groups, so collapse duplicates by id.
  const dedupeById = <T extends { id: string | number }>(rows: T[]): T[] => {
    const seen = new Set<string>();
    return rows.filter((row) => {
      const key = String(row.id);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  };
  const allGroups = dedupeById(menus.flatMap((m) => m.groups));
  const allItems = dedupeById(menus.flatMap((m) => m.items));

  return {
    restaurantId,
    restaurantName: undefined,
    hasPreparedGroups: data.has_prepared_groups,
    popularItemIds: Array.isArray(data.popular_item_ids) ? data.popular_item_ids.filter(id => Number.isInteger(id) && id > 0).map(String) : undefined,
    currency: data.currency ?? data.restaurant?.currency ?? CURRENCY_CODE,
    menus,
    categories: allGroups,
    items: allItems,
  };
}

/** Serialize the public guest transport once for ordinary and scoped loyalty checkout. */
export function serializeCustomerOrder(payload: OrderPayload): string {
  const customerPhone = payload.customerPhone?.trim() ? normalizeCustomerPhone(payload.customerPhone) : '';
  if (customerPhone === null || (!customerPhone && payload.orderType !== 'dine_in')) throw new Error('invalid_customer_phone');
  // Determine order source based on order type
  const orderSource = payload.orderType === "dine_in" ? "qr_dine_in" : "website_order";
  
  return JSON.stringify({
      loyalty_reward: payload.loyaltyReward,
      ...(usedOrderingAssistant(payload.restaurantId) && { guest_assistant_used: true }),
      order_source: orderSource,
      order_type: payload.orderType,
      session_id: payload.sessionId,
      guest_id: payload.guestId || undefined,
      guest_name: payload.guestName || undefined,
      table_code: payload.tableId,
      table_number: payload.tableId,
      customer_name: payload.customerName,
      customer_phone: customerPhone,
      customer_email: payload.customerEmail || undefined,
      customer_locale: payload.customerLocale || undefined,
      delivery_address: payload.deliveryAddress,
      delivery_address_token: payload.deliveryAddressToken,
      address_choice_observation: payload.addressChoiceObservation,
      delivery_city: payload.deliveryCity,
      delivery_floor: payload.deliveryFloor,
      delivery_apt: payload.deliveryApt,
      delivery_entry_code: payload.deliveryEntryCode,
      delivery_latitude: payload.deliveryLatitude,
      delivery_longitude: payload.deliveryLongitude,
      delivery_notes: payload.deliveryNotes,
      custom_fields: payload.customFields && Object.keys(payload.customFields).length > 0 ? payload.customFields : undefined,
      external_metadata: payload.deliveryAddress ? {
        delivery_address: payload.deliveryAddress,
        delivery_notes: payload.deliveryNotes,
        customer_name: payload.customerName,
        customer_phone: customerPhone,
      } : undefined,
      payment_method: payload.paymentMethod,
      cash_guarantee_accepted: payload.cashGuaranteeAccepted === true,
      expected_cash_guarantee_amount_minor: payload.expectedCashGuaranteeAmountMinor,
      payment_required: payload.paymentRequired,
      expected_hold_amount_minor: payload.expectedHoldAmountMinor,
      save_card: payload.saveCard || undefined,
      direct_card: payload.directCard || undefined,
      payment_wallet: payload.paymentWallet,
      wallet_amount_minor: payload.walletAmountMinor,
      payment_method_token_id: payload.paymentMethodTokenId || undefined,
      otp_proof: payload.otpProof,
      is_scheduled: payload.isScheduled || undefined,
      scheduled_for: payload.scheduledFor || undefined,
      scheduled_pickup_window_start: payload.scheduledPickupWindowStart || undefined,
      scheduled_pickup_window_end: payload.scheduledPickupWindowEnd || undefined,
      items: payload.items.map((i) => ({
        menu_item_id: Number(i.itemId),
        source_menu_id:i.sourceMenuId,
        prepared_for:i.preparedFor,
        quantity: i.quantity,
        notes: i.note,
        selected_variant_id: i.selectedVariantId || undefined,
        selected_variant_note: i.selectedVariantNote || undefined,
        option_selections: i.optionSelections?.map(s => ({ option_set_id: s.optionSetId, option_id: s.optionId, selection_index: s.selectionIndex, note: s.note || undefined })),
        modifiers: i.modifiers?.map((modifier) => ({
          modifier_id: Number(modifier.modifierId),
          selection_index: modifier.selectionIndex || undefined,
          note: modifier.note || undefined,
          applied: modifier.applied
        }))
      })),
      // Combo / set-menu items
      combos: payload.combos?.map((c) => ({
        combo_item_id: c.comboItemId || undefined,
        source_menu_id:c.sourceMenuId,
        notes: c.notes || undefined,
        selections: c.selections.map((sel) => ({
          step_id: sel.stepId,
          menu_item_id: sel.menuItemId,
          option_id: sel.optionId || undefined,
          quantity: sel.quantity,
          notes: sel.notes || undefined,
        })),
      })) || undefined,
    });
}

/** Create one order, persisting a loyalty intent before sending when selected. */
export async function createOrder(payload: OrderPayload, loyaltyOptions?: {account:number;beforeSend:(wire:string)=>Promise<void>}, expectedAccount?: number): Promise<OrderResponse> {
  const failure = { event: 'order.create_failed' } as const;
  let wire: string;
  try {
    wire = serializeCustomerOrder(payload);
    if (payload.loyaltyReward && (!loyaltyCheckoutEnabled || !loyaltyOptions)) throw new ApiError("loyalty_checkout_not_available",404);
    if (payload.loyaltyReward) await loyaltyOptions!.beforeSend(wire);
  } catch (error) {
    reportRequestFailure('checkout', 'client_error', { commerce: failure });
    throw error;
  }
  const path=payload.loyaltyReward?"loyalty/checkouts":"orders";
  const { data, telemetry } = await commerceRequest<{
    order: any; payment_url?: string; payment_page_unavailable?: boolean;
    service_mode?: string; direct_card?: boolean; payment_wallet?: VerifoneWallet;
  }>(`${CUSTOMER_API_PREFIX}/${path}?restaurant_id=${payload.restaurantId}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(payload.loyaltyReward || expectedAccount ? { "X-Foody-Loyalty-Account": String(loyaltyOptions?.account ?? expectedAccount) } : {}),
    },
    credentials: "same-origin", body: wire, redirect: "error",
  }, failure);
  if (data?.order?.id != null) {
    reportCommerceEvent('order.created', telemetry);
    recordOrderingConversion(payload.restaurantId);
    const provider = commerceProvider(data.order.payment_method);
    reportCommercePaymentLink(data.payment_url, { ...telemetry, provider }, data.payment_page_unavailable === true);
  } else {
    reportCommerceEvent('order.create_failed', telemetry);
  }
  const orderStatus =
    (data.order.order_status as OrderStatus) ??
    (data.order.status as OrderStatus) ??
    "pending_review";
  const paymentStatus =
    (data.order.payment_status as PaymentStatus) ?? "unpaid";
  return {
    orderId: String(data.order.id),
    createdAt: data.order.created_at,
    updatedAt: data.order.updated_at,
    directCard: data.direct_card === true,
    paymentWallet: data.payment_wallet,
    deliverySlotPending: data.order.delivery_slot_pending ?? false,
    deliveryEstimate: data.order.delivery_estimate ?? undefined,
    deliveryScheduleMode: data.order.delivery_schedule?.mode,
    scheduledFor: data.order.scheduled_for?.slice(0, 10),
    scheduledWindowStart: data.order.scheduled_pickup_window_start,
    scheduledWindowEnd: data.order.scheduled_pickup_window_end,
    total: data.order.total_amount,
    currency: data.order.currency ?? CURRENCY_CODE,
    orderSource: data.order.order_source,
    orderType: data.order.order_type,
    externalMetadata: data.order.external_metadata,
    orderStatus,
    paymentStatus,
    receiptToken: data.order.receipt_token,
    paymentUrl: data.payment_url,
    paymentPageUnavailable: data.payment_page_unavailable === true,
    serviceMode: data.service_mode,
  };
}

// ── AI ordering assistant ───────────────────────────────────────────────────

export interface AIChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface AIProductMedia {
  whole?: string;
  reveal?: string;
  plate?: string;
  box?: string;
  video?: string;
}

export interface AISuggestedItem {
  choice?: AIChoice;
  pairing_item_id?: number;
  id: number;
  name: string;
  description: string;
  price: number;
  image_url?: string;
  available: boolean;
  reason?: string;
  quantity?: number;
  quick_add?: boolean;
  facts?: {
    ingredients?: { name: string; removable: boolean }[];
    allergens?: string[];
    may_contain?: string[];
    complete: boolean;
  };
  media?: AIProductMedia;
  portion?: string;
  vegan?: boolean;
}

export type AIAdviceNeeds = {
  budget_minor?: number;
  vegan?: boolean;
  allergens?: string[];
  unknown_allergy?: boolean;
  alcohol_free?: boolean;
};

export type AIChoice = {
  item_id: number;
  quantity: number;
  variant_id?: number;
  variant_note?: string;
  modifiers?: { note?: string; modifier_id: number; selection_index?: number; applied: boolean; operator?: string }[];
  options?: { note?: string; option_set_id: number; option_id: number; selection_index: number }[];
};

export type AIPairing = {
  key: string;
  source_id: number;
  item?: AISuggestedItem;
  modifier_id?: number;
  remove_ids?: number[];
  image_url?: string;
  name: string;
  reason: string;
  format?: string;
  price_minor: number;
  alcohol_free: boolean;
  chef: boolean;
};

export type AIRememberedDish = { item_id: number; occasion: "general" | "group" | "pairing" | "light" | "discovery" | "dessert" };

export type AIChatResponse = {
  selection?: "together" | "choose_one";
  occasion?: AIRememberedDish["occasion"];
  message: string;
  suggested_items?: AISuggestedItem[];
  quick_replies?: string[];
  quick_reply_min?: number;
  quick_reply_max?: number;
  needs?: AIAdviceNeeds;
  meal_total_minor?: number;
  pairings?: AIPairing[];
  needs_confirmation?: boolean;
  can_add?: boolean;
};

export type AIOrderScope = {
  restaurantId: string;
  orderType: OrderType;
  locale: string;
  menuId?: number;
  visibleItemIds: number[];
  sessionId?: string;
};

function aiScopeBody(scope: AIOrderScope) {
  return {
    order_type: scope.orderType,
    locale: scope.locale,
    menu_id: scope.menuId,
    visible_item_ids: scope.visibleItemIds,
    session_id: scope.sessionId,
  };
}

/** Request a recommendation from the current menu without exposing checkout details. */
export async function sendAIOrderChat(scope: AIOrderScope, turn: {
  message: string;
  history: AIChatMessage[];
  remembered?: AIRememberedDish[];
  cart: AIChoice[];
  keep?: AIChoice[];
  replace_item_id?: number;
}, signal?: AbortSignal, onText?: (text: string) => void): Promise<AIChatResponse> {
  const response = await fetch(
    `${CUSTOMER_API_PREFIX}/ai/order-chat?restaurant_id=${encodeURIComponent(scope.restaurantId)}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(onText ? { Accept: assistantEventMediaType } : {}),
      },
      credentials: "same-origin",
      body: JSON.stringify({ ...aiScopeBody(scope), ...turn, cart_only: true }),
      signal,
    },
  );
  if (onText && response.ok && response.headers.get("content-type")?.split(";")[0] === assistantEventMediaType) {
    if (!response.body) throw new Error("Missing assistant response");
    return readOrderAssistantStream(response.body, onText);
  }
  return handleResponse<AIChatResponse>(response);
}

/** Recheck a product and pairings against current availability, choices and prices. */
export async function fetchAIOrderAdvice(scope: AIOrderScope, selection: {
  verify_choice?: boolean;
  choice: AIChoice;
  cart: AIChoice[];
  needs?: AIAdviceNeeds;
  suggested_pairing_ids?: number[];
}, signal?: AbortSignal): Promise<{ item: AISuggestedItem; pairings: AIPairing[] | null; can_add: boolean }> {
  const response = await fetch(
    `${CUSTOMER_API_PREFIX}/ai/order-advice?restaurant_id=${encodeURIComponent(scope.restaurantId)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ ...aiScopeBody(scope), ...selection }),
      signal,
    },
  );
  return handleResponse(response);
}

function tableIdeasURL(scope: AIOrderScope) {
  const query = new URLSearchParams({ restaurant_id: scope.restaurantId, menu_id: String(scope.menuId ?? "") });
  return `${CUSTOMER_API_PREFIX}/sessions/${encodeURIComponent(scope.sessionId ?? "")}/assistant-ideas?${query}`;
}

/** Fetch shared ideas for the current table and menu. */
export async function fetchAssistantTableIdeas(scope: AIOrderScope, signal?: AbortSignal): Promise<number[]> {
  const response = await fetch(tableIdeasURL(scope), { cache: "no-store", signal });
  return (await handleResponse<{ item_ids: number[] }>(response)).item_ids;
}

/** Share an idea at the table without changing the guest's cart. */
export async function shareAssistantTableIdea(scope: AIOrderScope, guestId: string, itemId: number): Promise<void> {
  const response = await fetch(tableIdeasURL(scope), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ guest_id: guestId, item_id: itemId }),
  });
  if (!response.ok) throw new Error("Could not share table idea");
}


/**
 * Read one order from the public endpoint.
 *
 * `token` is the order's receipt token, the customer's proof that this order is
 * theirs. Order ids are sequential, so without it the server answers with the
 * order's state and nothing that identifies a customer — no name, no phone, no
 * address. Pass it whenever the page has it; omit it and the call still works,
 * just redacted.
 */
/** What a customer may correct about their own order. Mirrors the server's
 *  GuestDetailsInput: never the phone (the platform's customer identity key),
 *  never the items, the totals, the type or the slot. */
export type GuestDetailsInput = {
  expected_updated_at?: string;
  delivery_address_token?: string;
  delivery_address?: string;
  delivery_city?: string;
  delivery_floor?: string;
  delivery_apt?: string;
  delivery_entry_code?: string;
  delivery_notes?: string;
  custom_fields?: Record<string, string | number | boolean>;
};

function receiptContact(order: { receipt_token?: string; customer_name?: string; customer_phone?: string; customer_email?: string }, token?: string) {
  if (!token || order.receipt_token !== token) return {};
  return { customerName: order.customer_name, customerPhone: order.customer_phone, customerEmail: order.customer_email };
}

/**
 * Correct the delivery details on one's own order.
 *
 * `token` is the receipt token and is required, not optional as on the read:
 * this is a write on a public endpoint, and the server answers 404 without it
 * rather than 403, so an id is never confirmed to a caller who cannot act on it.
 *
 * Throws with `status === 409` once the kitchen has started, which the caller
 * should surface as "too late, call the restaurant" rather than as a failure.
 */
export async function updateGuestOrderDetails(
  orderId: string,
  restaurantId: string,
  token: string,
  input: GuestDetailsInput
): Promise<OrderResponse> {
  const query = new URLSearchParams({ restaurant_id: restaurantId });
  const { data, telemetry } = await commerceRequest<{ order: any }>(
    `${PUBLIC_PREFIX}/orders/${orderId}/customer-details?${query}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", "X-Receipt-Token": token },
    body: JSON.stringify(input),
    cache: "no-store",
  }, { event: 'order.update_failed' });
  reportCommerceEvent(data?.order?.id != null ? 'order.updated' : 'order.update_failed', telemetry);
  return {
    ...receiptContact(data.order, token),
    orderId: String(data.order.id),
    createdAt: data.order.created_at,
    updatedAt: data.order.updated_at,
    deliverySlotPending: data.order.delivery_slot_pending ?? false,
    deliveryEstimate: data.order.delivery_estimate ?? undefined,
    deliveryScheduleMode: data.order.delivery_schedule?.mode,
    scheduledFor: data.order.scheduled_for?.slice(0, 10),
    scheduledWindowStart: data.order.scheduled_pickup_window_start,
    scheduledWindowEnd: data.order.scheduled_pickup_window_end,
    total: data.order.total_amount,
    currency: data.order.currency ?? CURRENCY_CODE,
    orderType: data.order.order_type,
    orderStatus: data.order.order_status ?? data.order.status,
    paymentStatus: data.order.payment_status,
    receiptToken: data.order.receipt_token,
    deliveryAddress: data.order.delivery_address || undefined,
    deliveryCity: data.order.delivery_city || undefined,
    deliveryFloor: data.order.delivery_floor || undefined,
    deliveryApt: data.order.delivery_apt || undefined,
    deliveryEntryCode: data.order.delivery_entry_code || undefined,
    deliveryNotes: data.order.delivery_notes || undefined,
    eventConfig: data.order.event_config ?? undefined,
    customFields: data.order.custom_fields ?? null,
  };
}

export async function fetchOrder(
  orderId: string,
  restaurantId: string,
  token?: string,
  signal?: AbortSignal,
  options?: { observePaymentFailureReturn: true },
): Promise<OrderResponse> {
  const query = new URLSearchParams({ restaurant_id: restaurantId });
  const res = await fetch(`${PUBLIC_PREFIX}/orders/${orderId}?${query}`, {
    cache: "no-store",
    signal,
    headers: token ? { "X-Receipt-Token": token } : undefined,
  });
  const data = await handleResponse<{ order: any }>(res);
  if (String(data.order?.id) !== orderId ||
      (data.order.restaurant_id != null && String(data.order.restaurant_id) !== restaurantId)) {
    throw new Error("Order context mismatch");
  }
  const orderStatus =
    (data.order.order_status as OrderStatus) ??
    (data.order.status as OrderStatus) ??
    "pending_review";
  const paymentStatus =
    (data.order.payment_status as PaymentStatus) ?? "unpaid";
  if (options?.observePaymentFailureReturn && !signal?.aborted &&
      (paymentStatus === "pending" || paymentStatus === "unpaid") &&
      data.order.external_metadata?.cash_guarantee?.status !== "authorized") {
    reportCommerceEvent('payment.return_unconfirmed', {
      provider: commerceProvider(data.order.payment_method),
      ...responseTelemetry(res.headers),
    });
  }
  return {
    ...receiptContact(data.order, token),
    orderId: String(data.order.id),
    createdAt: data.order.created_at,
    updatedAt: data.order.updated_at,
    deliverySlotPending: data.order.delivery_slot_pending ?? false,
    deliveryEstimate: data.order.delivery_estimate ?? undefined,
    deliveryScheduleMode: data.order.delivery_schedule?.mode,
    scheduledFor: data.order.scheduled_for?.slice(0, 10),
    scheduledWindowStart: data.order.scheduled_pickup_window_start,
    scheduledWindowEnd: data.order.scheduled_pickup_window_end,
    items: token ? confirmationItems(data.order.items ?? []) : [],
    directCard: data.order.external_metadata?.verifone_direct_card_v1 === true,
    paymentWallet: data.order.external_metadata?.verifone_wallet_type,
    paymentMethod: data.order.payment_method,
    total: data.order.total_amount,
    currency: data.order.currency ?? CURRENCY_CODE,
    orderSource: data.order.order_source,
    orderType: data.order.order_type,
    externalMetadata: data.order.external_metadata,
    delivery: parseDeliveryInfo(data.order),
    orderStatus,
    paymentStatus,
    lifecycle: readOrderLifecycle(data.order.lifecycle, orderId, true),
    lifecycleV2: readOrderLifecycleV2(data.order.lifecycle_v2, orderId, true),
    receiptToken: data.order.receipt_token,
    tableCode: data.order.table_code || undefined,
    sessionId: data.order.session_id || undefined,
    deliveryAddress: data.order.delivery_address || undefined,
    deliveryCity: data.order.delivery_city || undefined,
    deliveryFloor: data.order.delivery_floor || undefined,
    deliveryApt: data.order.delivery_apt || undefined,
    deliveryEntryCode: data.order.delivery_entry_code || undefined,
    deliveryNotes: data.order.delivery_notes || undefined,
    eventConfig: data.order.event_config ?? undefined,
    customFields: data.order.custom_fields ?? null,
  };
}

/**
 * Extracts courier / delivery info for the confirmation page from a public
 * order payload. The server places these under `external_metadata.delivery`
 * (preferred) but we also accept top-level `courier_*` fields for forward
 * compatibility. Returns null when there's nothing to show so the UI stays
 * empty rather than rendering a blank card.
 */
function parseDeliveryInfo(order: any): OrderDeliveryInfo | null {
  const src = order?.external_metadata?.delivery ?? order?.delivery ?? order;
  const courierName = src?.courier_name ?? src?.courierName;
  const courierPhone = src?.courier_phone ?? src?.courierPhone;
  const etaStart = src?.eta_start ?? src?.etaStart;
  const etaEnd = src?.eta_end ?? src?.etaEnd;
  const note = src?.note ?? src?.delivery_note ?? src?.deliveryNote;
  const info: OrderDeliveryInfo = {};
  if (courierName) info.courierName = String(courierName);
  if (courierPhone) info.courierPhone = String(courierPhone);
  if (etaStart) info.etaStart = String(etaStart);
  if (etaEnd) info.etaEnd = String(etaEnd);
  if (note) info.note = String(note);
  return Object.keys(info).length > 0 ? info : null;
}

// ============ Payment ============

export type InitPaymentResponse = {
  paymentUrl?: string;
  error?: string;
};

export async function initPayment(orderId: string, restaurantId: string, receiptToken?: string, provider?: CommerceProvider): Promise<InitPaymentResponse> {
  const { data, telemetry } = await commerceRequest<{ payment_url?: string; error?: string }>(
    `${CUSTOMER_API_PREFIX}/orders/${orderId}/payment/init?restaurant_id=${restaurantId}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(receiptToken ? { "X-Receipt-Token": receiptToken } : {}),
    },
    credentials: "same-origin",
    body: JSON.stringify({}),
  }, { event: 'payment_link.create_failed', provider });
  reportCommercePaymentLink(data?.payment_url, { ...telemetry, provider }, true);
  return {
    paymentUrl: data.payment_url,
    error: data.error,
  };
}

export type SavedPaymentMethod = {
  id: number;
  provider: string;
  card_brand?: string;
  card_last_four?: string;
  expiry_month?: number;
  expiry_year?: number;
  expired: boolean;
  available?: boolean;
};

export type SavedPaymentMethodsResponse = {
  enabled: boolean;
  direct_card_enabled?: boolean;
  identity_required?: boolean;
  hosted_signup_enabled?: boolean;
  methods: SavedPaymentMethod[];
};

/** Lists safe card metadata for the signed-in customer. Reuse tokens are never
 * returned by the API. */
export async function fetchSavedPaymentMethods(restaurantId: string): Promise<SavedPaymentMethodsResponse> {
  const res = await fetch(`${CUSTOMER_API_PREFIX}/payment-methods?restaurant_id=${encodeURIComponent(restaurantId)}`, {
    credentials: "same-origin",
    cache: "no-store",
  });
  return handleResponse<SavedPaymentMethodsResponse>(res);
}

/** Restaurant-specific defaults owned by the signed-in customer. */
export type CustomerCheckoutProfile = {
  name: string;
  phone: string;
  address: string;
  city: string;
  floor: string;
  apt: string;
  entry_code: string;
  delivery_notes: string;
  custom_fields?: Partial<Record<"pickup" | "delivery", Record<string, string>>>;
};

export type CustomerCheckoutProfileResponse = {
  profile: CustomerCheckoutProfile;
  address_selection: DeliveryAddressSuggestion | null;
};

/** Restores customer defaults and a fresh server-owned address selection. */
export async function fetchCustomerCheckoutProfile(restaurantId: string): Promise<CustomerCheckoutProfileResponse> {
  const query = new URLSearchParams({ restaurant_id: restaurantId });
  const response = await fetch(`${CUSTOMER_API_PREFIX}/me/checkout-profile?${query}`, { credentials: "same-origin", cache: "no-store" });
  return handleResponse<CustomerCheckoutProfileResponse>(response);
}

/** Reviewed contact and delivery defaults, with a separate address selection proof. */
export type CustomerCheckoutProfileInput = {
  name: string;
  phone: string;
  order_type?: "pickup" | "delivery";
  custom_fields?: Record<string, string>;
  delivery?: Omit<CustomerCheckoutProfile, "name" | "phone" | "custom_fields"> & { address_token?: string };
};

/** Remembers the reviewed details; saved coordinates are validated by the API. */
export async function saveCustomerCheckoutProfile(restaurantId: string, input: CustomerCheckoutProfileInput, expectedAccount?:number): Promise<CustomerCheckoutProfileResponse> {
  const query = new URLSearchParams({ restaurant_id: restaurantId });
  const response = await fetch(`${CUSTOMER_API_PREFIX}/me/checkout-profile?${query}`, {
    method: "PUT", headers: { "Content-Type": "application/json", ...(expectedAccount?{"X-Foody-Loyalty-Account":String(expectedAccount)}:{}) }, credentials: "same-origin", body: JSON.stringify(input), cache: "no-store",
  });
  return handleResponse<CustomerCheckoutProfileResponse>(response);
}

export async function revokeSavedPaymentMethod(restaurantId: string, methodId: number): Promise<void> {
  const res = await fetch(
    `${CUSTOMER_API_PREFIX}/payment-methods/${methodId}?restaurant_id=${encodeURIComponent(restaurantId)}`,
    { method: "DELETE", credentials: "same-origin" },
  );
  if (!res.ok) await handleResponse<never>(res);
}

export type SavedPaymentChargeResponse = {
  completed: boolean;
  declined?: boolean;
  paymentUrl?: string;
};

export type HostedSignupResult = {
  completed: boolean;
  ready?: boolean;
  declined?: boolean;
  charge_attempted?: boolean;
  identity_required?: boolean;
  payment_method_token_id?: number;
  amount_minor?: number;
  currency_code?: string;
};

/** Verifies HPP signup server-side. This never initiates an order charge. */
export async function confirmHostedSignup(orderId: string, restaurantId: string, signal?: AbortSignal): Promise<HostedSignupResult> {
  const res = await fetch(`${CUSTOMER_API_PREFIX}/orders/${orderId}/payment/signup/confirm?restaurant_id=${encodeURIComponent(restaurantId)}`, {
    method: "POST", credentials: "same-origin", cache: "no-store", signal,
    headers: { "Content-Type": "application/json" }, body: "{}",
  });
  return handleResponse<HostedSignupResult>(res);
}

export type CardCaptureKey = { public_key: string; public_key_alias: string; environment: "sandbox" };
export type EncryptedCardPayment = { encrypted_card: string; public_key_alias: string; encrypted_identity_card_number: string };
export type EncryptedCardPaymentStatus = { state: "ready" | "pending" | "paid" | "closed" | "unavailable"; declined?: boolean; wallet_type?: VerifoneWallet };
export type VerifoneIframeStatus =
  | { state: "ready"; url: string; amount_minor: number; expires_at: string }
  | { state: "pending" | "paid" | "authorized" | "closed" | "unavailable" };

/** Reads the private embedded Checkout and its authoritative order status. */
export async function fetchVerifoneIframe(orderId: string, restaurantId: string, token: string, signal?: AbortSignal): Promise<VerifoneIframeStatus> {
  const query = new URLSearchParams({ restaurant_id: restaurantId });
  const response = await fetch(`${CUSTOMER_API_PREFIX}/orders/${encodeURIComponent(orderId)}/payment/verifone-iframe?${query}`, {
    cache: "no-store",
    credentials: "same-origin",
    headers: { "X-Receipt-Token": token },
    redirect: "error",
    signal,
  });
  return handleResponse<VerifoneIframeStatus>(response);
}

/** Fetches the tenant's public key; API credentials never leave the backend. */
export async function fetchCardCaptureKey(restaurantId: string): Promise<CardCaptureKey> {
  const res = await fetch(`${CUSTOMER_API_PREFIX}/payment-methods/capture-key?restaurant_id=${encodeURIComponent(restaurantId)}`, { credentials: "same-origin", cache: "no-store" });
  return handleResponse<CardCaptureKey>(res);
}

/** Submits ephemeral ciphertext once. Never automatically retry a payment POST. */
export async function chargeEncryptedCard(orderId: string, restaurantId: string, encrypted: EncryptedCardPayment, receiptToken: string): Promise<{ completed: boolean; declined?: boolean; retryable?: boolean; card_save_unavailable?: boolean }> {
  const { data, telemetry } = await commerceRequest<{
    completed: boolean; declined?: boolean; retryable?: boolean; card_save_unavailable?: boolean;
  }>(`${CUSTOMER_API_PREFIX}/orders/${orderId}/payment/encrypted-card?restaurant_id=${encodeURIComponent(restaurantId)}`, {
    method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", "X-Receipt-Token": receiptToken },
    body: JSON.stringify(encrypted), cache: "no-store", redirect: "error",
  }, { event: 'payment.failed', provider: 'verifone' });
  recordChargeResult(data, { ...telemetry, provider: 'verifone' });
  return data;
}

/** Reads the order's payment state without replaying a charge. */
export async function fetchEncryptedCardPaymentStatus(orderId: string, restaurantId: string, receiptToken: string): Promise<EncryptedCardPaymentStatus> {
  const res = await fetch(`${CUSTOMER_API_PREFIX}/orders/${orderId}/payment/encrypted-card?restaurant_id=${encodeURIComponent(restaurantId)}`, {
    credentials: "same-origin", headers: { "X-Receipt-Token": receiptToken }, cache: "no-store", redirect: "error",
  });
  return handleResponse(res);
}

/** Requests an opaque Apple session for the current checkout host. */
export async function createApplePayMerchantSession(restaurantId: string): Promise<object> {
  const result = await fetch(`${CUSTOMER_API_PREFIX}/payment-methods/apple-pay/session?restaurant_id=${encodeURIComponent(restaurantId)}`, {
    method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
    signal: AbortSignal.timeout(12_000),
  });
  return handleResponse(result);
}

/** Submits a wallet token once with the amount the customer approved. */
export async function chargeVerifoneWallet(
  orderId: string, restaurantId: string, receiptToken: string, wallet: VerifoneWallet, payload: object, amountMinor: number,
): Promise<{ completed: boolean; declined?: boolean }> {
  const { data, telemetry } = await commerceRequest<{ completed: boolean; declined?: boolean }>(
    `${CUSTOMER_API_PREFIX}/orders/${orderId}/payment/wallet?restaurant_id=${encodeURIComponent(restaurantId)}`, {
    method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
    headers: { "Content-Type": "application/json", "X-Receipt-Token": receiptToken },
    body: JSON.stringify({ wallet_type: wallet, wallet_payload: payload, confirmed_amount_minor: amountMinor }),
    signal: AbortSignal.timeout(24_000),
  }, { event: 'payment.failed', provider: 'verifone' });
  recordChargeResult(data, { ...telemetry, provider: 'verifone' });
  return data;
}

/** Charges a customer-owned saved card server-side. A returned paymentUrl
 * is the safe hosted-checkout fallback when the issuer requires card re-entry
 * rather than authorizing a second debit after an ambiguous outcome. */
export async function chargeSavedPaymentMethod(
  orderId: string,
  restaurantId: string,
  methodId: number,
  signal?: AbortSignal,
  provider?: CommerceProvider,
): Promise<SavedPaymentChargeResponse> {
  const { data, telemetry } = await commerceRequest<{ completed: boolean; declined?: boolean; payment_url?: string }>(
    `${CUSTOMER_API_PREFIX}/orders/${orderId}/payment/saved-method?restaurant_id=${encodeURIComponent(restaurantId)}`,
    {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        payment_method_token_id: methodId,
      }),
    },
    { event: 'payment.failed', provider },
  );
  const details = { ...telemetry, provider };
  recordChargeResult(data, details);
  reportCommercePaymentLink(data?.payment_url, details);
  return { completed: data.completed, declined: data.declined, paymentUrl: data.payment_url };
}

// ============ Session Payment (table bill) ============

export type SessionPaymentMode = "my_orders" | "full_table" | "split_equal";

export type InitSessionPaymentRequest = {
  mode: SessionPaymentMode;
  guestId?: string;
  splitCount?: number;
  tipAmount?: number;
};

export type InitSessionPaymentResponse = {
  paymentUrl?: string;
  orderIds?: number[];
  totalAmount?: number;
  tipAmount?: number;
  mode?: string;
  error?: string;
};

export async function initSessionPayment(
  sessionId: string,
  restaurantId: string,
  req: InitSessionPaymentRequest
): Promise<InitSessionPaymentResponse> {
  const { data, telemetry } = await commerceRequest<{
    payment_url?: string;
    order_ids?: number[];
    total_amount?: number;
    tip_amount?: number;
    mode?: string;
    error?: string;
  }>(
    `${PUBLIC_PREFIX}/sessions/${sessionId}/pay?restaurant_id=${restaurantId}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: req.mode,
        guest_id: req.guestId,
        split_count: req.splitCount,
        tip_amount: req.tipAmount || 0,
      }),
    },
    { event: 'payment_link.create_failed' },
  );
  reportCommercePaymentLink(data?.payment_url, telemetry, true);
  return {
    paymentUrl: data.payment_url,
    orderIds: data.order_ids,
    totalAmount: data.total_amount,
    tipAmount: data.tip_amount,
    mode: data.mode,
    error: data.error,
  };
}

export function orderStatusWsUrl(orderId: string, restaurantId: string) {
  const query = new URLSearchParams({
    restaurant_id: restaurantId,
    order_id: orderId,
  });
  return `${WS_BASE}/ws/guest?${query.toString()}`;
}

export function orderStatusWsProtocols(receiptToken: string) {
  return ["foody", `foody.receipt.${receiptToken}`];
}

// ============ OTP Verification ============

export type SendOTPResponse = {
  message: string;
  expires_in: number;
};

export type VerifyOTPResponse = {
  verified: boolean;
  proof?: string;
  proof_expires_at?: string;
  error?: string;
};

export async function sendOTP(phone: string, restaurantId: number): Promise<SendOTPResponse> {
  const res = await fetch(`${PUBLIC_PREFIX}/otp/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phone, restaurant_id: restaurantId }),
  });
  return handleResponse<SendOTPResponse>(res);
}

export async function verifyOTP(phone: string, code: string, restaurantId: number): Promise<VerifyOTPResponse> {
  const res = await fetch(`${PUBLIC_PREFIX}/otp/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phone, code, restaurant_id: restaurantId }),
  });
  return handleResponse<VerifyOTPResponse>(res);
}

// ============ Receipts ============

export type ReceiptData = {
  order: {
    lifecycleV2?: OrderLifecycleV2Read;
    id: number;
    receipt_token: string;
    customer_name: string;
    customer_phone: string;
    order_type: OrderType;
    order_source: OrderSource;
    order_status: OrderStatus;
    payment_status: PaymentStatus;
    table_code?: string;
    total_amount: number;
    created_at: string;
    /** The customer's answers to the restaurant's checkout form. The delivery
     *  address is deliberately absent: this payload already masks the phone
     *  because a receipt link is meant to be forwarded. */
    custom_fields?: Record<string, string | number | boolean> | null;
  };
  restaurant: {
    id: number;
    name: string;
    address: string;
    phone: string;
    logo_url?: string;
  };
  items: Array<{
    adjustment_kind?: 'comp' | 'void';
    id: number;
    name: string;
    quantity: number;
    unit_price: number;
    total: number;
    notes?: string;
    selected_variant_name?: string;
    modifiers?: Array<{
      name: string;
      action: string;
      price_delta: number;
    }>;
    combo_group?: string;
    combo_name?: string;
    combo_price?: number;
  }>;
};

export async function fetchReceipt(token: string): Promise<ReceiptData> {
  const res = await fetch(`${PUBLIC_PREFIX}/receipts/${token}`, {
    cache: "no-store",
  });
  const data = await handleResponse<ReceiptData & { order: { lifecycle_v2?: unknown } }>(res);
  const { lifecycle_v2, ...order } = data.order;
  return { ...data, order: { ...order, lifecycleV2: readOrderLifecycleV2(lifecycle_v2, order.id, true) } };
}

export type OrderHistoryItem = {
  id: number;
  receipt_token: string;
  restaurant_id: number;
  order_type: OrderType;
  order_status: OrderStatus;
  payment_status: PaymentStatus;
  total_amount: number;
  item_count: number;
  created_at: string;
};

export async function fetchOrderHistory(
  phone: string,
  restaurantId?: string,
  limit?: number
): Promise<{ orders: OrderHistoryItem[] }> {
  const params = new URLSearchParams({ phone });
  if (restaurantId) params.set("restaurant_id", restaurantId);
  if (limit) params.set("limit", String(limit));
  
  const res = await fetch(`${PUBLIC_PREFIX}/orders/history?${params}`, {
    cache: "no-store",
  });
  return handleResponse<{ orders: OrderHistoryItem[] }>(res);
}

// ============ Table Session ============

export async function fetchTableSession(sessionId: string): Promise<TableSession> {
  const res = await fetch(`${PUBLIC_PREFIX}/sessions/${sessionId}`, {
    cache: "no-store",
  });
  const data = await handleResponse<{ session: TableSession }>(res);
  return data.session;
}

/** Marker error thrown by joinTableSession when the server returns 410 Gone
 *  with `{error: "session_expired"}`. The caller can branch on this to show
 *  a specific "this table session has ended — scan the QR again" prompt. */
export class SessionExpiredError extends Error {
  constructor(message?: string) {
    super(message || "session_expired");
    this.name = "SessionExpiredError";
  }
}

export async function joinTableSession(
  sessionId: string,
  displayName: string,
  avatarEmoji: string
): Promise<SessionGuest> {
  const res = await fetch(`${PUBLIC_PREFIX}/sessions/${sessionId}/join`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      display_name: displayName,
      avatar_emoji: avatarEmoji,
    }),
  });
  // 410 Gone with `{error: "session_expired"}` is the server's signal that
  // the table session has ended (status != active, or past the absolute
  // 12h lifetime cap). Surface it distinctly so the UI can guide the
  // customer to re-scan the QR.
  if (res.status === 410) {
    let body: { error?: string; message?: string } = {};
    try {
      body = await res.json();
    } catch {
      // Non-JSON body — fall through with empty message.
    }
    throw new SessionExpiredError(body.message);
  }
  const data = await handleResponse<{ guest: SessionGuest }>(res);
  return data.guest;
}

export async function fetchSessionOrders(sessionId: string): Promise<TableOrder[]> {
  const res = await fetch(`${PUBLIC_PREFIX}/sessions/${sessionId}/orders`, {
    cache: "no-store",
  });
  const data = await handleResponse<{ orders: TableOrder[] }>(res);
  return data.orders ?? [];
}

export async function fetchTableAssistanceRequests(
  sessionId: string,
): Promise<TableAssistanceRequest[]> {
  const res = await fetch(`${PUBLIC_PREFIX}/sessions/${sessionId}/service-requests`, {
    cache: "no-store",
  });
  const data = await handleResponse<{ requests: TableAssistanceRequest[] }>(res);
  return data.requests ?? [];
}

export async function createTableAssistanceRequest(
  sessionId: string,
  guestId: string,
  type: TableAssistanceType,
  clientRequestId: string,
): Promise<TableAssistanceRequest> {
  const res = await fetch(`${PUBLIC_PREFIX}/sessions/${sessionId}/service-requests`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      guest_id: guestId,
      type,
      client_request_id: clientRequestId,
    }),
  });
  if (res.status === 410) throw new SessionExpiredError();
  const data = await handleResponse<{ request: TableAssistanceRequest }>(res);
  return data.request;
}

export function tableSessionWsUrl(sessionId: string) {
  return `${WS_BASE}/ws/table?session_id=${sessionId}`;
}

/** Resolve the actual cart, or include verified ready days for an empty pickup selector. */
export async function fetchSchedulingConfig(
  restaurantId: string,
  from: string,
  to: string,
  orderType?: string,
  items: FulfillmentCartItem[] = [],
  pickupDates?: Record<string, string>
): Promise<SchedulingConfigResponse> {
  const params = new URLSearchParams({ from, to });
  if (orderType) params.set("order_type", orderType);
  if (items.length > 0) {
    params.set("items", items.map((item) => `${item.itemId}:${Math.max(1, item.quantity)}`).join(","));
  }
  const res = await fetch(
    `${PUBLIC_PREFIX}/restaurants/${restaurantId}/scheduling-config?${params.toString()}`,
    { cache: "no-store", next: { revalidate: 0 } }
  );
  const data = await handleResponse<{
    enabled: boolean;
    slot_duration_minutes: number;
    require_prepayment: boolean;
    slots_by_date: Record<string, Array<{ start: string; end: string }>>;
    lead_time_minutes?: number;
    earliest_fulfillment_at?: string;
    prepared_stock_applied?: boolean;
    immediate_available?: boolean;
    constrained_by?: { menu_item_id: number; name: string; lead_time_minutes: number };
  }>(res);
  const schedule: SchedulingConfigResponse = {
    enabled: data.enabled,
    slotDurationMinutes: data.slot_duration_minutes,
    requirePrepayment: data.require_prepayment,
    slotsByDate: data.slots_by_date,
    leadTimeMinutes: data.lead_time_minutes ?? 0,
    earliestFulfillmentAt: data.earliest_fulfillment_at,
    preparedStockApplied: data.prepared_stock_applied === true,
    immediateAvailable: data.immediate_available ?? false,
    constrainedBy: data.constrained_by
      ? {
          menuItemId: data.constrained_by.menu_item_id,
          name: data.constrained_by.name,
          leadTimeMinutes: data.constrained_by.lead_time_minutes,
        }
      : undefined,
  };
  if (orderType !== "pickup" || items.length || !pickupDates) return schedule;
  return includePreparedPickupDates(schedule, pickupDates, itemId =>
    fetchSchedulingConfig(restaurantId, from, to, "pickup", [{ itemId, quantity: 1 }]));
}

export async function fetchBatchFulfillmentConfig(
  restaurantId: string | number,
  orderType?: string,
  items: FulfillmentCartItem[] = []
): Promise<BatchFulfillmentConfigResponse> {
  const params = new URLSearchParams();
  if (orderType) params.set("order_type", orderType);
  if (items.length > 0) {
    params.set("items", items.map((item) => `${item.itemId}:${Math.max(1, item.quantity)}`).join(","));
  }
  const query = params.toString();
  const res = await fetch(
    `${PUBLIC_PREFIX}/restaurants/${restaurantId}/batch-fulfillment-config${query ? `?${query}` : ""}`,
    { cache: "no-store", next: { revalidate: 0 } }
  );
  type RawDay = {
    date: string;
    day_name: string;
    pickup_window?: { start: string; end: string };
    delivery_window?: { start: string; end: string };
  };
  const data = await handleResponse<{
    enabled: boolean;
    ordering_open: boolean;
    ordering_mode?: "calendar" | "manual";
    current_batch_open_at?: string;
    current_batch_cutoff: string;
    cutoff_day_name: string;
    cutoff_time: string;
    open_day_name?: string;
    open_time?: string;
    fulfillment_days: RawDay[];
    next_batch_open_at?: string;
    next_batch_cutoff?: string;
    next_fulfillment_days?: RawDay[];
    upcoming_cycles?: Array<{
      series_key?: string;
      open_at: string;
      cutoff_at: string;
      fulfillment_days: RawDay[];
    }>;
    require_prepayment: boolean;
    lead_time_minutes?: number;
    immediate_available?: boolean;
    constrained_by?: { menu_item_id: number; name: string; lead_time_minutes: number };
  }>(res);
  const mapDay = (d: RawDay) => ({
    date: d.date,
    dayName: d.day_name,
    pickupWindow: d.pickup_window,
    deliveryWindow: d.delivery_window,
  });
  return {
    enabled: data.enabled,
    orderingOpen: data.ordering_open,
    orderingMode: data.ordering_mode ?? "calendar",
    currentBatchOpenAt: data.current_batch_open_at ?? "",
    currentBatchCutoff: data.current_batch_cutoff,
    cutoffDayName: data.cutoff_day_name,
    cutoffTime: data.cutoff_time,
    openDayName: data.open_day_name ?? "",
    openTime: data.open_time ?? "",
    fulfillmentDays: (data.fulfillment_days || []).map(mapDay),
    nextBatchOpenAt: data.next_batch_open_at ?? "",
    nextBatchCutoff: data.next_batch_cutoff ?? "",
    nextFulfillmentDays: (data.next_fulfillment_days || []).map(mapDay),
    upcomingCycles: (data.upcoming_cycles || []).map((c) => ({
      seriesKey: c.series_key,
      openAt: c.open_at,
      cutoffAt: c.cutoff_at,
      fulfillmentDays: (c.fulfillment_days || []).map(mapDay),
    })),
    requirePrepayment: data.require_prepayment,
    leadTimeMinutes: data.lead_time_minutes ?? 0,
    immediateAvailable: data.immediate_available ?? false,
    constrainedBy: data.constrained_by
      ? {
          menuItemId: data.constrained_by.menu_item_id,
          name: data.constrained_by.name,
          leadTimeMinutes: data.constrained_by.lead_time_minutes,
        }
      : undefined,
  };
}


export async function fetchDeliveryCities(restaurantId: string, signal?: AbortSignal): Promise<string[]> {
  const q = new URLSearchParams({ restaurant_id: restaurantId });
  const res = await fetch(`${PUBLIC_PREFIX}/delivery/cities?${q.toString()}`, { signal });
  if (!res.ok) return [];
  const data = await handleResponse<{ cities: string[] }>(res);
  return data.cities ?? [];
}

/** Check if a phone number is a trusted customer for a restaurant. */
export async function checkTrustedCustomer(
  restaurantId: string,
  phone: string,
  orderType: OrderType,
  proof?: string,
): Promise<boolean> {
  const query = new URLSearchParams({
    restaurant_id: restaurantId,
    phone,
    order_type: orderType,
  });
  if (proof) query.set("proof", proof);
  const res = await fetch(
    `${PUBLIC_PREFIX}/customers/check-trusted?${query.toString()}`
  );
  const data = await handleResponse<{ trusted: boolean }>(res);
  return data.trusted;
}

// ============ Courier Tracking ============

/** Live courier position for the customer's order. Returns null when the
 *  server's privacy gate is not met (not out-for-delivery / ShowCourier off /
 *  no courier location). Maps the snake_case server payload to camelCase. */
export async function fetchCourierTracking(
  orderId: string,
  restaurantId: string,
  receiptToken: string,
): Promise<CourierTracking | null> {
  const query = new URLSearchParams({
    restaurant_id: restaurantId,
    order_id: orderId,
  });
  const res = await fetch(
    `${PUBLIC_PREFIX}/delivery/track?${query.toString()}`,
    { cache: "no-store", headers: { "X-Receipt-Token": receiptToken } },
  );
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data = await handleResponse<{ tracking: any }>(res);
  const tr = data?.tracking;
  if (!tr) return null;
  return mapCourierTracking(tr);
}

// ============ Delivery Zone Check ============

/**
 * Check whether a given address/coordinates falls within the restaurant's
 * configured delivery zone. Returns `deliverable` (in zone), `resolved`
 * (server was able to resolve the zone), and `reason` (human-readable
 * explanation for why delivery is or is not available).
 *
 * Supply `lat`/`lng` when the caller has already geocoded the address
 * (e.g. from Google Places Autocomplete). Supply `address`/`city` as text
 * fallback — the server will geocode internally. At least one of the two
 * forms should be provided.
 */
export type DeliveryCheckResult = {
  offer_pickup?: boolean;
  schedule?: DeliveryCalendar;
  deliverable: boolean;
  resolved: boolean;

  reason: string;

  delivery_fee?: number;
  /** Minimum cart subtotal; null when it defers to the global minimum. */
  min_order?: number | null;

  zone_id?: number;
  zone_name?: string;
};

export async function checkDeliveryAddress(params: {
  items?: FulfillmentCartItem[];
  restaurantId: string;
  lat?: number;
  lng?: number;
  address?: string;
  city?: string;

}): Promise<DeliveryCheckResult> {
  const q = new URLSearchParams({ restaurant_id: params.restaurantId });
  if (params.lat != null && params.lng != null) {
    q.set('lat', String(params.lat));
    q.set('lng', String(params.lng));
  }
  if (params.address) q.set('address', params.address);
  if (params.city) q.set('city', params.city);
  if (params.items?.length) q.set('items', params.items.map(item => `${item.itemId}:${Math.max(1,item.quantity)}`).join(','));
  const res = await fetch(`${PUBLIC_PREFIX}/delivery/check?${q.toString()}`);
  return handleResponse<DeliveryCheckResult>(res);
}

// ─── Stories / Reels ─────────────────────────────────────────────────────────

export interface Reel {
  id: number;
  provider: string;
  externalId: string;
  /** Direct (short-lived) media URL from the platform; prefer `streamUrl` to play. */
  mediaUrl: string;
  /** Embed/permalink URL (TikTok embed player; IG permalink). */
  embedUrl: string;
  thumbnailUrl: string;
  caption: string;
  permalink: string;
  sortOrder: number;
  publishedAt?: string | null;
  /** Server proxy that 302s to a always-fresh media URL (handles IG CDN TTL). */
  streamUrl: string;
}

/** Fetches the customer-facing reels for a restaurant's Stories page. */
export async function fetchReels(idOrSlug: string): Promise<Reel[]> {
  const res = await fetch(`${PUBLIC_PREFIX}/restaurants/${idOrSlug}/reels`, {
    cache: "no-store",
    next: { revalidate: 0 },
  });
  const data = await handleResponse<{ reels: any[] }>(res);
  const streamOrigin = await runtimeApiOrigin();
  return (data.reels || []).map((r) => ({
    id: r.id,
    provider: r.provider,
    externalId: r.external_id,
    mediaUrl: r.media_url,
    embedUrl: r.embed_url,
    thumbnailUrl: r.thumbnail_url,
    caption: r.caption,
    permalink: r.permalink,
    sortOrder: r.sort_order,
    publishedAt: r.published_at,
    streamUrl: `${streamOrigin}/api/v1/public/restaurants/${idOrSlug}/reels/${r.id}/stream`,
  }));
}

// ─── Catering (Phase 3b) ─────────────────────────────────────────────────────

export interface CateringServicePublic {
  id: number;
  name: string;
  slug: string;
  description: string;
  pricingModel: "per_unit" | "per_person" | "custom_quote" | "mixed";
  dateSelectionTiming?: "before_catalog" | "checkout";
  quoteMode: "auto" | "review";
  depositPct: number;
  /** How many catalog items a customer may pick: 'single', 'multiple', or ''
   *  = auto (per_person → one, per_unit → several). */
  selectionMode: "" | "single" | "multiple";
  allowExtraSessions: boolean;
  maxSessions: number;
  minGuests: number;
  translations?: Record<string, Record<string, string>>;
  flowConfig?: CateringFlowConfigPublic;
  offers?: CateringOfferPublic[];
}

export interface CateringOfferPublic {
  id: number;
  name: string;
  description: string;
  pricingModel: "per_unit" | "per_person" | "custom_quote";
  dateSelectionTiming: "before_catalog" | "checkout";
  quoteMode: "auto" | "review";
  depositPct: number;
  selectionMode: "" | "single" | "multiple";
  allowExtraSessions: boolean;
  maxSessions: number;
  minGuests: number;
  translations?: Record<string, Record<string, string>>;
  flowConfig?: CateringFlowConfigPublic;
}

type RawCateringOffer = {
  id: number;
  name: string;
  description?: string;
  pricing_model: CateringOfferPublic["pricingModel"];
  date_selection_timing?: CateringOfferPublic["dateSelectionTiming"];
  quote_mode?: CateringOfferPublic["quoteMode"];
  deposit_pct?: number;
  selection_mode?: CateringOfferPublic["selectionMode"];
  allow_extra_sessions?: boolean;
  max_sessions?: number;
  min_guests?: number;
  translations?: Record<string, Record<string, string>>;
  flow_config?: CateringFlowConfigPublic;
};

export type CateringFlowStepKindPublic = "guest_count" | "schedule" | "single_choice" | "multi_choice" | "quantity";
export type CateringFlowPriceModePublic = "fixed" | "per_guest" | "per_session" | "per_guest_session" | "per_unit";
export type CateringFlowPriceEffectPublic = "add" | "replace_catalog_per_guest";
export interface CateringFlowOptionPublic { id: string; label: string; description?: string; price?: number; price_mode?: CateringFlowPriceModePublic; price_effect?: CateringFlowPriceEffectPublic; translations?: Record<string, Record<string, string>> }
export interface CateringScheduleSlotPublic { id: string; label: string; description?: string; day_offset: number; start_time?: string; end_time?: string; catalog_per_guest_rate?: number; translations?: Record<string, Record<string, string>> }
export interface CateringSessionPricingRulePublic { id: string; label: string; weekday?: number; start_time_from?: string; start_time_until?: string; catalog_per_guest_rate: number }
export interface CateringPricingConditionPublic { factor: "guest_count" | "session_id" | "weekday" | "start_time" | "service_mode" | `answer:${string}`; operator: "equals" | "one_of" | "between"; value?: string; values?: string[]; min_value?: string; max_value?: string }
export interface CateringPricingRulePublic { id: string; label: string; catalog_item_id: number; conditions?: CateringPricingConditionPublic[]; catalog_per_guest_rate: number }
export interface CateringFlowStepPublic {
  id: string;
  kind: CateringFlowStepKindPublic;
  scope?: "booking" | "session";
  title: string;
  description?: string;
  required: boolean;
  condition?: { step_id: string; operator: "equals" | "contains"; option_id: string };
  options?: CateringFlowOptionPublic[];
  schedule?: { mode: "single" | "custom" | "predefined"; min_sessions: number; max_sessions: number; allow_same_day: boolean; date_only?: boolean; slots?: CateringScheduleSlotPublic[]; pricing_rules?: CateringSessionPricingRulePublic[] };
  translations?: Record<string, Record<string, string>>;
}
export interface CateringFlowConfigPublic { version: 1 | 2 | 3; enabled: boolean; catalog_pricing_per_session?: boolean; steps: CateringFlowStepPublic[]; pricing?: { rules?: CateringPricingRulePublic[] } }
export interface CateringQuoteSessionPayload {
  id: string;
  label: string;
  date: string;
  startTime?: string;
  endTime?: string;
  guests?: number;
  items?: { catalogItemId: number; quantity: number; serviceModeId?: string }[];
  choices?: { catalogItemId: number; choiceGroupId: number; choiceItemId: number; quantity: number }[];
  optionIds?: number[];
  options?: { optionId: number; quantity: number }[];
  flowAnswers?: Record<string, CateringFlowAnswerValue>;
}
export type CateringFlowAnswerValue = string | string[] | Record<string, number>;

export interface CateringPriceTierPublic { minGuests: number; price: number }

export interface CateringOfferServiceModePublic {
  id: string;
  name: string;
  description: string;
  price?: number;
  translations?: Record<string, Record<string, string>>;
}

export interface CateringCatalogGroupPublic {
  id: number;
  offerId?: number | null;
  name: string;
  translations?: Record<string, Record<string, string>>;
}

export interface CateringChoiceItemPublic {
  id: number;
  menuItemId: number | null;
  name: string;
  description: string;
  imageUrl: string;
  priceDelta: number;
  defaultQuantity: number;
  translations?: Record<string, Record<string, string>>;
}

export interface CateringChoiceGroupPublic {
  id: number;
  name: string;
  description: string;
  minSelections: number;
  maxSelections: number;
  maxPerItem: number;
  translations?: Record<string, Record<string, string>>;
  items: CateringChoiceItemPublic[];
}

export interface CateringIncludedItemPublic {
  id: number;
  sectionId?: number | null;
  menuItemId: number | null;
  name: string;
  description: string;
  translations?: Record<string, Record<string, string>>;
}

export interface CateringIncludedSectionPublic {
  id: number;
  name: string;
  description: string;
  translations?: Record<string, Record<string, string>>;
  items: CateringIncludedItemPublic[];
}

export interface CateringCatalogItemImagePublic {
  id: number;
  imageUrl: string;
  altText: string;
  translations?: Record<string, Record<string, string>>;
}

type RawCateringChoiceItem = {
  id: number;
  menu_item_id?: number | null;
  name?: string;
  description?: string;
  image_url?: string;
  translations?: Record<string, Record<string, string>>;
  price_delta?: number;
  default_quantity?: number;
  menu_item?: {
    name?: string;
    description?: string;
    image_url?: string;
    translations?: Record<string, Record<string, string>>;
  };
};

type RawCateringChoiceGroup = {
  id: number;
  name: string;
  description?: string;
  min_selections: number;
  max_selections: number;
  max_per_item: number;
  translations?: Record<string, Record<string, string>>;
  items?: RawCateringChoiceItem[];
};

type RawCateringIncludedItem = {
  id: number;
  section_id?: number | null;
  menu_item_id?: number | null;
  name: string;
  description?: string;
  translations?: Record<string, Record<string, string>>;
};

type RawCateringIncludedSection = {
  id: number;
  name: string;
  description?: string;
  translations?: Record<string, Record<string, string>>;
  items?: RawCateringIncludedItem[];
};

type RawCateringCatalogItemImage = {
  id: number;
  image_url: string;
  alt_text?: string;
  translations?: Record<string, Record<string, string>>;
};

export interface CateringCatalogItemPublic {
  id: number;
  serviceId: number;
  offerId?: number | null;
  groupId: number | null;
  menuItemId?: number | null;
  name: string;
  slug: string;
  /** Short marketing intro shown under the title, distinct from `description`
   *  (the itemized "what's included" list). Translatable. */
  overview: string;
  description: string;
  /** Customer-facing size/quantity of one unit, e.g. "35 × 25 cm" or "1.2 L". */
  portion?: string;
  imageUrl: string;
  basePrice: number;
  serviceModes: CateringOfferServiceModePublic[];
  /** Sunday=0 … Saturday=6. Empty means every day. */
  availableWeekdays: number[];
  /** Per-person price breaks by guest count (per_person services). */
  priceTiers: CateringPriceTierPublic[];
  minQuantity: number;
  minGuests: number;
  eventType: string;
  choiceGroups: CateringChoiceGroupPublic[];
  galleryImages?: CateringCatalogItemImagePublic[];
  includedSections?: CateringIncludedSectionPublic[];
  includedItems: CateringIncludedItemPublic[];
  options?: CateringOptionPublic[];
  translations?: Record<string, Record<string, string>>;
}

export interface CateringOptionPublic {
  id: number;
  catalogItemId: number | null;
  name: string;
  description: string;
  price: number;
  priceMode: "fixed" | "per_person" | "per_unit";
  translations?: Record<string, Record<string, string>>;
}

export interface CateringQuotePayload {
  restaurantId: number;
  serviceId: number;
  offerId?: number;
  requestMode?: "catalog" | "custom_quote";
  guests: number;
  eventDate?: string;
  eventType?: string;
  eventTime?: string;
  preference?: string;
  notes?: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  customerLocale?: string;
  eventCity?: string;
  items: { catalogItemId: number; quantity: number; serviceModeId?: string }[];
  choices: { catalogItemId: number; choiceGroupId: number; choiceItemId: number; quantity: number }[];
  optionIds: number[];
  options?: { optionId: number; quantity: number }[];
  sessions?: CateringQuoteSessionPayload[];
  flowAnswers?: Record<string, CateringFlowAnswerValue>;
}

export interface CateringQuoteResult {
  id: number;
  publicToken: string;
  serviceId: number;
  offerId?: number | null;
  status: "auto_approved" | "pending_human_review" | "approved" | "rejected";
  total: number;
  guests: number;
  eventDate: string | null;
  eventType: string;
  customerName: string;
  config: unknown;
  createdAt: string;
  depositStatus: "none" | "pending" | "paid" | "refunding" | "refunded";
  depositAmount: number;
}

/** Fetches the active catering services offered by a restaurant. */
export async function fetchCateringServices(
  restaurantId: string | number
): Promise<CateringServicePublic[]> {
  const params = new URLSearchParams({ restaurant_id: String(restaurantId) });
  const res = await fetch(`${PUBLIC_PREFIX}/catering/services?${params}`, {
    cache: "no-store",
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data = await handleResponse<{ services: any[] }>(res);
  return (data.services ?? []).map((s) => ({
    id: s.id,
    name: s.name,
    slug: s.slug,
    description: s.description,
    pricingModel: s.pricing_model,
    dateSelectionTiming: s.date_selection_timing === "checkout"
      ? "checkout"
      : s.date_selection_timing === "before_catalog"
        ? "before_catalog"
        : s.pricing_model === "per_unit" || s.pricing_model === "mixed" ? "checkout" : "before_catalog",
    quoteMode: s.quote_mode === "review" ? "review" : "auto",
    depositPct: typeof s.deposit_pct === "number" ? s.deposit_pct : 0,
    selectionMode: s.selection_mode || "",
    allowExtraSessions: Boolean(s.allow_extra_sessions),
    maxSessions: Math.min(10, Math.max(2, Number(s.max_sessions) || 3)),
    minGuests: Math.max(0, Number(s.min_guests) || 0),
    translations: s.translations ?? {},
    flowConfig: s.flow_config?.version === 1 || s.flow_config?.version === 2 || s.flow_config?.version === 3 ? s.flow_config : undefined,
    offers: (Array.isArray(s.offers) ? s.offers as RawCateringOffer[] : []).map((offer) => ({
      id: offer.id,
      name: offer.name,
      description: offer.description ?? "",
      pricingModel: offer.pricing_model,
      dateSelectionTiming: offer.date_selection_timing === "before_catalog" ? "before_catalog" : "checkout",
      quoteMode: offer.quote_mode === "auto" ? "auto" : "review",
      depositPct: typeof offer.deposit_pct === "number" ? offer.deposit_pct : 0,
      selectionMode: offer.selection_mode || "",
      allowExtraSessions: Boolean(offer.allow_extra_sessions),
      maxSessions: Math.min(10, Math.max(2, Number(offer.max_sessions) || 3)),
      minGuests: Math.max(0, Number(offer.min_guests) || 0),
      translations: offer.translations ?? {},
      flowConfig: offer.flow_config?.version === 1 || offer.flow_config?.version === 2 || offer.flow_config?.version === 3 ? offer.flow_config : undefined,
    })),
  }));
}

/** Fetches a catering service's catalog items and options in parallel. */
export async function fetchCateringCatalog(
  restaurantId: string | number,
  serviceId: number
): Promise<CateringCatalogPublic> {
  const params = new URLSearchParams({ restaurant_id: String(restaurantId) });
  const [groupsRes, itemsRes, optionsRes] = await Promise.all([
    fetch(`${PUBLIC_PREFIX}/catering/services/${serviceId}/groups?${params}`, {
      cache: "no-store",
    }),
    fetch(`${PUBLIC_PREFIX}/catering/services/${serviceId}/items?${params}`, {
      cache: "no-store",
    }),
    fetch(`${PUBLIC_PREFIX}/catering/services/${serviceId}/options?${params}`, {
      cache: "no-store",
    }),
  ]);
  const groupsData = await handleResponse<{
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    groups: any[];
  }>(groupsRes);
  const itemsData = await handleResponse<{
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    items: any[];
  }>(itemsRes);
  const optionsData = await handleResponse<{
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    options: any[];
  }>(optionsRes);
  return {
    groups: (groupsData.groups ?? []).map((g) => ({
      id: g.id,
      offerId: g.offer_id ?? null,
      name: g.name,
      translations: g.translations ?? {},
    })),
    items: (itemsData.items ?? []).map((i) => ({
      id: i.id,
      serviceId: i.service_id,
      offerId: i.offer_id ?? null,
      groupId: i.group_id ?? null,
      menuItemId: i.menu_item_id ?? null,
      name: i.name,
      slug: i.slug,
      overview: i.overview ?? "",
      description: i.description ?? "",
      portion: i.portion ?? "",
      imageUrl: i.image_url,
      basePrice: i.base_price,
      serviceModes: Array.isArray(i.service_modes) ? i.service_modes.map((mode: { id: string; name: string; description?: string; price?: number; translations?: Record<string, Record<string, string>> }) => ({
        id: mode.id,
        name: mode.name,
        description: mode.description ?? "",
        ...(mode.price === undefined ? {} : { price: mode.price }),
        translations: mode.translations ?? {},
      })) : [],
      availableWeekdays: Array.isArray(i.available_weekdays)
        ? i.available_weekdays.filter((weekday: unknown): weekday is number => Number.isInteger(weekday) && Number(weekday) >= 0 && Number(weekday) <= 6)
        : [],
      priceTiers: Array.isArray(i.price_tiers)
        ? i.price_tiers.map((t: { min_guests: number; price: number }) => ({ minGuests: t.min_guests, price: t.price }))
        : [],
      minQuantity: i.min_quantity,
      minGuests: i.min_guests,
      eventType: i.event_type,
      choiceGroups: (i.choice_groups ?? []).map((group: RawCateringChoiceGroup) => ({
        id: group.id,
        name: group.name,
        description: group.description ?? "",
        minSelections: group.min_selections,
        maxSelections: group.max_selections,
        maxPerItem: group.max_per_item,
        translations: group.translations ?? {},
        items: (group.items ?? []).map((choice: RawCateringChoiceItem) => ({
          id: choice.id,
          menuItemId: choice.menu_item_id ?? null,
          name: choice.name ?? choice.menu_item?.name ?? "",
          description: choice.description ?? choice.menu_item?.description ?? "",
          imageUrl: choice.image_url ?? choice.menu_item?.image_url ?? "",
          priceDelta: choice.price_delta ?? 0,
          defaultQuantity: choice.default_quantity ?? 0,
          translations: choice.translations ?? choice.menu_item?.translations ?? {},
        })),
      })),
      galleryImages: (i.gallery_images ?? []).map((image: RawCateringCatalogItemImage) => ({
        id: image.id,
        imageUrl: image.image_url,
        altText: image.alt_text ?? "",
        translations: image.translations ?? {},
      })),
      includedItems: (i.included_items ?? []).map((included: RawCateringIncludedItem) => ({
        id: included.id,
        sectionId: included.section_id ?? null,
        menuItemId: included.menu_item_id ?? null,
        name: included.name,
        description: included.description ?? "",
        translations: included.translations ?? {},
      })),
      includedSections: (i.included_sections ?? []).map((section: RawCateringIncludedSection) => ({
        id: section.id,
        name: section.name,
        description: section.description ?? "",
        translations: section.translations ?? {},
        items: (section.items ?? []).map((included: RawCateringIncludedItem) => ({
          id: included.id,
          sectionId: section.id,
          menuItemId: included.menu_item_id ?? null,
          name: included.name,
          description: included.description ?? "",
          translations: included.translations ?? {},
        })),
      })),
      options: (i.options ?? []).map((option: { id: number; catalog_item_id?: number; name: string; description?: string; price: number; price_mode: "fixed" | "per_person" | "per_unit"; translations?: Record<string, Record<string, string>> }) => ({
        id: option.id,
        catalogItemId: option.catalog_item_id ?? i.id,
        name: option.name,
        description: option.description ?? "",
        price: option.price,
        priceMode: option.price_mode,
        translations: option.translations ?? {},
      })),
      translations: i.translations ?? {},
    })),
    options: (optionsData.options ?? []).map((o) => ({
      id: o.id,
      catalogItemId: o.catalog_item_id ?? null,
      name: o.name,
      translations: o.translations ?? {},
      description: o.description,
      price: o.price,
      priceMode: o.price_mode,
    })),
  };
}

export interface CateringCatalogPublic {
  groups: CateringCatalogGroupPublic[];
  items: CateringCatalogItemPublic[];
  options: CateringOptionPublic[];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function _mapCateringQuote(q: any): CateringQuoteResult {
  return {
    id: q.id,
    publicToken: q.public_token,
    serviceId: q.service_id,
    offerId: q.offer_id ?? null,
    status: q.status,
    total: q.total,
    guests: q.guests,
    eventDate: q.event_date ?? null,
    eventType: q.event_type,
    customerName: q.customer_name,
    config: q.config,
    createdAt: q.created_at,
    depositStatus: q.deposit_status,
    depositAmount: q.deposit_amount,
  };
}

/** Submits a catering quote request for a restaurant's service. */
export async function createCateringQuote(
  payload: CateringQuotePayload
): Promise<CateringQuoteResult> {
  const customerPhone = normalizeCustomerPhone(payload.customerPhone);
  if (!customerPhone) throw new Error('invalid_customer_phone');
  const res = await fetch(
    `${CUSTOMER_API_PREFIX}/catering/quotes?restaurant_id=${payload.restaurantId}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
    body: JSON.stringify({
      service_id: payload.serviceId,
      offer_id: payload.offerId,
      request_mode: payload.requestMode,
        guests: payload.guests,
        event_date: payload.eventDate,
        event_type: payload.eventType,
        event_time: payload.eventTime,
        preference: payload.preference,
        notes: payload.notes,
        customer_name: payload.customerName,
        customer_phone: customerPhone,
        customer_email: payload.customerEmail || undefined,
        customer_locale: payload.customerLocale || undefined,
        event_city: payload.eventCity,
        items: payload.items.map((i) => ({
          catalog_item_id: i.catalogItemId,
          quantity: i.quantity,
          service_mode_id: i.serviceModeId,
        })),
        option_ids: payload.optionIds,
        options: (payload.options ?? []).map((option) => ({ option_id: option.optionId, quantity: option.quantity })),
        choices: payload.choices.map((choice) => ({
          catalog_item_id: choice.catalogItemId,
          choice_group_id: choice.choiceGroupId,
          choice_item_id: choice.choiceItemId,
          quantity: choice.quantity,
        })),
        sessions: payload.sessions?.map((session) => ({
          id: session.id,
          label: session.label,
          date: session.date,
          start_time: session.startTime,
          end_time: session.endTime,
          guests: session.guests,
          items: session.items?.map((item) => ({ catalog_item_id: item.catalogItemId, quantity: item.quantity, service_mode_id: item.serviceModeId })),
          choices: session.choices?.map((choice) => ({
            catalog_item_id: choice.catalogItemId,
            choice_group_id: choice.choiceGroupId,
            choice_item_id: choice.choiceItemId,
            quantity: choice.quantity,
          })),
          option_ids: session.optionIds,
          options: session.options?.map((option) => ({ option_id: option.optionId, quantity: option.quantity })),
          flow_answers: session.flowAnswers,
        })),
        flow_answers: payload.flowAnswers,
      }),
    }
  );
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data = await handleResponse<any>(res);
  return _mapCateringQuote(data);
}

/** Fetches a previously submitted catering quote by its public token. */
export async function fetchCateringQuote(token: string): Promise<CateringQuoteResult> {
  const res = await fetch(`${PUBLIC_PREFIX}/catering/quotes/${token}`, {
    cache: "no-store",
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data = await handleResponse<any>(res);
  return _mapCateringQuote(data);
}

/** Initiates a deposit payment for a catering quote, returning the redirect URL. */
export async function createCateringDeposit(
  restaurantId: number,
  token: string
): Promise<{ paymentUrl: string; depositAmount: number }> {
  const res = await fetch(
    `${CUSTOMER_API_PREFIX}/catering/quotes/${token}/deposit?restaurant_id=${restaurantId}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({}),
    }
  );
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data = await handleResponse<any>(res);
  return {
    paymentUrl: data.payment_url,
    depositAmount: data.deposit_amount,
  };
}

/** Saves a response to a restaurant-owned published website form. */
export async function submitWebsiteForm(restaurant: string, sectionId: number, values: Record<string,string>, website: string): Promise<void> {
 const response = await fetch(`${PUBLIC_PREFIX}/restaurants/${encodeURIComponent(restaurant)}/website-forms/${sectionId}/submissions`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ values, website }) });
 if (!response.ok) throw new Error("website_form_submission_failed");
}

/** Loads a public RSS feed directly, without a server-side arbitrary-URL proxy. */
export async function fetchWebsiteFeed(url: string, signal: AbortSignal): Promise<string> {
 const parsed = new URL(url); if (parsed.protocol !== "https:") throw new Error("invalid_feed_url");
 const response = await fetch(parsed.href, { signal, credentials: "omit" });
 if (!response.ok) throw new Error("feed_unavailable");
 const body = await response.text(); if (body.length > 1000000) throw new Error("feed_too_large");
 return body;
}

/** A place refinement or a complete address signed by Foody's lookup service. */
export type DeliveryAddressSuggestion = {
  observation?: import("@/lib/address-field-observation").AddressChoiceOutcome;
  /** Incomplete places refine the search; only a complete address carries a token. */
  kind?: 'street' | 'place' | 'prediction';
  lookup_token?: string;
  id: string;
  address: string;
  city: string;
  street: string;
  house_number: string;
  postcode?: string;
  lat?: number;
  lng?: number;
  token: string;
};

/** Loads the published address policy without exposing a provider key. */
export async function fetchAddressAutocompleteConfig(restaurantId: string) {
  const query = new URLSearchParams({ restaurant_id: restaurantId });
  const response = await fetch(`${PUBLIC_PREFIX}/address-autocomplete/config?${query}`, { cache: 'no-store' });
  return handleResponse<{ available: boolean; enabled: boolean; provider: 'google'; observation_until?: string }>(response);
}

/** Sends a field outcome to Foody for an opted-in service. Checkout is independent of its delivery. */
export async function observeDeliveryAddressField(restaurantId: string, event: import('@/lib/address-field-observation').AddressFieldEvent) {
  const query = new URLSearchParams({restaurant_id: restaurantId});
  await fetch(`${PUBLIC_PREFIX}/address-autocomplete/observations?${query}`, {
    method: 'POST', headers: {'Content-Type':'application/json'}, credentials: 'omit',
    body: JSON.stringify({event}), keepalive: true, cache: 'no-store',
  });
}

/** Searches delivery addresses in the restaurant's configured country through the server-side provider proxy. */
export async function autocompleteDeliveryAddress(restaurantId: string, text: string, locale: string, sessionId: string, signal?: AbortSignal) {
  const query = new URLSearchParams({ restaurant_id: restaurantId });
  const response = await fetch(`${PUBLIC_PREFIX}/address-autocomplete?${query}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, lang: ['he', 'en', 'fr'].includes(locale) ? locale : 'he', session_id: sessionId }), signal, cache: 'no-store' });
  return (await handleResponse<{ suggestions: DeliveryAddressSuggestion[] }>(response)).suggestions;
}

/** Resolves the Google prediction chosen by the guest. */
export async function resolveDeliveryAddress(restaurantId: string, lookupToken: string, signal?: AbortSignal) {
  const query = new URLSearchParams({ restaurant_id: restaurantId });
  const response = await fetch(`${PUBLIC_PREFIX}/address-autocomplete/resolve?${query}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lookup_token: lookupToken }), signal, cache: 'no-store' });
  return (await handleResponse<{ suggestion: DeliveryAddressSuggestion }>(response)).suggestion;
}

/** Confirms the guest's postal address and, when supplied, the entrance they selected. */
export async function confirmDeliveryAddress(restaurantId: string, address: { address: string; city: string; lat?: number; lng?: number }, signal?: AbortSignal) {
  const query = new URLSearchParams({ restaurant_id: restaurantId });
  const response = await fetch(`${PUBLIC_PREFIX}/address-autocomplete/confirm?${query}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(address), signal, cache: 'no-store',
  });
  return (await handleResponse<{ suggestion: DeliveryAddressSuggestion }>(response)).suggestion;
}

/** Locates the municipality to open the map. Its centre is never a delivery point. */
export async function findDeliveryCity(restaurantId: string, city: string, signal: AbortSignal) {
  const query = new URLSearchParams({ restaurant_id: restaurantId, city });
  return handleResponse<{ found: boolean; lat?: number; lng?: number }>(await fetch(`${PUBLIC_PREFIX}/geocode?${query}`, { signal, cache: 'no-store' }));
}

/** Return a restaurant-scoped tile URL without sending a provider key to the browser. */
export async function fetchDeliveryMapConfig(restaurantId: string): Promise<{ provider: 'google'; tileUrl: string }> {
  const response = await fetch(`${PUBLIC_PREFIX}/delivery/map-config?restaurant_id=${encodeURIComponent(restaurantId)}`);
  const config = await handleResponse<{ provider: string; tile_url: string }>(response);
  if (config.provider !== 'google' || !config.tile_url?.startsWith('/api/v1/public/delivery/map/google/')) throw new Error('Map unavailable');
  return { provider: config.provider, tileUrl: API_BASE + config.tile_url };
}

/** Mandatory Google attribution for the visible map; credentials stay server-side. */
export async function fetchDeliveryMapAttribution(restaurantId: string, bounds: { north: number; south: number; east: number; west: number; zoom: number }): Promise<{ copyright: string }> {
 const query = new URLSearchParams({ restaurant_id: restaurantId, ...Object.fromEntries(Object.entries(bounds).map(([key, value]) => [key, String(value)])) });
 return handleResponse(await fetch(`${PUBLIC_PREFIX}/delivery/map-viewport?${query}`));
}


/** Staff-prepared basket; excludes profiles, customer contacts and payment metadata. */
export type OrderEventConfig = { name:string; guests:number; event_date:string; event_time:string; venue:string; contact:string; notes:string; require_guests:boolean; require_date:boolean; require_time:boolean; allow_date_change?:boolean; payment_mode:"none"|"full"|"deposit"|"hold"|"deposit_hold";revision?:number;hold_type?:"fixed"|"percent";hold_value?:number;hold?:{status:"pending"|"declined"|"verified";amount_minor:number;currency:string;verified_at?:string};deposit_type:"fixed"|"percent";deposit_value:number;balance_due_date:string;finalized_at?:string };

export type InternalCheckout = {
  event_config?: OrderEventConfig;
  paid: boolean;
  event_completed?: boolean;
  hold_required?: boolean;
  collected_amount?: number;
  mode?: 'link' | 'card';
  started?: boolean;
  items?: import('@/lib/internal-checkout').PreparedCheckoutItem[];
  total?: number;
  delivery_fee?: number;
  discount_amount?: number;
  currency?: string;
  order_type?: 'pickup' | 'delivery';
  scheduled_for?: string | null;
  window_start?: string | null;
  window_end?: string | null;
  expires_at?: string;
};

export type InternalCheckoutDetails = {
  expected_event_revision?: number;
  authorize_hold?: boolean;
  expected_hold_amount_minor?: number;
  event?: Pick<OrderEventConfig,"name"|"guests"|"event_date"|"event_time"|"venue"|"contact"|"notes">;
  expected_total_minor?: number;
  custom_fields?: Record<string, string | boolean>;
  name?: string; phone?: string; email?: string; locale?: string;
  address?: string; city?: string; floor?: string; apartment?: string; entry_code?: string; notes?: string;
};

/** Loads a private prepared basket using its capability token. */
export async function fetchInternalCheckout(restaurantId: string, orderId: string, token: string, signal?: AbortSignal): Promise<InternalCheckout> {
  const query = new URLSearchParams({ restaurant_id: restaurantId });
  const response = await fetch(`${PUBLIC_PREFIX}/orders/${encodeURIComponent(orderId)}/internal-checkout?${query}`, {
    headers: { 'X-Receipt-Token': token }, cache: 'no-store', referrerPolicy: 'no-referrer', signal,
  });
  return handleResponse<InternalCheckout>(response);
}

/** Binds contact details once and resumes the same hosted Sumit payment on retries. */
export async function payInternalCheckout(restaurantId: string, orderId: string, token: string, details: InternalCheckoutDetails): Promise<string> {
  const query = new URLSearchParams({ restaurant_id: restaurantId });
  const provider = 'sumit';
  const { data: result, telemetry } = await commerceRequest<{ payment_url: string; completed?: boolean }>(
    `${PUBLIC_PREFIX}/orders/${encodeURIComponent(orderId)}/internal-checkout?${query}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Receipt-Token': token },
    cache: 'no-store', referrerPolicy: 'no-referrer', body: JSON.stringify(details),
  }, { event: 'payment_link.create_failed', provider });
  const logContext = { ...telemetry, provider } as const;
  if (result.completed) {
    return `/order/confirmation/${encodeURIComponent(orderId)}?${new URLSearchParams({restaurantId,t:token})}`;
  }
  try {
    const target = new URL(result.payment_url);
    if (target.protocol !== 'https:' || target.username || target.password || target.port ||
      !(target.hostname === 'sumit.co.il' || target.hostname.endsWith('.sumit.co.il'))) throw new Error('Invalid payment destination');
  } catch (error) {
    reportCommerceEvent('payment_link.create_failed', logContext);
    throw error;
  }
  reportCommercePaymentLink(result.payment_url, logContext);
  return result.payment_url;
}


/** Calculates restaurant-owned delivery fees and the total for the recipient's review. */
export async function quoteInternalCheckout(restaurantId: string, orderId: string, token: string, details: InternalCheckoutDetails): Promise<{ delivery_fee: number; discount_amount: number; total: number }> {
  const query = new URLSearchParams({ restaurant_id: restaurantId });
  const response = await fetch(`${PUBLIC_PREFIX}/orders/${encodeURIComponent(orderId)}/internal-checkout/quote?${query}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Receipt-Token': token },
    cache: 'no-store', referrerPolicy: 'no-referrer', body: JSON.stringify(details),
  });
  return handleResponse(response);
}


/** Read a public program anonymously or a restricted offer for the displayed account. */
export async function fetchLoyaltyProgram(restaurantId: number, signal?: AbortSignal, account?: number): Promise<LoyaltyProgram> {
  const res = await fetch(`${CUSTOMER_API_PREFIX}/loyalty/program?restaurant_id=${restaurantId}`, {
    cache: "no-store", credentials: "same-origin", signal, redirect: "error",
    headers: account ? { "X-Foody-Loyalty-Account": String(account) } : undefined,
  });
  const data = await handleResponse<{ program: unknown }>(res);
  const p = checkedLoyaltyProgram(data.program);
  if (!p.enabled) throw new ApiError("loyalty_not_available", 404);
  return p;
}

/** Bind a private read to the visible account; the session itself stays HttpOnly. */
export async function fetchLoyaltyMembership(restaurantId: number, account: number, signal?: AbortSignal): Promise<LoyaltyMembershipSnapshot> {
  const res = await fetch(`${CUSTOMER_API_PREFIX}/me/loyalty-membership?restaurant_id=${restaurantId}`, { cache: "no-store", credentials: "same-origin", headers: { "X-Foody-Loyalty-Account": String(account) }, signal, redirect: "error" });
  return checkedLoyaltyMembership(await handleResponse<unknown>(res));
}

/** Send only explicitly accepted original terms, without automatic retry or identity payload. */
export async function enrollLoyaltyMembership(restaurantId: number, account: number, input: LoyaltyEnrollmentInput): Promise<LoyaltyMembershipSnapshot> {
  checkedLoyaltyEnrollment(input);
  const res = await fetch(`${CUSTOMER_API_PREFIX}/me/loyalty-membership?restaurant_id=${restaurantId}`, { method: "POST", cache: "no-store", credentials: "same-origin", headers: { "Content-Type": "application/json", "X-Foody-Loyalty-Account": String(account) }, body: JSON.stringify(input), redirect: "error" });
  const result = checkedLoyaltyMembership(await handleResponse<unknown>(res));
  if (!result.membership || result.program?.id !== input.program_id || result.membership.accepted_terms_version !== input.accepted_terms_version || result.membership.status !== "active") throw new Error("loyalty_invalid_response");
  return result;
}

/** Record an activity for the current restaurant and signed-in customer. */
export async function submitLoyaltyActivity(restaurant:number, account:number, input:import('@/lib/types').LoyaltyActivityInput):Promise<LoyaltyMembershipSnapshot>{
  const response=await fetch(`${CUSTOMER_API_PREFIX}/me/loyalty-activity?restaurant_id=${restaurant}`,{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{'Content-Type':'application/json','X-Foody-Loyalty-Account':String(account)},body:JSON.stringify(input)});
  return checkedLoyaltyMembership(await handleResponse<unknown>(response));
}

/** Read issued rights with the same HttpOnly identity consistency as membership. */
export async function fetchLoyaltyRewards(restaurantId: number, account: number, cursor: string, signal?: AbortSignal): Promise<import("@/lib/types").LoyaltyRewardsPage> {
  const query = new URLSearchParams({ restaurant_id: String(restaurantId) });
  if (cursor) query.set("cursor",cursor);
  const res = await fetch(`${CUSTOMER_API_PREFIX}/me/loyalty-rewards?${query}`, { cache: "no-store", credentials: "same-origin", headers: { "X-Foody-Loyalty-Account": String(account) }, signal, redirect: "error" });
  return checkedLoyaltyRewards(await handleResponse<unknown>(res));
}

/** Recover a committed owned checkout without creating an order or payment. */
export async function fetchLoyaltyCheckout(restaurant:number,account:number,id:string):Promise<OrderResponse> {
 const res=await fetch(`${CUSTOMER_API_PREFIX}/loyalty/checkouts/${id}?restaurant_id=${restaurant}`,{credentials:"same-origin",cache:"no-store",headers:{"X-Foody-Loyalty-Account":String(account)},redirect:"error"});
 const data=await handleResponse<{order:{id:number;total_amount:number;currency:string;payment_status:PaymentStatus;order_status:OrderStatus;payment_method:string;receipt_token:string;loyalty_checkout_state?:OrderResponse["loyaltyCheckoutState"];loyalty_payment_url?:string}}>(res);
 if(!Number.isSafeInteger(data.order?.id)||data.order.id<1||!Number.isFinite(data.order.total_amount)||data.order.total_amount<0||!["ILS","EUR","USD","GBP"].includes(data.order.currency)||typeof data.order.receipt_token!=="string"||!data.order.receipt_token) throw new Error("loyalty_invalid_response");
 if(data.order.loyalty_checkout_state!==undefined&&!["open","attempted","closing","closed","no_charge","settled"].includes(data.order.loyalty_checkout_state)) throw new Error("loyalty_invalid_response");
 if(data.order.loyalty_payment_url!==undefined){const url=new URL(data.order.loyalty_payment_url);if(url.protocol!=="https:"||url.username||url.password)throw new Error("loyalty_invalid_response")}
 return {orderId:String(data.order.id),total:data.order.total_amount,currency:data.order.currency,paymentStatus:data.order.payment_status,orderStatus:data.order.order_status,paymentMethod:data.order.payment_method,receiptToken:data.order.receipt_token,loyaltyCheckoutState:data.order.loyalty_checkout_state,loyaltyPaymentUrl:data.order.loyalty_payment_url};
}
/** Explicitly prevent a delayed, still-uncreated order request from taking effect. */
export async function cancelLoyaltyCheckout(restaurant:number,account:number,id:string):Promise<{cancelled:boolean;order?:OrderResponse}> {
 const res=await fetch(`${CUSTOMER_API_PREFIX}/loyalty/checkouts/${id}/cancel?restaurant_id=${restaurant}`,{method:"POST",credentials:"same-origin",cache:"no-store",headers:{"X-Foody-Loyalty-Account":String(account)},redirect:"error"});
 const data=await handleResponse<{cancelled:boolean}>(res);if(typeof data.cancelled!=="boolean") throw new Error("loyalty_invalid_response");
 if(data.cancelled) return {cancelled:true};return {cancelled:false,order:await fetchLoyaltyCheckout(restaurant,account,id)};
}


/** Read owned issuance metadata without creating a card or claiming installation. */
export async function fetchLoyaltyWallet(
  restaurant: number,
  account: number,
  signal?: AbortSignal,
): Promise<import("@/lib/types").LoyaltyWalletCapabilities> {
  const response = await fetch(
    `${CUSTOMER_API_PREFIX}/loyalty/wallet?restaurant_id=${restaurant}`,
    {
      credentials: "same-origin",
      cache: "no-store",
      headers: { "X-Foody-Loyalty-Account": String(account) },
      redirect: "error",
      signal,
    },
  );
  return checkedWalletCapabilities(await handleResponse<unknown>(response));
}

/** Explicitly prepare the same account's Google card and return a short reference URL. */
export async function createGoogleLoyaltyWallet(
  restaurant: number,
  account: number,
  assertion: import("@/lib/types").LoyaltyWalletAssertion,
  signal?: AbortSignal,
): Promise<string> {
  const input = checkedWalletAssertion(assertion);
  const response = await fetch(
    `${CUSTOMER_API_PREFIX}/loyalty/wallet/cards/google?restaurant_id=${restaurant}`,
    {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        "X-Foody-Loyalty-Account": String(account),
      },
      body: JSON.stringify(input),
      redirect: "error",
      signal,
      referrerPolicy: "no-referrer",
    },
  );
  return checkedGoogleWalletURL(await handleResponse<unknown>(response));
}

/** Revoke only the explicitly selected owned card; membership and rewards remain. */
export async function revokeLoyaltyWallet(
  restaurant: number,
  account: number,
  card: import("@/lib/types").LoyaltyWalletCard,
  signal?: AbortSignal,
): Promise<void> {
  const response = await fetch(
    `${CUSTOMER_API_PREFIX}/loyalty/wallet/cards/${card.platform}/${encodeURIComponent(card.id)}/revoke?restaurant_id=${restaurant}`,
    {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "X-Foody-Loyalty-Account": String(account) },
      redirect: "error",
      signal,
    },
  );
  if (response.status !== 204) {
    await handleResponse<unknown>(response);
    throw new ApiError("wallet_unavailable", 503);
  }
}

/** Read settled loyalty credits through the gateway bound to the current signed-in customer. */
export async function fetchLoyaltyOrderCredits(restaurant:number, account:number, signal:AbortSignal, filter:{order?:number;before?:number}={}) {
  const params=new URLSearchParams({restaurant_id:String(restaurant)});
  if(filter.order) params.set('order_id',String(filter.order));
  if(filter.before) params.set('before',String(filter.before));
  const res=await fetch(CUSTOMER_API_PREFIX+'/me/loyalty-orders?'+params, {
    cache:'no-store', credentials:'same-origin', signal, redirect:'error', headers:{'X-Foody-Loyalty-Account':String(account)}
  });
  return checkedOrderCredits(await handleResponse<unknown>(res),filter.order,filter.before);
}
