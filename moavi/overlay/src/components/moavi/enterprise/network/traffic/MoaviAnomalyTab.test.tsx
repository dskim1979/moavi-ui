// MOAVI 이상 트래픽 화면 — 엔진 sFlow 기록(지금·7일)과 Proxmox 기록으로 그려지는지
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/traffic/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent } from '@testing-library/react'
import { SWRConfig } from 'swr'

import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'

import MoaviAnomalyTab from './MoaviAnomalyTab'

const MB = 1024 * 1024
const talkers = (week: boolean) => [
  { vmid: 1, vm_name: 'db-01', node: 'pve2', connection_id: 'c', bytes_out: week ? 4000 * MB + 30 * MB * 167 : 4000 * MB, bytes_in: 0 },
  { vmid: 2, vm_name: 'web-01', node: 'pve1', connection_id: 'c', bytes_out: week ? 9 * MB * 168 : 9 * MB, bytes_in: 0 },
]
const pairs = [{ src_ip: '10.0.0.1', dst_ip: '198.51.100.23', src_vmid: 1, bytes: 4000 * MB, protocol: 'tcp', dst_port: 443 }]

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const u = new URL(url, 'http://x')
    const week = u.searchParams.get('window') === '604800'
    let body: unknown = []
    if (u.searchParams.get('endpoint') === 'top-talkers') body = talkers(week)
    else if (u.searchParams.get('endpoint') === 'ip-pairs') body = week ? pairs : pairs
    else if (u.pathname.includes('/rrd')) body = { data: [{ time: Math.floor(Date.now() / 1000) - 600, netout: 100, netin: 1 }] }
    return { ok: true, json: async () => body } as Response
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('MoaviAnomalyTab', () => {
  it('flags the large send to a new outside address and shows the VM against its usual', async () => {
    const onOpenMap = vi.fn()
    renderWithProviders(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, revalidateOnMount: true }}>
        <MoaviAnomalyTab connectionId='c' onOpenMap={onOpenMap} onOpenFirewall={vi.fn()} />
      </SWRConfig>,
    )
    expect(await screen.findByTestId('anomaly-row-1')).toHaveAttribute('data-level', 'danger')
    expect(screen.getByTestId('anomaly-card-exfil')).toHaveTextContent('db-01 → 198.51.100.23')
    expect(screen.getByTestId('anomaly-row-1')).toHaveTextContent('×133')
    fireEvent.click(screen.getByTestId('anomaly-row-1'))
    expect(await screen.findByTestId('anomaly-detail')).toHaveTextContent('198.51.100.23')
    fireEvent.click(screen.getByRole('button', { name: 'Show on the flow map' }))
    expect(onOpenMap).toHaveBeenCalled()
  })
})
