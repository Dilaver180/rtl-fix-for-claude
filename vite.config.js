import { defineConfig } from 'vite';

// The showcase reads optional samples from ../private (real texts kept out of the public repository; not included).
// Only this folder and ../private are allowed, not the whole parent folder (review, 12.12).
export default defineConfig({
  server: {
    host: '127.0.0.1',
    fs: { allow: ['.', '../private'] },
  },
});
