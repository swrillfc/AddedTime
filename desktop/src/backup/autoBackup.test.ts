import { startAutoBackup } from './autoBackup'

const MINUTE = 60_000
let backUp: ReturnType<typeof vi.fn<() => Promise<unknown>>>
let due: boolean
let write: () => void
let stop: () => void

const start = (isDue: boolean) => {
  due = isDue
  stop = startAutoBackup({
    backUp,
    isDue: () => due,
    onWrite: (cb) => {
      write = cb
      return () => {
        write = () => {}
      }
    },
  })
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 27, 20, 0) })
  backUp = vi.fn(async () => {
    due = false
  })
})
afterEach(() => {
  stop()
  vi.useRealTimers()
})

test('backs up at start when none was made today', () => {
  start(true)
  expect(backUp).toHaveBeenCalledTimes(1)
})

test('does not back up at start when today already has one', () => {
  start(false)
  vi.advanceTimersByTime(60 * MINUTE)
  expect(backUp).not.toHaveBeenCalled()
})

test('backs up 10 minutes after the last change, once', () => {
  start(false)
  write()
  vi.advanceTimersByTime(9 * MINUTE)
  write()
  vi.advanceTimersByTime(9 * MINUTE)
  expect(backUp).not.toHaveBeenCalled()
  vi.advanceTimersByTime(MINUTE)
  expect(backUp).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(60 * MINUTE)
  expect(backUp).toHaveBeenCalledTimes(1)
})

test('steady typing cannot put it off for more than 30 minutes', () => {
  start(false)
  for (let i = 0; i < 31; i++) {
    write()
    vi.advanceTimersByTime(MINUTE)
  }
  expect(backUp).toHaveBeenCalledTimes(1)
})

test('a new day while the app stays open triggers one', () => {
  start(false)
  vi.setSystemTime(new Date(2026, 11, 28, 0, 5))
  due = true
  vi.advanceTimersByTime(10 * MINUTE)
  expect(backUp).toHaveBeenCalledTimes(1)
})

test('a failure is not retried until the next change or the next day', async () => {
  backUp.mockImplementation(() => Promise.reject(new Error('unplugged')))
  start(true)
  await vi.advanceTimersByTimeAsync(180 * MINUTE)
  expect(backUp).toHaveBeenCalledTimes(1)
  write()
  await vi.advanceTimersByTimeAsync(10 * MINUTE)
  expect(backUp).toHaveBeenCalledTimes(2)
  await vi.advanceTimersByTimeAsync(24 * 60 * MINUTE)
  expect(backUp).toHaveBeenCalledTimes(3)
})

test('nothing runs once stopped', () => {
  start(false)
  write()
  stop()
  vi.advanceTimersByTime(60 * MINUTE)
  expect(backUp).not.toHaveBeenCalled()
})
