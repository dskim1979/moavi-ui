// MOAVI 보호 그룹 카드 — 순수 판단 · 사이트 표시 · 장애 전환 화살표 · 빈 문구 · 대역폭 로그
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, within } from '@testing-library/react'

import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'

import koMessages from '@/messages/ko.json'
import MoaviDrCards, { ageText, bandwidthLog, cardEntries, cardSummary, type MoaviDrCardsProps } from './MoaviDrCards'
import type { DrMapModel, MapGroup } from './MoaviDrMap'

afterEach(() => cleanup())

const NOW = Date.parse('2026-12-23T06:00:00Z')
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString()

const group = (o: Partial<MapGroup>): MapGroup => ({
  id: 'g1', name: 'ERP', home: 'a', source: 'a', lastSyncAt: ago(11), onOpen: () => {},
  vms: [{ id: 'v1', name: 'erp-db', state: 'ok', lastSyncAt: ago(11), storeA: 'ds1', storeB: 'ceph-vm' }], ...o,
} as MapGroup)

const model = (groups: MapGroup[], aNodes: number | null = 1, bNodes: number | null = 3): DrMapModel => ({
  a: { name: 'vc', location: '본사', product: 'VMware vSphere', host: 'vcenter.local', facts: [], nodes: aNodes } as any,
  b: { name: 'pve', location: 'DR 센터', product: 'Proxmox VE', host: 'pve-dr', facts: [], nodes: bNodes } as any,
  groups, storesA: [{ name: 'ds1', engine: null, usedPct: 42 }] as any, storesB: [{ name: 'ceph-vm', engine: 'rbd', usedPct: 95 }] as any,
  method: ['MOAVI 복제 엔진'], latencyMs: 2, bps: 0,
} as unknown as DrMapModel)

function render(models: DrMapModel[], o: Partial<MoaviDrCardsProps> = {}) {
  const props: MoaviDrCardsProps = {
    models, ko: true, view: 'cards', onView: vi.fn(), selected: null, onSelect: vi.fn(), panelTab: 'run', onPanelTab: vi.fn(),
    actions: () => ({ test: { desc: 'x' }, planned: { onClick: vi.fn(), desc: 'y' }, sync: { onClick: vi.fn(), desc: 'z' } }),
    snapshots: [], bandwidth: [], ...o,
  }
  renderWithProviders(<MoaviDrCards {...props} />, { locale: 'ko', messages: koMessages })
  return props
}

describe('순수 판단', () => {
  it('급한 순 · 장애 전환 표시', () => {
    const es = cardEntries([model([group({ id: 'ok', name: 'A' }), group({ id: 'bad', name: 'B', state: 'bad' }), group({ id: 'fo', name: 'C', home: 'b' })])])
    expect(es.map(e => e.group.id)).toEqual(['bad', 'ok', 'fo'])
    expect(es.find(e => e.group.id === 'fo')!.failedOver).toBe(true)
    expect(cardSummary(es)).toMatchObject({ total: 3, ok: 1, late: 2 })
  })

  it('지난 시간 글', () => {
    expect(ageText(new Date(NOW - 11 * 60_000).toISOString(), true, NOW)).toBe('11분')
    expect(ageText(new Date(NOW - 3 * 3600_000).toISOString(), false, NOW)).toBe('3h')
    expect(ageText(null, true, NOW)).toBeNull()
  })

  it('대역폭 로그는 순서가 다른 기록에서도 실제 시작과 끝, 마지막 속도를 구한다', () => {
    const end = ago(10), start = ago(30)
    expect(bandwidthLog([{ at: end, bps: 200 }, { at: start, bps: 100 }, { at: '', bps: 0 }]))
      .toEqual({ start: Date.parse(start), end: Date.parse(end), rate: 200 })
    expect(bandwidthLog([{ at: end, bps: 0 }])).toEqual({ start: Date.parse(end), end: Date.parse(end), rate: 0 })
    expect(bandwidthLog([])).toBeNull()
  })
})

