"use client";

import { DeliveryAddressAutocomplete } from "@/components/DeliveryAddressAutocomplete";
import { useAddressAutocomplete } from "@/hooks/useAddressAutocomplete";
import type { DeliveryAddressSuggestion } from "@/services/api";
import { useState } from "react";
import { useI18n } from "@/lib/i18n";
import { fetchOrder, updateGuestOrderDetails, type GuestDetailsInput } from "@/services/api";
import { deliveryDetailLabel } from "@/lib/checkout-fields";
import type { CheckoutConfig, OrderResponse } from "@/lib/types";

/**
 * Lets a customer fix their own delivery details from the confirmation page.
 *
 * The reason this exists rather than a phone number: someone who mistyped their
 * building code discovers it when the driver is already downstairs. Reading the
 * details back (CustomerInfoCard) tells them something is wrong; this lets them
 * do something about it.
 *
 * Deliberately narrow. The phone is not here — it is the platform's customer
 * identity key, and changing it would move the order onto somebody else. Nor
 * are the items, the totals or the slot: those cost the restaurant money or
 * kitchen time and stay a staff decision, behind a person.
 *
 * The server refuses once the kitchen has started, which is not a failure to
 * apologise for but a fact to state: past that point a ticket is printed and
 * someone is cooking.
 */

function fieldLabel(
  config: CheckoutConfig | null | undefined,
  id: string,
  locale: string,
): string {
  for (const form of [config?.delivery, config?.pickup]) {
    const field = form?.fields?.find((f) => f.id === id);
    const l = field?.label;
    const resolved = l?.[locale] || l?.en || (l && Object.values(l)[0]);
    if (resolved) return resolved;
  }
  return id
    .split("_")
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join(" ");
}

function Input({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="block space-y-1">
      <span className="text-xs text-[var(--text-muted)]">{label}</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg-page)] px-3 py-2 text-sm"
      />
    </label>
  );
}

