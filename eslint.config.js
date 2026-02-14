import eslintConfigPrettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  // Global ignores
  {
    ignores: ['**/dist/**', '**/node_modules/**', '**/*.js', '!eslint.config.js'],
  },

  // Base TypeScript recommended rules for all TS files
  ...tseslint.configs.recommended,

  // Relax no-explicit-any to warn across the codebase
  {
    files: ['packages/*/src/**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'warn',
    },
  },

  // Server files: Node.js environment
  {
    files: ['packages/server/src/**/*.ts'],
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
  },

  // Web files: browser environment + React hooks rules
  {
    files: ['packages/web/src/**/*.{ts,tsx}'],
    plugins: {
      'react-hooks': reactHooks,
    },
    languageOptions: {
      globals: {
        ...globals.browser,
      },
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // Downgrade set-state-in-effect to warn — many legitimate patterns
      // (loading states, derived state sync) trigger this strict rule
      'react-hooks/set-state-in-effect': 'warn',
    },
  },

  // Prettier must be last to override formatting rules
  eslintConfigPrettier,
);
