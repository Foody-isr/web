"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useI18n } from "@/lib/i18n";
import { verifoneIframeEvent, verifoneIframePresentation } from "@/lib/verifone-iframe";
import { fetchVerifoneIframe } from "@/services/api";

/** Loads Verifone’s form for an existing order and waits for Foody’s payment status. */
export function VerifoneIframePayment({ orderId, restaurantId, token, summaryHref, paymentHref, inline = false, renderHeading }: {
  orderId: string;
  restaurantId: string;
  token: string;
  summaryHref: string;
  paymentHref: string;
  inline?: boolean;
  renderHeading?: (amountMinor: number | undefined) => ReactNode;
}) {
  const router = useRouter();
  const { t } = useI18n();
  const formHost = useRef<HTMLDivElement>(null);
  const loaderHost = useRef<HTMLDivElement>(null);
  const [loadedURL, setLoadedURL] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [providerError, setProviderError] = useState(false);
  const [openedInTab, setOpenedInTab] = useState(false);
  const [watching, setWatching] = useState(true);

  const status = useQuery({
    queryKey: ["verifone-iframe", restaurantId, orderId, token],
    queryFn: ({ signal }) => fetchVerifoneIframe(orderId, restaurantId, token, signal),
    retry: false,
    refetchInterval: query => {
      const state = query.state.data?.state;
      return watching && (state === "ready" || state === "pending") ? submitted ? 1_500 : 4_000 : false;
    },
  });
  const state = status.data?.state;
  const session = status.data?.state === "ready" ? status.data : null;
  const presentation = session ? verifoneIframePresentation(session.url) : null;
  const origin = presentation?.origin;
  const showForm = session && presentation && !submitted && !openedInTab;
  const loaderURL = showForm && presentation.kind === "loader" ? session.url : undefined;
  const loaded = Boolean(session && loadedURL === session.url);
  const title = t("embeddedPaymentTitle");
  const refetch = status.refetch;

  useEffect(() => {
    const timer = window.setTimeout(() => setWatching(false), 17 * 60_000);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (state === "paid" || state === "authorized") router.replace(summaryHref);
  }, [router, state, summaryHref]);

  useEffect(() => {
    if (!origin) return;
    const onMessage = (event: MessageEvent) => {
      const type = verifoneIframeEvent(event, formHost.current?.querySelector("iframe")?.contentWindow ?? null, origin);
      if (type === "CHECKOUT_COMPLETED") setSubmitted(true);
      else if (type === "CHECKOUT_FAILED") setProviderError(true);
      if (type) void refetch();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [origin, refetch]);

  useEffect(() => {
    const host = loaderHost.current;
    if (!host || !loaderURL) return;

    const script = document.createElement("script");
    script.src = loaderURL;
    script.referrerPolicy = "no-referrer";
    let frame: HTMLIFrameElement | null = null;
    const loadFailed = () => setProviderError(true);
    const timer = window.setTimeout(loadFailed, 15_000);
    const frameLoaded = () => {
      window.clearTimeout(timer);
      setProviderError(false);
      setLoadedURL(loaderURL);
    };
    script.onload = () => {
      frame = host.querySelector("iframe");
      if (!frame) {
        window.clearTimeout(timer);
        loadFailed();
        return;
      }
      frame.title = host.dataset.paymentTitle ?? "";
      frame.addEventListener("load", frameLoaded, { once: true });
    };
    script.onerror = () => {
      window.clearTimeout(timer);
      loadFailed();
    };
    // The loader mounts its iframe in the script's parent element.
    host.appendChild(script);
    return () => {
      window.clearTimeout(timer);
      script.onload = null;
      script.onerror = null;
      frame?.removeEventListener("load", frameLoaded);
      host.replaceChildren();
    };
  }, [loaderURL]);

  const unavailable = state === "unavailable" || state === "closed" || (session && !origin) || (status.isError && !state);
  const waitingText = unavailable ? "embeddedPaymentUnavailable" :
    openedInTab && !submitted ? "embeddedPaymentOpened" :
    showForm || status.isPending ? "embeddedPaymentLoading" : "paymentVerifying";

  const showActions = !inline || unavailable || providerError || openedInTab || submitted || state === "pending" || !watching;

  return <>
    {renderHeading?.(session?.amount_minor)}
    {showForm && session && presentation ? (
      <>
        <div ref={formHost} className="relative min-h-24 overflow-hidden rounded-lg border border-[var(--divider)] bg-[var(--surface)]" aria-busy={!loaded && !providerError}>
          {!loaded && !providerError && <p role="status" className="absolute inset-x-0 top-8 text-center text-sm text-[var(--text-muted)]">{t(waitingText)}</p>}
          {presentation.kind === "loader" ? (
            <div ref={loaderHost} data-payment-title={title} className={`[&>iframe]:block ${loaded ? "" : "opacity-0"}`} />
          ) : (
            <iframe src={session.url} title={title}
              className={`block w-full border-0 [height:clamp(38rem,76svh,46rem)] ${loaded ? "" : "opacity-0"}`}
              onLoad={() => setLoadedURL(session.url)}
              sandbox="allow-forms allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
              allow="payment" referrerPolicy="origin" />
          )}
        </div>
        {providerError && <p className="mt-3 text-sm" role="status">{t("embeddedPaymentCheck")}</p>}
      </>
    ) : <p className="min-h-24 rounded-lg border border-[var(--divider)] p-5 text-sm"
      role={unavailable ? "alert" : "status"}>{t(waitingText)}</p>}
    {showActions && <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
      <button type="button" className="commerce-edit min-h-11" onClick={() => void refetch()} disabled={status.isFetching}>
        {t("embeddedPaymentCheckStatus")}
      </button>
      {showForm && session && presentation && (!inline || providerError) && <a href={presentation.kind === "loader" ? paymentHref : session.url} target="_blank" rel="noopener noreferrer"
        className="commerce-edit flex min-h-11 items-center" onClick={() => setOpenedInTab(true)}>{t("embeddedPaymentOpenTab")}</a>}
    </div>}
  </>;
}
