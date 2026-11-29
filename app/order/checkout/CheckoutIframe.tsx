"use client";

import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckoutContactSummary } from "@/components/CheckoutContactSummary";
import { CommerceFulfillment } from "@/components/CommerceFulfillment";
import { PageAppearanceScope } from "@/components/PageAppearanceScope";
import { VerifoneIframePayment } from "@/components/VerifoneIframePayment";
import { useOrderRoutePage } from "@/hooks/useOrderRoutePage";
import { formatMoney } from "@/lib/constants";
import { useI18n } from "@/lib/i18n";
import { formatDateLabel } from "@/lib/scheduling";
import { useResolvedTheme } from "@/lib/themes/useResolvedTheme";
import { fetchOrder, fetchRestaurant } from "@/services/api";
import { CheckoutHeader } from "./CheckoutHeader";

/** Keeps the issued order and its payment form in the checkout layout. */
export function CheckoutIframe({ orderId, restaurantId, token, pageSlug, lang }: {
  orderId: string;
  restaurantId: string;
  token: string;
  pageSlug: string;
  lang: string;
}) {
  const { t, locale, direction } = useI18n();
  const { resolved, config } = useResolvedTheme();
  const heading = useRef<HTMLHeadingElement>(null);
  const restaurant = useQuery({
    queryKey: ["order-theme-restaurant", restaurantId],
    queryFn: () => fetchRestaurant(restaurantId),
  }).data;
  const sourcePage = useOrderRoutePage(restaurantId, pageSlug, true).data;
  const receipt = useQuery({
    queryKey: ["checkout-order", restaurantId, orderId, token],
    queryFn: ({ signal }) => fetchOrder(orderId, restaurantId, token, signal),
    retry: false,
  });
  const order = receipt.data?.receiptToken === token ? receipt.data : undefined;
  const items = order?.items ?? [];
  const quantity = items.reduce((count, item) => count + item.quantity, 0);
  const delivery = order?.orderType === "delivery";
  const address = delivery ? [order?.deliveryAddress, order?.deliveryCity].filter(Boolean).join(", ") : restaurant?.address;
  const timing = order?.scheduledFor ? <>
    {formatDateLabel(order.scheduledFor, locale)}
    {order.deliverySlotPending ? <> · {t("deliverySlotPending")}</> :
      order.scheduledWindowStart && order.scheduledWindowEnd &&
      <> · <bdi dir="ltr">{order.scheduledWindowStart} – {order.scheduledWindowEnd}</bdi></>}
  </> : t("asSoonAsPossible");
  const query = new URLSearchParams({ restaurantId, t: token });
  if (pageSlug) query.set("pageSlug", pageSlug);
  if (lang) query.set("lang", lang);
  const summaryHref = `/order/confirmation/${orderId}?${query}`;

  useEffect(() => {
    heading.current?.focus();
  }, []);

  return (
    <PageAppearanceScope appearance={sourcePage?.appearance_overrides} surface="checkout" commerceScreen="checkout"
      palette={{ ...resolved?.theme.tokens.colors, ...config?.customPalette }}>
      <main className="commerce-surface min-h-screen bg-[var(--bg-page)] pb-8 text-[var(--text)]" dir={direction}>
        <CheckoutHeader restaurant={restaurant} backHref={summaryHref} backLabel={t("viewOrder")} />
        <div className="commerce-container py-6">
          <h1 className="commerce-title">{t("checkout")}</h1>
        </div>
        <div className="commerce-container commerce-columns commerce-checkout-columns">
          <div className="order-1 min-w-0 space-y-8 md:order-none">
            <section className="commerce-section commerce-contact" aria-busy={receipt.isPending}>
              <div className="commerce-section-heading">
                <h2 className="commerce-section-title">{t("contactDetails")}</h2>
              </div>
              {order && <CheckoutContactSummary name={order.customerName ?? ""} phone={order.customerPhone ?? ""}
                email={order.customerEmail ?? ""} delivery={false} form={null} values={{}} />}
              {!order && !receipt.isPending && <p className="commerce-muted text-sm">{t("unableToLoadOrder")}</p>}
            </section>
            <section className="commerce-section commerce-payment space-y-6" aria-labelledby="checkout-payment-title">
              <h2 ref={heading} id="checkout-payment-title" tabIndex={-1} className="commerce-section-title">
                {t("commercePayment")}
              </h2>
              <VerifoneIframePayment orderId={orderId} restaurantId={restaurantId} token={token} summaryHref={summaryHref}
                paymentHref={`/order/payment/${orderId}?${query}`} inline />
            </section>
          </div>
          {order && <aside className="commerce-summary commerce-checkout-summary contents md:block md:space-y-8" aria-label={t("orderSummary")}>
            <CommerceFulfillment compact location={[t(delivery ? "delivery" : "pickup"), address].filter(Boolean).join(" · ")} timing={timing} />
            <details className="commerce-order-details">
              <summary>{t("orderSummary")} ({quantity} {t("items")})</summary>
              <ul className="mt-4 space-y-4">
                {items.map(item => <li key={item.id} className="flex justify-between gap-4">
                  <div className="min-w-0 break-words">
                    <bdi>{item.quantity > 1 ? `${item.quantity} × ` : ""}{item.name}</bdi>
                    {item.details.map((detail, index) => <p key={index} className="commerce-muted text-sm"><bdi>{detail}</bdi></p>)}
                  </div>
                  <bdi className="shrink-0 tabular-nums">{formatMoney(item.total, order.currency)}</bdi>
                </li>)}
              </ul>
            </details>
            <div className="commerce-totals flex justify-between gap-4 font-semibold">
              <span>{t("total")}</span>
              <bdi className="tabular-nums">{formatMoney(order.total, order.currency)}</bdi>
            </div>
          </aside>}
        </div>
      </main>
    </PageAppearanceScope>
  );
}
