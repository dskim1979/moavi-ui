import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ThemeProvider, createTheme } from '@mui/material'

vi.mock('next-intl', () => ({ useLocale: () => 'ko' }))

import MoaviDrMap, { roleOf, storeFlows, storeGroups, storeRows, type DrMapModel } from './MoaviDrMap'

const model = (over: Partial<DrMapModel> = {}): DrMapModel => ({
  a: { name: 'vcenter-01', location: '서울', product: 'VMware vSphere', host: '10.0.0.5', engine: 'CBT 읽기 · VDDK', facts: ['ESXi 3대'] },
  b: { name: 'makus-pve01', location: '대전', product: 'Proxmox VE', host: null, engine: '받는 쪽 · 복구 지점', facts: [] },
  groups: [
    { id: 'g1', name: '회계', home: 'a', lastSyncAt: new Date(Date.now() - 3 * 3600_000).toISOString(), vms: [{ id: 'v1', name: 'acc-01', state: 'warn', bytes: 40 * 2 ** 30 }] },
    { id: 'g2', name: 'ERP 업무', home: 'a', lastSyncAt: null, vms: [{ id: 'v2', name: 'erp-db', state: 'ok' }, { id: 'v3', name: 'erp-web', state: 'sync' }] },
  ],
  storesA: [{ name: 'datastore1', usedPct: 64 }], storesB: [{ name: 'thin · LVM-thin', usedPct: 38 }],
  linkA: 'VDDK · NBD', linkB: '로컬 저장소', method: ['CBT 변경분 · 4시간마다'], latencyMs: 4, bps: 180 * 2 ** 20,
  ...over,
})

afterEach(() => cleanup())

const show = (m: DrMapModel) => render(<ThemeProvider theme={createTheme({ palette: { mode: 'dark' } })}><MoaviDrMap model={m} /></ThemeProvider>)

describe('사이트 복구 구성도', () => {
  it('지역 이름이 제목, 늦은 VM 이 머리 줄에', () => {
    localStorage.removeItem('moavi.drMap.view')
    show(model())
    expect(screen.getByTestId('drmap-site-a').textContent).toBe('서울')
    expect(screen.getByTestId('drmap-site-b').textContent).toBe('대전')
    expect(screen.getByTestId('drmap-summary').textContent).toBe('늦음 1대')
    expect(screen.getByTestId('drmap-group-g1')).toBeTruthy()
    expect(screen.getByTestId('drmap-standby-g1')).toBeTruthy()
    expect(screen.getByText('응답 4 ms · 180 MB/s')).toBeTruthy()
  })
  it('운영 사이트와 재해 복구 사이트를 이름표로 구분, 양쪽에 운영 그룹이 있으면 겸용', () => {
    show(model())
    expect(screen.getByText('운영 사이트 · 원본')).toBeTruthy()
    expect(screen.getByText('재해 복구 사이트 · DR')).toBeTruthy()
    cleanup()
    show(model({ groups: [...model().groups, { id: 'g3', name: '메일', home: 'b', lastSyncAt: null, vms: [{ id: 'v9', name: 'mail', state: 'ok' }] }] }))
    expect(screen.getByText('운영 사이트 · DR 겸용')).toBeTruthy()
    expect(screen.getByText('재해 복구 사이트 · 운영 겸용')).toBeTruthy()
  })
  it('위치가 없으면 연결 이름', () => {
    show(model({ a: { ...model().a, location: null } }))
    expect(screen.getByTestId('drmap-site-a').textContent).toBe('vcenter-01')
  })
  it('그룹에 마우스를 올리면 VM 목록', async () => {
    show(model())
    fireEvent.mouseOver(screen.getByTestId('drmap-group-g2'))
    await waitFor(() => expect(screen.getByRole('tooltip').textContent).toContain('erp-web'))
    expect(screen.getByRole('tooltip').textContent).toContain('erp-db')
  })
  it('저장소 → 저장소 복제 경로: 같은 경로는 묶고 그룹 이름을 붙임, 많이 쓴 저장소 3개만', () => {
    const vm = (id: string, sa: string, sb: string, state: 'ok' | 'warn' = 'ok') => ({ id, name: id, state, storeA: sa, storeB: sb })
    const m = model({
      groups: [
        { id: 'g1', name: '회계', home: 'a', lastSyncAt: null, vms: [vm('v1', 'ds1', 'thin', 'warn')] },
        { id: 'g2', name: 'ERP', home: 'a', lastSyncAt: null, vms: [vm('v2', 'ds1', 'thin')] },
        { id: 'g3', name: '웹', home: 'a', lastSyncAt: null, vms: [vm('v3', 'ssd', 'zfs')] },
        { id: 'g4', name: '메일', home: 'b', lastSyncAt: null, vms: [vm('v4', 'ds1', 'zfs')] },
      ],
      storesA: [{ name: 'ds1', usedPct: 64 }, { name: 'ssd', usedPct: 93 }, { name: 'nfs', usedPct: 41 }, { name: 'old', usedPct: 12 }],
      storesB: [{ name: 'thin', usedPct: 38 }, { name: 'zfs', usedPct: 57 }],
    })
    const fl = storeFlows(m.groups)
    expect(fl.map(f => `${f.from}:${f.fromStore}>${f.toStore}:${f.groups.map(g => g.name).join(',')}:${f.state}`).sort())
      .toEqual(['a:ds1>thin:회계,ERP:warn', 'a:ssd>zfs:웹:ok', 'b:zfs>ds1:메일:ok'])
    expect(storeGroups(m.groups, 'b', 'zfs')).toEqual(['메일', '웹'])
    expect(storeRows(m.storesA).show.map(s => s.name)).toEqual(['ssd', 'ds1', 'nfs'])
    expect(storeRows(m.storesA).restMax).toBe(12)
    show(m)
    expect(screen.getAllByTestId('drmap-flow').map(e => e.textContent).sort()).toEqual(['←메일복제 중', '웹복제 중→', '회계 · ERP늦음→'])
    expect(screen.getByText('외 1개 · 가장 많이 쓴 곳 12%')).toBeTruthy()
  })
  it('운영 그룹이 많은 쪽이 운영 사이트', () => {
    const g = (id: string, home: 'a' | 'b') => ({ id, name: id, home, lastSyncAt: null, vms: [] })
    expect(roleOf('a', [g('1', 'b'), g('2', 'b')])).toBe('dr')
    expect(roleOf('b', [g('1', 'b'), g('2', 'b')])).toBe('src')
    expect(roleOf('b', [g('1', 'b'), g('2', 'b'), g('3', 'a')])).toBe('srcPlus')
    expect(roleOf('a', [g('1', 'b'), g('2', 'b'), g('3', 'a')])).toBe('drPlus')
  })
  it('랙 보기로 바꾸면 기억', () => {
    localStorage.removeItem('moavi.drMap.view')
    show(model())
    fireEvent.click(screen.getByTestId('drmap-view-rack'))
    expect(screen.getByTestId('drmap-rack-a-g1')).toBeTruthy()
    expect(localStorage.getItem('moavi.drMap.view')).toBe('rack')
  })
})
