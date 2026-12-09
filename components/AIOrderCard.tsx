"use client";

import { useRef, useState } from "react";
import { PhotoIcon, PlayIcon, ArrowsRightLeftIcon, CheckIcon } from "@heroicons/react/24/outline";
import type { OrderAssistantCopy } from "@/lib/order-assistant-copy";
import type { OrderType } from "@/lib/types";
import type { AIPairing, AISuggestedItem } from "@/services/api";

const quietAction = "inline-flex min-h-11 items-center gap-2 rounded-lg px-2.5 text-sm font-semibold underline underline-offset-4 hover:bg-white/10";

type Accessory = { name: string; imageUrl?: string; quantity: number; id: string };

type Props = {
  item: AISuggestedItem;
  copy: OrderAssistantCopy;
  orderType: OrderType;
  money: (price: number) => string;
  canAdd: boolean;
  archived: boolean;
  inCart: boolean;
  busy: boolean;
  error?: string;
  accessories: Accessory[];
  pairing?: AIPairing;
  showPairingFilters: boolean;
  showComparePairings: boolean;
  alcoholFree: boolean;
  highlightVegan?: boolean;
  onAdd: () => void;
  onAccept: (pairing: AIPairing) => void;
  onRemove: (id: string) => void;
  onNext: () => void;
  onComparePairings: () => void;
  onAlcoholFree: () => void;
  onSkip: () => void;
  onReplace?: () => void;
  onShare?: () => void;
  shared?: boolean;
};

