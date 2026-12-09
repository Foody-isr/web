import { ArrowRightIcon, ArrowPathIcon, ChatBubbleLeftEllipsisIcon, ChevronDownIcon, LightBulbIcon, SparklesIcon, SunIcon, UserGroupIcon } from "@heroicons/react/24/outline";
import { useI18n } from "@/lib/i18n";
import { useMenuLanguage } from "@/lib/menu-language";
import type { OrderAssistantCopy } from "@/lib/order-assistant-copy";
import { tField } from "@/lib/translations";
import type { MenuItem, OrderType } from "@/lib/types";

type Props = {
  copy: OrderAssistantCopy;
  serviceMode: OrderType | "browse";
  dish?: MenuItem;
  busy: boolean;
  onAsk: (question: string) => void;
  onReorder: () => void;
};

/** Show a published dish and conversation starters for the guest’s current service. */
export function AIOrderWelcome({ copy, serviceMode, dish, busy, onAsk, onReorder }: Props) {
  const { t } = useI18n();
  const { menuLocale } = useMenuLanguage();
  const service = copy.service[serviceMode];
  const name = dish && tField(dish, "name", menuLocale);
  const starters = [
    { label: copy.recommend, Icon: ChatBubbleLeftEllipsisIcon },
    { label: copy.moods[0], Icon: SunIcon },
    { label: copy.group, Icon: UserGroupIcon },
    { label: copy.moods[3], Icon: LightBulbIcon },
  ];

  return <section className="mx-auto w-full max-w-[45rem]">
    <div className={`grid overflow-hidden rounded-[22px] bg-[#f3ead9] text-[#203731] ${dish?.imageUrl ? "grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]" : ""}`}>
      <div className="flex min-w-0 flex-col items-start justify-center gap-3 p-4 sm:gap-5 sm:p-8">
        <h3 className="max-w-[15ch] text-balance font-serif text-[clamp(1.7rem,6.5vw,2.6rem)] font-semibold leading-[1.05] tracking-tight">{service.title}</h3>
        <button type="button" disabled={busy} onClick={() => onAsk(service.question)}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg text-start text-sm font-bold underline decoration-[#9eada0] underline-offset-4 hover:decoration-current">
          {service.action}<ArrowRightIcon aria-hidden className="size-4 shrink-0 rtl:rotate-180" />
        </button>
      </div>
      {dish?.imageUrl && name && <button type="button" disabled={busy} onClick={() => onAsk(copy.aboutDish.replace("{name}", name))}
        aria-label={copy.aboutDish.replace("{name}", name)}
        className="group relative isolate min-h-[9.5rem] overflow-hidden bg-[#415954] text-white sm:min-h-[12rem]">
        {/* eslint-disable-next-line @next/next/no-img-element -- actual photo from the active restaurant menu */}
        <img src={dish.imageUrl} alt="" className="absolute inset-0 size-full object-cover motion-safe:transition-transform motion-safe:group-hover:scale-[1.03]" />
        <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/55 to-transparent px-3 pb-2.5 pt-7 flex items-end justify-between gap-2 text-start text-sm font-semibold leading-snug sm:px-4 sm:text-base"><bdi className="line-clamp-2">{name}</bdi><ArrowRightIcon aria-hidden className="mb-0.5 size-4 shrink-0 rtl:rotate-180" /></span>
      </button>}
    </div>
    <div className="mt-3 grid grid-cols-2 gap-2 sm:mt-4">
      {starters.map(({label, Icon}) => <button key={label} type="button" disabled={busy} onClick={() => onAsk(label)}
        className="flex min-h-[3.35rem] min-w-0 items-center gap-2.5 rounded-2xl border border-[#3d5955] bg-[#203430] px-3 text-start text-sm font-semibold leading-snug text-[#f3f7ee] hover:bg-[#2a413c] sm:gap-3 sm:px-4 sm:text-base">
        <Icon aria-hidden className="size-5 shrink-0 text-[#b4d4bf]" />{label}
      </button>)}
    </div>
    <details className="group mt-1">
      <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-2 rounded-lg px-1 text-sm font-semibold text-[#c6d9ce] [&::-webkit-details-marker]:hidden">
        {copy.moreIdeas}<ChevronDownIcon aria-hidden className="size-4 group-open:rotate-180" />
      </summary>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {copy.moods.slice(1, 3).map(text => <button key={text} type="button" disabled={busy} className="inline-flex min-h-11 items-center gap-2 text-start text-sm underline underline-offset-4" onClick={() => onAsk(text)}>
          <SparklesIcon aria-hidden className="size-4 shrink-0" />{text}
        </button>)}
        <button type="button" disabled={busy} className="inline-flex min-h-11 items-center gap-2 text-start text-sm underline underline-offset-4" onClick={onReorder}>
          <ArrowPathIcon aria-hidden className="size-4 shrink-0" />{t("aiStartReorder").replace(/^🔁\s*/u, "")}
        </button>
      </div>
    </details>
  </section>;
}
