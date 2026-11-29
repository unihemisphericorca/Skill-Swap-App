/** Unit suite: pure rules, no network, no device. Run with `npm test`. */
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
  testMatch: ['**/*.test.ts'],
  testPathIgnorePatterns: ['/node_modules/', '\\.integration\\.test\\.ts$'],
  transform: { '^.+\\.(ts|tsx)$': ['ts-jest', tsJest] },
  collectCoverageFrom: ['src/lib/rules.ts'],
  coverageReporters: ['text', 'text-summary'],
};
