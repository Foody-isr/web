import assert from 'node:assert/strict';
import test from 'node:test';
import * as Sentry from '@sentry/nextjs';
import { commerceProvider, isProductionTelemetryHost, sanitizeSentryError, sanitizeSentryLog } from '../sentry';

const requestId = '0188f641-45b0-4b52-bc09-aecf427a2ba9';

test('the same build keeps preview and development telemetry disabled', () => {
  assert.equal(isProductionTelemetryHost('app.foody-pos.co.il'), true);
  assert.equal(isProductionTelemetryHost('dev-app.foody-pos.co.il'), false);
  assert.equal(isProductionTelemetryHost('localhost:3000'), false);
  assert.equal(isProductionTelemetryHost('a-restaurant.example'), true);
  assert.equal(isProductionTelemetryHost('a-preview.vercel.app'), false);
  assert.equal(sanitizeSentryError({
    type: undefined,
    request: { url: 'https://dev-app.foody-pos.co.il/' },
  }, 'server'), null);
});

test('errors keep source positions and discard private values', () => {
  const privateValue = 'synthetic-private-marker';
  const event = sanitizeSentryError({
    type: undefined,
    request: {
      url: 'https://app.foody-pos.co.il/login?' + privateValue,
      headers: { authorization: privateValue },
      data: { password: privateValue },
    },
    user: { email: privateValue },
    tags: { arbitrary: privateValue },
    exception: {
      values: [{
        type: 'TypeError',
        value: privateValue,
        stacktrace: { frames: [
          { filename: 'https://app.foody-pos.co.il/_next/static/chunks/test.js?' + privateValue, lineno: 12, colno: 7 },
          { filename: 'https://vendor.invalid/path/' + privateValue, lineno: 5 },
        ] },
      }],
    },
  }, 'server');
  const output = JSON.stringify(event);
  assert.ok(!output.includes(privateValue));
  assert.ok(!output.includes('app.foody-pos.co.il'));
  assert.deepEqual(event?.exception?.values?.[0].stacktrace?.frames, [{
    filename: 'app:///_next/static/chunks/test.js',
    abs_path: 'app:///_next/static/chunks/test.js',
    lineno: 12, colno: 7, in_app: undefined,
  }]);
});

test('only the reviewed request diagnostics keep a request ID', () => {
  const log = sanitizeSentryLog({
    message: 'Foody request failed',
    level: 'warn',
    attributes: {
      operation: 'login',
      outcome: 'http_error',
      http_status: 401,
      request_id: requestId,
      form_state_mismatch: true,
      email: 'synthetic@foody.test',
      password: 'synthetic-private-marker',
    },
  });
  assert.equal(log?.attributes?.request_id, requestId);
  assert.equal(log?.attributes?.form_state_mismatch, true);
  assert.ok(!JSON.stringify(log).includes('synthetic'));
  assert.equal(sanitizeSentryLog({ message: 'an arbitrary log', level: 'error' }), null);
});

test('commerce attributes allow only provider names from known fields or payment hosts', () => {
  assert.equal(commerceProvider(undefined, 'https://checkout.vfims.com/private'), 'verifone');
  assert.equal(commerceProvider(undefined, 'https://pay.sumit.co.il/private'), 'sumit');
  assert.equal(commerceProvider(undefined, 'https://app.foody-pos.co.il/order/payment/42?t=private'), 'verifone');
  assert.equal(commerceProvider(undefined, 'https://fixture.invalid/order/payment/42'), undefined);
  assert.equal(commerceProvider(undefined, 'https://sumit.co.il.fixture.invalid/'), undefined);
  assert.equal(commerceProvider(undefined, 'https://verifone.cloud@fixture.invalid/'), undefined);
  const log = sanitizeSentryLog({
    message: 'Foody commerce event',
    level: 'info',
    attributes: { event: 'payment.declined', category: 'private-value', provider: 'private-value' },
  });
  assert.equal(log?.attributes?.category, 'payment');
  assert.equal(log?.level, 'warn');
  assert.equal(log?.attributes?.provider, undefined);
  assert.equal(sanitizeSentryLog({
    message: 'Foody commerce event', level: 'info', attributes: { event: '__proto__' },
  }), null);
});

