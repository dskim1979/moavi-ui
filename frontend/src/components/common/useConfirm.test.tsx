import { afterEach, describe, expect, it } from 'vitest'
import { cleanup } from '@testing-library/react'
import { useState } from 'react'

import { renderWithProviders, screen, userEvent, waitFor, within } from '@/__tests__/setup/renderWithProviders'

import { useConfirm } from './useConfirm'

/* TTA-26-03298: the product's one confirmation, in place of window.confirm(). */

function Harness({ opts }: { opts?: Partial<Parameters<ReturnType<typeof useConfirm>['confirm']>[0]> }) {
  const { confirm, confirmDialog } = useConfirm()
  const [answer, setAnswer] = useState('none')

  return (
    <>
      {confirmDialog}
      <button onClick={async () => setAnswer(String(await confirm({ message: 'Delete "web-01"?', ...opts })))}>ask</button>
      <span data-testid='answer'>{answer}</span>
    </>
  )
}

afterEach(cleanup)

describe('useConfirm', () => {
  it('asks in a themed dialog titled as a deletion and answers true on Delete', async () => {
    renderWithProviders(<Harness />)
    await userEvent.click(screen.getByRole('button', { name: 'ask' }))
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent('Confirm deletion')
    expect(dialog).toHaveTextContent('Delete "web-01"?')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(screen.getByTestId('answer')).toHaveTextContent('true'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('answers false on Cancel', async () => {
    renderWithProviders(<Harness />)
    await userEvent.click(screen.getByRole('button', { name: 'ask' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.getByTestId('answer')).toHaveTextContent('false'))
  })

  it('takes its own title and button for an action that is not a deletion', async () => {
    renderWithProviders(<Harness opts={{ title: 'Revoke', confirmLabel: 'Revoke', color: 'warning' }} />)
    await userEvent.click(screen.getByRole('button', { name: 'ask' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('heading', { name: 'Revoke' })).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Revoke' }))
    await waitFor(() => expect(screen.getByTestId('answer')).toHaveTextContent('true'))
  })
})
