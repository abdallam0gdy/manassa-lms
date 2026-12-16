/**
 * Lightweight ambient types for Cloudflare Pages Functions so `functions/`
 * stays strictly typed without pulling heavy Worker types into the frontend bundle.
 */

export interface CfFetcher {
  fetch(input: Request | string, init?: RequestInit): Promise<Response>;
}

export interface CfEnv {
  ASSETS: CfFetcher;
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_ANON_KEY?: string;
  TENANT_SLUG?: string;
  VITE_TENANT_SLUG?: string;
}

export interface CfEventContext<Env = CfEnv> {
  request: Request;
  env: Env;
  params: Record<string, string | string[]>;
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
  next(input?: Request | string, init?: RequestInit): Promise<Response>;
  data: Record<string, unknown>;
}

export interface CfHtmlElement {
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): CfHtmlElement;
  removeAttribute(name: string): CfHtmlElement;
  append(content: string, options?: { html?: boolean }): CfHtmlElement;
  prepend(content: string, options?: { html?: boolean }): CfHtmlElement;
  setInnerContent(content: string, options?: { html?: boolean }): CfHtmlElement;
}

export interface CfElementHandler {
  element?(element: CfHtmlElement): void | Promise<void>;
}

export interface CfHtmlRewriter {
  on(selector: string, handlers: CfElementHandler): CfHtmlRewriter;
  transform(response: Response): Response;
}

declare global {
  const HTMLRewriter: {
    new (): CfHtmlRewriter;
  };
}

export interface CfCache {
  match(request: Request | string): Promise<Response | undefined>;
  put(request: Request | string, response: Response): Promise<void>;
}

export function getDefaultEdgeCache(): CfCache | null {
  try {
    const globalCaches = (globalThis as unknown as { caches?: { default?: CfCache } }).caches;
    return globalCaches?.default ?? null;
  } catch {
    return null;
  }
}

