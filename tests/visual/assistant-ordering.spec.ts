import { test, expect, type Page } from "@playwright/test";
import type { AIChatResponse } from "../../services/api";

const api = process.env.FOODY_ASSISTANT_TEST_API ?? "http://127.0.0.1:43249";
const dish = "Feuilleté épinards & feta";
const title = { fr: "Assistant de commande", en: "Order assistant", he: "עוזר ההזמנות" };
const ask = { fr: "Que me conseilles-tu ?", en: "What do you recommend?", he: "מה מומלץ להזמין?" };
const add = { fr: "Ajouter au panier", en: "Add to cart", he: "הוספה לסל" };
const pixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+2d1sAAAAASUVORK5CYII=", "base64");
let fixture: { dish_id: number; lemon_id: number; menu_id: number; session_id: string };

test.beforeAll(async ({ request }) => {
  fixture = await (await request.get(`${api}/fixture`)).json();
  if (process.env.FOODY_ASSISTANT_CONFIGURED_BY_ADMIN === "1") {
    const { settings } = await (await request.get(`${api}/api/v1/restaurants/1/settings`)).json();
    expect(settings.ai_assistant_catalog.pairings[0].item_id).toBe(fixture.lemon_id);
    return;
  }
  const response = await request.put(`${api}/api/v1/restaurants/1/settings`, {
    data: {
      ai_assistant_enabled: true, ai_assistant_upsell: true, ai_assistant_auto_order: true,
      ai_assistant_catalog: {
        discovery: [fixture.dish_id],
        pairings: [{
          source_item_id: fixture.dish_id, item_id: fixture.lemon_id, alcohol_free: true,
          reason: { fr: "Le citron apporte de la fraîcheur à la pâte dorée.", en: "Lemon freshens the pastry.", he: "הלימון מוסיף רעננות למאפה." },
        }],
        media: [{ item_id: fixture.dish_id, reveal: "/assistant-fixture/reveal.png", box: "/assistant-fixture/portion.png", plate: "/assistant-fixture/portion.png" }],
      },
    },
  });
  expect(response.ok()).toBeTruthy();
});

async function setup(page: Page, locale: keyof typeof title = "fr") {
  await page.addInitScript(value => localStorage.setItem("foody-locale", value), locale);
  await page.route("**/api/customer-auth/**", route => route.fulfill({ status: 401, json: {} }));
  await page.route("**/assistant-fixture/*.png", route => route.fulfill({ body: pixel, contentType: "image/png" }));
}

async function openAssistant(page: Page, locale: keyof typeof title = "fr") {
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
  await page.getByRole("button", { name: title[locale], exact: true }).click();
  return page.getByRole("dialog", { name: title[locale], exact: true });
}

async function prepareDelivery(page: Page) {
  await page.addInitScript(() => sessionStorage.setItem("foody-website-cart-selection", JSON.stringify({
    state: { selections: { "1": { orderType: "delivery", cataloguePage: "order", address: "10 rue de test" } } },
    version: 0,
  })));
}

async function waitForFirstCartLine(page: Page) {
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("foody-cart") ?? "{}").state?.lines?.length === 1);
}

