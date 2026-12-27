import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Dialog } from './dialog'

test.each([
  [false, 1],
  [true, 0],
])('with unsaved typing %s, a click outside closes it %i times', async (dirty, times) => {
  const onClose = vi.fn()
  render(
    <Dialog title="Edit" onClose={onClose} dirty={dirty}>
      body
    </Dialog>,
  )
  await userEvent.click(screen.getByTestId('dialog-backdrop'))
  expect(onClose).toHaveBeenCalledTimes(times)
})
