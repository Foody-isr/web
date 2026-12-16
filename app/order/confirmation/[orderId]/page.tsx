import type { Metadata } from "next";
import { fetchRestaurant } from "@/services/api";
import {
  getSharedOrder,
  resolveGuestOrderPageMetadata,
  type GuestOrderPageProps,
} from "@/lib/orderLinkMetadata";
import { ConfirmationPageClient } from "@/components/ConfirmationPageClient";
import { PwaHead } from "@/components/PwaHead";
import { OrderThemeBoundary } from "@/components/OrderThemeBoundary";
import { readMobileExperience, type MobileExperience } from "@/lib/mobileExperience";

/** Brands confirmation previews without including any order or customer details. */
export function generateMetadata(props: GuestOrderPageProps): Promise<Metadata> {
  return resolveGuestOrderPageMetadata("confirmation", props);
}

/**
 * Post-order confirmation page. This is where the checkout flow lands users
 * after their order is created. Renders the owner-configured action buttons,
 * FAQ, and a small order recap — but NOT the live status timeline (that
 * lives at /order/tracking/[orderId] and is reachable via the "track_order"
 * action button rendered here).
 */
export default async function Page(props: GuestOrderPageProps) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const restaurantId =
    typeof searchParams?.restaurantId === "string"
      ? searchParams.restaurantId
      : "";
  const tableId =
    typeof searchParams?.tableId === "string"
      ? searchParams.tableId
      : undefined;
  const sessionId =
    typeof searchParams?.sessionId === "string"
      ? searchParams.sessionId
      : undefined;
  // The customer's proof that this order is theirs. Carried here by the
  // checkout redirect, or by the payment provider return URL the server built.
  const token =
    typeof searchParams?.t === "string" ? searchParams.t : undefined;

  if (!restaurantId) {
    return (
      <main className="min-h-screen flex items-center justify-center">
        <div className="card p-6 text-center space-y-2">
          <h1 className="text-xl font-bold">Missing restaurant</h1>
          <p className="text-[var(--text-muted)]">
            The confirmation URL needs ?restaurantId=&lt;id&gt;.
          </p>
        </div>
      </main>
    );
  }

  const order = await getSharedOrder(params.orderId, restaurantId, token);

  let menuHref: string | undefined;
  let confirmationConfig: import("@/lib/types").ConfirmationConfig | null =
    null;
  let checkoutConfig: import("@/lib/types").CheckoutConfig | null = null;
  let restaurantName = "";
  let restaurantTimezone: string | undefined;
  let restaurantCurrency: string | undefined;
  let restaurantPhone: string | undefined;
  let logoUrl: string | undefined;
  let mobileInstallation: MobileExperience["installation"] | undefined;
  let slug = restaurantId;
  let brandColor = "#EB5204";
  try {
    const restaurant = await fetchRestaurant(restaurantId);
    slug = restaurant.slug || restaurantId;
    menuHref = tableId
      ? `/r/${slug}/table/${tableId}${sessionId ? `?sessionId=${sessionId}` : ""}`
      : `/r/${slug}/${typeof searchParams?.pageSlug === "string" ? encodeURIComponent(searchParams.pageSlug) : "order"}`;
    confirmationConfig =
      restaurant.websiteConfig?.checkoutConfig?.confirmation ?? null;
    checkoutConfig = restaurant.websiteConfig?.checkoutConfig ?? null;
    restaurantName = restaurant.name;
    restaurantTimezone = restaurant.timezone;
    restaurantCurrency = restaurant.currency;
    restaurantPhone = restaurant.phone;
    logoUrl = restaurant.logoUrl;
    mobileInstallation = readMobileExperience(restaurant.websiteConfig?.navLayout?.mobile_experience)?.installation;
    brandColor = restaurant.websiteConfig?.brandColor || brandColor;
  } catch {
    // Non-critical — confirmation page still works with defaults
  }

  return (
    <OrderThemeBoundary searchParams={searchParams}>
      {/* Make this page installable so the InstallPrompt below can offer it.
          This route is outside /r/*, so it needs its own PWA head tags. */}
      <PwaHead
        slug={slug}
        primaryColor={brandColor}
        title={restaurantName || "Foody"}
        logoUrl={logoUrl}
      />
      <ConfirmationPageClient
        key={`${restaurantId}/${params.orderId}/${token ?? ""}`}
        mobileInstallation={mobileInstallation}
        restaurantSlug={slug}
        restaurantTimezone={restaurantTimezone}
        order={{ ...order, currency: restaurantCurrency || order.currency }}
        orderId={params.orderId}
        restaurantId={restaurantId}
        tableId={tableId}
        sessionId={sessionId}
        menuHref={menuHref}
        receiptToken={order.receiptToken}
        confirmationConfig={confirmationConfig}
        checkoutConfig={checkoutConfig}
        token={token}
        restaurantName={restaurantName}
        restaurantPhone={restaurantPhone}
        logoUrl={logoUrl}
      />
    </OrderThemeBoundary>
  );
}
