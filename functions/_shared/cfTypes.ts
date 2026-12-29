/**
 * Lightweight ambient types for Cloudflare Pages Functions (including Native R2 Bindings)
 * so `functions/` stays strictly typed without pulling heavy Worker types into the frontend bundle.
 */

export interface CfFetcher {
  fetch(input: Request | string, init?: RequestInit): Promise<Response>;
}

export interface CfR2HttpMetadata {
  contentType?: string;
  contentLanguage?: string;
  contentDisposition?: string;
  contentEncoding?: string;
  cacheControl?: string;
}

export interface CfR2PutOptions {
  httpMetadata?: CfR2HttpMetadata;
  customMetadata?: Record<string, string>;
}

export interface CfR2Object {
  key: string;
  size: number;
  etag: string;
  httpEtag: string;
  httpMetadata?: CfR2HttpMetadata;
  customMetadata?: Record<string, string>;
}

export interface CfR2ObjectBody extends CfR2Object {
  body: ReadableStream<Uint8Array>;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface CfR2Bucket {
  put(
    key: string,
    value: ReadableStream<Uint8Array> | ArrayBuffer | ArrayBufferView | string | Blob,
    options?: CfR2PutOptions
  ): Promise<CfR2Object | null>;
  get(key: string): Promise<CfR2ObjectBody | null>;
  head(key: string): Promise<CfR2Object | null>;
  delete(keys: string | string[]): Promise<void>;
}

export interface CfEnv {
  ASSETS: CfFetcher;
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_ANON_KEY?: string;
  TENANT_SLUG?: string;
  VITE_TENANT_SLUG?: string;
  // Cloudflare R2 Native Bindings & Storage Config
  R2_PUBLIC?: CfR2Bucket;
  R2_PRIVATE?: CfR2Bucket;
  R2_PUBLIC_BASE_URL?: string;
  // Optional Cloudflare Turnstile Anti-Bot Secret (100% Free from Cloudflare Dashboard)
  TURNSTILE_SECRET_KEY?: string;
  // Server-side Supabase Service Role Key (strictly kept as encrypted Secret in Cloudflare Pages)
  SUPABASE_SERVICE_ROLE_KEY?: string;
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
