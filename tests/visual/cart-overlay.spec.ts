import { createServer, type Server } from "node:http";
import { expect, test, type Page } from "@playwright/test";

let api: Server;
let unavailable = false;
let storyCatalogue = false;
const item = { id: "1", name: "Demo sandwich", price: 12, groupId: "1", available: true };
const pagePalette = { mode: "light", bg: "#264653", ink: "#FFFFFF", accent: "#E9C46A", surface: "#386573" };
const sourcePage = {
  id: 1, restaurant_id: 9001, slug: "order", title: "Menu", type: "order",
  sort_order: 0, nav_visible: true, is_default: true, is_homepage: true,
  seo: {}, sections: [], settings: { menu_ids: [1] },
  appearance_overrides: { foody_renderer_version: 1, theme_id: "custom", custom_palette: pagePalette, website_order: { layout: "rows", show_search: true, show_fulfillment: false, prompt_on_entry: false } },
  created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
};
const contentPage = { ...sourcePage, id: 2, slug: "about", title: "About", type: "content",
  is_default: false, is_homepage: false, settings: {},
  appearance_overrides: { foody_renderer_version: 1, theme_id: "custom", custom_palette: { ...pagePalette, bg: "#375F41" } },
};
const menuPage = { ...sourcePage, id: 3, slug: "menu", is_default: false, is_homepage: false };
const storyPage = { ...contentPage, id: 4, slug: "reels-demo", title: "Stories", type: "landing", is_homepage: true,
  sections: [{
    id: 41, restaurant_id: 9001, section_type: "video", page: "reels-demo", sort_order: 0, is_visible: true, layout: "carousel",
    created_at: sourcePage.created_at, updated_at: sourcePage.updated_at,
    settings: { web_story_player: true },
    content: { reels: [
      { id: "plain", title: "Sandwich story", video_url: "http://localhost:3141/install-ios.mp4", cta_link: "/order?item=1", cta_text: "Order", source_url: "https://www.instagram.com/reel/fixture/" },
      { id: "custom", title: "Custom sandwich story", video_url: "http://localhost:3141/install-ios.mp4", cta_link: "/order?item=25", cta_text: "Order" },
    ] },
  }],
};
const configurableItem = {
  id: 25, name: "Story sandwich", price: 12, is_active: true, allow_notes: false,
  option_sets: [{ id: 251, name: "Size", selection_role: "price", options: [
    { id: 252, name: "Regular", price: 12 }, { id: 253, name: "Large", price: 15 },
  ] }],
  modifier_sets: [{ id: 254, name: "Dressing", min_selections: 1, max_selections: 1, is_required: true,
    modifiers: [{ id: 255, name: "Lemon dressing", price_delta: 3 }] }],
};

