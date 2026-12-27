import '@testing-library/jest-dom/vitest'
import { clearMocks, mockWindows } from '@tauri-apps/api/mocks'
import { mockBackend } from './backend'

// jsdom has none, and a switch inside a form uses one.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

// jsdom draws nothing, and says so at length.
HTMLCanvasElement.prototype.getContext = () => null

beforeEach(() => {
  mockWindows('main')
  mockBackend()
})
afterEach(() => clearMocks())
