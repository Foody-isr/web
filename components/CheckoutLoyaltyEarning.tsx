"use client";

import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useI18n } from "@/lib/i18n";
import { estimateOrderCredit, loyaltyProgressMode } from "@/lib/loyalty";
import {
  useLiveRestaurantPath,
  usePublicLoyaltyProgram,
} from "@/lib/useRestaurantLoyalty";
import {
  enrollLoyaltyMembership,
  fetchLoyaltyMembership,
} from "@/services/api";
import { useGuestAccount } from "@/store/useGuestAccount";
import { useCreditLabel } from "./LoyaltyOrderHistory";

interface EarningInput {
  enabled: boolean;
  restaurant: number;
  currency: string;
  productsMinor?: number;
  account?: number;
  registering: boolean;
  email: string;
}

/** Earning is independent of whether checkout supports redeeming vouchers.
 * Acceptance is specific to one identity, language and published version. */
export function useCheckoutEarning(input: EarningInput) {
  const { restaurant, account, registering, currency, productsMinor } = input;
  const path = useLiveRestaurantPath();
  const enabled = input.enabled && path !== null;
  const client = useQueryClient();
  const { t, locale } = useI18n();
  const credit = useCreditLabel();
  const program = usePublicLoyaltyProgram(restaurant, enabled);
  const published = enabled && program.isSuccess ? program.data : undefined;
  const own = useQuery({
    queryKey: ["loyalty-membership", restaurant, account],
    queryFn: ({ signal }) =>
      fetchLoyaltyMembership(restaurant, account!, signal),
    enabled: !!(account && published),
    retry: false,
    gcTime: 0,
  });
  const member = own.data?.membership;
  const current =
    !account ||
    (own.isSuccess &&
      (!own.data.program ||
        (own.data.program.id === published?.id &&
          own.data.program.revision === published?.revision)));
  const p =
    current &&
    published?.rules.currency === currency &&
    (!member ||
      (member.program_id === published.id &&
        member.status === "active" &&
        member.accepted_terms_version === published.rules.terms_version))
      ? published
      : undefined;
  const scope =
    p && !member && (account || registering)
      ? JSON.stringify([
          restaurant,
          account ?? input.email.trim(),
          p.id,
          p.revision,
          p.rules.terms_version,
          locale,
        ])
      : null;
  const [consent, setConsent] = useState<string | null>(null);
  useEffect(() => {
    setConsent(null);
  }, [scope]);
  const accepted = scope !== null && consent === scope;

  // Called after checkout registration succeeds and before sending the order.
  // Never retry an opt-in after a network failure or a change of identity.
  async function enroll(createdAccount?: number) {
    if (!p || (!accepted && !member)) return;
    const id = account ?? createdAccount;
    if (!id || useGuestAccount.getState().account?.id !== id)
      throw new Error(t("loyaltySessionChanged"));
    if (member) return id;
    const key = ["loyalty-membership", restaurant, id];
    try {
      const result = await enrollLoyaltyMembership(restaurant, id, {
        program_id: p.id,
        expected_revision: p.revision,
        accepted_terms_version: p.rules.terms_version,
        accept_terms: true,
      });
      if (useGuestAccount.getState().account?.id !== id) throw new Error();
      client.setQueryData(key, result);
      return id;
    } catch {
      setConsent(null);
      void client.invalidateQueries({ queryKey: key });
      void client.invalidateQueries({
        queryKey: ["loyalty-program", restaurant],
      });
      throw new Error(t("loyaltyCheckoutJoinError"));
    }
  }

  function section(busy: boolean) {
    if (!p) return null;
    if (!member && !scope)
      return (
        <p data-loyalty-invite className="commerce-muted text-sm">
          {t("loyaltyCheckoutInvite")}
        </p>
      );
    const estimate =
      productsMinor === undefined
        ? undefined
        : estimateOrderCredit(p.rules, productsMinor);
    return (
      <section
        data-loyalty-earning
        className="space-y-3 rounded-2xl border border-[var(--divider)] bg-[var(--surface)] p-4 text-sm leading-6"
      >
        <strong className="block break-words text-base">
          {p.content[locale].name}
        </strong>
        {!member && (
          <>
            <details>
              <summary className="cursor-pointer font-medium underline underline-offset-4">
                {t("loyaltyTerms")}
              </summary>
              <p className="mt-2 whitespace-pre-wrap break-words">
                {p.content[locale].terms}
              </p>
              <p className="mt-2 text-[var(--text-muted)]">
                {t("loyaltyMarketing")}
              </p>
            </details>
            <label className="flex cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                className="mt-1 h-5 w-5 shrink-0 accent-[var(--brand)]"
                disabled={busy}
                checked={accepted}
                onChange={(event) =>
                  setConsent(event.target.checked ? scope : null)
                }
              />
              <span>{t("loyaltyCheckoutJoin")}</span>
            </label>
          </>
        )}
        {(member || accepted) && (
          <p data-loyalty-estimate role="status" className="font-medium">
            {estimate === undefined
              ? t("loyaltyCheckoutCalculated")
              : t("loyaltyEarningEstimate").replace(
                  "{units}",
                  credit(
                    estimate,
                    loyaltyProgressMode(p.rules.mode, p.rules.earning),
                  ),
                )}
          </p>
        )}
      </section>
    );
  }
  return { section, enroll };
}
