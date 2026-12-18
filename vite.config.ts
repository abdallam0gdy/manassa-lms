import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

interface DevIncomingMessage {
  url?: string;
  method?: string;
  headers?: Record<string, string | string[] | undefined>;
}

/**
 * Dev-only plugin that executes the real Cloudflare Pages Functions for
 * `/robots.txt`, `/sitemap.xml`, `/llms.txt`, and `/.well-known/ard.json`
 * during `npm run dev` so clicking those links on `http://shazly.localhost:5173`
 * renders the exact live XML / TXT / Markdown / JSON instead of the React SPA.
 */
function localSeoDiscoveryPlugin(env: Record<string, string>): Plugin {
  const endpointMap: Record<string, string> = {
    '/robots.txt': '/functions/robots.txt.ts',
    '/sitemap.xml': '/functions/sitemap.xml.ts',
    '/llms.txt': '/functions/llms.txt.ts',
    '/.well-known/ard.json': '/functions/.well-known/ard.json.ts',
  };

  return {
    name: 'manassa-local-seo-discovery',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (rawReq, res, next) => {
        const req = rawReq as DevIncomingMessage;
        const rawUrl = req.url || '/';
        const hostHeader = req.headers?.host;
        const host = Array.isArray(hostHeader) ? hostHeader[0] : hostHeader || 'localhost:5173';
        const parsedUrl = new URL(rawUrl, `http://${host}`);
        const modulePath = endpointMap[parsedUrl.pathname];

        if (!modulePath || (req.method !== 'GET' && req.method !== 'HEAD')) {
          return next();
        }

        try {
          const mod = (await server.ssrLoadModule(modulePath)) as {
            onRequest?: (ctx: unknown) => Promise<Response>;
            onRequestGet?: (ctx: unknown) => Promise<Response>;
          };
          const handler = mod.onRequest || mod.onRequestGet;
          if (typeof handler !== 'function') {
            return next();
          }

          const webRequest = new Request(parsedUrl.toString(), {
            method: req.method || 'GET',
          });

          const response = await handler({
            request: webRequest,
            env: {
              SUPABASE_URL: env.SUPABASE_URL || env.VITE_SUPABASE_URL || '',
              SUPABASE_ANON_KEY: env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY || '',
              VITE_SUPABASE_URL: env.VITE_SUPABASE_URL || '',
              VITE_SUPABASE_ANON_KEY: env.VITE_SUPABASE_ANON_KEY || '',
              TENANT_SLUG: env.TENANT_SLUG || '',
              VITE_TENANT_SLUG: env.VITE_TENANT_SLUG || '',
            },
            params: {},
            data: {},
            waitUntil: () => {},
            passThroughOnException: () => {},
            next: async () => new Response('', { status: 404 }),
          });

          res.statusCode = response.status;
          response.headers.forEach((value, key) => {
            res.setHeader(key, value);
          });
          const bodyText = await response.text();
          res.end(bodyText);
        } catch (err) {
          server.ssrFixStacktrace(err as Error);
          next(err);
        }
      });
    },
  };
}

const srcAliasPath = decodeURIComponent(new URL('./src', import.meta.url).pathname).replace(
  /^\/([A-Za-z]:\/)/,
  '$1'
);

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');

  return {
    plugins: [react(), localSeoDiscoveryPlugin(env)],
    server: {
      host: true,
      allowedHosts: ['.localhost', 'localhost', '127.0.0.1'],
    },
    resolve: {
      alias: {
        '@': srcAliasPath,
      },
    },
    build: {
      sourcemap: false,
      rollupOptions: {
        output: {
          manualChunks: {
            vendor: ['react', 'react-dom', 'react-router-dom'],
            supabase: ['@supabase/supabase-js'],
            query: ['@tanstack/react-query'],
          },
        },
      },
    },
  };
});