test.beforeAll(async () => {
  api = createServer((request, response) => {
    response.setHeader("Content-Type", "application/json");
    response.setHeader("Access-Control-Allow-Origin", "*");
    response.setHeader("Access-Control-Allow-Headers", "content-type");
    const path = new URL(request.url!, "http://127.0.0.1:43219").pathname;
    const orderPage = storyCatalogue ? {
      ...sourcePage, is_homepage: false,
      appearance_overrides: { ...sourcePage.appearance_overrides,
        website_order: { ...sourcePage.appearance_overrides.website_order, choose_before_menu: true },
      },
    } : sourcePage;
    let body: unknown = {};
    if (/\/restaurants\/(9001|synthetic)$/.test(path)) body = { restaurant: {
      id: 9001, slug: "synthetic", name: "Demo bakery", address: "31 Main Street",
      currency: "ILS", timezone: "Asia/Jerusalem", pickup_enabled: true, delivery_enabled: true,
      website_config: { theme_id: "custom", custom_palette: { ...pagePalette, bg: "#F4A261", accent: "#123456" }, nav_layout: { header: { version: 1, icons: { cart: true, search: false } } }, checkout_config: { lock_order_type: !storyCatalogue } },
    } };
    else if (path.endsWith("/website-pages")) body = { pages: [orderPage, contentPage, menuPage, ...(storyCatalogue ? [storyPage] : [])] };
    else if (path.endsWith("/website-pages/about")) body = { page: contentPage };
    else if (path.endsWith("/website-pages/reels-demo")) body = { page: storyPage };
    else if (path.endsWith("/website-pages/menu")) body = { page: menuPage };
    else if (path.includes("/website-pages/")) body = { page: orderPage };
    else if (path.endsWith("/menu")) body = { currency: "ILS", menus: [{ id: 1, name: "Menu", groups: [
      { id: 1, name: "Sandwiches", items: [
        ...Array.from({ length: 24 }, (_, index) => ({ id: index + 1, name: `Demo sandwich ${index + 1}`, price: 12, group_id: 1, is_active: true, availability_state: unavailable ? "sold_out" : "in_stock", buildable_count: unavailable ? 0 : 50 })),
        ...(storyCatalogue ? [configurableItem] : []),
      ] },
    ] }] };
    else if (path.endsWith("/address-autocomplete/config")) body = { enabled: false, available: false };
    else if (path.endsWith("/delivery/check")) body = { deliverable: true, resolved: true, delivery_fee: 0 };
    else if (path.includes("customer")) { response.statusCode = 401; }
    response.end(JSON.stringify(body));
  });
  await new Promise<void>(resolve => api.listen(43219, "127.0.0.1", resolve));
});

