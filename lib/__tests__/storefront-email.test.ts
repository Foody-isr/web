import assert from "node:assert/strict";
import { test } from "node:test";
import { customerEmailHeaders, customerEmailRoute } from "../storefront-email";

test("signup, resend, verification and both recovery steps stay on the same store", () => {
  for (const path of ["register", "resend", "verify", "password/forgot", "password/reset"]) {
    const action = "auth/email/" + path;
    for (const locale of ["fr", "en", "he"]) {
      const headers = new Headers(customerEmailHeaders({ restaurantId: 19, locale }));
      assert.equal(customerEmailRoute(action, headers), "restaurants/19/" + action + "?locale=" + locale);
    }
    assert.equal(customerEmailRoute(action, new Headers(customerEmailHeaders())), action);
    assert.equal(customerEmailRoute(action, new Headers({ "X-Restaurant-ID": "19" })), action);
  }
});
test("bad shop IDs do not select a different route, global authorization stays separate", () => {
  for (const restaurantId of ["", "0", "../7", "6?uid=12", "34/../21", "4294967296"]) {
    const headers = new Headers(customerEmailHeaders({ restaurantId, locale: "he" }));
    assert.equal(customerEmailRoute("auth/email/password/forgot", headers), null);
  }
  const headers = new Headers(customerEmailHeaders({ restaurantId: "12", locale: "?fake" }));
  assert.equal(customerEmailRoute("auth/email/register", headers), "restaurants/12/auth/email/register");
  for (const path of ["auth/email/login", "auth/checkout", "auth/email/code", "auth/email/code/verify", "auth/google"]) {
    assert.equal(customerEmailRoute(path, headers), path);
  }
});
