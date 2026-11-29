"use client";

import { useQuery } from "@tanstack/react-query";
import Image from "next/image";
import Link from "next/link";
import { PageAppearanceScope } from "@/components/PageAppearanceScope";
import { useOrderRoutePage } from "@/hooks/useOrderRoutePage";
import { useCurrency, useI18n } from "@/lib/i18n";
import { useResolvedTheme } from "@/lib/themes/useResolvedTheme";
import { fetchRestaurant } from "@/services/api";
import { VerifoneIframePayment } from "@/components/VerifoneIframePayment";

/** Display Verifone's own form while polling Foody for the confirmed order state. */
export function EmbeddedPayment({ orderId, restaurantId, token, pageSlug, summaryHref, paymentHref }: {
  orderId: string;
  restaurantId: string;
  token: string;
  pageSlug: string;
  summaryHref: string;
  paymentHref: string;
}) {
  const { t, direction } = useI18n();
  const { money } = useCurrency();
  const { resolved, config } = useResolvedTheme();
  const restaurant = useQuery({
    queryKey: ["order-theme-restaurant", restaurantId],
    queryFn: () => fetchRestaurant(restaurantId),
  }).data;
  const sourcePage = useOrderRoutePage(restaurantId, pageSlug, true).data;

  return <PageAppearanceScope appearance={sourcePage?.appearance_overrides} surface="checkout"
    palette={{ ...resolved?.theme.tokens.colors, ...config?.customPalette }}>
    <main className="commerce-surface min-h-screen bg-[var(--bg-page)] pb-8 text-[var(--text)]" dir={direction}>
      <header className="commerce-header">
        <Link href={summaryHref} className="inline-flex items-center gap-2 text-sm sm:text-base">
          <span aria-hidden="true" className="rtl:rotate-180">←</span>{t("viewOrder")}
        </Link>
        <span className="commerce-logo">
          {restaurant?.logoUrl ? <Image src={restaurant.logoUrl} alt={restaurant.name} width={120} height={48}
            className="max-h-12 w-auto object-contain" /> : restaurant?.name}
        </span>
        <span />
      </header>
      <section className="mx-auto w-full max-w-2xl px-4 pt-6 sm:px-6 sm:pt-10" aria-labelledby="payment-title">
        <VerifoneIframePayment orderId={orderId} restaurantId={restaurantId} token={token}
          summaryHref={summaryHref} paymentHref={paymentHref} renderHeading={amountMinor => (
            <div className="mb-5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
              <h1 id="payment-title" className="commerce-title !mb-0">{t("embeddedPaymentTitle")}</h1>
              {amountMinor !== undefined && <strong className="text-lg tabular-nums" dir="ltr">{money(amountMinor / 100)}</strong>}
            </div>
          )} />
      </section>
    </main>
  </PageAppearanceScope>;
}
