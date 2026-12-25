import http from 'node:http';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/**
 * Native Node.js streaming HTTP proxy for `/api/*` in dev mode.
 * Avoids Vite's embedded `http-proxy` ECONNRESET / stream-stall bug with large
 * payloads (>100 KB) on Node.js 24 on Windows while preserving full streaming
 * backpressure, multipart uploads, PDF downloads, and cookies.
 */
function nativeApiProxyPlugin(targetHost = '127.0.0.1', targetPort = 3001): Plugin {
  return {
    name: 'obscura-native-api-proxy',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url || !req.url.startsWith('/api')) {
          next();
          return;
        }

        const headers = { ...req.headers, host: `${targetHost}:${targetPort}` };
        const upstream = http.request(
          {
            hostname: targetHost,
            port: targetPort,
            path: req.url,
            method: req.method,
            headers,
          },
          (upstreamRes) => {
            res.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.headers);
            upstreamRes.pipe(res);
          },
        );

        upstream.on('error', (err) => {
          if (!res.headersSent) {
            res.writeHead(502, { 'Content-Type': 'application/json' });
            res.end(
              JSON.stringify({
                error: {
                  code: 'API_PROXY_ERROR',
                  message: `OBSCURA API unavailable (${err.message}).`,
                },
              }),
            );
          } else {
            res.destroy(err);
          }
        });

        req.on('aborted', () => upstream.destroy());
        req.pipe(upstream);
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), nativeApiProxyPlugin('127.0.0.1', 3001)],
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (
              id.includes('/react/') ||
              id.includes('/react-dom/') ||
              id.includes('/react-router') ||
              id.includes('/scheduler/')
            ) {
              return 'vendor-react';
            }
            if (id.includes('/d3-')) {
              return 'vendor-d3';
            }
            if (id.includes('/lucide-react/')) {
              return 'vendor-icons';
            }
            if (id.includes('/zod/') || id.includes('/zustand/')) {
              return 'vendor-state';
            }
          }
          if (id.includes('/packages/core/')) {
            return 'obscura-core';
          }
          return undefined;
        },
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
});