export function CustomerInfoEditor({
  order,
  restaurantId,
  token,
  checkoutConfig,
  onSaved,
}: {
  order: OrderResponse;
  restaurantId: string;
  /** The receipt token. Without it the server answers 404, so the control is
   *  not rendered at all. */
  token?: string;
  checkoutConfig?: CheckoutConfig | null;
  onSaved: (order: OrderResponse) => void;
}) {
  const { t, locale } = useI18n();
  const autocomplete = useAddressAutocomplete(restaurantId);
  const [addressSelection, setAddressSelection] = useState<DeliveryAddressSuggestion | undefined>();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const floorLabel = deliveryDetailLabel(checkoutConfig?.delivery, "delivery_floor", locale, t("floor"));
  const aptLabel = deliveryDetailLabel(checkoutConfig?.delivery, "delivery_apt", locale, t("apartment"));
  const codeLabel = deliveryDetailLabel(checkoutConfig?.delivery, "delivery_entry_code", locale, t("buildingCode"));
  const isDelivery = order.orderType === "delivery";
  const customIds = Object.keys(order.customFields ?? {});

  const snapshot = (): Record<string, string> => ({
    delivery_address: order.deliveryAddress ?? "", delivery_city: order.deliveryCity ?? "",
    delivery_floor: order.deliveryFloor ?? "", delivery_apt: order.deliveryApt ?? "",
    delivery_entry_code: order.deliveryEntryCode ?? "", delivery_notes: order.deliveryNotes ?? "",
    ...Object.fromEntries(customIds.map(id => [`custom:${id}`, String(order.customFields?.[id] ?? "")])),
  });
  const [form, setForm] = useState<Record<string, string>>({});
  const [baseline, setBaseline] = useState<Record<string, string>>({});
  const [version, setVersion] = useState<string>();

  // No proof of ownership, nothing to edit, or nothing editable: render nothing
  // rather than a control that would only ever fail.
  if (!token || (!isDelivery && customIds.length === 0)) return null;

  const set = (k: string) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const save = async () => {
    if (!Object.keys(form).some(key => form[key] !== baseline[key])) { setOpen(false); return; }
    const addressChanged = form.delivery_address !== baseline.delivery_address || form.delivery_city !== baseline.delivery_city;
    if (isDelivery && addressChanged && (autocomplete.isPending || autocomplete.isError || (autocomplete.data?.enabled && !addressSelection))) {
      setError(t('selectVerifiedAddress')); return;
    }
    setSaving(true);
    setError(null);
    try {
      const input: GuestDetailsInput = { expected_updated_at: version };
      if (isDelivery) {
        for (const key of ['delivery_address', 'delivery_city', 'delivery_floor', 'delivery_apt', 'delivery_entry_code', 'delivery_notes'] as const) {
          if (form[key] !== baseline[key]) input[key] = form[key];
        }
        if (addressChanged) input.delivery_address_token = addressSelection?.token;
      }
      const customs = customIds.filter(id => form[`custom:${id}`] !== baseline[`custom:${id}`]);
      if (customs.length) input.custom_fields = Object.fromEntries(customs.map(id => [id, form[`custom:${id}`]]));
      const updated = await updateGuestOrderDetails(order.orderId, restaurantId, token, input);
      onSaved(updated);
      setSaved(true);
      setOpen(false);
    } catch (e) {
      const status = (e as { status?: number }).status;
      if ((e as Error).message === 'delivery_conditions_changed') { setError(t('deliveryConditionsChanged')); return; }
      if ((e as Error).message === 'delivery_details_changed') {
        try { onSaved(await fetchOrder(order.orderId, restaurantId, token)); setOpen(false); } catch { /* Keep the current form if refresh is unavailable. */ }
        setError(t('deliveryDetailsChanged')); return;
      }
      if (status === 422) {
        setAddressSelection(undefined); setError(t('selectVerifiedAddress')); return;
      }
      // 409 is not a failure to retry — the moment passed. Say what happened
      // and what to do instead.
      setError(status === 409 ? t("informationTooLate") : t("informationSaveFailed"));
    } finally {
      setSaving(false);
    }
  };

  if (!open) {
    return (
      <div className="flex items-center gap-3 pt-1">
        <button
          type="button"
          onClick={() => {
            const initial = snapshot();
            setBaseline(initial); setForm(initial); setVersion(order.updatedAt);
            setAddressSelection(undefined); setError(null);
            setOpen(true);
            setSaved(false);
          }}
          className="text-xs font-medium text-brand hover:underline"
        >
          {t("editMyInformation")}
        </button>
        {saved && <span className="text-xs text-[var(--text-muted)]">{t("informationSaved")}</span>}
        {error && <span className="text-xs text-red-600">{error}</span>}
      </div>
    );
  }

  return (
    <div className="space-y-3 pt-2">
      {isDelivery && (
        <>
          <div>
            <span className="text-xs text-[var(--text-muted)]">{t("deliveryAddress")}</span>
            <DeliveryAddressAutocomplete restaurantId={restaurantId} enabled={!!autocomplete.data?.enabled}
              value={form.delivery_address} label={t("deliveryAddress")} selectionToken={addressSelection?.token} selectionCity={addressSelection?.city}
              onChange={value => { setAddressSelection(undefined); set('delivery_address')(value); }}
              onSelect={suggestion => { setAddressSelection(suggestion); setForm(f => ({ ...f, delivery_address: suggestion.address, delivery_city: suggestion.city })); }} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            {floorLabel && <Input label={floorLabel} value={form.delivery_floor} onChange={set("delivery_floor")} />}
            {aptLabel && <Input label={aptLabel} value={form.delivery_apt} onChange={set("delivery_apt")} />}
          </div>
          {codeLabel && <Input label={codeLabel} value={form.delivery_entry_code} onChange={set("delivery_entry_code")} />}
          {autocomplete.isError && <button type="button" className="underline" onClick={() => void autocomplete.refetch()}>{t('tryAgain')}</button>}
          <Input label={t("deliveryNotes")} value={form.delivery_notes} onChange={set("delivery_notes")} />
        </>
      )}

      {customIds.map((id) => (
        <Input
          key={id}
          label={fieldLabel(checkoutConfig, id, locale)}
          value={form[`custom:${id}`] ?? ""}
          onChange={set(`custom:${id}`)}
        />
      ))}

      {error && <p className="text-xs text-red-600">{error}</p>}

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={save}
          disabled={saving}
          className="px-4 py-2 rounded-lg bg-brand text-white text-sm font-medium disabled:opacity-50"
        >
          {t("saveMyInformation")}
        </button>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setError(null);
          }}
          className="px-4 py-2 rounded-lg border border-[var(--border)] text-sm"
        >
          {t("cancel")}
        </button>
      </div>
    </div>
  );
}