/** Show a product and the media and accompaniments attached to its actual selection. */
export function AIOrderCard({
  item, copy, orderType, money, canAdd, archived, inCart, busy, error, accessories, pairing,
  showPairingFilters, showComparePairings, alcoholFree, highlightVegan, onAdd, onAccept, onRemove, onNext, onComparePairings,
  onAlcoholFree, onSkip, onReplace, onShare, shared,
}: Props) {
  const [view, setView] = useState<"whole" | "reveal" | "portion" | "video">("whole");
  const start = useRef<{ x: number; y: number } | null>(null);
  const media = item.media;
  const portion = orderType === "dine_in" ? media?.plate : media?.box;
  const photo = ({
    whole: media?.whole || item.image_url,
    reveal: media?.reveal,
    portion,
    video: media?.whole || item.image_url,
  })[view] || media?.whole || item.image_url;
  const toggleView = (next: typeof view) => setView(current => current === next ? "whole" : next);
  const hasImage = Boolean(photo || media?.video);
  const pairingPhotos = accessories.filter(entry => entry.imageUrl);
  const count = item.quantity ?? 1;
  const facts = item.facts;

  return (
    <article className="min-w-0 overflow-hidden rounded-[24px] border border-[#456366] bg-[#1b2b2d] text-[#edf7f3] sm:p-4">
      <div className={hasImage ? "sm:grid sm:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)] sm:items-start sm:gap-5" : undefined}>
        {hasImage && (
          <div className="min-w-0">
            <div
              data-testid="assistant-composition"
              className="relative aspect-[2/1] overflow-hidden bg-[#243c3d] sm:aspect-[16/10] sm:rounded-2xl"
              onTouchStart={event => {
                const touch = event.touches[0];
                start.current = touch && { x: touch.clientX, y: touch.clientY };
              }}
              onTouchEnd={event => {
                const origin = start.current;
                start.current = null;
                const end = event.changedTouches[0];
                if (!origin || !end || !media?.reveal || view === "video") return;
                const x = Math.abs(end.clientX - origin.x);
                const y = Math.abs(end.clientY - origin.y);
                if (x >= 48 && x > 1.5 * y) toggleView("reveal");
              }}
            >
              {view === "video" && media?.video ? (
                <video key={media.video} src={media.video} poster={photo} controls autoPlay muted playsInline preload="none"
                  aria-label={`${copy.clip} — ${item.name}`} className="size-full object-contain" />
              ) : photo ? (
                <div className={`absolute inset-0 grid grid-rows-[minmax(0,1fr)] ${pairingPhotos.length ? "grid-cols-[minmax(0,7fr)_minmax(0,4fr)]" : "grid-cols-1"}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- restaurant-supplied menu media */}
                  <img src={photo} alt={item.name} className="size-full object-cover" loading="lazy" />
                  {pairingPhotos.length > 0 && (
                    <div className="-ms-3 grid min-h-0 auto-rows-fr ltr:[mask-image:linear-gradient(to_right,transparent,black_0.75rem)] rtl:[mask-image:linear-gradient(to_left,transparent,black_0.75rem)]">
                      {pairingPhotos.map(entry => (
                        <div className="relative min-h-0 overflow-hidden" key={entry.id}>
                          {/* eslint-disable-next-line @next/next/no-img-element -- actual cart product photo */}
                          <img src={entry.imageUrl} alt={entry.name} className="size-full object-cover" loading="lazy" />
                          {entry.quantity > 1 && <span className="absolute bottom-2 end-2 rounded-md bg-[#162c2f] px-1.5 text-xs">×{entry.quantity}</span>}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : null}
              {media?.reveal && view !== "video" && (
                <button type="button" aria-pressed={view === "reveal"} onClick={() => toggleView("reveal")}
                  className="absolute bottom-3 start-3 inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#f4f9f0] px-3 text-start text-sm font-bold text-[#142f33]">
                  <ArrowsRightLeftIcon aria-hidden className="size-4" />
                  {view === "reveal" ? copy.whole : copy.reveal}
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-2 px-2 pt-1 sm:px-0">
              {item.portion && <span className="px-1 text-sm text-[#b9cdca]">{item.portion}</span>}
              {portion && (
                <button type="button" className={quietAction} aria-pressed={view === "portion"} onClick={() => toggleView("portion")}>
                  <PhotoIcon className="size-4" aria-hidden />
                  {view === "portion" ? copy.whole : orderType === "dine_in" ? copy.portion : copy.box}
                </button>
              )}
              {media?.video && (
                <button type="button" className={quietAction} aria-pressed={view === "video"} onClick={() => toggleView("video")}>
                  <PlayIcon className="size-4" aria-hidden />
                  {view === "video" ? copy.whole : copy.clip}
                </button>
              )}
            </div>
          </div>
        )}
        <div className="min-w-0 space-y-3 p-4 pt-2 text-start sm:p-0">
          <div>
            <h3 className="text-balance text-2xl font-extrabold leading-[1.08] tracking-tight sm:text-[1.8rem]" dir="auto">
              {count > 1 && <span className="me-2 text-[#bbdfd9]">{count}×</span>}{item.name}
            </h3>
            {item.description && <p className="mt-2 text-pretty text-sm leading-relaxed text-[#c3d6d3]" dir="auto">{item.description}</p>}
            {item.reason && <p className="mt-2 text-sm leading-relaxed text-[#edf7f3]" dir="auto">{item.reason}</p>}
            {highlightVegan && item.vegan && <p className="mt-2 text-sm font-semibold text-[#bce4dd]">{copy.vegan}</p>}
          </div>
          {facts && (
            <details className="rounded-lg text-sm text-[#d8e8e5]">
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg font-medium underline underline-offset-4 group-open:bg-white/10">
                {copy.allergens}
              </summary>
              <dl className="space-y-2 border-s border-[#456366] ps-3 pb-1">
                {facts.ingredients?.length ? <div><dt className="font-semibold">{copy.ingredients}</dt><dd dir="auto">{facts.ingredients.map(entry => entry.name).join(", ")}</dd></div> : null}
                <div><dt className="font-semibold">{copy.allergens}</dt><dd dir="auto">{facts.allergens?.join(", ") || (facts.complete ? copy.noDeclared : copy.unknown)}</dd></div>
                <div><dt className="font-semibold">{copy.traces}</dt><dd dir="auto">{facts.may_contain?.join(", ") || (facts.complete ? copy.noDeclared : copy.unknown)}</dd></div>
                {!facts.complete && <div className="text-[#f7dba7]">{copy.unknown}</div>}
              </dl>
            </details>
          )}
          <fieldset disabled={archived} className="m-0 min-w-0 space-y-3 border-0 p-0 disabled:opacity-65">
            <button type="button" disabled={busy || !item.available || inCart} onClick={onAdd}
              className="flex min-h-12 w-full items-center justify-between gap-2 rounded-[12px] bg-[#bce4dd] px-3.5 py-2.5 text-start font-extrabold text-[#153238] disabled:cursor-default disabled:opacity-65">
              {item.available ? inCart ? copy.added : canAdd ? item.quick_add ? copy.add : copy.configure : copy.viewMenu : copy.noStock}
              <bdi className="shrink-0 tabular-nums">{money(item.price * count)}</bdi>
            </button>
            {accessories.map(entry => (
              <div key={entry.id} className="flex min-h-11 flex-wrap items-center justify-between gap-x-2 rounded-xl border border-[#658685] bg-[#263f3e] px-3 py-1 text-sm">
                <span className="flex items-center gap-2 font-semibold"><CheckIcon aria-hidden className="size-4" />{entry.name}{entry.quantity > 1 ? ` ×${entry.quantity}` : ""}</span>
                {!entry.id.startsWith("modifier-") && (
                  <button type="button" className={quietAction} onClick={() => onRemove(entry.id)}>{copy.removePair.replace("{name}", entry.name)}</button>
                )}
              </div>
            ))}
            {showComparePairings && <button type="button" className={quietAction} onClick={onComparePairings}>{copy.next}</button>}
            {showPairingFilters && (
              <section aria-label={copy.housePairings} className="rounded-[16px] border border-[#5a7978] bg-[#233937] p-3">
                <h4 className="mb-2 text-sm font-bold text-[#d1e9e2]">{pairing?.chef === false ? copy.pairingSuggestion : copy.housePairings}</h4>
                {pairing ? (
                  <>
                    <div className="flex items-start gap-3">
                      {(pairing.image_url || pairing.item?.image_url) && (
                        // eslint-disable-next-line @next/next/no-img-element -- actual pairing product photo
                        <img className="size-12 shrink-0 rounded-lg object-cover" src={pairing.image_url || pairing.item?.image_url} alt="" loading="lazy" />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="font-bold" dir="auto">{pairing.name}{pairing.format && <span className="ms-2 text-sm font-normal text-[#c5dcd7]">{pairing.format}</span>}</p>
                        {pairing.chef && <p className="text-xs font-semibold text-[#bce4dd]">{copy.chef}</p>}
                        {pairing.reason && <p className="mt-1 text-sm leading-relaxed text-[#d5e7e3]" dir="auto">{pairing.reason}</p>}
                      </div>
                    </div>
                    {canAdd && <button type="button" disabled={busy} onClick={() => onAccept(pairing)}
                      className="mt-3 flex min-h-11 w-full items-center justify-between gap-2 rounded-[10px] border border-[#d0e9e3] px-3 py-2 text-start text-sm font-bold hover:bg-white/10 disabled:opacity-55">
                      {pairing.modifier_id && pairing.price_minor === 0
                        ? copy.include.replace("{name}", pairing.name)
                        : copy.addPair.replace("{name}", pairing.name)}
                      {pairing.price_minor !== 0 && <bdi className="shrink-0">{pairing.price_minor > 0 ? "+" : ""}{money(pairing.price_minor / 100)}</bdi>}
                    </button>}
                  </>
                ) : <p className="text-sm text-[#c3d6d3]">{copy.pairingNone}</p>}
                <div className="mt-1 flex flex-wrap gap-x-1">
                  {pairing && <button type="button" className={quietAction} onClick={onNext}>{copy.next}</button>}
                  <button type="button" className={`${quietAction} aria-pressed:bg-white/15`} aria-pressed={alcoholFree} onClick={onAlcoholFree}>{copy.alcoholFree}</button>
                  <button type="button" className={quietAction} onClick={onSkip}>{copy.decline}</button>
                </div>
              </section>
            )}
            {error && <p role="alert" className="text-sm text-[#ffdfb2]">{error}</p>}
            {(onShare || onReplace) && <div className="flex flex-wrap justify-between gap-x-2">
              {onShare && <button type="button" className={quietAction} disabled={busy || shared} onClick={onShare}>{shared ? copy.shared : copy.share}</button>}
              {onReplace && <button type="button" className={quietAction} disabled={busy || inCart} onClick={onReplace}>{copy.replace}</button>}
            </div>}
          </fieldset>
        </div>
      </div>
    </article>
  );
}