test("the customer sees reply text while the recommendation is still streaming", async ({ page, request }) => {
  await setup(page);
  await page.goto("/r/assistant-fixture/order?type=pickup&lang=fr");
  const panel = await openAssistant(page);
  const opening = "Envie de croquant ?";
  const reply = `${opening} Je vous propose le feuilleté aux épinards.`;
  try {
    await panel.getByRole("textbox", { name: "Votre message", exact: true }).fill("J’ai envie de quelque chose de croustillant.");
    await panel.getByRole("button", { name: "Envoyer", exact: true }).click();
    await expect(panel.getByText(opening, { exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(panel.getByText(reply, { exact: true })).toHaveCount(0);
    await expect(panel.getByRole("article")).toHaveCount(0);
  } finally {
    expect((await request.post(`${api}/fixture/finish-chat`)).ok()).toBeTruthy();
  }
  await expect(panel.getByText(reply, { exact: true })).toHaveCount(1);
  await expect(panel.getByRole("heading", { name: dish, exact: true })).toBeVisible();
});

test("mobile pickup composes, prices and removes the pairing on the published page", async ({ page }, testInfo) => {
  await setup(page);
  await page.goto("/r/assistant-fixture/order?type=pickup&lang=fr");
  await expect(page.getByRole("button", { name: title.fr, exact: true })).toBeVisible();
  const started = Date.now();
  const panel = await openAssistant(page);
  const recommendation = panel.getByRole("button", { name: ask.fr, exact: true });
  const mood = panel.getByRole("button", { name: "Healthy · léger et frais", exact: true });
  const idleBackground = await mood.evaluate(button => getComputedStyle(button).backgroundColor);
  await expect(recommendation).toHaveCSS("background-color", idleBackground);
  await expect(panel.getByRole("article")).toHaveCount(0);
  await recommendation.click();
  const card = panel.getByRole("article").filter({ hasText: dish });
  const composition = card.getByTestId("assistant-composition");
  const dishPhoto = composition.getByRole("img", { name: dish, exact: true });
  const drinkPhoto = composition.getByRole("img", { name: "Citronnade", exact: true });
  await expect(card.getByRole("heading", { name: dish, exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(card.getByRole("heading", { name: "À déguster avec", exact: true })).toBeVisible();
  await expect(drinkPhoto).toHaveCount(0);
  const soloPhoto = (await dishPhoto.boundingBox())!;
  await expect(panel.getByTestId("assistant-cart-total")).toHaveCount(0);
  await card.getByRole("button", { name: new RegExp(add.fr) }).click();
  await waitForFirstCartLine(page);
  testInfo.annotations.push({ type: "first-add", description: `Assistant: 3 taps, ${Date.now() - started} ms to the first cart line` });
  await expect(panel.getByTestId("assistant-cart-total")).toContainText("32");
  await card.getByRole("button", { name: "Voir l’intérieur", exact: true }).press("Enter");
  await expect(card.getByRole("img", { name: dish, exact: true })).toHaveAttribute("src", /reveal\.png/);
  await card.getByRole("button", { name: "Voir l’emballage", exact: true }).click();
  await expect(card.getByRole("img", { name: dish, exact: true })).toHaveAttribute("src", /portion\.png/);

  const pairing = card.getByRole("button", { name: /Ajouter Citronnade/ });
  await pairing.evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
  await expect(drinkPhoto).toBeVisible();
  const drink = (await drinkPhoto.boundingBox())!;
  const main = (await dishPhoto.boundingBox())!;
  expect(drink.x).toBeGreaterThan(main.x + main.width / 2);
  expect(drink.height).toBeCloseTo(soloPhoto.height);
  expect(drink.width).toBeGreaterThan(soloPhoto.width * 0.3);
  await expect(panel.getByTestId("assistant-cart-total")).toContainText("44");
  await panel.getByRole("button", { name: "Voir le panier", exact: true }).click();
  const cart = page.getByRole("dialog", { name: /Votre panier/ });
  await expect(cart.getByText("Citronnade", { exact: true })).toHaveCount(1);
  await cart.getByRole("button", { name: /Augmenter.*Citronnade/ }).click();
  await cart.getByRole("button", { name: "Fermer", exact: true }).click();
  await expect(panel.getByTestId("assistant-cart-total")).toContainText("56");
  await expect(card.getByText("Citronnade ×2", { exact: true })).toBeVisible();
  await panel.getByRole("button", { name: "Voir le panier", exact: true }).click();
  await cart.getByRole("button", { name: /Retirer.*Citronnade|Supprimer.*Citronnade/ }).click();
  await cart.getByRole("button", { name: "Fermer", exact: true }).click();
  await expect(drinkPhoto).toHaveCount(0);
  expect((await dishPhoto.boundingBox())!.width).toBeCloseTo(soloPhoto.width);
  await expect(panel.getByTestId("assistant-cart-total")).toContainText("32");
});

for (const { mode, locale, addLabel } of [
  { mode: "pickup", locale: "fr", addLabel: /Ajouter/ },
  { mode: "delivery", locale: "en", addLabel: /Add/ },
] as const) {
  test(`classic ${mode} menu reaches the same first cart addition`, async ({ page }, testInfo) => {
    await setup(page, locale);
    if (mode === "delivery") await prepareDelivery(page);
    await page.goto(`/r/assistant-fixture/order?type=${mode}&lang=${locale}`);
    const item = page.locator(".website-order-menu").getByRole("button", { name: dish, exact: true });
    await expect(item).toBeVisible();
    const started = Date.now();
    await item.click();
    const modal = page.getByRole("dialog", { name: dish, exact: true });
    await modal.locator("[data-item-part=footer]").getByRole("button", { name: addLabel }).click();
    await waitForFirstCartLine(page);
    testInfo.annotations.push({ type: "first-add", description: `Classic menu: 2 taps, ${Date.now() - started} ms to the first cart line` });
  });
}

for (const locale of ["en", "he"] as const) {
  test(`delivery uses its active mode, localized controls and direction in ${locale}`, async ({ page }, testInfo) => {
    await setup(page, locale);
    await prepareDelivery(page);
    await page.goto(`/r/assistant-fixture/order?type=delivery&lang=${locale}`);
    await expect(page.getByRole("button", { name: title[locale], exact: true })).toBeVisible();
    const started = Date.now();
    const panel = await openAssistant(page, locale);
    await expect(panel.getByText(locale === "he" ? "משלוח" : "Delivery", { exact: true })).toBeVisible();
    await expect(panel.getByRole("heading", { name: locale === "he" ? "מה מזמינים הביתה?" : "What shall we order in?" })).toBeVisible();
    const response = page.waitForRequest(request => request.url().includes("/ai/order-chat"));
    await panel.getByRole("button", { name: ask[locale], exact: true }).click();
    const payload = (await response).postDataJSON();
    expect(payload).toMatchObject({ order_type: "delivery", locale });
    expect(JSON.stringify(payload)).not.toContain("rue de test");
    await expect(panel.getByRole("heading", { name: dish, exact: true })).toBeVisible();
    await expect(panel).toHaveAttribute("dir", locale === "he" ? "rtl" : "ltr");
    await panel.getByRole("button", { name: new RegExp(add[locale]) }).click();
    await waitForFirstCartLine(page);
    testInfo.annotations.push({ type: "first-add", description: `Assistant: 3 taps, ${Date.now() - started} ms to the first cart line` });
    await expect(panel.getByTestId("assistant-cart-total")).toContainText("32");
    const selection = await page.evaluate(() => JSON.parse(sessionStorage.getItem("foody-website-cart-selection") ?? "{}").state?.selections?.["1"]);
    expect(selection).toMatchObject({ orderType: "delivery", address: "10 rue de test" });
    expect(await panel.evaluate(node => node.scrollWidth <= node.clientWidth)).toBeTruthy();
  });
}

test("precise quantity, budget swap, unknown allergy and provider downtime", async ({ page }) => {
  await setup(page);
  await page.goto("/r/assistant-fixture/order?type=pickup&lang=fr");
  const panel = await openAssistant(page);
  async function send(text: string) {
    await panel.getByRole("textbox", { name: "Votre message", exact: true }).fill(text);
    await panel.getByRole("button", { name: "Envoyer", exact: true }).click();
  }
  await send("Deux margheritas à emporter");
  const latest = panel.locator("[data-assistant-turn]").last();
  await expect(latest.getByRole("heading", { name: /2×Margherita/ })).toBeVisible();
  await panel.getByRole("button", { name: new RegExp(add.fr) }).click();
  await expect(panel.getByTestId("assistant-cart-total")).toContainText("84");
  await panel.getByRole("button", { name: "Voir le panier", exact: true }).click();
  const cart = page.getByRole("dialog", { name: /Votre panier/ });
  await cart.getByRole("button", { name: /Retirer.*Margherita|Supprimer.*Margherita/ }).click();
  await cart.getByRole("button", { name: "Fermer", exact: true }).click();
  await send("On est deux, l’un est vegan, on veut partager et on a 100 ₪ en tout.");
  await expect(latest.getByRole("button", { name: /Ajouter le repas au panier/ })).toContainText("62");
  await panel.getByRole("article").filter({ hasText: "Salade de lentilles" }).getByRole("button", { name: "Changer ce plat" }).click();
  await expect(panel.getByRole("heading", { name: "Lentilles au persil", exact: true })).toBeVisible();
  await expect(latest.getByRole("heading", { name: "Carottes rôties", exact: true })).toBeVisible();
  await expect(latest.getByRole("button", { name: /Ajouter le repas au panier/ })).toContainText("60");
  await send("Je suis allergique au sésame, que me conseilles-tu ?");
  await expect(panel.getByText("À confirmer avec le restaurant.", { exact: true })).toBeVisible();
  await expect(latest.getByRole("article")).toHaveCount(0);
  await send("panne_apitest");
  await expect(panel.getByRole("alert")).toContainText("L’assistant est indisponible");
  await panel.getByRole("button", { name: "Voir la carte", exact: true }).click();
  await expect(page.locator(".website-order-menu").getByRole("button", { name: dish, exact: true })).toBeVisible();
  await openAssistant(page);
  await send("On est aussi allergiques aux fraises et au lait.");
  await expect(panel.getByText("À confirmer avec le restaurant.", { exact: true })).toBeVisible();
  await expect(latest.getByRole("article")).toHaveCount(0);
});

test("a sold-out drink rejects the whole selection before anything reaches the cart", async ({ page, request }) => {
  await setup(page);
  await page.goto("/r/assistant-fixture/order?type=pickup&lang=fr");
  const panel = await openAssistant(page);
  await panel.getByRole("textbox").fill("Un repas garni à partager");
  await panel.getByRole("button",{name:"Envoyer"}).click();
  const add = panel.getByRole("button",{name:/Ajouter le repas au panier/});
  await expect(add).toBeEnabled();
  expect((await request.post(`${api}/fixture/sell-out`)).ok()).toBeTruthy();
  try {
    await add.click();
    await expect(panel.getByRole("alert")).toContainText("a changé");
    await expect(panel.getByTestId("assistant-cart-total")).toHaveCount(0);
    await panel.getByRole("button",{name:"Enlever Citronnade de la sélection"}).click();
    await add.click();
    await expect(panel.getByTestId("assistant-cart-total")).toContainText("138");
  } finally {
    await request.post(`${api}/fixture/sell-out?reset=true`);
  }
});

test("disabling complementary suggestions preserves the dish and hides its pairing", async ({ page, request }) => {
  const settings = `${api}/api/v1/restaurants/1/settings`;
  expect((await request.put(settings, { data: { ai_assistant_upsell: false } })).ok()).toBeTruthy();
  try {
    await setup(page);
    await page.goto("/r/assistant-fixture/order?type=pickup&lang=fr");
    const panel = await openAssistant(page);
    await panel.getByRole("button", { name: ask.fr, exact: true }).click();
    await expect(panel.getByRole("heading", { name: dish, exact: true })).toBeVisible();
    await expect(panel.getByRole("button", { name: /Ajouter Citronnade/ })).toHaveCount(0);
    await panel.getByRole("button", { name: new RegExp(add.fr) }).click();
    await expect(panel.getByTestId("assistant-cart-total")).toContainText("32");
  } finally {
    await request.put(settings, { data: { ai_assistant_upsell: true } });
  }
});

test("QR table guests share an idea and confirm their own quantities", async ({ page, browser }) => {
  const path = `/r/assistant-fixture/table/T1?sessionId=${fixture.session_id}&lang=fr`;
  await setup(page);
  await page.goto(path);
  await page.getByPlaceholder("Entrez votre nom", { exact: true }).fill("Convive 1");
  await page.getByRole("button", { name: /Rejoindre/ }).click();
  const panel = await openAssistant(page);
  await panel.getByRole("button", { name: ask.fr, exact: true }).click();
  await panel.getByRole("button", { name: "Voir la portion", exact: true }).click();
  await expect(panel.getByRole("img", { name: dish, exact: true })).toHaveAttribute("src", /portion\.png/);
  await panel.getByRole("button", { name: "Ça me tente", exact: true }).click();
  await expect(panel.getByText("Proposé à la table", { exact: true })).toBeVisible();
  await expect(panel.getByTestId("assistant-cart-total")).toHaveCount(0);
  await expect(panel.getByText("Sur place", { exact: true })).toBeVisible();
  const other = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await setup(other);
    await other.goto(new URL(path, page.url()).href);
    await other.getByPlaceholder("Entrez votre nom", { exact: true }).fill("Convive 2");
    await other.getByRole("button", { name: /Rejoindre/ }).click();
    const otherPanel = await openAssistant(other);
    const board = otherPanel.getByRole("region", { name: "Les idées de la table" });
    await board.getByRole("spinbutton", { name: `Quantité pour ${dish}` }).fill("2");
    await board.getByRole("button", { name: add.fr, exact: true }).click();
    await expect(other.getByRole("heading", { name: "Votre commande", exact: true })).toBeVisible();
    await expect.poll(() => other.evaluate(() => JSON.parse(localStorage.getItem("foody-cart") ?? "{}").state?.lines?.[0]?.quantity)).toBe(2);
    await expect(panel.getByTestId("assistant-cart-total")).toHaveCount(0);
  } finally {
    await other.close();
  }
});

test("a follow-up stays after its photos and a saved dish survives the next visit", async ({ page }) => {
  await setup(page);
  const url = "/r/assistant-fixture/order?type=pickup&lang=fr";
  await page.goto(url);
  let panel = await openAssistant(page);
  await panel.getByRole("button", { name: ask.fr, exact: true }).click();
  const first = panel.locator("[data-assistant-turn]").first();
  const photo = first.getByTestId("assistant-composition").getByRole("img").first();
  await expect(photo).toBeVisible();
  await first.getByRole("button", { name: "Garder ce plat en favori" }).click();
  const followUp = "Et qu’est-ce qui irait avec ce plat ?";
  await panel.getByRole("textbox").fill(followUp);
  const request = page.waitForRequest(req => req.url().includes("/ai/order-chat") && req.method() === "POST");
  await panel.getByRole("button", { name: "Envoyer" }).click();
  expect((await request).postDataJSON().remembered).toEqual([{ item_id: fixture.dish_id, occasion: "general" }]);
  const question = panel.getByText(followUp, { exact: true });
  expect(await photo.evaluate((node, next) => !!(node.compareDocumentPosition(next as Node) & Node.DOCUMENT_POSITION_FOLLOWING), await question.elementHandle())).toBe(true);
  await expect(panel.locator("[data-assistant-turn]")).toHaveCount(2);
  await expect(first.getByTestId("assistant-composition")).toBeVisible();
  await expect(panel.getByText("Je regarde la carte…", { exact: true })).toHaveCount(0);
  await page.reload();
  panel = await openAssistant(page);
  await panel.getByRole("button", { name: ask.fr, exact: true }).click();
  await expect(panel.getByRole("button", { name: "Retirer des favoris" })).toBeVisible();
  await panel.getByRole("button", { name: "Effacer mes favoris sur cet appareil" }).click();
  await expect(panel.getByRole("button", { name: "Garder ce plat en favori" })).toBeVisible();
});

test("the mobile composer and service actions stay in reach at a narrow width", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 600 });
  await setup(page);
  await page.goto("/r/assistant-fixture/order?type=pickup&lang=fr");
  const panel = await openAssistant(page);
  await expect(panel.getByRole("heading", { name: "Qu’est-ce qu’on emporte ?" })).toBeVisible();
  await expect(panel.getByText("À emporter", { exact: true })).toBeVisible();
  const input = panel.getByRole("textbox", { name: "Votre message" });
  const cart = panel.getByRole("button", { name: "Voir le panier", exact: true });
  await input.focus();
  await page.setViewportSize({ width: 320, height: 370 });
  await expect(input).toBeInViewport({ ratio: 1 });
  await expect(cart).toBeInViewport({ ratio: 1 });
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.setViewportSize({ width: 320, height: 600 });
  const outgoing = page.waitForRequest(req => req.url().includes("/ai/order-chat") && req.method() === "POST");
  await panel.getByRole("button", { name: "Composer mon repas" }).click();
  expect((await outgoing).postDataJSON()).toMatchObject({ order_type: "pickup", message: "Quel repas me conseillez-vous à emporter ?" });
  await expect(panel.getByRole("article").first()).toBeVisible();
});

for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
  test(`review and edit an entire configured meal at ${viewport.width}px before checkout`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await setup(page);
    await page.addInitScript(() => sessionStorage.setItem("foody-website-cart-selection", JSON.stringify({
      state: { selections: { "1": { orderType: "pickup", cataloguePage: "order" } } }, version: 0,
    })));
    if (viewport.width === 390) {
      // Models can itemize the chosen companion as a standalone product in the same meal.
      await page.route("**/ai/order-chat?*", async route => {
        const response = await route.fetch({ headers: { ...route.request().headers(), accept: "application/json" } });
        const meal: AIChatResponse = await response.json();
        const chosen = meal.pairings?.find(offer => offer.source_id === fixture.dish_id && offer.item?.id === fixture.lemon_id);
        expect(chosen?.item?.choice).toBeDefined();
        meal.suggested_items = [
          ...(meal.suggested_items ?? []).map(item => ({ ...item, pairing_item_id: undefined })),
          chosen!.item!,
        ];
        await route.fulfill({ json: meal });
      });
    }
    await page.goto("/r/assistant-fixture/order?type=pickup&lang=fr");
    const panel = await openAssistant(page);
    await panel.getByRole("textbox").fill("Un repas garni à partager");
    await panel.getByRole("button", { name: "Envoyer" }).click();
    const pizza = panel.getByRole("article").filter({ hasText: "Margherita" });
    const pastry = panel.getByRole("article").filter({ hasText: dish });
    const addMeal = panel.getByRole("button",{name:/Ajouter le repas au panier/});
    await expect(addMeal).toContainText("150");
    await expect(pizza).toContainText("Grande · Champignons");
    await expect(pastry.getByRole("button",{name:"Enlever Citronnade de la sélection"})).toHaveAttribute("aria-pressed","true");
    await expect(pastry.getByTestId("assistant-composition").getByRole("img",{name:"Citronnade"})).toBeVisible();
    expect(await pastry.evaluate(node=>node.scrollWidth<=node.clientWidth && node.clientHeight<=340)).toBe(true);
    await expect(panel.getByTestId("assistant-cart-total")).toHaveCount(0);
    await pizza.getByRole("button",{name:"Modifier",exact:true}).click();
    const editor = panel.getByRole("dialog",{name:"Margherita"});
    await editor.getByText("Champignons",{exact:true}).click();
    await editor.getByText("Basilic",{exact:true}).click();
    await editor.getByRole("button",{name:/Garder mes choix/}).click();
    await expect(editor).toHaveCount(0);
    await expect(pizza).toContainText("Grande · Basilic");
    await expect(addMeal).toContainText("148");
    await expect(panel.getByTestId("assistant-cart-total")).toHaveCount(0);
    await pastry.getByRole("button",{name:"Enlever Citronnade de la sélection"}).click();
    await expect(addMeal).toContainText("136");
    await pastry.getByRole("button",{name:"Inclure Citronnade"}).click();
    if (viewport.width < 600) {
      await panel.getByRole("textbox").fill("Oui, ajoute tout au panier");
      await panel.getByRole("button", { name:"Envoyer" }).click();
    } else {
      await addMeal.evaluate((b: HTMLButtonElement) => { b.click(); b.click(); });
    }
    await expect(panel.getByTestId("assistant-cart-total")).toContainText("148");
    const lines = await page.evaluate(() => JSON.parse(localStorage.getItem("foody-cart")!).state.lines);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatchObject({ quantity:2, selectedVariantName:"Grande", selectedVariantPrice:50, modifiers:[{name:"Basilic",priceDelta:2}] });
    expect(lines[2].assistantPairing.sourceLineId).toEqual(lines[1].id);
    await panel.getByRole("button",{name:"Voir le panier",exact:true}).click();
    const cart = page.getByRole("dialog",{name:/Votre panier/});
    await expect(cart).toContainText("Grande");
    await expect(cart).toContainText("Basilic");
    await expect(cart).toContainText("148");
    await cart.getByRole("button",{name:/Continuer vers le panier|Passer à la caisse/}).click();
    await expect(page).toHaveURL(/\/order\/(cart|checkout)/);
    if (new URL(page.url()).pathname === "/order/cart") {
      await page.getByRole("button",{name:/Continuer vers le paiement/}).click();
    }
    await expect(page).toHaveURL(/\/order\/checkout/, { timeout: 30_000 });
    await expect(page.getByRole("heading",{level:1,name:"Paiement"})).toBeVisible();
    await expect(panel).toBeHidden();
  });
}
