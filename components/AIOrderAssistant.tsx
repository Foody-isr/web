"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { ArrowUpIcon, HeartIcon, ShoppingBagIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { AIOrderSelection, type OpenAssistantItem } from "@/components/AIOrderSelection";
import { CustomerSignIn } from "@/components/CustomerSignIn";
import { readAssistantFavorites, updateAssistantFavorites } from "@/lib/assistant-favorites";
import { assistantCartChoice } from "@/lib/assistant-cart";
import { recordAssistantOpened } from "@/lib/assistant-metrics";
import { reportAssistantMetric } from "@/lib/sentry";
import { cartItemQuantityLimit } from "@/lib/cart-availability";
import { useI18n } from "@/lib/i18n";
import { orderAssistantCopy } from "@/lib/order-assistant-copy";
import type { MenuItem, OrderType } from "@/lib/types";
import {
  fetchAIOrderAdvice, fetchAssistantTableIdeas, fetchMyOrders, sendAIOrderChat, shareAssistantTableIdea,
  type AIChatMessage, type AIChatResponse, type AIOrderScope, type AIPairing, type AIRememberedDish, type AISuggestedItem,
} from "@/services/api";
import { useCartStore } from "@/store/useCartStore";
import { useGuestAccount } from "@/store/useGuestAccount";

type Props = {
  open: boolean;
  onClose: () => void;
  onCart: () => void;
  onConfigure: OpenAssistantItem;
  restaurantId: string;
  restaurantName: string;
  orderType: OrderType;
  currency: string;
  menuId?: number;
  visibleItemIds: number[];
  items: MenuItem[];
  orderingAvailable: boolean;
  sessionId?: string;
  guestId?: string;
};

type ThreadMessage = AIChatMessage & { reply?: AIChatResponse; pairings?: Map<number, AIPairing[]> };

function assistantMessage(reply: AIChatResponse): ThreadMessage {
  const pairings = new Map<number, AIPairing[]>();
  for (const offer of reply.pairings ?? []) {
    const current = pairings.get(offer.source_id) ?? [];
    current.push(offer);
    pairings.set(offer.source_id, current);
  }
  return { role: "assistant", content: reply.message, reply, pairings };
}

function conversationHistory(messages: ThreadMessage[]): AIChatMessage[] {
  return messages.slice(-24).map(({ role, content, reply }) => {
    const cards = reply?.suggested_items?.map(item => `${item.quantity ?? 1}× ${item.name}`);
    return { role, content: cards?.length ? `${content}\n[${cards.join(", ")}]` : content };
  });
}

const emptyPairings: AIPairing[] = [];
const secondary = "inline-flex min-h-11 items-center justify-center rounded-xl border border-[#547270] px-3 text-sm font-semibold text-[#e2f0eb] hover:bg-white/10";
const primary = "inline-flex min-h-11 items-center justify-center rounded-xl bg-[#bce4dd] px-3 text-sm font-extrabold text-[#153238] hover:bg-[#d6f3ed] disabled:opacity-55";

