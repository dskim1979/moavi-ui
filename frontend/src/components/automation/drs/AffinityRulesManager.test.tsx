import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'

import en from '@/messages/en.json'

import AffinityRulesManager, { type AffinityRule } from './AffinityRulesManager'

afterEach(cleanup)

const rule = (over: Partial<AffinityRule>): AffinityRule => ({
  id: 'r1',
  name: 'Tag: web',
  type: 'anti-affinity',
  connectionId: 'c1',
  enabled: true,
  required: false,
  vmids: [],
  nodes: [],
  ...over
})

// The real messages: the counts are ICU strings with a <strong> tag, which
// plain t() refuses and renders as the bare key.
const renderRules = (rules: AffinityRule[]) =>
  render(
    <NextIntlClientProvider locale='en' messages={en as Record<string, unknown>} onError={error => { throw error }}>
      <AffinityRulesManager
        rules={rules}
        vms={[]}
        nodes={[]}
        connectionId='c1'
        onCreateRule={vi.fn()}
        onUpdateRule={vi.fn()}
        onDeleteRule={vi.fn()}
      />
    </NextIntlClientProvider>
  )

describe('AffinityRulesManager rule source notices', () => {
  it('counts the rules detected from tags, the count in bold', () => {
    renderRules([rule({ id: 't1', fromTag: true }), rule({ id: 't2', fromTag: true })])

    const count = screen.getByText('2', { selector: 'strong' })

    expect(count.parentElement?.textContent).toBe('2 rule(s) automatically detected via Proxmox tags')
  })

  it('counts the rules configured from pools, the count in bold', () => {
    renderRules([rule({ id: 'p1', fromPool: true })])

    const count = screen.getByText('1', { selector: 'strong' })

    expect(count.parentElement?.textContent).toBe('1 rule(s) configured via pools')
  })
})

describe('AffinityRulesManager failed writes', () => {
  const renderWith = (handlers: { onUpdateRule?: any; onDeleteRule?: any }) =>
    render(
      <NextIntlClientProvider locale='en' messages={en as Record<string, unknown>} onError={error => { throw error }}>
        <AffinityRulesManager
          rules={[rule({ id: 'r1', name: 'web-apart' })]}
          vms={[]}
          nodes={[]}
          connectionId='c1'
          onCreateRule={vi.fn()}
          onUpdateRule={handlers.onUpdateRule ?? vi.fn()}
          onDeleteRule={handlers.onDeleteRule ?? vi.fn()}
        />
      </NextIntlClientProvider>
    )

  it('tells when switching a rule off failed, with the server reason', async () => {
    const onUpdateRule = vi.fn().mockRejectedValue(Object.assign(new Error('engine unavailable'), { status: 502 }))
    renderWith({ onUpdateRule })

    fireEvent.click(screen.getByLabelText('web-apart'))

    expect(await screen.findByTestId('drs-rule-toggle-error')).toHaveTextContent('Could not disable the rule "web-apart". (engine unavailable)')
  })

  it('names the rule when asking to delete, and keeps the dialog with the reason when it fails', async () => {
    const onDeleteRule = vi.fn().mockRejectedValue(Object.assign(new Error('Forbidden'), { status: 403 }))
    renderWith({ onDeleteRule })

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Delete the rule "web-apart"? This cannot be undone.')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))

    await waitFor(() => expect(onDeleteRule).toHaveBeenCalledWith('r1'))
    expect(await screen.findByTestId('drs-rule-delete-error')).toHaveTextContent('Could not delete the rule "web-apart". You do not have permission for this action.')
  })
})
