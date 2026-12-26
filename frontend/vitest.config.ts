import path from 'node:path';
import { defineConfig } from 'vitest/config';

// Teste de componente pede o navegador simulado com `// @vitest-environment jsdom` na primeira linha.
export default defineConfig({
  resolve: { alias: { '@': path.join(import.meta.dirname, 'src') } },
  test: { environment: 'node', include: ['{src,scripts,sw}/**/*.test.{ts,tsx,mjs}'] },
});
