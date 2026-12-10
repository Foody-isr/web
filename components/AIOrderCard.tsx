"use client";

import { useRef, useState, type ReactNode } from "react";
import {
  PhotoIcon,
  PlayIcon,
  ArrowsRightLeftIcon,
  CheckIcon,
  PencilSquareIcon,
} from "@heroicons/react/24/outline";
import type { OrderAssistantCopy } from "@/lib/order-assistant-copy";
import type { OrderType } from "@/lib/types";
import type { AIPairing, AISuggestedItem } from "@/services/api";

const quietAction =
  "inline-flex min-h-11 items-center gap-2 rounded-lg px-2.5 text-sm font-semibold underline underline-offset-4 hover:bg-white/10";

type Accessory = { name: string; imageUrl?: string; quantity: number; id: string };

type Props = {
  favorite?: ReactNode;
  draft?: {
    pairAmount: number;
    pairSummary?: string;
    editPair?: () => void;
    summary: string;
    selected?: boolean;
    ready: boolean;
    grouped: boolean;
    edit: () => void;
    toggle: () => void;
  };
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
  draft,
  favorite,
  item,
  copy,
  orderType,
  money,
  canAdd,
  archived,
  inCart,
  busy,
  error,
  accessories,
  pairing,
  showPairingFilters,
  showComparePairings,
  alcoholFree,
  highlightVegan,
  onAdd,
  onAccept,
  onRemove,
  onNext,
  onComparePairings,
  onAlcoholFree,
  onSkip,
  onReplace,
  onShare,
  shared,
}: Props) {
  const [view, setView] = useState<"whole" | "reveal" | "portion" | "video">("whole");
  const start = useRef<{ x: number; y: number } | null>(null);
  const media = item.media;
  const portion = orderType === "dine_in" ? media?.plate : media?.box;
  const photo =
    {
      whole: media?.whole || item.image_url,
      reveal: media?.reveal,
      portion,
      video: media?.whole || item.image_url,
    }[view] ||
    media?.whole ||
    item.image_url;
  const toggleView = (next: typeof view) => setView((current) => (current === next ? "whole" : next));
  const hasImage = Boolean(photo || media?.video);
  const pairingPhotos = accessories.filter((entry) => entry.imageUrl);
  const count = item.quantity ?? 1;
  const facts = item.facts;

  const pairingPrice = draft?.selected ? draft.pairAmount : (pairing?.price_minor ?? 0);
  const pairPhoto = pairing?.image_url || pairing?.item?.image_url;
  return (
    <article className="min-w-0 rounded-2xl border border-[#456366] bg-[#1b2b2d] p-3 text-start text-[#edf7f3] sm:p-3.5">
      <div className="flex items-start gap-3">
        {hasImage && (
          <div
            data-testid="assistant-composition"
            className="relative h-24 w-24 overflow-hidden rounded-xl bg-[#243c3d] min-[380px]:w-28 sm:h-28 sm:w-40"
            onTouchStart={(event) => {
              const touch = event.touches[0];
              start.current = touch && { x: touch.clientX, y: touch.clientY };
            }}
            onTouchEnd={(event) => {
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
              <video
                key={media.video}
                src={media.video}
                poster={photo}
                controls
                autoPlay
                muted
                playsInline
                preload="none"
                aria-label={`${copy.clip} — ${item.name}`}
                className="size-full object-contain"
              />
            ) : photo ? (
              <div
                className={`absolute inset-0 grid grid-rows-[minmax(0,1fr)] ${pairingPhotos.length ? "grid-cols-[minmax(0,7fr)_minmax(0,4fr)]" : "grid-cols-1"}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- restaurant-supplied menu media */}
                <img src={photo} alt={item.name} className="size-full object-cover" loading="lazy" />
                {pairingPhotos.length > 0 && (
                  <div className="-ms-3 grid min-h-0 auto-rows-fr ltr:[mask-image:linear-gradient(to_right,transparent,black_0.75rem)] rtl:[mask-image:linear-gradient(to_left,transparent,black_0.75rem)]">
                    {pairingPhotos.map((entry) => (
                      <div className="relative min-h-0 overflow-hidden" key={entry.id}>
                        {/* eslint-disable-next-line @next/next/no-img-element -- actual cart product photo */}
                        <img
                          src={entry.imageUrl}
                          alt={entry.name}
                          className="size-full object-cover"
                          loading="lazy"
                        />
                        {entry.quantity > 1 && (
                          <span className="absolute bottom-2 end-2 rounded-md bg-[#162c2f] px-1.5 text-xs">
                            ×{entry.quantity}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : null}
            {media?.reveal && view !== "video" && (
              <button
                type="button"
                aria-pressed={view === "reveal"}
                onClick={() => toggleView("reveal")}
                aria-label={view === "reveal" ? copy.whole : copy.reveal}
                title={view === "reveal" ? copy.whole : copy.reveal}
                className="absolute bottom-0 start-0 grid size-11 place-items-center rounded-se-xl bg-[#f4f9f0]/95 text-[#142f33]"
              >
                <ArrowsRightLeftIcon aria-hidden className="size-4" />
              </button>
            )}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <h3 className="text-lg font-extrabold leading-tight tracking-tight sm:text-xl" dir="auto">
            {count > 1 && <span className="me-1 text-[#bbdfd9]">{count}×</span>}
            {item.name}
          </h3>
          <div className="flex min-h-7 flex-wrap items-center gap-x-3">
            <bdi className="text-sm font-semibold tabular-nums text-[#d6e8df]">{money(item.price * count)}</bdi>
            {draft && (
              <button
                type="button"
                disabled={archived || busy}
                onClick={draft.edit}
                className="min-h-11 text-xs font-semibold underline underline-offset-4"
              >
                {copy.editChoices}
              </button>
            )}
          </div>
          {item.portion && <span className="ms-2 text-xs text-[#b9cdca]">{item.portion}</span>}
          {draft && (
            <p className="mt-0.5 break-words text-sm leading-snug text-[#cadbd5]" dir="auto">
              {draft.summary}
            </p>
          )}
          {highlightVegan && item.vegan && <p className="text-xs text-[#bce4dd]">{copy.vegan}</p>}
        </div>
        {favorite}
      </div>
      <fieldset disabled={archived || busy} className="m-0 mt-2 min-w-0 border-0 p-0">
        {accessories
          .filter((entry) => !draft || !draft.selected)
          .map((entry) => (
            <div key={entry.id} className="flex min-h-11 flex-wrap items-center justify-between gap-x-2 text-sm">
              <span className="inline-flex items-center gap-1 font-semibold">
                <CheckIcon aria-hidden className="size-4" />
                <span>
                  {entry.name}
                  {entry.quantity > 1 ? ` ×${entry.quantity}` : ""}
                </span>
                <span className="text-xs text-[#c5dcd7]"> · {copy.added}</span>
              </span>
              {!entry.id.startsWith("modifier-") && (
                <button type="button" className={quietAction} onClick={() => onRemove(entry.id)}>
                  {copy.removePair.replace("{name}", entry.name)}
                </button>
              )}
            </div>
          ))}
        {showPairingFilters && (
          <section aria-label={copy.housePairings} className="border-t border-[#415955] pt-2">
            <h4 className="mb-1 text-xs font-bold text-[#bce4dd]">
              {pairing?.chef === false ? copy.pairingSuggestion : copy.housePairings}
            </h4>
            {pairing ? (
              <div className="flex min-w-0 items-center gap-2.5">
                {
                  pairPhoto && (
                    <img
                      alt=""
                      src={pairPhoto}
                      loading="lazy"
                      className="size-10 shrink-0 rounded-lg object-cover"
                    />
                  ) /* eslint-disable-line @next/next/no-img-element */
                }
                <span className="min-w-0 flex-1">
                  <b className="block break-words text-sm leading-tight" dir="auto">
                    {pairing.name}
                  </b>
                  <span className="block text-xs text-[#c5dcd7]">
                    {[draft?.pairSummary || pairing.format, draft?.selected ? copy.inProposal : copy.optional]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                {draft?.editPair && (
                  <button
                    type="button"
                    onClick={draft.editPair}
                    aria-label={copy.editChoices + " · " + pairing.name}
                    className="grid size-11 shrink-0 place-items-center rounded-lg hover:bg-white/10"
                  >
                    <PencilSquareIcon className="size-5" aria-hidden />
                  </button>
                )}
                {canAdd && (
                  <button
                    type="button"
                    aria-pressed={draft ? !!draft.selected : undefined}
                    aria-label={(draft
                      ? draft.selected
                        ? copy.omitPair
                        : copy.choosePair
                      : copy.addPair
                    ).replace("{name}", pairing.name)}
                    onClick={() => (draft ? draft.toggle() : onAccept(pairing))}
                    className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-lg border border-[#739794] px-2 text-sm font-bold hover:bg-white/10 aria-pressed:bg-[#335550]"
                  >
                    {draft?.selected && <CheckIcon aria-hidden className="size-4" />}
                    <bdi>
                      {pairingPrice > 0 ? "+" : ""}
                      {money(pairingPrice / 100)}
                    </bdi>
                  </button>
                )}
              </div>
            ) : (
              <p className="text-sm">{copy.pairingNone}</p>
            )}
          </section>
        )}
        {showComparePairings && (
          <button type="button" className={quietAction} onClick={onComparePairings}>
            {copy.next}
          </button>
        )}
        {(!draft || !draft.grouped) && (
          <button
            type="button"
            disabled={!item.available || inCart || (draft && !draft.ready)}
            onClick={onAdd}
            className="mt-2 flex min-h-11 w-full items-center justify-between gap-2 rounded-xl bg-[#bce4dd] px-3 text-start text-sm font-extrabold text-[#153238] disabled:opacity-60"
          >
            {item.available
              ? inCart
                ? copy.added
                : canAdd
                  ? draft || item.quick_add
                    ? copy.add
                    : copy.configure
                  : copy.viewMenu
              : copy.noStock}
            <bdi className="tabular-nums">
              {money(item.price * count + (draft?.selected ? draft.pairAmount / 100 : 0))}
            </bdi>
          </button>
        )}
        <div className="flex flex-wrap items-center gap-x-2 text-sm">
          <details className="open:basis-full">
            <summary className="w-fit cursor-pointer py-2.5 text-xs font-semibold text-[#c5dcd7] underline underline-offset-4">
              {copy.details}
            </summary>
            <div className="space-y-1.5 pb-2 text-sm text-[#d5e7e3]">
              {item.description && <p dir="auto">{item.description}</p>}
              {item.reason && <p dir="auto">{item.reason}</p>}
              {pairing?.reason && <p dir="auto">{pairing.reason}</p>}
              {facts && (
                <details className="rounded-lg text-sm text-[#d8e8e5]">
                  <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg font-medium underline underline-offset-4 group-open:bg-white/10">
                    {copy.allergens}
                  </summary>
                  <dl className="space-y-2 border-s border-[#456366] ps-3 pb-1">
                    {facts.ingredients?.length ? (
                      <div>
                        <dt className="font-semibold">{copy.ingredients}</dt>
                        <dd dir="auto">{facts.ingredients.map((entry) => entry.name).join(", ")}</dd>
                      </div>
                    ) : null}
                    <div>
                      <dt className="font-semibold">{copy.allergens}</dt>
                      <dd dir="auto">
                        {facts.allergens?.join(", ") || (facts.complete ? copy.noDeclared : copy.unknown)}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-semibold">{copy.traces}</dt>
                      <dd dir="auto">
                        {facts.may_contain?.join(", ") || (facts.complete ? copy.noDeclared : copy.unknown)}
                      </dd>
                    </div>
                    {!facts.complete && <div className="text-[#f7dba7]">{copy.unknown}</div>}
                  </dl>
                </details>
              )}
            </div>
          </details>
          {portion && (
            <button
              type="button"
              className={quietAction}
              aria-pressed={view === "portion"}
              onClick={() => toggleView("portion")}
            >
              <PhotoIcon className="size-4" aria-hidden />
              {view === "portion" ? copy.whole : orderType === "dine_in" ? copy.portion : copy.box}
            </button>
          )}
          {media?.video && (
            <button
              type="button"
              className={quietAction}
              aria-pressed={view === "video"}
              onClick={() => toggleView("video")}
            >
              <PlayIcon className="size-4" aria-hidden />
              {view === "video" ? copy.whole : copy.clip}
            </button>
          )}
          {showPairingFilters && (
            <details>
              <summary className="w-fit cursor-pointer py-2 text-xs font-semibold underline underline-offset-4">
                {copy.pairingDetails}
              </summary>
              <div className="flex flex-wrap">
                {pairing && (
                  <button type="button" className={quietAction} onClick={onNext}>
                    {copy.next}
                  </button>
                )}
                <button type="button" className={quietAction} aria-pressed={alcoholFree} onClick={onAlcoholFree}>
                  {copy.alcoholFree}
                </button>
                <button type="button" className={quietAction} onClick={onSkip}>
                  {copy.decline}
                </button>
              </div>
            </details>
          )}
          {onReplace && (
            <button type="button" disabled={inCart} className={quietAction} onClick={onReplace}>
              {copy.replace}
            </button>
          )}
          {onShare && (
            <button type="button" disabled={shared} className={quietAction} onClick={onShare}>
              {shared ? copy.shared : copy.share}
            </button>
          )}
        </div>
        {error && (
          <p role="alert" className="mt-1 text-sm text-[#ffdfb2]">
            {error}
          </p>
        )}
      </fieldset>
    </article>
  );
}
