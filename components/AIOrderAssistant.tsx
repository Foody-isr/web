"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { ArrowUpIcon, BookOpenIcon, BuildingStorefrontIcon, ChatBubbleOvalLeftEllipsisIcon, HeartIcon, ShoppingBagIcon, TruckIcon, UserGroupIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { AIOrderSelection, type OpenAssistantItem } from "@/components/AIOrderSelection";
import { AIOrderMeal, type MealDraft } from "@/components/AIOrderMeal";
import { AIOrderWelcome } from "@/components/AIOrderWelcome";
import { CustomerSignIn } from "@/components/CustomerSignIn";
import { readAssistantFavorites, updateAssistantFavorites } from "@/lib/assistant-favorites";
import { assistantCartChoice } from "@/lib/assistant-cart";
import { groupMealPairings } from "@/lib/assistant-proposal";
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
  tableLabel?: string;
  browsingMenu?: boolean;
  menuId?: number;
  visibleItemIds: number[];
  items: MenuItem[];
  orderingAvailable: boolean;
  sessionId?: string;
  guestId?: string;
};

type ThreadMessage = AIChatMessage & { reply?: AIChatResponse; pairings?: Map<number, AIPairing[]>; kept?: Map<number,MealDraft> };

function assistantMessage(response: AIChatResponse): ThreadMessage {
  const reply = groupMealPairings(response);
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
    const cards = reply?.suggested_items?.flatMap(item => {
      const companion = item.pairing_item_id && reply.pairings?.find(
        offer => offer.source_id === item.id && offer.item?.id === item.pairing_item_id,
      )?.item;
      return [item, ...(companion ? [companion] : [])].map(dish => `${dish.choice?.quantity ?? dish.quantity ?? 1}× ${dish.name}`);
    });
    return { role, content: cards?.length ? `${content}\n[${cards.join(", ")}]` : content };
  });
}

const emptyPairings: AIPairing[] = [];
const secondary = "inline-flex min-h-11 items-center justify-center rounded-xl border border-[#547270] px-3 text-sm font-semibold text-[#e2f0eb] hover:bg-white/10";
const primary = "inline-flex min-h-11 items-center justify-center rounded-xl bg-[#bce4dd] px-3 text-sm font-extrabold text-[#153238] hover:bg-[#d6f3ed] disabled:opacity-55";

