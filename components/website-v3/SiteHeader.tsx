"use client";
import { FramedImage, FramedBackground } from "./FramedImage";
import { normalizeImageFraming } from "@/lib/imageFraming";
import { resolveSiteColorStyle } from "@/lib/siteColors";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  MagnifyingGlassIcon as Search,
  ShoppingCartIcon as ShoppingCart,
  Bars3Icon as Menu,
  XMarkIcon as X,
  ChevronDownIcon as ChevronDown,
} from "@heroicons/react/24/outline";
import {
  type WebsiteHeader,
  type HeaderLink,
  headerTargetHref,
  normalizeWebsiteHeader,
  restaurantInfoLayout,
  headerInformationColorStyle,
} from "@/lib/websiteHeader";
import type { MenuItem, Restaurant, BatchFulfillmentConfigResponse } from "@/lib/types";
import { useI18n, useCurrency } from "@/lib/i18n";
import { useElementHeight } from "@/lib/useStickyChrome";
import { fulfillmentItemsFromCart } from "@/lib/scheduling";
import { useCartStore } from "@/store/useCartStore";
import { useWebsiteOrderStore, type WebsiteOrderSelection } from "@/store/useWebsiteOrderStore";
import { fetchMenu, fetchBatchFulfillmentConfig } from "@/services/api";
import { formatBatchStatusInline } from "@/components/ModeChip";
import { websiteOrderCopy, normalizeWebsiteOrder, isBoutiqueOrder } from "@/lib/websiteOrder";
import { CartDrawer } from "@/components/CartDrawer";
import { InfoScreen } from "@/components/InfoScreen";
import { WebsiteFulfillmentRegion, WebsiteServiceBar } from "./WebsiteServiceBar";
import { WebsiteFulfillmentDialog } from "./WebsiteFulfillmentDialog";
import { ensureFont } from "@/components/sections/typography";
import { roleTextStyle } from "@/lib/themes/typography";
import { useResolvedTheme } from "@/lib/themes/useResolvedTheme";
import { contrastInk } from "@/lib/themes/contrastInk";
import { usePreviewMode } from "@/lib/preview-mode";
import { formatDateLabel } from "@/lib/scheduling";
import { WebsiteRestaurantInfo } from "./WebsiteRestaurantInfo";
import { resolveWebsiteOrderType, websiteFulfillmentRules, websiteOrderingAvailable } from "@/lib/websiteFulfillment";
import { HeaderNavigation } from "./HeaderNavigation";
import { HeaderMenuDialog } from "./HeaderMenuDialog";
import { MobileInstallEntry } from "./MobileExperience";
import { useWebsiteCart, type WebsiteCartInteraction } from "@/hooks/useWebsiteCart";
import { useCartOverlayNavigation } from "@/hooks/useCartOverlayNavigation";
import { usePublishedLoyaltyHref } from "@/lib/useRestaurantLoyalty";