test('the guest cart and mocked checkout emit searchable commerce results', async (t) => {
  const dsn = 'https://00000000000000000000000000000000@fixture.invalid/1';
  const marker = 'synthetic-private-checkout-marker';
  const logs: Array<Record<string, unknown>> = [];
  Sentry.init({
    dsn,
    defaultIntegrations: false,
    tracesSampleRate: 0,
    transport: () => ({ send: async () => ({}), flush: async () => true }),
    beforeSendLog: (log) => {
      const safe = sanitizeSentryLog(log);
      if (safe?.attributes) logs.push(safe.attributes);
      return null;
    },
  });
  t.after(() => Sentry.close(1000));
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key),
  };
  for (const [name, value] of Object.entries({
    window: { location: new URL('https://fixture.app.foody-pos.co.il') }, localStorage: storage,
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  const { createOrder, chargeEncryptedCard, chargeSavedPaymentMethod, fetchOrder, initPayment } = await import('../../services/api');
  const { useCartStore } = await import('../../store/useCartStore');
  t.mock.method(globalThis, 'fetch', async (url: string, options?: RequestInit) => {
    const path = new URL(url, window.location.origin).pathname;
    const response = (body: object, status = 200) => Response.json(body, { status, headers: { 'X-Request-ID': requestId } });
    if (path.endsWith('/orders')) {
      return response({ order: { id: 41, customer_name: marker }, payment_url: 'https://pay.sumit.co.il/' + marker }, 201);
    }
    if (path.endsWith('/payment/saved-method') && JSON.parse(String(options?.body)).payment_method_token_id === 4) {
      return response({ completed: false });
    }
    if (path.endsWith('/payment/saved-method') || path.endsWith('/payment/encrypted-card')) {
      return response({ completed: false, declined: true, raw_provider_error: marker });
    }
    if (path.endsWith('/payment/init')) return response({ error: marker }, 503);
    if (path.endsWith('/orders/41')) {
      return response({ order: { id: 41, restaurant_id: 9, payment_status: 'unpaid', payment_method: 'sumit' } });
    }
    throw new Error('Unexpected fixture request');
  });

  const item = { id: '7', name: marker, price: 10, groupId: 'fixture' };
  useCartStore.getState().addItem(item, 1);
  useCartStore.getState().addItem(item, 1);
  assert.equal(useCartStore.getState().lines.length, 2);
  assert.equal((await createOrder({
    restaurantId: '9', orderType: 'dine_in', guestName: marker, paymentMethod: 'pay_now',
    paymentRequired: true, items: [{ itemId: '7', quantity: 2 }],
  })).orderId, '41');
  assert.equal((await chargeSavedPaymentMethod('41', '9', 3, undefined, 'sumit')).declined, true);
  assert.equal((await chargeSavedPaymentMethod('41', '9', 4, undefined, 'sumit')).declined, undefined);
  assert.equal((await chargeEncryptedCard('41', '9', {
    encrypted_card: marker, public_key_alias: marker, encrypted_identity_card_number: marker,
  }, marker)).declined, true);
  await assert.rejects(initPayment('41', '9', marker, 'verifone'), { status: 503 });
  await fetchOrder('41', '9', marker);
  await fetchOrder('41', '9', marker, undefined, { observePaymentFailureReturn: true });
  await assert.rejects(createOrder({
    restaurantId: '9', orderType: 'pickup', paymentMethod: 'pay_now', items: [{ itemId: '7', quantity: 1 }],
  }), /invalid_customer_phone/);

  assert.deepEqual(logs.map(({ event, provider, request_id, http_status }) => [event, provider, request_id, http_status]), [
    ['cart.item_added', undefined, undefined, undefined],
    ['order.created', undefined, requestId, undefined],
    ['payment_link.ready', 'sumit', requestId, undefined],
    ['payment.declined', 'sumit', requestId, undefined],
    ['payment.declined', 'verifone', requestId, undefined],
    ['payment_link.create_failed', 'verifone', requestId, 503],
    ['payment.return_unconfirmed', 'sumit', requestId, undefined],
    ['order.create_failed', undefined, undefined, undefined],
  ]);
  assert.equal(logs.at(-1)?.outcome, 'client_error');
  assert.ok(!JSON.stringify(logs).includes(marker));
});
