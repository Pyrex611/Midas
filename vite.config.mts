import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const resolvedBase = process.env.VITE_APP_BASE || (process.env.VERCEL ? '/dashboard/' : '/');

function htmlBaseRewritePlugin(base: string): Plugin {
  return {
    name: 'midas-html-base-rewrite',
    transformIndexHtml(html) {
      if (base === '/') return html;
      return html.replace(/href="\/vite\.svg"/g, `href="${base}vite.svg"`);
    },
  };
}

export default defineConfig({
  base: resolvedBase,
  plugins: [react(), tailwindcss(), htmlBaseRewritePlugin(resolvedBase)],
  build: {
    outDir: 'dist',
    emptyOutDir: false,
  },
  server: {
    port: 5173,
    open: !process.env.CI,
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
        secure: false,
      },
    },
  },
});