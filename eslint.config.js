// Lint configuration for SkillSwap.
// Expo's shared flat config, with the generated folders and the vendored
// template code left alone.
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  ...expoConfig,
  {
    ignores: ['dist/*', '.expo/*', 'node_modules/*', 'docs/_build/*'],
    rules: {
      // A warning is enough for a missing dependency in an effect; the app is
      // checked by the tests, not by this rule.
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
]);
