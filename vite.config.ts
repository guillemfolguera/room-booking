import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import english from './src/i18n/locales/en.json';

// https://vitejs.dev/config/
export default defineConfig({
  build: {
    rollupOptions: {
      output: { manualChunks: { supabase: ['@supabase/supabase-js'] } },
    },
  },
  plugins: [
    react(),
    {
      name: 'default-page-metadata',
      transformIndexHtml(html) {
        return html.replaceAll('__TITLE__', english.meta.title)
          .replaceAll('__DESCRIPTION__', english.meta.description);
      },
    },
  ],
});