/** Advise guests from the current storefront and keep the standard Foody cart in reach. */
export function AIOrderAssistant({
  open, onClose, onCart, onConfigure, restaurantId, restaurantName, orderType,
  currency, tableLabel, browsingMenu, menuId, visibleItemIds, items, orderingAvailable, sessionId, guestId,
}: Props) {
  const { t, locale, direction } = useI18n();
  const copy = orderAssistantCopy(locale);
  const scope = useMemo<AIOrderScope>(() => ({ restaurantId, orderType, locale, menuId, visibleItemIds, sessionId }),
    [restaurantId, orderType, locale, menuId, visibleItemIds, sessionId]);
  const money = useMemo(() => new Intl.NumberFormat(locale, { style: "currency", currency, minimumFractionDigits: 0 }), [locale, currency]);
  const products = useMemo(() => new Map(items.map(item => [Number(item.id), item])), [items]);
  const getItem = useCallback((id: number) => products.get(id), [products]);
  const coverDish = useMemo(() => items.find(item => item.imageUrl && !item.comboOnly && cartItemQuantityLimit(item, []) > 0), [items]);
  const service = browsingMenu ? "browse" : orderType;
  const ServiceIcon = { pickup: BuildingStorefrontIcon, delivery: TruckIcon, dine_in: UserGroupIcon, browse: BookOpenIcon }[service];
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const latestQuestion = useRef<HTMLDivElement>(null);
  const latestText = useRef<HTMLParagraphElement>(null);
  const followReply = useRef(true);
  const latestDrafts = useRef(new Map<number, MealDraft>());
  const rememberDraft = useCallback((draft: MealDraft) => { latestDrafts.current.set(draft.card.id,draft); }, []);
  const confirmMeal = useRef<(() => Promise<void>) | null>(null);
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
  useEffect(() => {
    const viewport = window.visualViewport;
    const panel = dialog.current;
    if (!open || !viewport || !panel) return;
    // On mobile the on-screen keyboard can shrink the visual viewport alone.
    const fitViewport = () => {
      if (viewport.scale === 1) {
        panel.style.setProperty("--assistant-height", `${viewport.height}px`);
        panel.style.setProperty("--assistant-top", `${viewport.offsetTop}px`);
      }
    };
    fitViewport();
    viewport.addEventListener("resize", fitViewport);
    viewport.addEventListener("scroll", fitViewport);
    return () => {
      viewport.removeEventListener("resize", fitViewport);
      viewport.removeEventListener("scroll", fitViewport);
    };
  }, [open]);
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
    const explicitAdd = /^(?:(?:oui|ok|yes|כן)[, ]+)?(?:ajout(?:e|ez)(?: le| la| tout| cette sélection| ce repas| le repas| les plats)*(?: au panier)?|add (?:it|them|the meal|everything|all)(?: to (?:my |the )?cart)?|(?:להוסיף|תוסיף|הוסף) (?:הכול|הכל|את הארוחה)(?: לסל)?)[.! ]*$/iu.test(content);
    const acceptance = /^(?:oui|ok(?:ay)?|c[’']est bon pour moi|on prend|ça me va|yes|looks good|כן|מעולה)[.! ]*$/iu.test(content);
    // A bare yes to a question about a drink or a size is still a chat reply.
    const asksToAddMeal = /(?:ajout(?:e|er) (?:le|ce) repas au panier|add (?:this|the) meal to (?:your |the )?cart|להוסיף את הארוחה לסל)[^?？]{0,8}[?？]$/iu.test(reply?.message.trim() ?? "");
    const fullProposal = reply && !reply.quick_replies?.length && (!/[?？]/u.test(reply.message) || asksToAddMeal) && !reply.needs_confirmation;
    if (!replace && confirmMeal.current && (explicitAdd || acceptance && fullProposal)) {
      setQuery("");
      await confirmMeal.current();
      return;
    }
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
    const kept = replace ? new Map(keep.flatMap(item => {
      const draft = latestDrafts.current.get(item.id);
      return draft ? [[item.id,draft] as const] : [];
    })) : undefined;
    try {
      const next = await sendAIOrderChat(scope, {
        message: content,
        history: conversationHistory(messages),
        remembered: favorites.filter(dish => products.has(dish.item_id)),
        cart: lines.map(assistantCartChoice),
        ...(replace ? {
          replace_item_id: replace.id,
          keep: keep.flatMap(item => {
            const draft=kept?.get(item.id);
            return draft?.line ? [assistantCartChoice(draft.line), ...(draft.selected && draft.drink ? [assistantCartChoice(draft.drink)] : [])] :
              [{ item_id:item.id, quantity:item.quantity ?? 1 }];
          }),
        } : {}),
      }, controller.signal, text => {
        if (!controller.signal.aborted) setReplyInProgress(previous => previous + text);
      });
      if (controller.signal.aborted) return;
      const changed = replace && next.suggested_items?.[0];
      const selection = replace && changed ? {
        ...next,
        selection: reply?.selection ?? next.selection,
        suggested_items: displayed.map(item => item.id === replace.id ? changed : item),
        pairings: [...(reply?.pairings ?? []).filter(pairing => pairing.source_id !== replace.id), ...(next.pairings ?? [])],
      } : next;
      latestDrafts.current.clear();
      setMessages(previous => [...previous, { ...assistantMessage(selection), kept }]);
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
      className="fixed inset-x-0 bottom-auto top-[var(--assistant-top,0px)] m-0 h-[var(--assistant-height,100dvh)] max-h-none w-full max-w-none overflow-hidden border-0 bg-[#162823] p-0 text-[#edf5ed] backdrop:bg-[#091812]/65 focus-visible:outline-none sm:inset-0 sm:m-auto sm:h-[min(90dvh,46rem)] sm:w-[min(94vw,51rem)] sm:rounded-[26px] sm:border sm:border-[#3d5751] sm:shadow-2xl"
    >
      <div className="flex h-full min-h-0 flex-col">
        <header className="flex shrink-0 items-center gap-2.5 border-b border-[#364d43] bg-[#1a2d26] px-4 pb-3 pt-[max(.75rem,env(safe-area-inset-top))] sm:px-6">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-base font-extrabold sm:text-lg">{copy.title}</h2>
            <p className="mt-1 flex min-w-0 items-center gap-1.5 text-xs text-[#c4d7c8] sm:text-sm">
              <ServiceIcon aria-hidden className="size-4 shrink-0" />
              <span className="shrink-0 font-semibold">{copy.service[service].label}</span>
              <span aria-hidden>·</span><bdi className="truncate">{restaurantName}</bdi>
              {tableLabel && <bdi className="max-w-[42%] truncate font-semibold">{tableLabel}</bdi>}
            </p>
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

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3.5 pb-4 pt-4 sm:px-6 sm:pt-6"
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
          {!messages.length && <AIOrderWelcome copy={copy} serviceMode={service} dish={coverDish} busy={loading}
            onAsk={text => void send(text)} onReorder={() => void reorder()} />}
          {signIn && (
            <div className="mb-4 rounded-xl bg-white p-4 text-slate-900">
              <p className="mb-3 text-sm">{t("aiSignInToReorder")}</p>
              <CustomerSignIn restaurantId={restaurantId} onSignedIn={() => void reorder()} />
            </div>
          )}
          <div className="mx-auto w-full max-w-[45rem] space-y-5" role="log" aria-live="polite" aria-relevant="additions">
            {messages.map((message, index) => {
              const latest = index === messages.length - 1;
              if (message.role === "user") return (
                <div key={index} ref={latest ? latestQuestion : undefined} className="ms-auto w-fit max-w-[88%] rounded-2xl bg-[#2b4546] px-3 py-2 text-sm" dir="auto">{message.content}</div>
              );
              const response = message.reply;
              const cards = response?.suggested_items ?? [];
              const canPrepare = !!response?.selection && orderingAvailable && response.can_add && cards.length > 0 &&
                cards.every(card => products.get(card.id)?.itemType !== "combo");
              const together = response?.selection === "together";
              const favoriteButton = (item: AISuggestedItem) => {
                const saved = favorites.some(dish => dish.item_id === item.id);
                return <button type="button" aria-pressed={saved} aria-label={saved ? copy.removeFavorite : copy.saveFavorite}
                  title={saved ? copy.removeFavorite : copy.saveFavorite}
                  className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-[#c1dad5] hover:bg-white/10"
                  onClick={() => changeFavorite({ item_id:item.id, occasion:response?.occasion ?? "general" }, !saved)}>
                  <HeartIcon className={`size-5 ${saved ? "fill-current" : ""}`} aria-hidden /></button>;
              };
              return <div key={index} className="space-y-3" data-assistant-turn>
                {message.content && <p ref={latest ? latestText : undefined} dir="auto" className="max-w-[62ch] px-1 py-1 text-base leading-relaxed">{message.content}</p>}
                {!canPrepare && response?.meal_total_minor != null && cards.length > 0 && <p className="flex items-center justify-between rounded-xl border border-[#547270] px-3 py-2 text-sm font-bold">
                  {copy.mealTotal}<bdi>{money.format(response.meal_total_minor / 100)}</bdi>
                </p>}
                {canPrepare ? (together ? [cards] : cards.map(card => [card])).map(group =>
                  <AIOrderMeal key={group[0].id} cards={group} kept={message.kept} onDraft={latest ? rememberDraft : undefined} pairings={message.pairings} needs={response?.needs}
                    scope={scope} copy={copy} money={money.format} getItem={getItem} restaurantName={restaurantName}
                    canAdd={!!canPrepare} open={open} archived={!latest || loading} onMenu={onClose} onConfigure={onConfigure}
                    onReplace={latest && together && cards.length>1 ? item => void send(copy.replaceRequest.replace("{name}",item.name),item) : undefined}
                    onShare={guestId && sessionId ? share : undefined} shared={ideas} favorite={favoriteButton} onPairingEvent={pairingEvent}
                    confirmRef={latest && (together || cards.length===1) ? confirmMeal : undefined} />
                ) : cards.filter(item => products.has(item.id)).map(item => {
                  return <div key={item.id}>
                    <AIOrderSelection archived={!latest || loading} scope={scope} item={item} needs={response?.needs} pairings={message.pairings?.get(item.id) ?? emptyPairings}
                      getItem={getItem} copy={copy} money={money.format} canAdd={orderingAvailable && response?.can_add === true} open={open && latest && !loading}
                      hasSkipped={skipped.includes(item.id)} onSkip={() => setSkipped(previous => [...previous, item.id])}
                      onMenu={onClose} onConfigure={onConfigure}
                      onReplace={latest && response?.meal_total_minor != null && cards.length > 1 ? () => void send(copy.replaceRequest.replace("{name}", item.name), item) : undefined}
                      onShare={guestId && sessionId ? () => share(item) : undefined} shared={ideas.includes(item.id)} onPairingEvent={pairingEvent} />
                    {favoriteButton(item)}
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
            {replyInProgress ? <p ref={latestText} aria-hidden="true" dir="auto" className="max-w-[62ch] px-1 py-1 text-base leading-relaxed">{replyInProgress}</p>
              : loading && <div role="status" className="flex h-8 items-center gap-1 px-2 text-[#bce4dd]"><span className="sr-only">{copy.loading}</span>
                {[0, 1, 2].map(dot => <span key={dot} aria-hidden className="size-1.5 rounded-full bg-current motion-safe:animate-pulse" style={{ animationDelay: `${dot * 140}ms` }} />)}
              </div>}
            {error && <p className="px-2 text-sm text-[#ffdfb2]" role="alert">{error}</p>}
          </div>
        </div>
        <form className="shrink-0 border-t border-[#364d43] bg-[#1a2d26] px-3 pt-2.5 pb-[max(.625rem,env(safe-area-inset-bottom))] sm:px-6"
          onSubmit={event => { event.preventDefault(); void send(query); }}>
          <div className="mx-auto flex w-full max-w-[45rem] items-end gap-2 rounded-[24px] border border-[#587466] bg-[#253b30] p-1 focus-within:border-[#b6d7bc]">
            <textarea aria-label={copy.messageLabel} placeholder={copy.placeholders} rows={1} enterKeyHint="send" maxLength={1000} value={query}
              onChange={event => setQuery(event.target.value)}
              onKeyDown={event => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  void send(query);
                }
              }}
              dir="auto"
              className="max-h-28 min-h-11 min-w-0 flex-1 resize-none [field-sizing:content] border-0 bg-transparent px-3 py-2.5 text-base leading-6 text-[#eff5e9] placeholder:text-[#b7c8b9] focus:outline-none" />
            <button type="submit" aria-label={copy.send} disabled={loading || !query.trim()} className={`${primary} size-11 shrink-0 !rounded-full px-0`}><ArrowUpIcon className="size-5" aria-hidden /></button>
          </div>
          {favoritesError && <p role="status" className="mt-2 text-sm">{copy.favoritesUnavailable}</p>}
          {(favorites.length > 0 || favoritesError) && <button type="button" className="mt-1 min-h-9 px-2 text-xs text-[#b7cfcb] underline" onClick={() => changeFavorite()}>{copy.clearFavorites}</button>}
          {error && <button type="button" className="mt-2 min-h-11 px-2 text-sm font-semibold underline underline-offset-4" onClick={onClose}>{copy.viewMenu}</button>}
        </form>
      </div>
    </dialog>
  );
}

/** Offer help alongside the menu until the guest accepts or dismisses the invitation. */
export function AIProactivePrompt({
  open, onAccept, onDismiss, restaurantName, service,
}: {
  open: boolean;
  onAccept: () => void;
  onDismiss: () => void;
  restaurantName: string;
  service: OrderType | "browse";
}) {
  const { t, locale, direction } = useI18n();
  const copy = orderAssistantCopy(locale);
  if (!open) return null;

  return <aside dir={direction} aria-label={copy.title}
    className="fixed inset-x-3 z-[68] mx-auto max-w-sm rounded-[22px] border border-[#466252] bg-[#1a2d26] p-4 text-[#f1f5eb] shadow-xl sm:inset-x-auto sm:start-6 sm:mx-0"
    style={{ bottom: "calc(max(0.75rem, env(safe-area-inset-bottom)) + var(--bottom-dock-h, 0px))" }}>
    <div className="flex items-center gap-2 text-sm text-[#c9dacb]">
      <ChatBubbleOvalLeftEllipsisIcon aria-hidden className="size-5 shrink-0" />
      <bdi className="truncate font-semibold">{restaurantName}</bdi><span aria-hidden>·</span>
      <span className="shrink-0">{copy.service[service].label}</span>
    </div>
    <p className="my-3 text-balance font-serif text-2xl leading-tight">{copy.service[service].title}</p>
    <div className="flex flex-wrap gap-2">
      <button type="button" onClick={onAccept} className={primary}>{t("aiYesHelp")}</button>
      <button type="button" onClick={onDismiss} className={secondary}>{t("aiNoThanks")}</button>
    </div>
  </aside>;
}