/** Renders the Header component identically in draft, preview and published pages. */
export function SiteHeader({
  restaurant,
  value,
  onCart,
  cartInteraction,
  onFulfillment,
  hideFulfillment = false,
  fulfillmentContent,
  batchConfig,
  orderActions,
}: {
  restaurant: Restaurant;
  value: WebsiteHeader;
  onCart?: () => void;
  cartInteraction?: WebsiteCartInteraction;
  onFulfillment?: () => void;
  hideFulfillment?: boolean;
  fulfillmentContent?: ReactNode;
  batchConfig?: BatchFulfillmentConfigResponse | null;
  orderActions?: {
    compact?: boolean;
    fulfillmentScroll?: WebsiteHeader["fulfillment"]["scroll"];
    searchPlacement: "inherit" | "menu" | "hidden";
    hideCart: boolean;
    menu?: ReactNode;
    onInfo?: () => void;
    mobileCatalogue?: { heading: ReactNode; onChangeMode?: () => void; onInfo?: () => void };
  };
}) {
  const header = normalizeWebsiteHeader(value),
    { locale, direction, t } = useI18n(),
    { money } = useCurrency(),
    router = useRouter();
  const compactOrder = orderActions?.compact === true;
  const mobileCatalogue = orderActions?.mobileCatalogue;
  const restaurantLayout = header.layout === "restaurant" && !compactOrder;
  const serviceScroll = orderActions?.fulfillmentScroll ?? "inherit";
  const searchInMenu = orderActions?.searchPlacement === "menu";
  const showSearch = header.icons.search && (!orderActions || orderActions.searchPlacement === "inherit");
  const hasOrderMenuActions = searchInMenu || !!orderActions?.menu || !!orderActions?.onInfo;
  const showCart = header.icons.cart && !orderActions?.hideCart;
  const openLocalCart = useCartOverlayNavigation();
  const copy = websiteOrderCopy(locale),
    rid = String(restaurant.id),
    slug = restaurant.slug || rid;
  const { resolved, config: liveConfig } = useResolvedTheme();
  const config = liveConfig ?? restaurant.websiteConfig;
  const boutique = !!orderActions && isBoutiqueOrder(config);
  const campaignHeader = config?.typography?.site?.template === "pink-coffee";
  const rules = websiteFulfillmentRules({...restaurant, websiteConfig: config});
  const pages = config?.pages ?? [],
    order =
      restaurant.cateringOnly && restaurant.cateringEnabled
        ? "/catering"
        : "/order";
  const href = (target: WebsiteHeader["button"]["link"]) =>
    headerTargetHref(target, slug, pages, order);
  const ownCart = useWebsiteCart();
  const cart = cartInteraction ?? ownCart;
  const [menuOpen, setMenuOpen] = useState(false),
    [searchOpen, setSearchOpen] = useState(false),
    [fulfillmentOpen, setFulfillmentOpen] = useState(false),
    [infoOpen, setInfoOpen] = useState(false);
  const [hidden, setHidden] = useState(false),
    [scrolled, setScrolled] = useState(false),
    [query, setQuery] = useState(""),
    [items, setItems] = useState<MenuItem[]>([]),
    [loadState, setLoadState] = useState<
      "idle" | "loading" | "error" | "ready"
    >("idle"),
    [retry, setRetry] = useState(0);
  const [previewSelection, setPreviewSelection] = useState<WebsiteOrderSelection>();
  const stored = useWebsiteOrderStore((s) => s.selections[rid]),
    select = useWebsiteOrderStore((s) => s.select);
  const preview = usePreviewMode(),
    rawSelection = (preview ? previewSelection : stored) ?? {
      orderType: restaurant.pickupEnabled
        ? ("pickup" as const)
        : ("delivery" as const),
    };
  const selection = { ...rawSelection, orderType: resolveWebsiteOrderType(restaurant, rawSelection.orderType) as "pickup" | "delivery" };
  const restaurantShowsControls = restaurantLayout && header.restaurant.info_enabled &&
    restaurantInfoLayout(header.restaurant, rules.canChooseOnMenu) === "modern";
  const headerBatch = useQuery({
    queryKey: ["restaurant-header-batch", restaurant.id, selection.orderType],
    queryFn: () => fetchBatchFulfillmentConfig(restaurant.id, selection.orderType),
    enabled: restaurantShowsControls && !fulfillmentContent && !!restaurant.batchFulfillmentEnabled && batchConfig === undefined,
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
  const currentBatch = batchConfig ?? headerBatch.data;
  const orderingAvailable = preview || websiteOrderingAvailable(restaurant);
  useEffect(() => { if (!orderingAvailable) setFulfillmentOpen(false); }, [orderingAvailable]);
  const lines = useCartStore((s) => s.lines),
    cartRestaurant = useCartStore((s) => s.restaurantId);
  const count =
    !preview && cartRestaurant === rid
      ? lines.reduce((total, line) => total + line.quantity, 0)
      : 0;
  const navRef = useRef<HTMLElement>(null),
    searchRef = useRef<HTMLDialogElement>(null),
    height = useElementHeight(navRef);
  const font = config?.typography?.site?.bodyFont || resolved?.fonts.body;
  useEffect(() => {
    if (font) ensureFont(font);
  }, [font]);
  useEffect(() => {
    let previous = window.scrollY;
    const scroll = () => {
      const next = window.scrollY;
      setScrolled(next > 20);
      setHidden(
        !restaurantLayout && header.scroll === "reveal" && next > height && next > previous + 2,
      );
      previous = next;
    };
    window.addEventListener("scroll", scroll, { passive: true });
    return () => window.removeEventListener("scroll", scroll);
  }, [header.scroll, height, restaurantLayout]);
  useEffect(() => {
    document.documentElement.style.setProperty("--website-header-height", `${height}px`);
    document.documentElement.style.setProperty(
      "--nav-sticky-h",
      restaurantLayout || header.scroll === "none" || hidden ? "0px" : `${height}px`,
    );
    return () => {
      document.documentElement.style.removeProperty("--nav-sticky-h");
      document.documentElement.style.removeProperty("--website-header-height");
    };
  }, [height, header.scroll, hidden, restaurantLayout]);
  useEffect(() => {
    const dialog = searchRef.current;
    if (searchOpen) dialog?.showModal();
    else dialog?.close();
    return () => dialog?.close();
  }, [searchOpen]);
  useEffect(() => {
    if (!searchOpen) return;
    let active = true;
    setLoadState("loading");
    fetchMenu(rid)
      .then((result) => {
        if (!active) return;
        const all = result.menus.flatMap((menu) => menu.items);
        setItems([...new Map(all.map((item) => [item.id, item])).values()]);
        setLoadState("ready");
      })
      .catch(() => {
        if (active) setLoadState("error");
      });
    return () => {
      active = false;
    };
  }, [searchOpen, rid, retry]);
  const colors = resolved?.theme.tokens.colors;
  const brand =
    resolved?.brandColorOverride ||
    colors?.accent ||
    config?.brandColor ||
    "#111111";
  const ink = colors?.ink || "#111111",
    pageBg = colors?.bg || "#ffffff";
  const sharedStyle = resolveSiteColorStyle({bg: pageBg, ink, accent: brand, surface: colors?.surface, ...config?.customPalette}, header.color_style);
  const legacyBase: Record<string, string[]> = {
    default: [pageBg, ink],
    light: ["#ffffff", "#111111"],
    dark: ["#111111", "#ffffff"],
    accent: [brand, contrastInk(brand)],
    surface: [colors?.surface || "#f5f5f5", ink],
    soft: [`color-mix(in srgb, ${brand} 10%, ${pageBg})`, ink],
  };
  const base = sharedStyle ? [sharedStyle.background, sharedStyle.paragraph] : legacyBase[header.color_style] || legacyBase.default;
  const bg = header.background;
  const background =
    bg.mode === "transparent"
      ? scrolled
        ? base[0]
        : "transparent"
      : bg.mode === "color"
        ? bg.color || base[0]
        : bg.mode === "gradient"
          ? `linear-gradient(${bg.angle}deg, ${bg.color || base[0]}, ${bg.end})`
          : bg.mode === "image" && bg.image
            ? `linear-gradient(rgb(0 0 0 / ${bg.overlay / 100}),rgb(0 0 0 / ${bg.overlay / 100})),url(${JSON.stringify(bg.image)}) center / cover`
            : base[0];
  const buttonColor = header.button.color || (header.button.style === "outline" ? sharedStyle?.outline_button : sharedStyle?.solid_button) ||
    ((header.color_style === 'accent' || header.color_style === 'dark') && contrastInk(brand) === contrastInk(base[0]) ? base[1] : brand);
  const customButtonText = header.button.color
    ? contrast(header.button.color)
    : contrastInk(buttonColor);
  const headerBackground = bg.mode === "image" && normalizeImageFraming(bg.framing) ? base[0] : background;
  const headerPosition = restaurantLayout || header.scroll === "none" ? "relative" : "sticky";
  const headerTheme = {
    "--header-brand": brand,
    "--header-brand-ink": contrastInk(brand),
    "--header-bg": base[0],
    "--header-ink": base[1],
    color: base[1],
    fontFamily: font ? `"${font}",sans-serif` : undefined,
  } as CSSProperties;
  const style = {
    ...headerTheme,
    background: mobileCatalogue ? `var(--catalogue-mobile-background, ${headerBackground})` : headerBackground,
    isolation: "isolate",
    color: mobileCatalogue ? `var(--catalogue-mobile-ink, ${base[1]})` : base[1],
    position: mobileCatalogue ? `var(--catalogue-mobile-position, ${headerPosition})` : headerPosition,
    transform: !restaurantLayout && hidden ? (mobileCatalogue ? "var(--catalogue-mobile-transform, translateY(-110%))" : "translateY(-110%)") : undefined,
  } as CSSProperties;
  const infoStyle = resolveSiteColorStyle({bg: pageBg, ink, accent: brand, surface: colors?.surface, ...config?.customPalette}, headerInformationColorStyle(header));
  const infoBackground = infoStyle?.background || base[0];
  const infoInk = infoStyle?.paragraph || base[1];
  const cover = bg.mode === "image" ? bg.image || restaurant.coverUrl : undefined;
  const coverStyle: CSSProperties = restaurantLayout ? {
    isolation: "isolate", position: "relative",
    background: cover && normalizeImageFraming(bg.framing) ? base[0] : cover ? `linear-gradient(to top, rgb(0 0 0 / ${Math.max(0.45, bg.overlay / 100)}), transparent), url(${JSON.stringify(cover)})` : base[0],
    backgroundSize: "cover",
    backgroundPosition: `${restaurant.coverFocalX ?? 50}% ${restaurant.coverFocalY ?? 50}%`,
    color: sharedStyle?.title || base[1],
  } : {};
  const logoImage = header.logo.image || (restaurantLayout || compactOrder ? restaurant.logoUrl : undefined);
  const logoHref = href(header.logo.link) || `/r/${slug}`;
  const logo = (
    <Link
      href={logoHref}
      target={header.logo.link.new_tab ? "_blank" : undefined}
      rel={header.logo.link.new_tab ? "noopener noreferrer" : undefined}
      data-header-element="logo"
      data-header-label={
        locale === "fr" ? "Logo" : locale === "he" ? "לוגו" : "Logo"
      }
      className="website-header-logo"
      data-logo-tone={campaignHeader ? "black" : undefined}
      style={{
        "--header-logo-size": `${header.logo.size}px`,
        background: restaurantLayout ? "#ffffff" : header.logo.custom_background
          ? header.logo.background
          : undefined,
      } as CSSProperties}
      aria-label={header.logo.text || restaurant.name}
      onClick={() => setMenuOpen(false)}
    >
      {header.logo.type === "image" && logoImage ? (
        <FramedImage native framing={header.logo.framing} width={header.logo.size} height={header.logo.size}
          src={logoImage}
          alt={header.logo.text || restaurant.name}
          style={{ height: header.logo.size }}
        />
      ) : (
        <span style={{ fontSize: Math.min(64, header.logo.size / 2) }}>
          {header.logo.text || restaurant.name}
        </span>
      )}
    </Link>
  );
  const loyaltyHref = usePublishedLoyaltyHref(restaurant, !preview);
  const loyaltyLink: HeaderLink | undefined = loyaltyHref
    ? { id: "foody-loyalty-card", label: t("loyaltyCardTitle"), target: { kind: "url", value: loyaltyHref } }
    : undefined;
  const navigationLinks = header.navigation.links.filter(link => href(link.target) || link.children?.some(child => href(child.target)));
  if (loyaltyLink && !navigationLinks.some(link => href(link.target) === loyaltyHref)) {
    navigationLinks.push(loyaltyLink);
  }
  const renderLink = (link: HeaderLink, mobile = false) => {
    const url = link === loyaltyLink ? loyaltyHref : href(link.target),
      children = link.children?.filter((child) => href(child.target));
    if (!url && !children?.length) return null;
    const anchor = url ? (
      <Link
        href={url}
        target={link.target.new_tab ? "_blank" : undefined}
        rel={link.target.new_tab ? "noopener noreferrer" : undefined}
        onClick={() => setMenuOpen(false)}
      >
        {link.label}
      </Link>
    ) : (
      <span>{link.label}</span>
    );
    return (
      <li key={link.id}>
        {children?.length ? (
          <details
            className={`website-header-submenu ${header.navigation.mode === "mega" && !mobile ? "is-mega" : ""}`}
          >
            <summary>
              {link.label}
              <ChevronDown width={14} height={14} />
            </summary>
            <ul>
              <li>{anchor}</li>
              {children.map((child) => renderLink(child, mobile))}
            </ul>
          </details>
        ) : (
          anchor
        )}
      </li>
    );
  };
  const nav = header.navigation.enabled ? (
    <HeaderNavigation links={navigationLinks} renderLink={renderLink} moreLabel={t("more")}
      label={t("navPrimary") || "Navigation"} uppercase={header.navigation.uppercase} color={header.navigation.color} />
  ) : <div className="website-header-links" />;
  const buttonHref = href(header.button.link);
  const button =
    header.button.enabled && buttonHref ? (
      <Link
        data-header-element="button"
        data-header-label={
          locale === "fr" ? "Bouton" : locale === "he" ? "כפתור" : "Button"
        }
        className="website-header-button"
        href={buttonHref}
        onClick={() => setMenuOpen(false)}
        target={header.button.link.new_tab ? "_blank" : undefined}
        rel={header.button.link.new_tab ? "noopener noreferrer" : undefined}
        style={{
          background:
            header.button.style === "filled" ? buttonColor : "transparent",
          color:
            header.button.style === "filled" ? customButtonText : buttonColor,
          borderColor: buttonColor,
          borderRadius:
            config?.typography?.site?.buttonShape === "square"
              ? 0
              : config?.typography?.site?.buttonShape === "rounded"
                ? 8
                : 999,
        }}
      >
        {header.button.text ||
          (locale === "fr"
            ? "Commander"
            : locale === "he"
              ? "להזמנה"
              : "Order Now")}
      </Link>
    ) : null;
  const cartParams = new URLSearchParams({ restaurantId: rid, orderType: selection.orderType });
  if (rules.canChooseTime && stored?.schedulingIntent && !preview) {
    cartParams.set("isScheduled", "true");
    cartParams.set("scheduledFor", stored.schedulingIntent.scheduledFor);
    cartParams.set("scheduledPickupWindowStart", stored.schedulingIntent.selectedSlot.start);
    cartParams.set("scheduledPickupWindowEnd", stored.schedulingIntent.selectedSlot.end);
  }
  const openCart = (event?: React.MouseEvent<HTMLElement>) => {
    if (preview) return;
    event?.currentTarget.focus({ preventScroll: true });
    cart.setOpen(false);
    if (onCart) onCart();
    else {
      const href = `/order/cart?${cartParams.toString()}`;
      if (!openLocalCart?.(href)) router.push(href, { scroll: false });
    }
  };
  const openFulfillment = () => {
    if (orderingAvailable && rules.canChooseOnMenu) { if (onFulfillment) onFulfillment(); else setFulfillmentOpen(true); }
  };
  const results = items.filter((item) =>
    item.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
  );
  const labels =
    locale === "fr"
      ? {
          search: "Rechercher",
          cart: "Panier",
          close: "Fermer",
          empty: "Aucun article trouvé",
          loading: "Chargement…",
          error: "Impossible de charger les articles.",
          retry: "Réessayer",
        }
      : locale === "he"
        ? {
            search: "חיפוש",
            cart: "סל קניות",
            close: "סגירה",
            empty: "לא נמצאו פריטים",
            loading: "טוען…",
            error: "לא ניתן לטעון פריטים.",
            retry: "ניסיון חוזר",
          }
        : {
            search: "Search",
            cart: "Cart",
            close: "Close",
            empty: "No items found",
            loading: "Loading…",
            error: "Unable to load items.",
            retry: "Try again",
          };
  const serviceContent = (fulfillmentContent || ((restaurantLayout || header.fulfillment.enabled) && !hideFulfillment && (restaurant.pickupEnabled || restaurant.deliveryEnabled))) ? (
      fulfillmentContent || <WebsiteServiceBar
        location={selection.orderType === "delivery"
          ? selection.address ? `${copy.deliveryTo} ${selection.address}${selection.addressSelection?.city ? `, ${selection.addressSelection.city}` : ""}` : copy.delivery
          : `${copy.pickupAt} ${restaurant.address || restaurant.name}`}
        locationLabel={copy.change}
        infoLabel={copy.info}
        time={restaurant.batchFulfillmentEnabled
          ? headerBatch.isError ? (locale === "fr" ? "Disponibilités indisponibles" : locale === "he" ? "פרטי הזמינות אינם זמינים" : "Availability unavailable")
            : currentBatch?.enabled ? `${t("preOrder")} · ${formatBatchStatusInline(currentBatch, locale, t("opensAt"))}` : t("preOrder")
          : rules.canChooseTime && stored?.schedulingIntent && !preview ? [formatDateLabel(stored.schedulingIntent.scheduledFor, locale), selection.orderType === "delivery" && config?.checkoutConfig?.delivery?.date_only ? undefined : stored.schedulingIntent.selectedSlot.start].filter(Boolean).join(" · ") : undefined}
        onLocation={orderingAvailable && rules.canChooseOnMenu && rules.canChooseLocation ? openFulfillment : undefined}
        onInfo={() => setInfoOpen(true)}
      />
    ) : null;
  const detachService = !!serviceContent && (restaurantLayout
    ? restaurantShowsControls && serviceScroll === "sticky"
    : serviceScroll === "sticky" || (serviceScroll === "none" && header.scroll !== "none"));
  const headerService = restaurantLayout ? (
    <WebsiteRestaurantInfo restaurant={{...restaurant, websiteConfig: config}} settings={header.restaurant} orderType={selection.orderType} batchConfig={batchConfig} style={{
      background: infoBackground, color: infoInk,
      "--fulfillment-background": `color-mix(in srgb, ${infoInk} 10%, ${infoBackground})`,
    } as CSSProperties}>{serviceContent}</WebsiteRestaurantInfo>
  ) : serviceContent && (
    <div className="website-header-fulfillment" data-header-element="fulfillment"
      data-header-label={copy.change} data-color-style={headerInformationColorStyle(header)}
      style={{
        color: infoInk,
        "--fulfillment-background": header.restaurant.info_color_style === "default"
          ? `color-mix(in srgb, ${infoInk} 10%, ${infoBackground})` : infoBackground,
      } as CSSProperties}>
      {serviceContent}
    </div>
  );
  return (
    <>
      <header
        ref={navRef}
        dir={direction}
        className="website-header"
        data-layout={compactOrder ? "centered" : header.layout}
        data-template={compactOrder ? "order" : campaignHeader ? "pink-coffee" : undefined}
        data-mobile-catalogue={mobileCatalogue ? true : undefined}
        data-editor-region="header"
        data-editor-label="Header"
        style={restaurantLayout ? {...style, background: base[0]} : style}
      >
        {boutique ? (
          <div className="boutique-heading">
            <button type="button" className="boutique-brand" style={{ color: sharedStyle?.title }}
              aria-haspopup="dialog" aria-expanded={menuOpen}
              aria-label={`${header.logo.text || restaurant.name} · ${t("navPrimary")}`} onClick={() => setMenuOpen(true)}>
              {header.logo.text || restaurant.name}
            </button>
            {showCart && <button type="button" className="boutique-bag" data-commerce-cart onClick={openCart}
              style={{ color: header.icons.color || undefined }}
              aria-label={`${labels.cart} · ${count}`} aria-haspopup="dialog">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
                strokeLinecap="round" strokeLinejoin="round"><path d="M4 8h16l1 13H3L4 8Zm4 1V6a4 4 0 0 1 8 0v3" /></svg>
              {count > 0 && <span>{count}</span>}
            </button>}
          </div>
        ) : <div className={restaurantLayout ? "website-restaurant-cover" : undefined} data-height={header.restaurant.height} style={coverStyle}>
        {restaurantLayout && cover ? <FramedBackground src={cover} framing={bg.framing} overlay={`linear-gradient(to top, rgb(0 0 0 / ${Math.max(0.45, bg.overlay / 100)}), transparent)`} /> : bg.mode === "image" && bg.image ? <FramedBackground src={bg.image} framing={bg.framing} overlay={`linear-gradient(rgb(0 0 0 / ${bg.overlay / 100}),rgb(0 0 0 / ${bg.overlay / 100}))`} /> : null}
        <div className="website-header-inner">
          {mobileCatalogue?.heading}
          <button
            className="website-header-menu"
            aria-label={t("navPrimary") || "Menu"}
            aria-haspopup="dialog"
            aria-expanded={menuOpen}
            data-header-element="navigation"
            onClick={() => setMenuOpen(true)}
          >
            {header.navigation.hamburger_style === "staggered" ? (
              <svg
                data-menu-icon="staggered"
                aria-hidden="true"
                focusable="false"
                width={header.navigation.hamburger_size}
                height={header.navigation.hamburger_size}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={header.navigation.hamburger_stroke}
                strokeLinecap="round"
              >
                <path d="M3 6h13M3 12h18M3 18h9" />
              </svg>
            ) : (
              <Menu width={header.navigation.hamburger_size} height={header.navigation.hamburger_size} strokeWidth={header.navigation.hamburger_stroke} />
            )}
            {(compactOrder || campaignHeader) && <span>{locale === "he" ? "תפריט" : "Menu"}</span>}
          </button>
          {!restaurantLayout && logo}
          {!compactOrder && !restaurantLayout && !campaignHeader && nav}
          <div className="website-header-actions">
            {!compactOrder && hasOrderMenuActions && !restaurantLayout && !campaignHeader && (
              <button type="button" className="website-order-desktop-menu" aria-label={t("navPrimary") || "Menu"}
                aria-haspopup="dialog" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}><Menu width={24} height={24} /></button>
            )}
            {!compactOrder && !restaurantLayout && button}
            {(showSearch || showCart) && <div
              data-header-element="icons"
              data-header-label={
                locale === "fr" ? "Icônes" : locale === "he" ? "סמלים" : "Icons"
              }
              className="website-header-icons"
              style={{ color: restaurantLayout ? undefined : header.icons.color || undefined }}
            >
              {showSearch && (
                <button
                  aria-label={labels.search}
                  onClick={() => setSearchOpen(true)}
                >
                  <Search width={22} height={22} />
                </button>
              )}
              {showCart && (
                <button data-commerce-cart aria-label={labels.cart} onClick={openCart}
                  aria-haspopup="dialog" aria-expanded={cart.open}
                  onPointerEnter={cart.enterTrigger} onPointerLeave={cart.scheduleClose}>
                  <ShoppingCart width={22} height={22} />
                  {count > 0 && (
                    <span className="website-header-count">{count}</span>
                  )}
                </button>
              )}
            </div>}
          </div>
        </div>
        {restaurantLayout && <div className="website-restaurant-brand">
          {header.logo.type === "image" && logoImage && logo}
          {header.restaurant.show_name && <h1 data-restaurant-identity>{header.logo.text || restaurant.name}</h1>}
        </div>}
        </div>}
        {!header.navigation.enabled && loyaltyHref && (
          <Link href={loyaltyHref} data-loyalty-entry className="flex min-h-11 items-center justify-center gap-2 bg-[var(--surface)] px-4 text-sm font-semibold text-[var(--text)] underline underline-offset-4">
            {t("loyaltyMyCard")}
          </Link>
        )}
        {!detachService && headerService}
      </header>
      {detachService && (
        <WebsiteFulfillmentRegion sticky={serviceScroll === "sticky"} className="website-header-service"
          data-layout={header.layout} data-editor-region="header" data-editor-label="Header"
          style={{
            ...headerTheme,
            background: serviceScroll === "sticky" && bg.mode === "transparent" ? base[0] : headerBackground,
          }}>
          {headerService}
        </WebsiteFulfillmentRegion>
      )}
      <HeaderMenuDialog
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        order={compactOrder}
        catalogue={mobileCatalogue ? { ...mobileCatalogue, brand: logo } : undefined}
        style={{ background: base[0], color: base[1], "--header-brand": brand, "--header-brand-ink": contrastInk(brand) } as CSSProperties}
      >
        <nav style={roleTextStyle(
          "navigation",
          compactOrder ? "clamp(1.25rem, 2.2vw, 1.875rem)" : "1rem",
          "body",
          compactOrder ? 700 : 500,
          header.navigation.uppercase ? "uppercase" : "none",
          header.navigation.color || "currentColor",
        )}>
          <ul>
            {header.navigation.enabled &&
              navigationLinks.map((link) => renderLink(link, true))}
          </ul>
        </nav>
        {menuOpen && <MobileInstallEntry restaurant={restaurant} placement="menu" />}
        {button}
        {(hasOrderMenuActions || (mobileCatalogue && (showSearch || showCart))) && <div className={`website-order-menu-actions${hasOrderMenuActions ? "" : " website-catalogue-drawer-only"}`}>
          {orderActions?.menu}
          {searchInMenu && <button type="button" onClick={() => { setMenuOpen(false); setSearchOpen(true); }}>{labels.search}</button>}
          {mobileCatalogue && showSearch && <button type="button" className="website-catalogue-drawer-only" onClick={() => { setMenuOpen(false); setSearchOpen(true); }}>{labels.search}</button>}
          {mobileCatalogue && showCart && <button type="button" className="website-catalogue-drawer-only" onClick={() => { setMenuOpen(false); openCart(); }}>{labels.cart}</button>}
          {orderActions?.onInfo && <button type="button" onClick={() => { setMenuOpen(false); orderActions.onInfo?.(); }}>{copy.info}</button>}
        </div>}
      </HeaderMenuDialog>
      <dialog
        ref={searchRef}
        className="website-header-search-dialog"
        style={{ background: pageBg, color: ink }}
        dir={direction}
        onCancel={() => setSearchOpen(false)}
        aria-label={labels.search}
      >
        <div className="website-header-search-top">
          <Search width={24} height={24} />
          <input
            autoFocus
            type="search"
            aria-label={labels.search}
            placeholder={labels.search}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button
            aria-label={labels.close}
            onClick={() => setSearchOpen(false)}
          >
            <X width={24} height={24} />
          </button>
        </div>
        {loadState === "loading" ? (
          <p role="status">{labels.loading}</p>
        ) : loadState === "error" ? (
          <p role="alert">
            {labels.error}{" "}
            <button onClick={() => setRetry(retry + 1)}>{labels.retry}</button>
          </p>
        ) : (
          <ul>
            {results.map((item) => (
              <li key={item.id}>
                <Link
                  href={`/r/${slug}${order}?item=${encodeURIComponent(item.id)}`}
                  onClick={() => setSearchOpen(false)}
                >
                  {item.name}
                  <span>{money(item.price)}</span>
                </Link>
              </li>
            ))}
            {results.length === 0 && <p>{labels.empty}</p>}
          </ul>
        )}
      </dialog>
      {!onCart && (
        <CartDrawer
          websiteMode
          cartInteraction={cart}
          restaurantId={rid}
          isolatePreview
          open={cart.open}
          onClose={() => cart.setOpen(false)}
          currency={restaurant.currency || "ILS"}
          previewMode={preview}
          orderType={selection.orderType}
          minimumOrderDelivery={restaurant.minimumOrderDelivery ?? 0}
          onCheckout={openCart}
        />
      )}
      {!onFulfillment && (
        <WebsiteFulfillmentDialog
          preview={preview}
          accountAccess={!preview}
          open={fulfillmentOpen && orderingAvailable && rules.canChooseOnMenu}
          restaurant={{...restaurant, websiteConfig: config}}
          design={normalizeWebsiteOrder({})}
          selection={selection}
          cartItems={cartRestaurant === rid ? fulfillmentItemsFromCart(lines) : []}
          onClose={() => setFulfillmentOpen(false)}
          onInfo={() => {
            setFulfillmentOpen(false);
            setInfoOpen(true);
          }}
          onConfirm={(value) =>
            preview ? setPreviewSelection(value) : select(rid, value)
          }
        />
      )}
      {infoOpen && (
        <InfoScreen
          open
          restaurant={restaurant}
          orderType={selection.orderType}
          onClose={() => setInfoOpen(false)}
        />
      )}
    </>
  );
}
function contrast(hex: string) {
  let c = hex.slice(1);
  if (c.length === 3)
    c = c
      .split("")
      .map((x) => x + x)
      .join("");
  return 0.299 * parseInt(c.slice(0, 2), 16) +
    0.587 * parseInt(c.slice(2, 4), 16) +
    0.114 * parseInt(c.slice(4, 6), 16) >
    160
    ? "#111111"
    : "#ffffff";
}
