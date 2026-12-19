"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import type { Restaurant } from "@/lib/types";
import { useGuestAccount } from "@/store/useGuestAccount";
import { fetchLoyaltyProgram } from "@/services/api";

/** Reads the visible path after confirming that this is a live storefront. */
export function useLiveRestaurantPath(): string | null {
  const pathname = usePathname();
  const [path, setPath] = useState<string | null>(null);

  useEffect(() => {
    const live = window.self === window.top &&
      !new URLSearchParams(window.location.search).has("preview");
    setPath(live ? window.location.pathname : null);
  }, [pathname]);

  return path;
}

/** Separate the public offer and each authenticated visitor, including account switches. */
export function usePublicLoyaltyProgram(restaurantId: number, enabled: boolean) {
  const status = useGuestAccount((state) => state.status);
  const account = useGuestAccount((state) => state.account?.id);
  const viewer = status === "authenticated" ? account : undefined;
  return useQuery({
    queryKey: ["loyalty-program", restaurantId, viewer ?? null],
    queryFn: ({ signal }) => fetchLoyaltyProgram(restaurantId, signal, viewer),
    enabled: enabled && status !== "loading" && Number.isSafeInteger(restaurantId) && restaurantId > 0,
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: true,
  });
}

/** Resolves the loyalty page on shared Foody URLs and restaurant domains. */
export function restaurantLoyaltyHref(restaurant: Pick<Restaurant, "id" | "slug">, path: string): string {
  const root = path.startsWith("/r/")
    ? `/r/${encodeURIComponent(restaurant.slug || String(restaurant.id))}`
    : "";
  return `${root}/account/loyalty`;
}

/** Exposes a website link when the restaurant has a published, active program. */
export function usePublishedLoyaltyHref(restaurant: Restaurant, hasNavigation: boolean): string | undefined {
  const path = useLiveRestaurantPath();
  const program = usePublicLoyaltyProgram(restaurant.id, hasNavigation && path !== null);
  if (hasNavigation && path !== null && program.isSuccess) {
    return restaurantLoyaltyHref(restaurant, path);
  }
}
