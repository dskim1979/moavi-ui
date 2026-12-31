// MOAVI 대시보드 '네트워크 보안' 위젯 — 현황과 같은 숫자 · 이상 경로(어느 통신인지) · 누르면 해당 화면 · 라이선스
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/dashboard/widgets/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, waitFor } from '@testing-library/react'

import { SWRConfig } from 'swr'

import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'

const lic = vi.hoisted(() => ({ micro: true, sflow: true }))
const state = vi.hoisted(() => ({ anomalies: [] as any[], alerts: [] as any[], suggestions: [] as any[] }))

vi.mock('@/contexts/LicenseContext', async orig => ({ ...(await orig() as any), useLicense: () => ({ hasFeature: (f: string) => (f === 'sflow_monitoring' ? lic.sflow : lic.micro), loading: false }) }))
vi.mock('@/hooks/useConnections', () => ({ usePVEConnections: () => ({ data: { data: [{ id: 'c1', name: 'GS-DC' }] }, isLoading: false }) }))
vi.mock('@/lib/api/firewall', async orig => ({ ...(await orig() as any), getClusterOptions: async () => ({ enable: 1, policy_in: 'DROP' }) }))
vi.mock('@/lib/microseg/useMicroseg', () => ({
  useMicrosegPolicy: () => ({ data: { zones: [{ id: 'z1', name: 'web' }, { id: 'z2', name: 'db' }], flows: [], clusters: [{ connection_id: 'c1' }], pending_members: [], policy: { tag_prefix: 'ms' } }, error: null }),
}))
vi.mock('@/lib/microseg/useMicrosegLists', () => ({ useMicrosegSuggestions: () => ({ data: state.suggestions, error: null }) }))
vi.mock('@/app/(dashboard)/automation/network/components/usePolicyReads', () => ({ usePolicyCoverage: () => ({ byCluster: { c1: { enabled: 25, total: 74 } }, errors: {}, loading: false }) }))
vi.mock('@/app/(dashboard)/automation/network/components/microseg/usePendingChanges', () => ({ usePendingChanges: () => ({ pending: false, count: 0, diff: null }) }))
vi.mock('@/components/moavi/enterprise/network/MoaviDriftNotice', () => ({ useDriftCount: () => ({ count: 2, failed: false, known: true }) }))
vi.mock('@/components/moavi/enterprise/network/traffic/MoaviAnomalyTab', () => ({
  useAnomalies: () => ({ data: { anomalies: state.anomalies, pairsNow: [{}], talkersNow: [] }, alerts: state.alerts, loading: false, error: null, settingsError: null }),
}))

import MoaviNetSecurityWidget, { evidenceOf } from './MoaviNetSecurityWidget'

const sug = (id: string, src: string, dst: string, dport: string, hits: number) => ({ id, status: 'pending', kind: 'blocked', src_zone_id: src, dst_zone_id: dst, src_ip: '', dst_ip: '', proto: 'tcp', dport, hits, last_seen: '2026-12-31T00:00:00Z' })

beforeEach(() => {
  lic.micro = true; lic.sflow = true
  state.anomalies = [
    { id: 'new:links', kind: 'new', level: 'info', who: 'dsg-ad01', target: '74.151.238.100', service: 'HTTPS', count: 2, pairKeys: ['a', 'b'] },
    { id: 'spike:7', kind: 'spike', level: 'danger', vmid: 7, who: 'web-01', target: 'db-01', ratio: 12.6, bytes: 1, pairKeys: [] },
  ]
  state.alerts = [{ connectionId: 'c1', anomalyId: 'spike:7', lastSeen: '2026-12-31T00:41:08Z', status: 'active' }]
  state.suggestions = [sug('s1', 'z1', 'z2', '3306', 486), sug('s2', 'z1', 'z2', '3306', 14), sug('s3', 'z2', 'z1', '22', 324)]
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ collector_enabled: true, agents: [{ connection_id: 'c1', state: 'receiving', last_seen: '2026-12-31T00:42:00Z' }] })))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('MoaviNetSecurityWidget', () => {
  it('shows the anomalies with which path they are about, worst first, and the four figures of the overview', async () => {
    renderWithProviders(<SWRConfig value={{ provider: () => new Map(), revalidateOnMount: true }}><MoaviNetSecurityWidget /></SWRConfig>)
    const paths = await screen.findByTestId('net-widget-paths')
    const rows = paths.querySelectorAll('[data-testid^="net-widget-path-"]')
    expect(rows[0]).toHaveTextContent(/web-01.*db-01/)
    expect(rows[0]).toHaveTextContent(/12\.6배|12\.6× usual/)
    expect(rows[1]).toHaveTextContent(/dsg-ad01.*74\.151\.238\.100.*(외 1개|\+1 more)/)
    // 막힌 통신은 현황과 같은 보류 관찰 누적 (486 + 14 + 324)
    expect(screen.getByTestId('net-widget-blocked')).toHaveTextContent('824')
    expect(screen.getByTestId('net-widget-drift')).toHaveTextContent('2')
    expect(screen.getByTestId('net-widget-vms')).toHaveTextContent(/25\s*\/\s*74/)
    expect(await screen.findByText(/sFlow (수신 )?1\/1/)).toBeInTheDocument()
  })
  it('opens the matching screen of network security for the connection', async () => {
    renderWithProviders(<SWRConfig value={{ provider: () => new Map(), revalidateOnMount: true }}><MoaviNetSecurityWidget /></SWRConfig>)
    expect(await screen.findByTestId('net-widget-path-spike:7')).toHaveAttribute('href', '/automation/network?connection=c1&vm=7')
    expect(screen.getByTestId('net-widget-path-new:links')).toHaveAttribute('href', '/automation/network?connection=c1&tab=dashboard')
    expect(screen.getByTestId('net-widget-blocked')).toHaveAttribute('href', '/automation/network?connection=c1&tab=microseg&sub=observation')
    expect(screen.getByTestId('net-widget-drift')).toHaveAttribute('href', '/automation/network?connection=c1&tab=microseg&sub=drifts')
    expect(screen.getByTestId('net-widget-vms')).toHaveAttribute('href', '/automation/network?connection=c1&tab=firewalling')
  })
  it('says the last hour was clean when samples came in and nothing was found', async () => {
    state.anomalies = []
    renderWithProviders(<SWRConfig value={{ provider: () => new Map(), revalidateOnMount: true }}><MoaviNetSecurityWidget /></SWRConfig>)
    expect(await screen.findByText(/최근 1시간 동안 찾은 이상이 없습니다|No anomalies in the last hour/)).toBeInTheDocument()
  })
  it('without micro-segmentation only shows the Enterprise badge', () => {
    lic.micro = false
    renderWithProviders(<SWRConfig value={{ provider: () => new Map(), revalidateOnMount: true }}><MoaviNetSecurityWidget /></SWRConfig>)
    expect(screen.getByText(/Enterprise/)).toBeInTheDocument()
    expect(screen.queryByTestId('moavi-net-widget')).toBeNull()
  })
  it('evidence lines match the overview card', () => {
    expect(evidenceOf({ kind: 'scan', count: 32 } as any, true)).toBe('대상 32곳')
    expect(evidenceOf({ kind: 'spike', ratio: 4.8 } as any, true)).toBe('평소의 4.8배')
    void waitFor
  })
})
