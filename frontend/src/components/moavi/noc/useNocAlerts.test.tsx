import { act, cleanup } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { renderWithProviders } from '@/__tests__/setup/renderWithProviders'

const h = vi.hoisted(() => ({ enterprise: true, manage: true, requireOk: vi.fn(async () => ({})), ackBmc: vi.fn(async () => {}), keys: [] as Array<string | null>, dash: undefined as any }))

vi.mock('next-auth/react', async o => ({ ...(await o<object>()), useSession: () => ({ data: { user: { name: 'kim' } } }) }))
vi.mock('@/contexts/LicenseContext', async o => ({ ...(await o<object>()), useLicense: () => ({ isEnterprise: h.enterprise, loading: false }) }))
vi.mock('@/contexts/RBACContext', async o => ({ ...(await o<object>()), useRBAC: () => ({ hasPermission: () => h.manage }) }))
vi.mock('@/hooks/useRefreshInterval', () => ({ useRefreshInterval: () => 0 }))
vi.mock('@/hooks/useAlerts', () => ({ useOrchestratorAlerts: (on: boolean) => ({ data: on ? { data: [{ id: 'e1', connection_id: 'c1', severity: 'critical', status: 'active', resource: 'n1', message: 'engine', first_seen_at: '2026-12-19T00:00:00Z', last_seen_at: '2026-12-19T01:00:00Z' }] } : undefined, isLoading: false, mutate: vi.fn() }) }))
vi.mock('@/hooks/useSWRFetch', () => ({ useSWRFetch: (k: string | null) => { h.keys.push(k); return { data: k === '/api/v1/dashboard?fast=1' ? { data: h.dash ?? { alerts: [{ severity: 'crit', message: 'raw', i18nKey: 'alerts.messages.nodeOffline', i18nParams: { node: 'n9' }, entityType: 'node', entityId: 'n9', entityName: 'n9', connId: 'c1', metric: 'status', time: '2026-12-19T01:00:00Z' }] } } : undefined, isLoading: false } } }))
vi.mock('@/components/moavi/moaviBmcAlertRows', () => ({ isBmcAlertId: (id: string) => id.startsWith('bmc'), ackBmcAlerts: h.ackBmc, useMoaviBmcAlertRows: () => ({ rows: [{ id: 'bmc1', connection_id: 'c1', severity: 'warning', status: 'active', resource: 'n1', message: 'fan', first_seen_at: 1, last_seen_at: 1 }], mutate: vi.fn() }) }))
vi.mock('@/components/moavi/vmware/vmwareModel', () => ({ isVmwareAlertId: () => false, hvAlarmItems: vi.fn(), postHvAlarmAction: vi.fn(), useVmwareAll: () => ({ conns: [], reload: vi.fn() }), vmwareAlertRows: () => [] }))
vi.mock('@/components/moavi/vmware/replicaAlerts', () => ({ isReplicaAlertId: () => false, useReplicaAlertRows: () => [] }))
vi.mock('@/components/moavi/enterprise/network/traffic/netAnomalyAlertRows', () => ({ isNetAnomalyAlertId: () => false, ackNetAnomalyAlerts: vi.fn(), useNetAnomalyAlertRows: () => ({ rows: [], mutate: vi.fn() }) }))
vi.mock('@/lib/api/fetchJsonSafe', async o => ({ ...(await o<object>()), requireOk: h.requireOk }))

import { useNocAlerts } from './useNocAlerts'

let got: ReturnType<typeof useNocAlerts>
// eslint-disable-next-line react-hooks/globals
function Probe() { got = useNocAlerts(false); return null }

beforeEach(() => { h.enterprise = true; h.manage = true; h.dash = undefined; h.keys.length = 0; vi.clearAllMocks() })
afterEach(cleanup)

describe('useNocAlerts', () => {
  it('sends each acknowledgement to the source of the alert', async () => {
    renderWithProviders(<Probe />)
    expect(got.alerts.map(a => a.id)).toEqual(['e1', 'bmc1'])
    await act(async () => { await got.ack(got.alerts[0]); await got.ack(got.alerts[1]) })
    expect(h.requireOk).toHaveBeenCalledTimes(1)
    expect(h.requireOk).toHaveBeenCalledWith('/api/v1/orchestrator/alerts/e1/acknowledge', expect.objectContaining({ method: 'POST' }))
    expect(h.ackBmc).toHaveBeenCalledWith(['bmc1'])
  })
  it('offers no acknowledgement without alerts.manage', () => {
    h.manage = false
    renderWithProviders(<Probe />)
    expect(got.alerts.every(a => !a.canAck)).toBe(true)
  })
  it('adds what only the dashboard evaluates, without repeating the engine', () => {
    h.dash = { alertRows: [{ severity: 'crit', message: 'PBS', entityType: 'pbs', entityId: 'p', metric: 'storage', time: 1, localOnly: true }, { severity: 'crit', message: 'n1', entityType: 'node', entityId: 'n1', metric: 'status', time: 1, localOnly: false }] }
    renderWithProviders(<Probe />)
    expect(got.alerts.map(a => a.what)).toEqual(['engine', 'fan', 'PBS'])
  })
  it('uses the dashboard alerts in other editions, translated and without a made-up start', () => {
    h.enterprise = false
    renderWithProviders(<Probe />)
    expect(h.keys).toContain('/api/v1/dashboard?fast=1')
    expect(got.alerts).toHaveLength(1)
    expect(got.alerts[0]).toMatchObject({ severity: 'critical', siteId: 'c1', since: 0, canAck: false })
    expect(got.alerts[0].what).toContain('n9')
    expect(got.alerts[0].what).not.toBe('raw')
  })
})
