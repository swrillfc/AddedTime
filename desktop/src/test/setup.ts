import '@testing-library/jest-dom/vitest'
import { clearMocks } from '@tauri-apps/api/mocks'
import { mockBackend } from './backend'

// jsdom has none, and a switch inside a form uses one.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeEach(() => void mockBackend())
afterEach(() => clearMocks())