describe('화면', () => {
  it('두 사이트에 같은 서버 아이콘과 실제 노드 수 표시 · 원본 왼쪽 · 정방향 화살표', () => {
    render([model([group({})])])
    expect(within(screen.getByTestId('drcard-src-g1')).getByTestId('drcard-server')).toBeInTheDocument()
    expect(within(screen.getByTestId('drcard-dr-g1')).getByTestId('drcard-server')).toBeInTheDocument()
    expect(screen.getByTestId('drcard-src-g1').textContent).toContain('VMware vSphere')
    expect(screen.getByTestId('drcard-src-g1')).toHaveTextContent('ESXi 1대')
    expect(screen.getByTestId('drcard-dr-g1')).toHaveTextContent('3 노드')
    expect(screen.getByTestId('drcard-arrow-fwd')).toBeInTheDocument()
    expect(screen.getByTestId('drcard-rpo-g1').textContent).toMatch(/^RPO \d+분$/)
  })

  it('장애 전환되면 원본은 그대로 왼쪽, 화살표만 반대', () => {
    render([model([group({ home: 'b' })])])
    expect(screen.getByTestId('drcard-src-g1').textContent).toContain('VMware vSphere')
    expect(screen.getByTestId('drcard-arrow-back')).toBeInTheDocument()
    expect(screen.getByTestId('drcard-state-g1').textContent).toContain('장애 전환됨')
  })

  it('늦은 그룹은 빨간 알약 글', () => {
    render([model([group({ state: 'warn', vms: [{ id: 'v1', name: 'erp-db', state: 'warn', lastSyncAt: ago(180) } as any] })])])
    expect(screen.getByTestId('drcard-rpo-g1').textContent).toMatch(/^지연 3시간 · 1 VM$/)
  })

  it('자료가 없으면 빈 문구, 예시 값 없음', () => {
    render([model([group({ lastSyncAt: null, vms: [{ id: 'v1', name: 'erp-db', state: 'sync', lastSyncAt: null } as any] })], null, null)])
    expect(screen.getByText('최근 스냅샷 없음')).toBeInTheDocument()
    expect(screen.getByText('최근 24시간 전송 기록이 없습니다')).toBeInTheDocument()
    expect(screen.getByTestId('drcards-sum-last').textContent).toContain('아직 없음')
  })

  it('작업 실행 순서 · 못 하는 일은 흐림 · 누르면 실행', () => {
    const p = render([model([group({})])])
    const ids = screen.getAllByTestId(/^drcards-act-/).map(x => x.getAttribute('data-testid'))
    expect(ids).toEqual(['drcards-act-test', 'drcards-act-planned', 'drcards-act-sync'])
    expect(screen.getByTestId('drcards-act-test')).toBeDisabled()
    fireEvent.click(screen.getByTestId('drcards-act-planned'))
    expect(p.actions(cardEntries(p.models)[0]).planned.onClick).toBeDefined()
  })

  it('스냅샷 · 대역폭 로그', () => {
    render([model([group({})])], { snapshots: [{ at: ago(5), ok: true, text: 'erp-db · 증분 복제 완료' }, { at: ago(65), ok: false, text: 'erp-db · 복제 실패' }], bandwidth: [{ at: ago(60), bps: 1e6 }, { at: ago(5), bps: 4e6 }] })
    expect(within(screen.getByTestId('drcards-snaps')).getByText('erp-db · 증분 복제 완료')).toBeInTheDocument()
    expect(screen.getByText('실패')).toBeInTheDocument()
    expect(screen.getByTestId('drcards-bw')).toHaveTextContent('3.8 MB/s')
    expect(screen.getByTestId('drcards-bw').querySelector('svg')).toBeNull()
  })

  it.each(['cards', 'list'] as const)('%s 보기에서 그룹 이름 단추로 선택', view => {
    const p = render([model([group({})])], { view })
    fireEvent.click(screen.getByRole('button', { name: 'ERP', pressed: true }))
    expect(p.onSelect).toHaveBeenCalledTimes(1)
  })

  it('DR 런북 열기는 작업 창, 상세 정보 탭은 VM 별 상태', () => {
    const onRunbook = vi.fn()
    render([model([group({})])], { onRunbook, panelTab: 'detail', details: <span>수치 띠</span> })
    fireEvent.click(screen.getByTestId('drcard-runbook-g1'))
    expect(onRunbook).toHaveBeenCalled()
    expect(within(screen.getByTestId('drcards-detail')).getByText('erp-db')).toBeInTheDocument()
    expect(screen.getByText('수치 띠')).toBeInTheDocument()
  })
})