async function recordThemeFrames(page: Page) {
  await page.addInitScript(() => {
    const state = window as typeof window & { themeFrames: string[] };
    state.themeFrames = [];
    function sample() {
      const surface = document.querySelector(".commerce-surface, .website-order-menu");
      if (surface && surface.getClientRects().length) {
        const root = document.documentElement;
        const style = getComputedStyle(root);
        const value = [root.getAttribute("data-theme"), style.getPropertyValue("--bg-page").trim(), style.getPropertyValue("--brand").trim()].join("|");
        if (state.themeFrames.at(-1) !== value) state.themeFrames.push(value);
      }
      requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
  });
}

async function expectOnlyRestaurantFrames(page: Page) {
  const frames = await page.evaluate(() => (window as typeof window & { themeFrames: string[] }).themeFrames);
  expect(frames).toEqual([`custom|${pagePalette.bg}|${pagePalette.accent}`]);
}

for (const route of ["/r/synthetic/order", "/order/cart?restaurantId=9001&pageSlug=order", "/order/checkout?restaurantId=9001&pageSlug=order"]) {
  test(`restaurant theme is present before hydration on ${route}`, async ({ page }) => {
    unavailable = false;
    await page.addInitScript(({ item }) => {
      localStorage.setItem("foody-locale", "en");
      localStorage.setItem("foody-cart", JSON.stringify({ version: 1, state: { restaurantId: "9001", currency: "ILS", lines: [{ id: "demo-line", item, quantity: 2 }] } }));
    }, { item });
    await recordThemeFrames(page);
    // Leave the server HTML visible while React's bundles are still downloading.
    let release!: () => void;
    const scripts = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/_next/static/chunks/**", async request => { await scripts; await request.continue(); });
    await page.route("**/api/v1/public/restaurants/**", async request => { await new Promise(resolve => setTimeout(resolve, 600)); await request.continue(); });
    try {
      await page.goto(route, { waitUntil: "commit" });
      await expect(page.locator("html")).toHaveAttribute("data-theme", "custom");
      await expect(page.locator("script[data-restaurant-theme]").last()).toBeAttached();
      await page.waitForTimeout(200);
      // This asserts the page palette, which differs from its site's base palette.
      expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--bg-page").trim())).toBe(pagePalette.bg);
    } finally {
      release();
    }
    await expect(page.locator(".commerce-surface, .website-order-menu").first()).toBeVisible();
    await page.waitForTimeout(900);
    await expectOnlyRestaurantFrames(page);
  });
}

test("an expired ready group explains why the cart cannot continue", async ({ page }) => {
  unavailable = false;
  const ready = { ...item, preparedFor: "2030-10-11" };
  await page.addInitScript(item => {
    localStorage.setItem("foody-locale", "en");
    localStorage.setItem("foody-cart", JSON.stringify({
      version: 1, state: { restaurantId: "9001", currency: "ILS", lines: [{ id: "ready", item, quantity: 1 }] },
    }));
  }, ready);
  // The fresh menu still sells the article, but no longer offers the ready date.
  await page.goto("/order/cart?restaurantId=9001&pageSlug=order&orderType=pickup");
  const action = page.locator(".commerce-cart-action");
  await expect(action.getByRole("alert")).toContainText("Choose its original date and service or remove it");
  await expect(action.getByRole("button")).toBeDisabled();
});

test("the page palette stays stable through menu, cart, checkout and browser history", async ({ page }) => {
  await recordThemeFrames(page);
  await openMenu(page, "en");
  await page.locator("[data-commerce-cart]").click();
  const cart = page.locator("dialog.commerce-cart-overlay[open]");
  await expect(cart).toBeVisible();
  await cart.locator(".commerce-cart-action button").click();
  await expect(page.locator(".commerce-checkout-columns")).toBeVisible();
  await page.goBack();
  await expect(cart).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(cart).toHaveCount(0);
  await page.waitForTimeout(200);
  await expectOnlyRestaurantFrames(page);
});

test.afterAll(async () => {
  api.closeAllConnections();
  await new Promise<void>((resolve, reject) => api.close(error => error ? reject(error) : resolve()));
});

test("home stories and cart continuation open the menu before choosing a service", async ({ page }) => {
  storyCatalogue = true;
  unavailable = false;
  try {
    await page.setViewportSize({ width: 390, height: 720 });
    await page.addInitScript(() => localStorage.setItem("foody-locale", "en"));
    const route = "/r/synthetic";
    await page.goto(route);
    const readLines = () => page.evaluate(() => {
      const state = JSON.parse(localStorage.getItem("foody-cart") ?? "{}").state;
      return state?.lines.map((line: { item: { id: string }; selectedVariantId?: number; modifiers?: { id: string }[] }) =>
        [line.item.id, line.selectedVariantId ?? null, line.modifiers?.[0]?.id ?? null]);
    });
    const first = page.getByRole("dialog", { name: "Sandwich story", exact: true });
    await page.getByRole("button", { name: "Sandwich story", exact: true }).click();
    await expect(first.getByRole("link", { name: "View on Instagram" })).toHaveCount(0);
    await first.getByRole("button", { name: "Add to cart", exact: true }).click();
    const menu = page.locator(".website-order-menu");
    const cart = page.locator("dialog.commerce-cart-overlay[open]");
    await expect.poll(readLines).toEqual([["1", null, null]]);
    await expect(menu).toBeVisible();
    await expect(page).toHaveURL(/\/r\/synthetic\/order\?browse=1$/);
    await expect(page.locator(".website-catalogue-mode button")).toHaveText("Choose pickup or delivery");

    await page.goto(route);
    await page.locator("[data-commerce-cart]").click();
    await expect(cart).toBeVisible();
    await cart.getByRole("link", { name: "Continue shopping", exact: true }).click();
    await expect(menu).toBeVisible();
    await expect(page.locator(".website-order-entry")).toHaveCount(0);
    await expect(page.locator(".website-cart-dock .website-cart-count")).toContainText("1");

    await page.goto(route);
    await page.getByRole("button", { name: "Custom sandwich story", exact: true }).click();
    const story = page.getByRole("dialog", { name: "Custom sandwich story", exact: true });
    await story.getByRole("button", { name: "Choose options" }).click();
    const sheet = page.getByRole("dialog", { name: "Story sandwich", exact: true });
    const submit = sheet.locator('[data-item-part="add"]');
    await expect(submit).toBeDisabled();
    await sheet.getByText("Large", { exact: true }).click();
    await sheet.getByText("Lemon dressing", { exact: true }).click();
    await expect(submit).toContainText("₪18.00");
    await expect(story.locator("video")).toHaveJSProperty("paused", true);
    await submit.click();
    await expect(sheet).toBeHidden();
    await expect(story).toHaveCount(0);
    await expect(menu).toBeVisible();
    await expect.poll(readLines).toEqual([["1", null, null], ["25", 253, "255"]]);
    await page.locator(".website-cart-dock button").click();
    await expect(cart).toBeVisible();
    const action = cart.locator(".commerce-cart-action button");
    await expect(action).toHaveText("Choose pickup or delivery");
    await action.click();
    const service = cart.locator(".website-fulfillment-dialog[open]");
    await expect(service.getByRole("tab", { name: "Delivery" })).toBeVisible();
    await service.getByRole("button", { name: "Confirm pickup" }).click();
    await expect(action).toContainText("Continue to payment");
    await cart.getByRole("link", { name: "Continue shopping", exact: true }).click();
    await expect(menu).toBeVisible();
    await expect(page.locator(".website-catalogue-mode button")).toHaveText("Pickup");
    await expect(page.locator(".website-cart-dock .website-cart-count")).toContainText("2");
  } finally {
    storyCatalogue = false;
  }
});

async function openMenu(page: Page, locale: string, pageSlug = "order", orderType: "pickup" | "delivery" = "pickup") {
  unavailable = false;
  await page.addInitScript(({ item, locale }) => {
    localStorage.setItem("foody-locale", locale);
    localStorage.setItem("foody-cart", JSON.stringify({ version: 1, state: { restaurantId: "9001", currency: "ILS", lines: [{ id: "demo-line", item, quantity: 2 }] } }));
  }, { item, locale });
  await page.route("**/api/customer-auth/**", route => route.fulfill({ status: 401, json: {} }));
  await page.route("**/api/customer-api/**", route => route.fulfill({ status: 401, json: {} }));
  // Public restaurant settings use this same-origin proxy in the browser.
  await page.route("**/api/customer-api/restaurants/*", route => route.continue());
  await page.goto(`/r/synthetic/${pageSlug}?type=${orderType}`);
  await expect(page.locator(".website-order-menu:visible")).toBeVisible();
  await expect(page.locator(".website-cart-dock button:visible")).toBeVisible();
}

test("cart opens immediately while server navigation and public API requests are held", async ({ page }) => {
  await openMenu(page, "en");
  let release!: () => void;
  const network = new Promise<void>(resolve => { release = resolve; });
  let serverNavigations = 0;
  let heldPublicRequests = 0;
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const navigation = request.headers().rsc === "1" || url.searchParams.has("_rsc");
    if (navigation || url.pathname.startsWith("/api/v1/public/")) {
      if (navigation) serverNavigations++;
      else heldPublicRequests++;
      await network;
      await route.continue();
    } else await route.fallback();
  });
  await page.evaluate(() => {
    const state = window as typeof window & { cartOpeningMs?: number };
    document.addEventListener("click", event => {
      if (!(event.target instanceof Element) || !event.target.closest(".website-cart-dock button")) return;
      const start = performance.now();
      const sample = () => {
        if (document.querySelector("dialog.commerce-cart-overlay[open]")) state.cartOpeningMs = performance.now() - start;
        else requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    }, { capture: true, once: true });
  });
  const cart = page.locator("dialog.commerce-cart-overlay[open]");
  try {
    await page.locator(".website-cart-dock button").click();
    await expect(cart).toBeVisible();
    await expect(cart.locator(".commerce-item")).toHaveCount(1);
    await page.waitForFunction(() => typeof (window as typeof window & { cartOpeningMs?: number }).cartOpeningMs === "number");
    const milliseconds = await page.evaluate(() => (window as typeof window & { cartOpeningMs: number }).cartOpeningMs);
    expect(milliseconds).toBeLessThan(250);
    await expect.poll(() => heldPublicRequests).toBeGreaterThan(0);
    expect(serverNavigations).toBe(0);
    await page.keyboard.press("Escape");
    await expect(cart).toHaveCount(0);
    await page.goForward();
    await expect(cart).toBeVisible();
    await page.goBack();
    await expect(cart).toHaveCount(0);
    expect(serverNavigations).toBe(0);
    console.log(JSON.stringify({ cartOpeningMs: Math.round(milliseconds), serverNavigations }));
  } finally { release(); }
});

for (const width of [390, 1280]) {
  test(`repeated cart activation cannot trap continue shopping · ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await openMenu(page, "fr");
    const trigger = page.locator(".website-cart-dock button:visible");
    const historyLength = await page.evaluate(() => history.length);
    // Both activations can arrive before Next commits its pathname transition.
    await trigger.evaluate(element => {
      (element as HTMLButtonElement).click();
      (element as HTMLButtonElement).click();
    });
    const cart = page.locator("dialog.commerce-cart-overlay[open]");
    await expect(cart).toBeVisible();
    await cart.getByRole("link", { name: "Continuer mes achats", exact: true }).click();
    await expect(cart).toHaveCount(0);
    await expect(page).toHaveURL(/\/r\/synthetic\/order\?type=pickup$/);
    expect(await page.evaluate(() => history.length)).toBe(historyLength + 1);
    await page.goForward();
    await expect(cart).toBeVisible();
    await cart.getByRole("link", { name: "Continuer mes achats", exact: true }).click();
    await expect(cart).toHaveCount(0);
  });
}

test("the header cart inherits its order page and restores a content page's own theme", async ({ page }) => {
  await openMenu(page, "en");
  await page.goto("/r/synthetic/about");
  await expect(page.locator('[data-page-slug="about"]')).toBeVisible();
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--bg-page").trim())).toBe("#375F41");
  await page.locator("[data-commerce-cart]").click();
  const cart = page.locator("dialog.commerce-cart-overlay[open]");
  await expect(cart).toBeVisible();
  await expect(page).toHaveURL(/pageSlug=order/);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--bg-page").trim())).toBe(pagePalette.bg);
  await page.keyboard.press("Escape");
  await expect(cart).toHaveCount(0);
  await expect(page).toHaveURL(/\/about$/);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--bg-page").trim())).toBe("#375F41");
  await page.locator("[data-commerce-cart]").click();
  await expect(cart).toBeVisible();
  await cart.locator(".commerce-header a").first().click();
  await expect(page).toHaveURL(/\/r\/synthetic\/order\?type=pickup&browse=1$/);
  await expect(page.locator(".website-order-menu:visible")).toBeVisible();
});

test("checkout deep links without a page slug open their local cart and restore checkout", async ({ page }) => {
  await openMenu(page, "en");
  await page.goto("/order/checkout?restaurantId=9001&orderType=pickup");
  await expect(page.locator(".commerce-checkout-columns")).toBeVisible();
  await page.locator('.commerce-header a[href^="/order/cart"]').click();
  const cart = page.locator("dialog.commerce-cart-overlay[open]");
  await expect(cart).toBeVisible();
  await expect(page).toHaveURL(/pageSlug=order/);
  await page.keyboard.press("Escape");
  await expect(cart).toHaveCount(0);
  await expect(page).toHaveURL(/\/order\/checkout\?restaurantId=9001&orderType=pickup$/);
  await page.locator('.commerce-header a[href^="/order/cart"]').click();
  await expect(cart).toBeVisible();
  await cart.locator(".commerce-header a").first().click();
  await expect(page).toHaveURL(/\/r\/synthetic\/order\?type=pickup&browse=1$/);
  await expect(page.locator(".website-order-menu:visible")).toBeVisible();
});

for (const [locale, width] of [["fr", 1280], ["fr", 390], ["he", 320]] as const) {
  test(`continue shopping from checkout returns to the menu · ${locale} · ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await openMenu(page, locale, "menu");
    await page.locator("[data-commerce-cart]").click();
    const cart = page.locator("dialog.commerce-cart-overlay[open]");
    await expect(cart).toBeVisible();
    await cart.locator(".commerce-cart-action button").click();
    await expect(page.locator(".commerce-checkout-columns")).toBeVisible();
    await page.locator('.commerce-header a[href^="/order/cart"]').click();
    await expect(cart).toBeVisible();
    await cart.locator(".commerce-quantity").last().click();
    await cart.locator(".commerce-header a").first().click();
    await expect(cart).toHaveCount(0);
    await expect(page).toHaveURL(/\/r\/synthetic\/menu\?type=pickup&browse=1$/);
    await expect(page.locator(".website-order-menu")).toBeVisible();
    await expect(page.locator(".commerce-checkout-columns")).toHaveCount(0);
    expect(await page.evaluate(() => document.body.style.overflow)).toBe("");
    // The reviewed cart survives leaving checkout and remains usable.
    await page.locator("[data-commerce-cart]").click();
    await expect(cart).toBeVisible();
    await expect(cart.locator(".commerce-totals")).toContainText("36.00");
  });
}

test("adding items and the restaurant logo return from checkout to its source menu", async ({ page }) => {
  await openMenu(page, "en");
  const checkout = "/order/checkout?restaurantId=9001&orderType=pickup&pageSlug=menu";
  for (const action of ["add-items", "cart-logo", "checkout-logo", "edit-order"]) {
    await page.goto(checkout);
    await expect(page.locator(".commerce-checkout-columns")).toBeVisible();
    if (action === "checkout-logo") await page.locator(".commerce-logo").click();
    else {
      if (action === "edit-order") {
        await page.locator(".commerce-order-details summary").click();
        await page.getByRole("link", { name: "Edit Order", exact: true }).click();
      } else await page.locator('.commerce-header a[href^="/order/cart"]').click();
      const cart = page.locator("dialog.commerce-cart-overlay[open]");
      await expect(cart).toBeVisible();
      await cart.locator(action === "add-items" ? "a.commerce-secondary" : action === "edit-order" ? ".commerce-header a:first-child" : ".commerce-logo").click();
    }
    await expect(page).toHaveURL(/\/r\/synthetic\/menu\?type=pickup&browse=1$/);
    await expect(page.locator(".website-order-menu")).toBeVisible();
    await expect(page.locator(".website-fulfillment-dialog[open], .website-order-entry")).toHaveCount(0);
    await expect(page.locator("dialog.commerce-cart-overlay[open]")).toHaveCount(0);
    await expect(page.locator(".commerce-checkout-columns")).toHaveCount(0);
  }
});

for (const [locale, width] of [["en", 1280], ["fr", 390], ["he", 320]] as const) {
  test(`cart preserves menu, scroll and history · ${locale} · ${width}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 850 });
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await openMenu(page, locale);
    const search = page.locator(".website-order-menu input[type=search]");
    await search.fill("sandwich 1");
    await expect(page.locator(".website-order-item")).toHaveCount(11);
    await page.evaluate(() => {
      document.querySelector(".website-order-menu")!.setAttribute("data-preserved", "yes");
      window.scrollTo({ top: 600, behavior: "instant" });
    });
    const originalScroll = await page.evaluate(() => scrollY);
    const originalTheme = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--bg-page"));
    // The fixed menu cart action is reachable without scrolling back to the header.
    const trigger = page.locator(".website-cart-dock button:visible");
    await trigger.click();
    await expect(page).toHaveURL(/\/order\/cart\?/, { timeout: 30_000 });
    expect(errors).toEqual([]);
    const cart = page.locator("dialog.commerce-cart-overlay[open]");
    await expect(cart).toBeVisible();
    await expect(page).toHaveURL(/\/order\/cart\?/);
    await expect(page.locator(".website-order-menu")).toHaveAttribute("data-preserved", "yes");
    await expect(cart.locator(".commerce-item")).toHaveCount(1);
    expect(await page.evaluate(() => scrollY)).toBe(originalScroll);
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--bg-page"))).toBe(originalTheme);
    expect(await cart.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    await cart.screenshot({ path: info.outputPath("cart-overlay.png") });
    await cart.locator(".commerce-quantity").last().click();
    await expect(cart.locator(".commerce-item")).toContainText("3");
    await cart.locator(".commerce-header a").first().click();
    await expect(cart).toHaveCount(0);
    await expect(page.locator(".website-order-menu")).toHaveAttribute("data-preserved", "yes");
    await expect(search).toHaveValue("sandwich 1");
    expect(await page.evaluate(() => scrollY)).toBe(originalScroll);
    await expect(trigger).toBeFocused();
    await page.goForward();
    await expect(cart).toBeVisible();
    await page.goBack();
    await expect(cart).toHaveCount(0);
    await trigger.click();
    await expect(cart).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(cart).toHaveCount(0);
    await expect(search).toHaveValue("sandwich 1");
    expect(await page.evaluate(() => document.body.style.overflow)).toBe("");
    expect(errors).toEqual([]);
  });
}

test("cart reaches checkout, and direct visits and reloads render the standalone page", async ({ page }) => {
  await openMenu(page, "en");
  await page.locator("[data-commerce-cart]").click();
  const cart = page.locator("dialog.commerce-cart-overlay[open]");
  await expect(cart).toBeVisible();
  await cart.locator(".commerce-cart-action button").click();
  await expect(page).toHaveURL(/\/order\/checkout\?/);
  await expect(cart).toHaveCount(0);
  await expect(page.locator(".commerce-checkout-columns")).toBeVisible();
  await page.goBack();
  await expect(cart).toBeVisible();
  await page.reload();
  await expect(page.locator(".commerce-title")).toHaveText("Your cart");
  await expect(cart).toHaveCount(0);
  await expect(page.locator(".website-order-menu")).toHaveCount(0);
  await page.goto("/order/cart?restaurantId=9001&orderType=pickup");
  await expect(page.locator(".commerce-item")).toHaveCount(1);
  await expect(cart).toHaveCount(0);
});

for (const standalone of [false, true]) {
  test(`delivery address can be confirmed from the ${standalone ? "standalone cart" : "mobile cart overlay"} before payment`, async ({ page }) => {
    await page.setViewportSize(standalone ? { width: 1200, height: 850 } : { width: 390, height: 780 });
    await page.route("**/api/v1/public/address-autocomplete/config?*", route => route.fulfill({ json: { enabled: true, available: true } }));
    await page.route("**/api/v1/public/address-autocomplete?*", route => route.fulfill({ json: { suggestions: [
      { id: "demo-address", address: "Demo Street 10", city: "Test City", kind: "prediction", lookup_token: "synthetic-lookup" },
    ] } }));
    await page.route("**/api/v1/public/address-autocomplete/resolve?*", route => route.fulfill({ json: { suggestion: {
      id: "demo-address", kind: "address", address: "Demo Street 10", city: "Test City", token: "synthetic-address",
    } } }));
    let deliveryUnavailable = false;
    await page.route("**/api/v1/public/delivery/check?*", route => deliveryUnavailable
      ? route.fulfill({ status: 503, json: {} })
      : route.fulfill({ json: { deliverable: true, resolved: true, delivery_fee: 5, min_order: 30 } }));
    await openMenu(page, "en", "order", "delivery");
    await page.locator("[data-commerce-cart]").click();
    await expect(page).toHaveURL(/\/order\/cart\?/);
    if (standalone) await page.reload();

    const addressAction = page.getByRole("button", { name: "Enter delivery address", exact: true });
    const continueToPayment = page.getByRole("button", { name: /Continue to payment/ });
    const dialog = page.getByRole("dialog", { name: "Delivery address" });
    await expect(continueToPayment).toHaveCount(0);
    await addressAction.click();
    await dialog.getByRole("combobox", { name: "Delivery address" }).fill("Demo Street 10");
    await dialog.getByRole("option", { name: /Demo Street 10/ }).click();
    await dialog.getByRole("button", { name: "Confirm address" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator("dialog.commerce-cart-overlay[open]")).toHaveCount(standalone ? 0 : 1);
    await expect(page.getByText("Add ₪6.00 to reach the delivery minimum.")).toBeVisible();
    await expect(continueToPayment).toBeDisabled();

    deliveryUnavailable = standalone;
    await page.getByRole("button", { name: "Increase quantity · Demo sandwich" }).click();
    if (standalone) {
      await expect(page.getByText("Unable to check this address. Please try again.")).toBeVisible();
      await expect(continueToPayment).toHaveCount(0);
      deliveryUnavailable = false;
      await addressAction.click();
      await dialog.getByRole("button", { name: /Confirm address|Update changes/ }).click();
      await expect(dialog).toBeHidden();
    }
    await expect(continueToPayment).toBeEnabled();
    await expect(continueToPayment).toHaveText(/₪41.00/);
    await continueToPayment.click();
    await expect(page).toHaveURL(/\/order\/checkout\?/);
    await expect(page.locator(".commerce-checkout-columns")).toBeVisible();
    await expect(page.getByText("Demo Street 10", { exact: false }).first()).toBeVisible();
  });
}

test("availability changes still block checkout inside the overlay", async ({ page }) => {
  await openMenu(page, "en");
  unavailable = true;
  await page.locator("[data-commerce-cart]").click();
  const cart = page.locator("dialog.commerce-cart-overlay[open]");
  await expect(cart).toBeVisible();
  await expect(cart.locator(".commerce-cart-action button")).toBeDisabled();
  await expect(cart.getByRole("status").first()).toBeVisible();
});

test("item editing and nested dialogs keep the cart open, and backdrop dismissal restores the menu", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 850 });
  await openMenu(page, "en");
  await page.locator("[data-commerce-cart]").click();
  const cart = page.locator("dialog.commerce-cart-overlay[open]");
  await expect(cart).toBeVisible();
  await cart.getByRole("button", { name: "Edit · Demo sandwich", exact: true }).click();
  const editor = cart.locator(".website-item-dialog");
  await expect(editor).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(editor).toHaveCount(0);
  await expect(cart).toBeVisible();
  await cart.locator("button.commerce-fulfillment-row:visible").first().click();
  const fulfillment = cart.locator(".website-fulfillment-dialog[open]");
  await expect(fulfillment).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(fulfillment).toHaveCount(0);
  await expect(cart).toBeVisible();
  let cartNavigations = 0;
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.pathname === "/order/cart" && request.headers().rsc === "1") cartNavigations++;
  });
  await cart.locator("button.commerce-fulfillment-row:visible").first().click();
  await expect(fulfillment).toBeVisible();
  await expect(fulfillment.getByRole("button", { name: "Order without an account" })).toHaveCount(0);
  await expect(fulfillment.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
  await fulfillment.locator(".website-view-menu").click();
  await expect(fulfillment).toHaveCount(0);
  await expect(cart).toBeVisible();
  expect(cartNavigations).toBe(0);
  await page.mouse.click(20, 400);
  await expect(cart).toHaveCount(0);
  await expect(page.locator(".website-order-menu")).toBeVisible();
});

test("editing an empty cart over checkout does not redirect behind the overlay", async ({ page }) => {
  await openMenu(page, "en");
  await page.locator("[data-commerce-cart]").click();
  let cart = page.locator("dialog.commerce-cart-overlay[open]");
  await expect(cart).toBeVisible();
  await cart.locator(".commerce-cart-action button").click();
  await expect(page).toHaveURL(/\/order\/checkout\?/);
  await page.locator('.commerce-header a[href^="/order/cart"]').click();
  cart = page.locator("dialog.commerce-cart-overlay[open]");
  await expect(cart).toBeVisible();
  await cart.locator(".commerce-remove").click();
  await expect(cart).toContainText("Your cart is empty");
  await expect(page).toHaveURL(/\/order\/cart\?/);
  await cart.locator(".commerce-header a").first().click();
  await expect(page).toHaveURL(/\/r\/9001|\/r\/synthetic/);
});
