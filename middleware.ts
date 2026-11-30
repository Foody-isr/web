import { apiOriginForHost } from '@/lib/api-origin';
import { NextRequest, NextResponse } from 'next/server';
import { reportServerFailure, responseTelemetry } from './lib/sentry';

import {
  isFoodyHost,
  isNonPageRequest,
  isRestaurantSubdomain,
  isSiteFilePath,
  shouldRedirectRootToMarketing,
} from '@/lib/host-routing';

// ─── Custom domain resolution with in-memory cache ──────────────────

type DomainResolution = { slug: string; chainSlug?: string };

const domainCache = new Map<string, DomainResolution & { expires: number }>();
const chainSlugCache = new Map<string, { exists: boolean; expires: number }>();
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes
const NEGATIVE_CHAIN_TTL = 15 * 1000; // newly-created chain URLs become routable quickly
const MARKETING_URL =
  process.env.NEXT_PUBLIC_MARKETING_URL || 'https://foody-pos.co.il';

async function resolveCustomDomain(domain: string): Promise<DomainResolution | null> {
  const cleanDomain = domain.split(':')[0].replace(/^www\./, ''); // strip port and www prefix

  const cached = domainCache.get(cleanDomain);
  if (cached && cached.expires > Date.now()) {
    return { slug: cached.slug, chainSlug: cached.chainSlug };
  }

  try {
    const apiBase = apiOriginForHost(domain, process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:8080');
    const res = await fetch(
      `${apiBase}/api/v1/public/restaurants/by-domain/${encodeURIComponent(cleanDomain)}`,
      { signal: AbortSignal.timeout(3000) }
    );
    if (!res.ok) {
      if (res.status >= 500) {
        reportServerFailure(domain, '/api/v1/public/restaurants/:lookup', 'storefront_lookup_failed',
          { ...responseTelemetry(res.headers), status: res.status });
      }
      return null;
    }
    const data = await res.json();
    const slug = data.slug as string;
    if (!slug) return null;
    const resolution = {
      slug,
      chainSlug: typeof data.chain_slug === 'string' && data.chain_slug ? data.chain_slug : undefined,
    };
    domainCache.set(cleanDomain, { ...resolution, expires: Date.now() + CACHE_TTL });
    return resolution;
  } catch {
    reportServerFailure(domain, '/api/v1/public/restaurants/:lookup', 'storefront_lookup_failed', {});
    return null;
  }
}

async function isPublicChainSlug(slug: string, host: string): Promise<boolean> {
  const cacheKey = `${apiOriginForHost(host, process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8080")}:${slug}`;
  const cached = chainSlugCache.get(cacheKey);
  if (cached && cached.expires > Date.now()) return cached.exists;
  try {
    const apiBase = apiOriginForHost(host, process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:8080');
    const res = await fetch(
      `${apiBase}/api/v1/public/chains/${encodeURIComponent(slug)}/order-entry?order_type=pickup`,
      { cache: 'no-store', signal: AbortSignal.timeout(3000) },
    );
    const exists = res.ok;
    if (res.status >= 500) {
      reportServerFailure(host, '/api/v1/public/chains/:chain/order-entry', 'storefront_lookup_failed',
        { ...responseTelemetry(res.headers), status: res.status });
    }
    chainSlugCache.set(cacheKey, {
      exists,
      expires: Date.now() + (exists ? CACHE_TTL : NEGATIVE_CHAIN_TTL),
    });
    return exists;
  } catch {
    reportServerFailure(host, '/api/v1/public/chains/:chain/order-entry', 'storefront_lookup_failed', {});
    return false;
  }
}

// ─── Public request context ─────────────────────────────────────────

/**
 * The rewrite below hides the visitor's real host and path from the pages, but
 * metadata (canonical, og:url) and robots.txt must name the public address, not
 * the internal one. Record both, plus the restaurant this host serves, so
 * `lib/site-url.ts` can read them back.
 */
function publicContext(request: NextRequest, slug: string | null) {
  const headers = new Headers(request.headers);
  headers.set('x-foody-host', request.headers.get('host') || '');
  headers.set('x-foody-path', request.nextUrl.pathname);
  if (slug) {
    headers.set('x-foody-slug', slug);
  } else {
    headers.delete('x-foody-slug'); // never trust an inbound value
  }
  return { request: { headers } };
}

const storefrontPaymentRoute = /^\/order\/(?:payment|confirmation)\/\d+$/;

/**
 * Routes that live outside /r/[restaurantId]/ and take their context from
 * query params. They must resolve to their own pages, never be rewritten.
 */
function isStandaloneRoute(pathname: string): boolean {
  return (
    pathname.startsWith('/order/checkout') ||
    pathname.startsWith('/order/cart') ||
    pathname.startsWith('/order/confirmation') ||
    storefrontPaymentRoute.test(pathname) ||
    pathname.startsWith('/order/receipt') ||
    pathname.startsWith('/order/tracking') ||
    pathname.startsWith('/orders') ||
    pathname.startsWith('/receipt')
  );
}

// ─── Middleware ──────────────────────────────────────────────────────

export async function middleware(request: NextRequest) {
  const host = request.headers.get('host') || '';
  const pathname = request.nextUrl.pathname;

  // Internals, static files, and anything else that is not a page. Passing
  // these through untouched keeps public/ assets working on custom domains and
  // lets unknown file paths 404 properly instead of reaching the page catch-all.
  if (
    pathname.startsWith('/api/') ||
    pathname.startsWith('/_next/') ||
    isNonPageRequest(pathname)
  ) {
    return NextResponse.next();
  }

  const isFoodyDomain = isFoodyHost(host);

  // ─── Custom domain handling ─────────────────────────────────────
  // Must run BEFORE the /r/ skip so we can redirect /r/slug/... to clean URLs
  if (!isFoodyDomain) {
    const resolved = await resolveCustomDomain(host);
    if (resolved) {
      const { slug, chainSlug } = resolved;
      // robots.txt / sitemap.xml render for this host — never rewritten, but
      // they still need the slug to describe the right restaurant.
      if (isSiteFilePath(pathname)) {
        return NextResponse.next(publicContext(request, slug));
      }
      // The clean /orders route is cross-restaurant. Keep this history in its storefront layout.
      if (pathname === `/r/${slug}/orders`) {
        return NextResponse.next(publicContext(request, slug));
      }
      // If path contains /r/slug, redirect to clean URL (e.g. /r/mamie-tlv/order → /order)
      if (pathname.startsWith(`/r/${slug}`)) {
        const cleanPath = pathname.replace(`/r/${slug}`, '') || '/';
        const url = request.nextUrl.clone();
        url.pathname = cleanPath;
        return NextResponse.redirect(url);
      }

      // Skip already-rewritten paths
      if (pathname.startsWith('/r/')) {
        return NextResponse.next(publicContext(request, slug));
      }

      if (isStandaloneRoute(pathname)) {
        return NextResponse.next(publicContext(request, slug));
      }

      if ((pathname === '/' || pathname === '/order') && chainSlug) {
        const url = request.nextUrl.clone();
        url.pathname = `/c/${chainSlug}${pathname === '/' ? '' : pathname}`;
        return NextResponse.rewrite(url, publicContext(request, slug));
      }

      // Rewrite to /r/slug internally
      const url = request.nextUrl.clone();
      url.pathname = `/r/${slug}${pathname === '/' ? '' : pathname}`;
      return NextResponse.rewrite(url, publicContext(request, slug));
    }
  }

  // Skip /r/ paths for non-custom-domain requests
  if (pathname.startsWith('/r/')) {
    return NextResponse.next(publicContext(request, pathname.split('/')[2] || null));
  }

  // ─── Foody app root → marketing site ────────────────────────────
  // Gated on the host, and deliberately a temporary redirect: a permanent one
  // is cached by the browser indefinitely, so a misfire would follow a guest
  // around long after the server was fixed.
  if (shouldRedirectRootToMarketing(host, pathname)) {
    return NextResponse.redirect(`${MARKETING_URL}/he`, 307);
  }

  // Rewrite {slug}.app.foody-pos.co.il (or {slug}.localhost in dev) to /r/slug
  if (isRestaurantSubdomain(host)) {
    const slug = host.split('.')[0];

    if (isSiteFilePath(pathname) || storefrontPaymentRoute.test(pathname)) {
      return NextResponse.next(publicContext(request, slug));
    }

    // A public chain owns the clean root and /order on its brand subdomain.
    // Explicit /r/<branch> URLs still bypass this block above, so every branch
    // keeps a direct order page even when its original slug names the chain.
    if ((pathname === '/' || pathname === '/order') && await isPublicChainSlug(slug, host)) {
      const url = request.nextUrl.clone();
      url.pathname = `/c/${slug}${pathname === '/' ? '' : pathname}`;
      return NextResponse.rewrite(url, publicContext(request, slug));
    }

    // Rewrite: slug.domain/path → /r/slug/path (internal rewrite, URL stays the same)
    const url = request.nextUrl.clone();
    url.pathname = `/r/${slug}${pathname === '/' ? '' : pathname}`;
    return NextResponse.rewrite(url, publicContext(request, slug));
  }

  return NextResponse.next(publicContext(request, null));
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|logo|sw.js|\\.well-known/apple-developer-merchantid-domain-association).*)'],
};
