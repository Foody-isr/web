"use client";

import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useI18n } from "@/lib/i18n";
import type { LoyaltyMembership, Restaurant } from "@/lib/types";
import { fetchLoyaltyOrderCredits } from "@/services/api";

/** Format the same progress unit on the checkout, confirmation and account pages. */
export function useCreditLabel() {
  const { t, locale } = useI18n();
  return (units: number, unit?: "points" | "visits") =>
    units.toLocaleString(locale) +
    " " +
    t(
      unit === "visits"
        ? units === 1
          ? "loyaltyVisit"
          : "loyaltyVisits"
        : units === 1
          ? "loyaltyPoint"
          : "loyaltyPoints",
    );
}

/** Present the net credits of this membership's website orders without receipt credentials. */
export function LoyaltyOrderHistory({
  restaurant,
  account,
  member,
}: {
  restaurant: Restaurant;
  account: number;
  member: LoyaltyMembership;
}) {
  const { t, locale } = useI18n();
  const label = useCreditLabel();
  const query = useInfiniteQuery({
    queryKey: [
      "loyalty-orders",
      restaurant.id,
      account,
      member.id,
      member.revision,
    ],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      fetchLoyaltyOrderCredits(restaurant.id, account, signal, {
        before: pageParam || undefined,
      }),
    getNextPageParam: (page) => page.next_before,
    retry: false,
    gcTime: 0,
  });
  const rows = query.data?.pages.flatMap((page) => page.orders) ?? [];
  const unit = query.data?.pages[0]?.unit;
  const adjustments = query.data?.pages[0]?.adjustments;
  const date = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeZone: restaurant.timezone,
  });
  return (
    <section
      data-loyalty-history
      aria-labelledby="loyalty-history-title"
      className="space-y-4 border-t border-[var(--divider)] pt-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="loyalty-history-title" className="text-xl font-semibold">
          {t("loyaltyOrderHistory")}
        </h2>
        <button
          type="button"
          className="min-h-11 text-sm underline underline-offset-4"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          {t("loyaltyRefresh")}
        </button>
      </div>
      {query.isPending ? (
        <p role="status">{t("loading")}</p>
      ) : query.isError ? (
        <p role="alert">{t("loyaltyReadError")}</p>
      ) : !rows.length ? (
        <p className="text-sm leading-6">{t("loyaltyOrderEmpty")}</p>
      ) : (
        <>
          <p className="text-sm leading-6 text-[var(--text-muted)]">
            {t("loyaltyOrderHistoryHint")}
          </p>
          <ul className="divide-y divide-[var(--divider)]">
            {rows.map((row) => (
              <li
                key={row.order_id}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div>
                  <strong>
                    {t("loyaltyOrderNumber").replace(
                      "{id}",
                      String(row.order_id),
                    )}
                  </strong>
                  <time
                    dateTime={row.paid_at}
                    className="block text-sm text-[var(--text-muted)]"
                  >
                    {date.format(new Date(row.paid_at))}
                  </time>
                </div>
                <bdi className="font-semibold tabular-nums">
                  {row.units > 0 ? "+" : ""}
                  {label(row.units, unit)}
                </bdi>
              </li>
            ))}
          </ul>
          {query.hasNextPage && (
            <button
              type="button"
              disabled={query.isFetching}
              className="commerce-secondary"
              onClick={() => void query.fetchNextPage()}
            >
              {t("loyaltyEarlierOrders")}
            </button>
          )}
        </>
      )}
      {query.isSuccess && adjustments && adjustments.length > 0 && (
        <div
          data-card-adjustments
          className="space-y-2 border-t border-[var(--divider)] pt-5"
        >
          <h3 className="text-lg font-semibold">{t("loyaltyChanges")}</h3>
          <ol className="divide-y divide-[var(--divider)]">
            {adjustments.map((row, index) => (
              <li key={index} className="py-3">
                <div className="flex flex-wrap justify-between gap-2">
                  <strong>
                    {row.order_id
                      ? t("loyaltyOrderNumber").replace(
                          "{id}",
                          String(row.order_id),
                        )
                      : t("loyaltyChange")}
                  </strong>
                  <bdi className="font-semibold tabular-nums">
                    {row.delta > 0 ? "+" : ""}
                    {label(row.delta, unit)}
                  </bdi>
                </div>
                <p className="text-sm text-[var(--text-muted)]">
                  <time dateTime={row.created_at}>
                    {date.format(new Date(row.created_at))}
                  </time>{" "}
                  · {t("loyaltyChangeBalance")} {label(row.balance, unit)}
                </p>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}

/** Confirm only the credit posted for this paid order, never the change in card balance. */
export function LoyaltyOrderResult({
  restaurant,
  account,
  order,
}: {
  restaurant: number;
  account: number;
  order: number;
}) {
  const { t } = useI18n();
  const label = useCreditLabel();
  const query = useQuery({
    queryKey: ["loyalty-order", restaurant, account, order],
    enabled: [restaurant, account, order].every(
      (n) => Number.isSafeInteger(n) && n > 0,
    ),
    queryFn: ({ signal }) =>
      fetchLoyaltyOrderCredits(restaurant, account, signal, { order }),
    retry: false,
    gcTime: 0,
    refetchInterval: (q) =>
      !q.state.error && q.state.data?.pending && q.state.dataUpdateCount < 6
        ? 2500
        : false,
  });
  const row = query.data?.orders[0];
  if (query.isError || (!row && !query.data?.pending)) return null;
  return (
    <div
      role="status"
      data-loyalty-credit
      className="commerce-notice mb-5 flex flex-wrap items-center justify-between gap-3"
    >
      <strong>
        {row
          ? t("loyaltyOrderEarned").replace(
              "{units}",
              label(row.units, query.data?.unit),
            )
          : t("loyaltyOrderPending")}
      </strong>
      {query.data?.pending && (
        <button
          type="button"
          className="min-h-11 text-sm underline"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          {t("loyaltyRefresh")}
        </button>
      )}
    </div>
  );
}
