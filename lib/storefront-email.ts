// Store context is explicit on a small set of public customer routes. It is
// neither an authenticated identity nor a permission to read a customer file.
const actions = new Set([
  "auth/email/register",
  "auth/email/resend",
  "auth/email/verify",
  "auth/email/password/forgot",
  "auth/email/password/reset",
]);
const restaurantHeader = "X-Foody-Storefront-ID";
const localeHeader = "X-Foody-Storefront-Locale";
export interface StorefrontEmailContext {
  restaurantId: number | string;
  locale: string;
}

/** Bind the form to the displayed restaurant, independently of cart/session state. */
export function customerEmailHeaders(context?: StorefrontEmailContext): Record<string, string> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (context) {
    headers[restaurantHeader] = String(context.restaurantId);
    headers[localeHeader] = context.locale;
  }
  return headers;
}

/** Resolve only allowlisted mail actions. An invalid shop must not fall back to global recovery. */
export function customerEmailRoute(backend: string, headers: Headers): string | null {
  if (!actions.has(backend) || !headers.has(restaurantHeader)) return backend;
  const id = headers.get(restaurantHeader) ?? "";
  if (!/^[1-9][0-9]{0,9}$/.test(id) || Number(id) > 4294967295) return null;
  const locale = headers.get(localeHeader);
  const query = locale && ["en", "fr", "he"].includes(locale) ? "?locale=" + locale : "";
  return "restaurants/" + id + "/" + backend + query;
}
