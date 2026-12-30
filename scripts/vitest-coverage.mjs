export function coverageOf(include) {
  return {
    provider: 'v8',
    reporter: ['text-summary', 'json-summary'],
    reportsDirectory: 'coverage',
    include,
    exclude: ['**/*.test.*', '**/__tests__/**'],
  };
}