/** Advise guests from the current storefront and keep the standard Foody cart in reach. */
export function AIOrderAssistant({
  open, onClose, onCart, onConfigure, restaurantId, restaurantName, orderType,
  currency, menuId, visibleItemIds, items, orderingAvailable, sessionId, guestId,
}: Props) {
  const { t, locale, direction } = useI18n();
  const copy = orderAssistantCopy(locale);
  const scope = useMemo<AIOrderScope>(() => ({ restaurantId, orderType, locale, menuId, visibleItemIds, sessionId }),
    [restaurantId, orderType, locale, menuId, visibleItemIds, sessionId]);
  const money = useMemo(() => new Intl.NumberFormat(locale, { style: "currency", currency, minimumFractionDigits: 0 }), [locale, currency]);
  const products = useMemo(() => new Map(items.map(item => [Number(item.id), item])), [items]);
  const getItem = useCallback((id: number) => products.get(id), [products]);
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const latestQuestion = useRef<HTMLDivElement>(null);
  const latestText = useRef<HTMLParagraphElement>(null);
  const followReply = useRef(true);
  const request = useRef<AbortController | null>(null);
  const [messages, setMessages] = useState<ThreadMessage[]>([]);
  const [favorites, setFavorites] = useState<AIRememberedDish[]>([]);
  const [favoritesError, setFavoritesError] = useState(false);
  const [query, setQuery] = useState("");
  const reply = messages.at(-1)?.reply;
  const [replyInProgress, setReplyInProgress] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [quickSelected, setQuickSelected] = useState<string[]>([]);
  const [skipped, setSkipped] = useState<number[]>([]);
  const [ideas, setIdeas] = useState<number[]>([]);
  const [ideasError, setIdeasError] = useState(false);
  const [ideaQuantities, setIdeaQuantities] = useState<Record<number, number>>({});
  const [signIn, setSignIn] = useState(false);
  const cart = useCartStore(state => state.restaurantId === restaurantId ? state.total() : 0);
  const hasCart = useCartStore(state => state.restaurantId === restaurantId && state.lines.length > 0);

  useEffect(() => {
    const panel = dialog.current;
    if (!panel) return;
    if (open && !panel.open) {
      panel.showModal();
      recordAssistantOpened(restaurantId, orderType);
    }
    if (!open && panel.open) panel.close();
  }, [open, restaurantId, orderType]);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (!open || !followReply.current) return;
    (latestText.current ?? latestQuestion.current)?.scrollIntoView({ block: "nearest", behavior: "instant" });
  }, [open, messages.length, replyInProgress]);
  useEffect(() => {
    const refresh = () => {
      try {
        setFavorites(readAssistantFavorites(restaurantId));
        setFavoritesError(false);
      } catch { setFavoritesError(true); }
    };
    refresh();
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, [restaurantId]);

  function changeFavorite(choice?: AIRememberedDish, save = false) {
    try {
      setFavorites(updateAssistantFavorites(restaurantId, choice, save));
      setFavoritesError(false);
    } catch { setFavoritesError(true); }
  }
  useEffect(() => {
    if (!open || orderType !== "dine_in" || !sessionId || !menuId) return;
    const controller = new AbortController();
    let fetching = false;
    async function refresh() {
      if (fetching) return;
      fetching = true;
      try {
        const result = await fetchAssistantTableIdeas(scope, controller.signal);
        if (!controller.signal.aborted) {
          setIdeas(result);
          setIdeasError(false);
        }
      } catch {
        if (!controller.signal.aborted) setIdeasError(true);
      } finally {
        fetching = false;
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, 5500);
    return () => { window.clearInterval(timer); controller.abort(); };
  }, [open, scope, menuId, sessionId, orderType]);

  const displayed = reply?.suggested_items ?? [];
  async function send(text: string, replace?: AISuggestedItem) {
    const content = text.trim();
    if (!content || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    const user: AIChatMessage = { role: "user", content };
    followReply.current = true;
    setMessages(previous => [...previous, user]);
    setLoading(true);
    setError("");
    setQuery("");
    setQuickSelected([]);
    const lines = useCartStore.getState().lines;
    const keep = replace ? displayed.filter(item => item.id !== replace.id) : [];
    try {
      const next = await sendAIOrderChat(scope, {
        message: content,
        history: conversationHistory(messages),
        remembered: favorites.filter(dish => products.has(dish.item_id)),
        cart: lines.map(assistantCartChoice),
        ...(replace ? {
          replace_item_id: replace.id,
          keep: keep.map(item => ({ item_id: item.id, quantity: item.quantity ?? 1 })),
        } : {}),
      }, controller.signal, text => {
        if (!controller.signal.aborted) setReplyInProgress(previous => previous + text);
      });
      if (controller.signal.aborted) return;
      const changed = replace && next.suggested_items?.[0];
      const selection = replace && changed ? {
        ...next,
        suggested_items: displayed.map(item => item.id === replace.id ? changed : item),
        pairings: [...(reply?.pairings ?? []).filter(pairing => pairing.source_id !== replace.id), ...(next.pairings ?? [])],
      } : next;
      setMessages(previous => [...previous, assistantMessage(selection)]);
    } catch {
      if (!controller.signal.aborted) setError(copy.unavailable);
    } finally {
      if (!controller.signal.aborted) {
        request.current = null;
        setReplyInProgress("");
        setLoading(false);
      }
    }
  }

  async function reorder() {
    if (useGuestAccount.getState().status !== "authenticated") {
      setSignIn(true);
      return;
    }
    setSignIn(false);
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError("");
    try {
      const orders = await fetchMyOrders(restaurantId);
      if (controller.signal.aborted) return;
      if (!orders.length) {
        setMessages(previous => [...previous, { role: "assistant", content: t("aiNoPreviousOrders") }]);
        return;
      }
      const names = orders[0].items.map(item => `${item.quantity}× ${item.combo_name || item.name}`).join(", ");
      request.current = null;
      await send(t("aiReorderSeed").replace("{list}", names));
    } catch {
      if (!controller.signal.aborted) setError(copy.unavailable);
    } finally {
      if (!controller.signal.aborted && request.current === controller) {
        request.current = null;
        setLoading(false);
      }
    }
  }

  async function share(item: AISuggestedItem) {
    if (!guestId) return;
    await shareAssistantTableIdea(scope, guestId, item.id);
    setIdeas(previous => previous.includes(item.id) ? previous : [...previous, item.id]);
  }

  const pairingEvent = useCallback((event: "shown" | "accepted") => reportAssistantMetric(event, orderType), [orderType]);

  async function addIdea(item: MenuItem) {
    if (!orderingAvailable || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError("");
    const quantity = ideaQuantities[Number(item.id)] ?? 1;
    const lines = useCartStore.getState().lines;
    try {
      const data = await fetchAIOrderAdvice(scope, {
        choice: { item_id: Number(item.id), quantity }, cart: lines.map(assistantCartChoice), needs: reply?.needs,
      }, controller.signal);
      if (controller.signal.aborted) return;
      const current = useCartStore.getState();
      if (!data.can_add || lines !== current.lines || current.restaurantId !== restaurantId) throw new Error("selection changed");
      if (!data.item.quick_add) {
        onConfigure(item, quantity);
      } else {
        if (Math.round(data.item.price * 100) !== Math.round(item.price * 100) || cartItemQuantityLimit(item, lines) < quantity) {
          throw new Error("item changed");
        }
        current.addItem(item, quantity, undefined, undefined, undefined, undefined, undefined, undefined, undefined, menuId);
        onCart();
      }
    } catch {
      if (!controller.signal.aborted) setError(copy.changed);
    } finally {
      if (!controller.signal.aborted) {
        request.current = null;
        setLoading(false);
      }
    }
  }

  return (
    <dialog
      ref={dialog}
      dir={direction}
      aria-labelledby={titleId}
      onCancel={event => { event.preventDefault(); onClose(); }}
      className="m-0 mt-auto h-[min(92dvh,48rem)] max-h-none w-full max-w-none overflow-hidden rounded-t-[24px] border border-[#345a5d] bg-[#142326] p-0 text-[#ecf7f3] backdrop:bg-[#0b171b]/65 sm:m-auto sm:w-[min(94vw,54rem)] sm:rounded-[26px]"
    >
      <div className="flex h-full min-h-0 flex-col">
        <header className="flex shrink-0 items-center gap-3 border-b border-[#365653] px-4 py-3 sm:px-6">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-base font-extrabold sm:text-lg">{copy.title}</h2>
            <p className="truncate text-sm text-[#b7cfcb]" dir="auto">{restaurantName}</p>
          </div>
          <button type="button" className={secondary} onClick={onCart} aria-label={copy.viewCart}>
            <ShoppingBagIcon className="size-5" aria-hidden />
            <span className="ms-2 hidden sm:inline">{copy.viewCart}</span>
            {hasCart && <bdi className="ms-2 tabular-nums" aria-live="polite" data-testid="assistant-cart-total">{money.format(cart)}</bdi>}
          </button>
          <button type="button" className={`${secondary} size-11 px-0`} onClick={onClose} aria-label={t("close")}>
            <XMarkIcon className="size-5" aria-hidden />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-4 pt-4 sm:px-6"
          onScroll={event => {
            if (!loading) return;
            const panel = event.currentTarget;
            followReply.current = panel.scrollHeight - panel.scrollTop - panel.clientHeight < 96;
          }}>
          {ideas.length > 0 && (
            <section aria-label={copy.tableIdeas} className="mb-5 rounded-2xl border border-[#426462] p-3">
              <h3 className="mb-2 font-bold">{copy.tableIdeas}</h3>
              <ul className="divide-y divide-[#365653]">
                {ideas.map(id => {
                  const item = products.get(id);
                  if (!item) return null;
                  return <li key={id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                    <span className="flex-1 font-medium" dir="auto">{item.name}</span>
                    <input type="number" min={1} max={20} value={ideaQuantities[id] ?? 1}
                      onChange={event => setIdeaQuantities(previous => ({ ...previous, [id]: Math.min(20, Math.max(1, Number(event.target.value) || 1)) }))}
                      aria-label={copy.ideaQuantity.replace("{name}", item.name)}
                      className="h-11 w-14 rounded-lg border border-[#587674] bg-transparent px-2 text-center" />
                    <button type="button" className={secondary} disabled={loading || !orderingAvailable} onClick={() => void addIdea(item)}>
                      {copy.add}
                    </button>
                  </li>;
                })}
              </ul>
            </section>
          )}
          {ideasError && <p className="mb-3 text-sm text-[#ffdfb2]" role="status">{copy.changed}</p>}
          {!messages.length && (
            <div className="py-4 sm:py-7">
              <p className="mb-4 max-w-[26ch] text-pretty text-[1.65rem] font-extrabold leading-tight tracking-tight sm:text-3xl">{copy.intro}</p>
              <div className="flex flex-wrap gap-2">
                {[copy.recommend, copy.group, ...copy.moods].map(text => (
                  <button key={text} type="button" className={secondary} disabled={loading} onClick={() => void send(text)}>{text}</button>
                ))}
                <button type="button" className={secondary} disabled={loading} onClick={() => void reorder()}>{t("aiStartReorder")}</button>
              </div>
            </div>
          )}
          {signIn && (
            <div className="mb-4 rounded-xl bg-white p-4 text-slate-900">
              <p className="mb-3 text-sm">{t("aiSignInToReorder")}</p>
              <CustomerSignIn onSignedIn={() => void reorder()} />
            </div>
          )}
          <div className="space-y-4" role="log" aria-live="polite" aria-relevant="additions">
            {messages.map((message, index) => {
              const latest = index === messages.length - 1;
              if (message.role === "user") return (
                <div key={index} ref={latest ? latestQuestion : undefined} className="ms-auto w-fit max-w-[88%] rounded-2xl bg-[#2b4546] px-3 py-2 text-sm" dir="auto">{message.content}</div>
              );
              const response = message.reply;
              const cards = response?.suggested_items ?? [];
              return <div key={index} className="space-y-3" data-assistant-turn>
                {message.content && <p ref={latest ? latestText : undefined} dir="auto" className="max-w-[62ch] px-2 py-1 text-sm leading-relaxed">{message.content}</p>}
                {response?.meal_total_minor != null && cards.length > 0 && <p className="flex items-center justify-between rounded-xl border border-[#547270] px-3 py-2 text-sm font-bold">
                  {copy.mealTotal}<bdi>{money.format(response.meal_total_minor / 100)}</bdi>
                </p>}
                {cards.filter(item => products.has(item.id)).map(item => {
                  const favorite = favorites.some(dish => dish.item_id === item.id);
                  return <div key={item.id}>
                    <AIOrderSelection archived={!latest || loading} scope={scope} item={item} needs={response?.needs} pairings={message.pairings?.get(item.id) ?? emptyPairings}
                      getItem={getItem} copy={copy} money={money.format} canAdd={orderingAvailable && response?.can_add === true} open={open && latest && !loading}
                      hasSkipped={skipped.includes(item.id)} onSkip={() => setSkipped(previous => [...previous, item.id])}
                      onMenu={onClose} onConfigure={onConfigure}
                      onReplace={latest && response?.meal_total_minor != null && cards.length > 1 ? () => void send(copy.replaceRequest.replace("{name}", item.name), item) : undefined}
                      onShare={guestId && sessionId ? () => share(item) : undefined} shared={ideas.includes(item.id)} onPairingEvent={pairingEvent} />
                    <button type="button" aria-pressed={favorite} className="mt-1 inline-flex min-h-11 items-center gap-2 px-3 text-sm text-[#c1dad5]"
                      onClick={() => changeFavorite({ item_id: item.id, occasion: response?.occasion ?? "general" }, !favorite)}>
                      <HeartIcon className={`size-4 ${favorite ? "fill-current" : ""}`} aria-hidden />{favorite ? copy.removeFavorite : copy.saveFavorite}
                    </button>
                  </div>;
                })}
                {latest && !loading && (response?.quick_replies?.length ?? 0) > 0 && <div className="flex flex-wrap gap-2">
                  {response?.quick_replies?.map(text => {
                    const max = response.quick_reply_max ?? 1;
                    const checked = quickSelected.includes(text);
                    return <button key={text} type="button" className={secondary} aria-pressed={max > 1 ? checked : undefined}
                      disabled={max > 1 && !checked && quickSelected.length >= max}
                      onClick={() => max <= 1 ? void send(text) : setQuickSelected(previous => checked ? previous.filter(value => value !== text) : [...previous, text])}>
                      {text}
                    </button>;
                  })}
                  {(response?.quick_reply_max ?? 1) > 1 && <button type="button" className={primary} disabled={quickSelected.length < (response?.quick_reply_min ?? 1)} onClick={() => void send(quickSelected.join(", "))}>{copy.confirm}</button>}
                </div>}
              </div>;
            })}
            {replyInProgress ? <p ref={latestText} aria-hidden="true" dir="auto" className="max-w-[62ch] px-2 py-1 text-sm leading-relaxed">{replyInProgress}</p>
              : loading && <div role="status" className="flex h-8 items-center gap-1 px-2 text-[#bce4dd]"><span className="sr-only">{copy.loading}</span>
                {[0, 1, 2].map(dot => <span key={dot} aria-hidden className="size-1.5 rounded-full bg-current motion-safe:animate-pulse" style={{ animationDelay: `${dot * 140}ms` }} />)}
              </div>}
            {error && <p className="px-2 text-sm text-[#ffdfb2]" role="alert">{error}</p>}
          </div>
        </div>
        <form className="shrink-0 border-t border-[#365653] px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6"
          onSubmit={event => { event.preventDefault(); void send(query); }}>
          <div className="flex items-end gap-2">
            <textarea aria-label={copy.placeholders} placeholder={copy.placeholders} rows={1} maxLength={1000} value={query}
              onChange={event => setQuery(event.target.value)}
              onKeyDown={event => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  void send(query);
                }
              }}
              dir="auto"
              className="min-h-11 flex-1 resize-none rounded-xl border border-[#587674] bg-[#203638] px-3.5 py-2.5 text-base text-[#ecf7f3] placeholder:text-[#aac4c2] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#bce4dd]" />
            <button type="submit" aria-label={copy.send} disabled={loading || !query.trim()} className={`${primary} size-11 px-0`}><ArrowUpIcon className="size-5" aria-hidden /></button>
          </div>
          {favoritesError && <p role="status" className="mt-2 text-sm">{copy.favoritesUnavailable}</p>}
          {(favorites.length > 0 || favoritesError) && <button type="button" className="mt-1 min-h-9 px-2 text-xs text-[#b7cfcb] underline" onClick={() => changeFavorite()}>{copy.clearFavorites}</button>}
          {error && <button type="button" className="mt-2 min-h-11 px-2 text-sm font-semibold underline underline-offset-4" onClick={onClose}>{copy.viewMenu}</button>}
        </form>
      </div>
    </dialog>
  );
}

/**
 * AIProactivePrompt is the lightweight "Can I help you order?" nudge shown in
 * the middle of the screen (immediately or after a delay, per restaurant
 * settings). Accepting opens the full assistant; dismissing hides it.
 */
export function AIProactivePrompt({
  open,
  onAccept,
  onDismiss,
  restaurantName,
}: {
  open: boolean;
  onAccept: () => void;
  onDismiss: () => void;
  restaurantName: string;
}) {
  const { t, direction } = useI18n();
  if (!open) return null;

  const message = (
    t("aiGreeting") ||
    "Hi! I'm {name}'s ordering assistant. Want me to help you put together your order?"
  ).replace("{name}", restaurantName);

  return (
    <div
      className="fixed inset-0 z-[68] flex items-center justify-center p-4"
      dir={direction}
    >
      <div
        className="ai-nudge-fade absolute inset-0 bg-slate-900/40 backdrop-blur-sm"
        onClick={onDismiss}
        aria-hidden
      />
      <div className="ai-nudge-in relative w-full max-w-[340px] bg-white rounded-[24px] shadow-2xl ring-1 ring-black/5 overflow-hidden">
        <button
          onClick={onDismiss}
          className="absolute top-3 end-3 w-8 h-8 rounded-full text-slate-400 hover:bg-slate-100 flex items-center justify-center transition"
          aria-label={t("close") || "Close"}
        >
          <svg className="w-4.5 h-4.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
        <div className="px-6 pt-7 pb-6 text-center">
          <div className="ai-nudge-grad ai-nudge-bob mx-auto w-16 h-16 rounded-full flex items-center justify-center text-3xl text-white shadow-lg">
            ✨
          </div>
          <p className="mt-4 text-[15px] leading-relaxed text-slate-800 font-medium">
            {message}
          </p>
          <div className="mt-5 flex flex-col gap-2">
            <button
              onClick={onAccept}
              className="ai-nudge-grad w-full py-3 rounded-xl text-white font-bold shadow-md active:scale-[0.98] transition"
            >
              {t("aiYesHelp") || "Yes, help me"}
            </button>
            <button
              onClick={onDismiss}
              className="w-full py-2.5 rounded-xl text-slate-500 font-semibold hover:bg-slate-100 transition"
            >
              {t("aiNoThanks") || "No thanks"}
            </button>
          </div>
        </div>
      </div>

      <style jsx global>{`
        @keyframes aiNudgeIn {
          from { opacity: 0; transform: translateY(14px) scale(0.95); }
          to { opacity: 1; transform: none; }
        }
        @keyframes aiNudgeFade { from { opacity: 0; } to { opacity: 1; } }
        @keyframes aiNudgeBob {
          0%, 100% { transform: translateY(0); }
          50% { transform: translateY(-5px); }
        }
        .ai-nudge-grad { background: linear-gradient(135deg, var(--brand), var(--brand-dark, var(--brand))); }
        .ai-nudge-in { animation: aiNudgeIn 0.32s cubic-bezier(0.2, 0.9, 0.25, 1) both; }
        .ai-nudge-fade { animation: aiNudgeFade 0.25s ease both; }
        @media (prefers-reduced-motion: reduce) {
          .ai-nudge-in, .ai-nudge-fade, .ai-nudge-bob { animation: none; }
        }
      `}</style>
    </div>
  );
}
