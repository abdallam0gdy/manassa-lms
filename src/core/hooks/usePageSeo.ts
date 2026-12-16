import { useEffect } from 'react';
import type { Tenant } from '@/core/types/database';

interface PageSeoOptions {
  title: string;
  description?: string;
  canonicalPath?: string;
  canonicalOrigin?: string;
  noindex?: boolean;
}

export function resolveTenantCanonicalOrigin(tenant: Tenant): string {
  if (tenant.custom_domain && tenant.custom_domain.trim()) {
    const cleaned = tenant.custom_domain
      .trim()
      .replace(/^https?:\/\//i, '')
      .replace(/\/+$/, '');
    if (cleaned) return `https://${cleaned}`;
  }
  const siteUrl = tenant.settings.seo?.site_url?.trim();
  if (siteUrl) {
    try {
      const parsed = new URL(/^https?:\/\//i.test(siteUrl) ? siteUrl : `https://${siteUrl}`);
      return `https://${parsed.host}`;
    } catch {
      // Ignore malformed URL
    }
  }
  return window.location.origin;
}

function upsertMetaTag(
  selector: string,
  attrName: 'name' | 'property',
  attrValue: string,
  content: string
): void {
  let el = document.head.querySelector<HTMLMetaElement>(selector);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attrName, attrValue);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

/**
 * Synchronizes document title, meta description, Open Graph title/description,
 * robots directive, and canonical link during client-side React Router navigation.
 */
export function usePageSeo({
  title,
  description,
  canonicalPath,
  canonicalOrigin,
  noindex,
}: PageSeoOptions): void {
  useEffect(() => {
    if (title) {
      document.title = title;
      upsertMetaTag('meta[property="og:title"]', 'property', 'og:title', title);
      upsertMetaTag('meta[name="twitter:title"]', 'name', 'twitter:title', title);
    }

    if (description) {
      upsertMetaTag('meta[name="description"]', 'name', 'description', description);
      upsertMetaTag('meta[property="og:description"]', 'property', 'og:description', description);
      upsertMetaTag('meta[name="twitter:description"]', 'name', 'twitter:description', description);
    }

    if (typeof noindex === 'boolean') {
      upsertMetaTag(
        'meta[name="robots"]',
        'name',
        'robots',
        noindex ? 'noindex, nofollow' : 'index, follow, max-image-preview:large, max-snippet:-1'
      );
    }

    if (canonicalPath) {
      const origin = (canonicalOrigin || window.location.origin).replace(/\/+$/, '');
      const canonicalHref = `${origin}${canonicalPath}`;
      let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
      if (!link) {
        link = document.createElement('link');
        link.rel = 'canonical';
        document.head.appendChild(link);
      }
      link.href = canonicalHref;
      upsertMetaTag('meta[property="og:url"]', 'property', 'og:url', canonicalHref);
    }
  }, [title, description, canonicalPath, canonicalOrigin, noindex]);
}
