import { createServer } from 'node:http';
import { orderEntryResponse } from './order-entry-data.mjs';
import { mobileCategoryResponse } from './mobile-category-data.mjs';

// Server-rendered theme requests cannot be intercepted by browser route mocks.
// Serve only synthetic public theme data; never proxy to an actual API.
const restaurant = {
  id: 9001, name: 'Foody Demo', slug: 'foody-demo', address: '12 Demo Street',
  currency: 'ILS', timezone: 'Asia/Jerusalem', pickup_enabled: true,
  delivery_enabled: true, website_config: {},
};

const gardenRestaurant = {
  ...restaurant, id: 9002,
  website_config: { theme_id: 'garden-fresh', pairing_id: 'modern-sans' },
};

const hostedOrders = new Map();

createServer(async (request, response) => {
  const { pathname: path, searchParams } = new URL(request.url, 'http://127.0.0.1');
  // Allow the local browser to use the synthetic public API and private receipt.
  if (/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(request.headers.origin ?? '')) response.setHeader('Access-Control-Allow-Origin', request.headers.origin);
  response.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Receipt-Token');
  response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (request.method === 'OPTIONS') { response.writeHead(204); response.end(); return; }
  // Keep the submitted synthetic basket available to the server-rendered return page.
  if (request.method === 'POST' && path === '/fixtures/hosted-orders') {
    let body = '';
    for await (const chunk of request) body += chunk;
    const input = JSON.parse(body);
    const id = 79000 + hostedOrders.size;
    const order = {
      id, restaurant_id: 9001, receipt_token: `synthetic-hosted-${id}`,
      order_type: input.order_type, order_status: 'pending_review', payment_status: 'pending',
      payment_method: input.payment_method, currency: 'ILS', total_amount: 24,
      customer_name: input.customer_name, customer_phone: input.customer_phone, customer_email: input.customer_email,
      delivery_address: input.delivery_address, delivery_city: input.delivery_city, delivery_floor: input.delivery_floor,
      delivery_apt: input.delivery_apt, delivery_entry_code: input.delivery_entry_code, delivery_notes: input.delivery_notes,
      items: input.items.map((item, index) => ({ ...item, id: index + 1, name: 'Demo sandwich', price: 12 })),
    };
    hostedOrders.set(String(id), order);
    response.writeHead(201, { 'Content-Type': 'application/json' }).end(JSON.stringify({ order, payment_url: `https://checkout.synthetic.invalid/pay/${id}` }));
    return;
  }
  const paid = path.match(/^\/fixtures\/hosted-orders\/(\d+)\/paid$/);
  if (request.method === 'POST' && paid && hostedOrders.has(paid[1])) {
    hostedOrders.get(paid[1]).payment_status = 'paid';
    response.writeHead(204).end();
    return;
  }
  const hostedOrder = hostedOrders.get(path.match(/^\/api\/v1\/public\/orders\/(\d+)$/)?.[1]);
  if (request.method === 'GET' && hostedOrder && searchParams.get('restaurant_id') === '9001') {
    const { id, restaurant_id, order_type, order_status, payment_status, payment_method, total_amount, currency } = hostedOrder;
    const order = request.headers['x-receipt-token'] === hostedOrder.receipt_token ? hostedOrder
      : { id, restaurant_id, order_type, order_status, payment_status, payment_method, total_amount, currency };
    response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ order }));
    return;
  }
  // Optional, entirely synthetic provider exchange for gateway security tests.
  // No SDK token, provider credential or real customer is accepted by this server.
  const socialFixture = process.env.SOCIAL_AUTH_FIXTURE === '1';
  const providerSettings = socialFixture ? {
    facebook: { app_id: '12345', api_version: 'v24.0' },
    apple: { client_id: 'test.foody.web', redirect_uri: 'https://app.example.invalid/' },
  } : {};
  if (path === '/api/v1/public/auth/providers') { response.writeHead(200, { 'Content-Type': 'application/json' }); response.end(JSON.stringify(providerSettings)); return; }
  if (socialFixture && request.method === 'POST' && /^\/api\/v1\/public\/auth\/(apple|facebook)$/.test(path)) {
    let raw = ''; for await (const chunk of request) raw += chunk;
    const body = JSON.parse(raw);
    const provider = path.split('/').at(-1);
    const valid = provider === 'facebook' ? body.access_token === 'synthetic-facebook-token' : /^[a-f0-9]{64}$/.test(body.nonce) && body.code === `synthetic-apple-${body.nonce}`;
    response.writeHead(valid ? 200 : 401, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(valid ? { token: `synthetic-${provider}-session-not-a-real-credential`, account: { id: provider === 'facebook' ? 70008 : 70009, name: `Demo ${provider}`, email: `${provider}@example.invalid` } } : { error: 'synthetic_provider_rejected' })); return;
  }
  if (request.headers.authorization === 'Bearer synthetic-entry-session') {
    if (request.method === 'POST' && path === '/api/v1/public/auth/logout') {
      response.writeHead(204).end();
      return;
    }
    const account = { id: 70010, name: 'Client Démo', email: 'entry@example.invalid' };
    const profile = {
      profile: { address: '12 Saved Street', city: 'Test City' },
      address_selection: { id: 'saved', address: '12 Saved Street', city: 'Test City', kind: 'address', token: 'synthetic-address-proof' },
    };
    const data = path === '/api/v1/public/me' ? { account } : path === '/api/v1/public/me/checkout-profile' ? profile : null;
    if (request.method === 'GET' && data) {
      response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
      return;
    }
  }
  const syntheticAddress = ['49003', '49005', '49006'].includes(searchParams.get('restaurant_id'));
  let addressData;
  if (path === '/api/v1/public/address-autocomplete/config' && ['49009', '49011', '49013'].includes(searchParams.get('restaurant_id'))) addressData = { available: false, enabled: false };
  if (syntheticAddress && path === '/api/v1/public/address-autocomplete/config') addressData = { available: true, enabled: true, provider: 'google' };
  if (syntheticAddress && path === '/api/v1/public/address-autocomplete') addressData = { suggestions: [
    { id: 'street', address: 'Demo Street', city: 'Test City', kind: 'prediction', lookup_token: 'synthetic-street' },
    ...Array.from({ length: 7 }, (_, i) => ({ id: String(i), address: `${i + 1} Demo Street`, city: 'Test City', kind: 'prediction', lookup_token: `synthetic-${i + 1}` })),
  ] };
  if (syntheticAddress && path === '/api/v1/public/address-autocomplete/resolve') {
    let body = '';
    for await (const chunk of request) body += chunk;
    const choice = JSON.parse(body).lookup_token;
    const number = /^synthetic-[1-7]$/.test(choice) ? choice.slice(-1) : '';
    addressData = { suggestion: { id: choice, kind: number ? 'address' : 'street', street: 'Demo Street', address: number ? `${number} Demo Street` : 'Demo Street', city: 'Test City', ...(number ? { token: `synthetic-selected-${number}` } : {}) } };
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  if (syntheticAddress && path === '/api/v1/public/delivery/check') addressData = { resolved: true, deliverable: true, delivery_fee: 10 };
  if (path === '/api/v1/public/delivery/check' && ['49009', '49011', '49013'].includes(searchParams.get('restaurant_id'))) {
    addressData = { resolved: true, deliverable: !searchParams.get('address')?.includes('Outside'), delivery_fee: 10 };
  }
  const walletRetryOrder = path === '/api/v1/public/orders/9002' &&
    request.headers['x-receipt-token'] === 'synthetic-receipt' && searchParams.get('restaurant_id') === '9001'
    ? { order: {
      id: 9002, restaurant_id: 9001, order_type: 'pickup', order_status: 'pending_review',
      payment_method: 'pay_now', payment_status: 'pending', total_amount: 24, currency: 'ILS',
      receipt_token: 'synthetic-receipt',
      external_metadata: { verifone_direct_card_v1: true, verifone_wallet_type: 'GOOGLE_PAY' },
    } }
    : null;
  const data = addressData ?? walletRetryOrder ?? (request.method === 'GET'
    ? mobileCategoryResponse(path, searchParams) ?? orderEntryResponse(path, searchParams) ?? (path === '/api/v1/public/restaurants/9001' ? { restaurant }
      : path === '/api/v1/public/restaurants/9002' ? { restaurant: gardenRestaurant }
      : /^\/api\/v1\/public\/restaurants\/900[12]\/website-pages$/.test(path) ? { pages: [] }
        : null)
    : null);
  response.writeHead(data ? 200 : 404, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(data ?? { error: 'synthetic_fixture_only' }));
}).listen(Number(process.env.FOODY_FIXTURE_PORT || 18081), '127.0.0.1');
