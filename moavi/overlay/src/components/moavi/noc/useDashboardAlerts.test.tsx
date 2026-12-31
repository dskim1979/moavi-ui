// MOAVI 대시보드 경보 — 관제 화면과 같은 수, 읽지 못하면 원래 값
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/noc/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { cleanup } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { renderWithProviders } from '@/__tests__/setup/renderWithProviders'
import { externalSite, nocState, pveSite, rowAlert } from '@/lib/moavi/noc/model'

const row = (id: string, severity: string, status = 'active', o = {}) => ({ id, connection_id: 'c1', severity, status, resource: 'n1', resource_type: 'node', message: id, first_seen_at: 1, last_seen_at: 1, ...o })
const item = (r: any, dash?: any) => ({ alert: rowAlert(r, true), row: r, dash })
const h = vi.hoisted(() => ({ noc: {} as any, can: true }))

vi.mock('@/contexts/RBACContext', async o => ({ ...(await o<object>()), useRBAC: () => ({ hasPermission: () => h.can }) }))
vi.mock('@/contexts/LicenseContext', () => ({ Features: { ALERTS: 'alerts' }, useLicense: () => ({ isEnterprise: false, hasFeature: () => false }) }))
vi.mock('@/hooks/useAlerts', () => ({ useOrchestratorAlerts: () => ({}), useAlertsSummary: () => ({}) }))
vi.mock('./useNocAlerts', () => ({ useNocAlerts: () => h.noc }))

import { useDashboardAlerts } from './useDashboardAlerts'

let got: any
const data = { alerts: [{ severity: 'warn' }], alertsSummary: { crit: 0, warn: 1 }, clusters: [{ id: 'c1', name: 'Main' }], downConnections: [{ id: 'c2', name: 'Branch' }] }
// eslint-disable-next-line react-hooks/globals
function Probe() { got = useDashboardAlerts(data); return null }

beforeEach(() => {
  const pbs = { severity: 'crit', message: 'PBS full', source: 'pbs', entityType: 'pbs', localOnly: true }
  const items = [item(row('e1', 'critical')), item(row('e2', 'critical', 'acknowledged')), item(row('v1', 'warning', 'active', { connection_id: 'v', _moaviVmware: true, _moaviKind: 'vmware' })), item({ ...row('p', 'crit'), connection_id: '' }, pbs)]
  h.can = true
  h.noc = { items, alerts: items.map(i => i.alert), conns: [{ id: 'v', name: 'vCenter', type: 'vmware', ok: true, monitor: { hosts: [], vms: [] } }, { id: 'x', name: 'XCP', type: 'xcpng', ok: false }], loading: false, failed: false }
})
afterEach(cleanup)

describe('useDashboardAlerts', () => {
  it('counts exactly what the control room counts', () => {
    renderWithProviders(<Probe />)
    const sites = [pveSite({ id: 'c1', name: 'Main', status: 'online', nodes: [{ node: 'n1', status: 'online' }] }, null), pveSite({ id: 'c2', name: 'Branch', status: 'offline', nodes: [] }, null), ...h.noc.conns.map(externalSite)]
    const noc = nocState(sites, h.noc.alerts)
    expect(got.alertsSummary).toMatchObject({ crit: noc.critical, warn: noc.warning, complete: true })
    expect(got.alertsSummary).toMatchObject({ crit: 4, warn: 1 })
    expect(got.alerts).toHaveLength(5)
  })

  it('names the connection, keeps the dashboard copy and links no Proxmox node for other hypervisors', () => {
    renderWithProviders(<Probe />)
    expect(got.alerts.find((a: any) => a.message === 'e1')).toMatchObject({ source: 'Main', entityType: 'node', connId: 'c1' })
    expect(got.alerts.find((a: any) => a.message === 'v1')).toMatchObject({ source: 'vCenter', sourceType: 'vmware', entityType: '' })
    expect(got.alerts.some((a: any) => a.message === 'PBS full')).toBe(true)
  })

  it('keeps the original figures while loading, on failure and without the permission', () => {
    h.noc.loading = true
    renderWithProviders(<Probe />)
    expect(got).toBe(data)
    h.noc.loading = false; h.noc.failed = true
    renderWithProviders(<Probe />)
    expect(got).toBe(data)
    h.noc.failed = false; h.can = false
    renderWithProviders(<Probe />)
    expect(got).toBe(data)
  })
})
