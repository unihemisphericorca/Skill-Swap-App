/** Integration suite: the client against the live Supabase project. */
const tsJest = {
  tsconfig: {
    module: 'commonjs',
    target: 'es2020',
    lib: ['es2020', 'dom'],
    esModuleInterop: true,
    allowJs: true,
    jsx: 'react-jsx',
    strict: true,
    skipLibCheck: true,
    types: ['jest', 'node'],
  },
};

module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/src'],
  testMatch: ['**/*.integration.test.ts'],
  transform: { '^.+\\.(ts|tsx)$': ['ts-jest', tsJest] },
  testTimeout: 20000,
};
