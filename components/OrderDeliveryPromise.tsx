"use client";
import { useQuery } from "@tanstack/react-query";
import type { OrderResponse } from "@/lib/types";
import { fetchOrder } from "@/services/api";
import { useI18n } from "@/lib/i18n";
import { formatLongDateLabel } from "@/lib/scheduling";

/** Keep the customer's delivery promise current after staff assigns its time. */
export function OrderDeliveryPromise({ order, restaurantId, receiptToken, preview = false }: { order: OrderResponse; restaurantId: string; receiptToken?: string; preview?: boolean }) {
  const { t, locale } = useI18n();
  const query = useQuery({ queryKey: ['delivery-promise', restaurantId, order.orderId, receiptToken], queryFn: () => fetchOrder(order.orderId, restaurantId, receiptToken), initialData: order, enabled: !preview && !!receiptToken && order.orderType === 'delivery' && !!order.deliveryScheduleMode, refetchInterval: current => ['delivered', 'cancelled', 'refunded', 'rejected'].includes(current.state.data?.orderStatus ?? '') ? false : 15000, refetchIntervalInBackground: false });
  const promise = query.data;
  if (!promise.scheduledFor || (!receiptToken && !preview) || (promise.orderType !== "delivery" && promise.orderType !== "pickup")) return null;
  const title = t(promise.orderType === "delivery" ? "deliveryCalendarTitle" : "scheduledPickup");
  return <section className="card space-y-2 p-4" aria-label={title}>
    <h3 className="font-semibold">{title}</h3>
    <p role="status"><time dateTime={promise.scheduledFor}>{formatLongDateLabel(promise.scheduledFor, locale)}</time>{promise.deliverySlotPending ? ` · ${t('deliverySlotPending')}` : promise.scheduledWindowStart && promise.scheduledWindowEnd ? ` · ${promise.scheduledWindowStart}–${promise.scheduledWindowEnd}` : ''}</p>
    {promise.deliverySlotPending && promise.deliveryEstimate && <p>{t('deliveryEstimatedArrival')} : <bdi>{promise.deliveryEstimate.windows.map(window => `${window.start}–${window.end}`).join(' / ')}</bdi></p>}
    {promise.deliverySlotPending && <p className="text-sm text-[var(--text-muted)]">{t('deliverySlotPendingHint')}</p>}
  </section>;
}
