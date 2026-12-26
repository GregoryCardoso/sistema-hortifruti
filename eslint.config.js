const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
  // O front tem o próprio lint, com outra versão do ESLint.
  { ignores: ['frontend/', '.claude/', 'coverage/', 'playwright-report/', 'test-results/'] },
  js.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'commonjs', globals: globals.node },
  },
  {
    files: ['backend/tests/**/*.js', 'backend/**/*.test.js'],
    languageOptions: { globals: globals.jest },
  },
  {
    // As funções de `page.evaluate` rodam no navegador.
    files: ['e2e/**/*.js'],
    languageOptions: { globals: globals.browser },
  },
];
