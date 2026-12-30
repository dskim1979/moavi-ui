import { afterEach, it, expect, vi } from 'vitest'
import { cleanup, fireEvent, waitFor } from '@testing-library/react'
import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'
import type { MicrosegPolicy } from '@/lib/microseg/types'
import type { Edits } from './RuleDialog'
import type { Anomaly } from '../traffic/anomalyModel'
import type { Guest, Route } from './model'
import ResponseDialog, { type Action } from './ResponseDialog'

const apply = vi.hoisted(() => vi.fn().mockResolvedValue({ ok: true }))
vi.mock('../traffic/MoaviAnomalyTab', () => ({
  blockRuleOf: () => ({ type: 'out', vmid: 1, proto: 'tcp', dport: '443', dest: '203.0.113.5' }),
  applyAnomalyBlock: apply,
}))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})
function mount(action: Action, firewall = true, stale = false) {
  const guest = { name: 'web', key: 'c/qemu/1', connectionId: 'c', node: 'node1', vmid: 1, zone: 'web', firewall } as Guest
  const issue: Anomaly = {
    kind: 'exfil',
    level: 'danger',
    vmid: 1,
    who: 'web',
    id: 'target',
    pairKeys: ['10.0.0.1|203.0.113.5|tcp|443'],
  }
  const flow = { id: 'f', src_zone_id: 'web', dst_zone_id: 'app', proto: 'tcp', dport: '443' }
  const policy = {
    version: 1,
    zones: [
      { id: 'web', name: 'web' },
      { id: 'app', name: 'app' },
    ],
    flows: [flow],
    exceptions: [],
  } as unknown as MicrosegPolicy
  const route = { proto: 'tcp', port: '443', from: { zone: 'web' }, to: { zone: 'app' } } as Route
  const remove = vi.fn().mockResolvedValue(undefined)
  const success = vi.fn(),
    saved = vi.fn(),
    plan = vi.fn(),
    go = vi.fn()
  renderWithProviders(
    <ResponseDialog
      response={{ guest, issue, action, route }}
      current={stale ? undefined : issue}
      policy={policy}
      connection='c'
      vm={[guest]}
      samples={[]}
      edits={{ deleteFlow: remove } as unknown as Edits}
      firewall={go}
      plan={plan}
      policyPage={vi.fn()}
      close={vi.fn()}
      reload={vi.fn()}
      saved={saved}
      success={success}
      canWrite
    />,
  )
  return { remove, success, saved, plan, go, flow }
}
it('방화벽이 꺼진 VM은 방화벽 확인으로 연결한다', () => {
  const { go } = mount('isolate', false)
  expect(screen.getByText('Enable VM and NIC firewall protection first.')).toBeInTheDocument()
  fireEvent.click(screen.getByText('VM firewalls'))
  expect(go).toHaveBeenCalledOnce()
  expect(apply).not.toHaveBeenCalled()
})
it('경보가 사라지면 차단할 수 없다', () => {
  mount('blockIP', true, true)
  expect(screen.getByText('Confirm and apply now')).toBeDisabled()
})
it('IP 차단은 확인 뒤 기존 방화벽 처리만 호출한다', async () => {
  const { success, remove } = mount('blockIP')
  expect(apply).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('Confirm and apply now'))
  await waitFor(() => expect(success).toHaveBeenCalledOnce())
  expect(apply).toHaveBeenCalledWith(expect.objectContaining({ vmid: 1, dport: '443' }), { node: 'node1', conn: 'c' }, 'exfil')
  expect(remove).not.toHaveBeenCalled()
})
it.each(['Save draft', 'Save and review'])('경로 끊기는 허용 흐름을 초안에서만 제거한다 (%s)', async (label) => {
  const { remove, saved, plan, flow } = mount('cut')
  expect(remove).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText(label))
  await waitFor(() => expect(saved).toHaveBeenCalledOnce())
  expect(remove).toHaveBeenCalledWith(flow)
  expect(plan).toHaveBeenCalledTimes(label === 'Save draft' ? 0 : 1)
  expect(apply).not.toHaveBeenCalled()
})
