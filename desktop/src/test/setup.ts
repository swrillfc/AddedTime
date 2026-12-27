import '@testing-library/jest-dom/vitest'
import { clearMocks } from '@tauri-apps/api/mocks'
import { mockBackend } from './backend'

beforeEach(() => void mockBackend())
afterEach(() => clearMocks())
