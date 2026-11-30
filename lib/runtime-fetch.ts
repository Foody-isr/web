import { browserApiOrigin } from './api-origin';
import { reportRequestFailure, responseTelemetry, type CommerceFailure } from './sentry';

/** Fetch in a browser; callers have already resolved the current public hostname. */
export async function runtimeFetch(input: RequestInfo | URL, init?: RequestInit, commerce?: CommerceFailure): Promise<Response> {
  if (typeof window === 'undefined') return globalThis.fetch(input, init);
  const request = input instanceof Request ? input : undefined;
  let url: URL;
  try { url = new URL(request?.url ?? String(input), window.location.origin); }
  catch { return globalThis.fetch(input, init); }
  const path = url.pathname;
  const isCustomerRoute = url.origin === window.location.origin && /^\/api\/customer-(?:api|auth)\//.test(path);
  const isPublicAPI = url.origin === browserApiOrigin('') && path.startsWith('/api/v1/public/');
  if (!isCustomerRoute && !isPublicAPI) return globalThis.fetch(input, init);
  const method = (init?.method ?? request?.method ?? 'GET').toUpperCase();
  const checkout = commerce !== undefined || /\/checkout(?:\/|$)|\/orders\/[^/]+\/payment(?:\/|$)/.test(path) ||
    (method === 'POST' && /\/orders$/.test(path));
  const operation = checkout ? 'checkout' : path.startsWith('/api/customer-auth/') ? 'login' : 'api';
  let response: Response;
  try {
    response = await globalThis.fetch(input, init);
  } catch (error) {
    if ((error as Error | null)?.name !== 'AbortError') reportRequestFailure(operation, 'transport_error', { commerce, route: path });
    throw error;
  }
  if (response.status >= 500 || (response.status >= 400 && operation !== 'api' && !['GET', 'HEAD'].includes(method))) {
    reportRequestFailure(operation, 'http_error', {
      status: response.status,
      ...responseTelemetry(response.headers),
      route: path,
      commerce,
    });
  }
  return response;
}

/** Resolve link URLs alongside requests when rendering public content. */
export async function runtimeApiOrigin(): Promise<string> {
  return browserApiOrigin(process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:8080');
}
