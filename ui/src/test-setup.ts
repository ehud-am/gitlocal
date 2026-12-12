import '@testing-library/jest-dom/vitest'

if (!navigator.clipboard) {
  Object.defineProperty(navigator, 'clipboard', {
    value: {
      writeText: async () => undefined,
    },
    configurable: true,
  })
}
