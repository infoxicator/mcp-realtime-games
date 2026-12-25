import { defineConfig } from 'vite';

export default defineConfig({
  // Relative links, because the server puts its own address in front of them for the app in a chat.
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 1500, rollupOptions: { input: ['index.html', 'mcp-app.html'] } },
});
