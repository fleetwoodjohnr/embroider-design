module.exports = {
  root: true,
  parser: '@typescript-eslint/parser',
  parserOptions: {
    ecmaVersion: 2022,
    sourceType: 'module',
  },
  plugins: ['@typescript-eslint'],
  extends: ['eslint:recommended', 'plugin:@typescript-eslint/recommended'],
  env: {
    node: true,
    es2022: true,
    browser: true,
  },
  // Generated catalogue data: megabytes of path strings, nothing to lint.
  ignorePatterns: ['dist/', 'out/', 'release/', 'node_modules/', '*.cjs', '*.generated.ts'],
  rules: {
    // A rest sibling is how a property is left out of a copy: `{ a: _, ...rest }`.
    '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', ignoreRestSiblings: true }],
    '@typescript-eslint/no-explicit-any': 'off',
  },
};
