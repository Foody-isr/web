"use client";

import type { MouseEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import { LanguageToggle } from "@/components/LanguageToggle";
import type { Restaurant } from "@/lib/types";

/** Displays the restaurant and language controls throughout checkout. */
export function CheckoutHeader({ restaurant, backHref, backLabel, onBack, menuHref, onMenu }: {
  restaurant?: Restaurant | null;
  backHref: string;
  backLabel: string;
  onBack?: (event: MouseEvent<HTMLAnchorElement>) => void;
  menuHref?: string;
  onMenu?: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const brand = restaurant?.logoUrl
    ? <Image src={restaurant.logoUrl} alt={restaurant.name} width={120} height={48} className="max-h-12 w-auto object-contain" />
    : restaurant?.name;
  return (
    <header className="commerce-header">
      <Link href={backHref} onClick={onBack} className="inline-flex items-center gap-2 text-sm sm:text-base">
        <span aria-hidden="true" className="rtl:rotate-180">←</span>{backLabel}
      </Link>
      {menuHref
        ? <Link href={menuHref} onClick={onMenu} className="commerce-logo" aria-label={restaurant?.name}>{brand}</Link>
        : <span className="commerce-logo">{brand}</span>}
      <LanguageToggle dropdownPlacement="below" />
    </header>
  );
}
