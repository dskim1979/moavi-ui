import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextIntlClientProvider } from 'next-intl'
import ko from '@/messages/ko.json'
import en from '@/messages/en.json'
import HardwarePage from './page'

vi.mock('./hardware.css', () => ({}))
const h = vi.hoisted(() => ({ admin: true, provider: true, view: true, tab: '' }))
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams({ tab: h.tab }) }))
vi.mock('next-auth/react', () => ({ useSession: () => ({ data: { user: { tenantId: h.provider ? 'default' : 'customer' } } }) }))
vi.mock('@/contexts/RBACContext', () => ({
  useRBAC: () => ({ isAdmin: h.admin, hasPermission: (p: string) => p === 'node.view' && h.view }),
}))
vi.mock('@/contexts/LicenseContext', () => ({ useLicense: () => ({ loading: false, hasFeature: () => false }) }))
vi.mock('@/hooks/useConnections', () => ({ usePVEConnections: () => ({ data: { data: [] } }) }))
vi.mock('@/components/EmptyState', () => ({ default: () => <div>denied</div> }))

const server = (id: string, health: string, value: number) => ({
  id,
  name: id,
  node: 'pve' + id,
  connId: 'c1',
  host: 'example.test',
  checkedAt: '2026-04-05T01:02:00Z',
  status: {
    health,
    temps: [{ name: 'CPU 1', health, value, unit: '°C' }],
    fans: [{ name: 'Fan A', value: 78, unit: '%', health: 'OK' }],
    psus: [{ name: 'PSU', present: true, health: 'OK' }],
    powerWatts: 300,
    issues: health === 'OK' ? [] : ['hot', 'fan'],
    log: ['vendor log'],
  },
})
function fixture() {
  return {
    hardware: {
      configured: true,
      canManage: true,
      summary: { total: 2, ok: 1, critical: 1, powerWatts: 600 },
      servers: [server('A', 'OK', 51), server('B', 'Critical', 79)],
      monitor: { enabled: true, lastRunAt: 1700000000000 },
      events: Array.from({ length: 7 }, (_, i) => ({
        at: '2026-04-0' + (i + 1) + 'T00:00:00Z',
        name: 'A',
        kind: 'new',
        serverId: 'A',
        text: 'event' + i,
        severity: 'warning',
      })),
    },
    ups: {
      canManage: true,
      devices: [
        {
          id: 'u',
          name: 'ups-a',
          status: {
            health: 'Critical',
            source: 'battery',
            runtimeMin: 16,
            chargePct: 64,
            loadPct: 43,
            inputVolts: 220,
            tempC: 24,
            replaceBattery: true,
          },
        },
      ],
    },
    disks: {
      config: { enabled: true, critPct: 4, warnPct: 12, rules: [] },
      enabled: true,
      canManage: true,
      thresholds: { critPct: 4, warnPct: 12 },
      nodes: [
        {
          connId: 'c1',
          node: 'pveB',
          disks: Array.from({ length: 11 }, (_, i) => ({
            key: 'k' + i,
            devpath: '/dev/d' + i,
            state: i === 10 ? 'warning' : 'ok',
            lifeSource: 'rule',
            lifeBasis: '173 × 0.5',
            smartRead: true,
            lifePct: i === 10 ? 11 : 83,
            tempC: 34,
            hours: 8760,
            alarms: i === 10 ? [{ severity: 'warning', text: 'wear' }] : [],
          })),
        },
      ],
    },
    servers: { servers: [{ id: 'B', name: 'B', host: 'example.test', username: 'viewer' }] },
    monitor: { config: { enabled: true, intervalMinutes: 5, failThreshold: 2 }, state: { servers: [], events: [] }, mail: {} },
  }
}
let api: ReturnType<typeof fixture>
const fetchMock = vi.fn(async (url: string) => {
  const result = api[url.split('/').at(-1) as keyof typeof api]
  return { ok: true, json: async () => result || {} }
})
const area = (id: string) => within(document.getElementById(id)!)
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
async function show(english = false) {
  render(
    <NextIntlClientProvider locale={english ? 'en' : 'ko'} messages={english ? en : ko} timeZone='UTC'>
      <HardwarePage />
    </NextIntlClientProvider>,
  )
  if (h.view) await screen.findByText(english ? 'Needs attention' : '지금 할 일')
}
beforeEach(() => {
  api = fixture()
  Object.assign(h, { admin: true, provider: true, view: true, tab: '' })
  Element.prototype.scrollIntoView = vi.fn()
  vi.stubGlobal('fetch', fetchMock.mockClear())
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('하드웨어 한눈에', () => {
  it('세 조회를 함께 표시하고 장비별 한 건과 별도 SMART 경고를 집계한다', async () => {
    await show()
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/v1/moavi/hardware', '/api/v1/moavi/ups', '/api/v1/moavi/disks'])
    expect(screen.queryByRole('tab')).toBeNull()
    expect(screen.getByText('이상 3건')).toBeVisible()
    expect(screen.getByText('600')).toBeVisible()
    expect(area('tempChart').getByRole('button', { name: 'B 79 °C' })).toBeVisible()
    expect(area('events').getAllByRole('row')).toHaveLength(5)
    expect(area('events').queryByText('event0')).toBeNull()
    fireEvent.click(area('events').getByRole('button', { name: '2' }))
    expect(area('events').getByText('event0')).toBeVisible()
    fireEvent.click(within(document.querySelector<HTMLElement>('.summary')!).getByRole('button', { name: /최고 온도.*79/ }))
    const detail = within(screen.getByRole('dialog'))
    expect(detail.getByText('78%')).toBeVisible()
    expect(detail.getByText('vendor log')).toBeVisible()
    expect(detail.getByText(/인벤토리/)).toHaveAttribute('href', '/infrastructure/inventory?selectType=node&selectId=c1:pveB')
  })
  it('서버 표를 위험 순으로 정렬하고 여러 행을 독립적으로 펼친다', async () => {
    await show()
    click('표')
    expect(area('bmc').getAllByRole('row')[1]).toHaveTextContent('pveB')
    click('B 상세 펼침·접기')
    click('A 상세 펼침·접기')
    expect(area('bmc').getAllByText('vendor log')).toHaveLength(2)
    click('이상만 1')
    expect(area('bmc').queryByText('pveA')).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  it.each(['bmc', 'ups', 'events', 'disks'])('기존 %s 주소로 이동한다', async (tab) => {
    h.tab = tab
    await show()
    await waitFor(() => expect(vi.mocked(Element.prototype.scrollIntoView).mock.instances).toContain(document.getElementById(tab)))
    if (tab !== 'disks') return
    await waitFor(() => expect(document.getElementById('smart')).toBeInTheDocument())
    expect(area('smart').getAllByRole('row')).toHaveLength(11)
    fireEvent.click(area('smart').getByRole('button', { name: '이상만 1' }))
    expect(area('smart').getAllByRole('row')).toHaveLength(2)
    fireEvent.click(area('smart').getByText('/dev/d10'))
    expect(within(screen.getByRole('dialog')).getByText(/173 × 0.5/)).toBeVisible()
  })
  it('UPS 비교표와 상세에 배터리 교체와 전압을 표시한다', async () => {
    await show(true)
    click('Compare')
    expect(area('comparison').getByText(/Replace battery/)).toBeVisible()
    click('ups-a')
    expect(within(screen.getByRole('dialog')).getByText('220 V')).toBeVisible()
  })
  it('권한이 없으면 상태를 읽지 않는다', async () => {
    h.view = false
    await show()
    expect(screen.getByText('denied')).toBeVisible()
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it.each(['admin', 'provider', 'canManage'])('관리 조건 %s 누락 시 설정을 열지 않는다', async (key) => {
    if (key === 'canManage') api.hardware.canManage = api.ups.canManage = api.disks.canManage = false
    else if (key === 'admin') h.admin = false
    else h.provider = false
    await show()
    expect(screen.queryByText('BMC 연결 설정')).toBeNull()
    expect(screen.queryByText('UPS 관리')).toBeNull()
    expect(screen.queryByText('감시 설정')).toBeNull()
  })
  it('기존 설정 컴포넌트를 열고 메일은 설정으로 이동한다', async () => {
    await show()
    click('감시 설정')
    expect(await screen.findByText('알림 메일 설정')).toHaveAttribute('href', '/settings?tab=notifications')
    click('닫기')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    click('BMC 연결 설정')
    expect(await screen.findByText('example.test')).toBeVisible()
    expect(screen.getByText('노드 자동 연결')).toBeVisible()
    click('BMC 등록')
    expect(screen.getByText('Redfish 진단')).toBeVisible()
  })
  it('감시 꺼짐과 미등록, 기록 없음, 조회 실패 시 마지막 성공 값을 구분한다', async () => {
    api.hardware.servers = []
    api.hardware.summary.total = 0
    api.hardware.configured = false
    api.hardware.monitor.enabled = false
    api.hardware.events = []
    api.disks.enabled = false
    await show()
    expect(screen.getByText('감시 꺼짐')).toBeVisible()
    expect(screen.getByText('기록이 없습니다.')).toBeVisible()
    expect(screen.getByText('BMC 등록')).toBeVisible()
    expect(area('disks').getByText('디스크 감시 꺼짐')).toBeVisible()
    fetchMock.mockRejectedValueOnce(new Error('BMC unavailable')).mockRejectedValueOnce(new Error('UPS unavailable'))
    click('새로 고침')
    expect(await screen.findByText('BMC unavailable')).toBeVisible()
    expect(area('ups').getByText('ups-a')).toBeVisible()
  })
  it('요약에서 구역으로 이동하고 쿼리의 다른 값을 보존한다', async () => {
    window.history.replaceState(null, '', '?origin=widget')
    await show()
    const summary = within(document.querySelector<HTMLElement>('.summary')!)
    fireEvent.click(summary.getByRole('button', { name: /디스크 경고/ }))
    expect(window.location.search).toBe('?origin=widget&tab=disks')
    expect(document.getElementById('smart')).toBeInTheDocument()
    click('감시 기록')
    expect(window.location.search).toBe('?origin=widget&tab=events')
    expect(document.activeElement).toBe(document.getElementById('events'))
  })
  it('무응답은 한 건으로 집계하고 확인 불가는 서버 필터에 남긴다', async () => {
    Object.assign(api.hardware.servers[0], { status: null, error: 'Timed out' })
    api.hardware.servers[1] = server('B', 'Unknown', 30)
    api.ups.devices = []
    api.disks.enabled = false
    await show()
    expect(screen.getByText('이상 1건')).toBeVisible()
    click('이상만 2')
    click('표')
    const rows = area('bmc').getAllByRole('row')
    expect(rows[1]).toHaveTextContent('Timed out')
    expect(rows[2]).toHaveTextContent('확인 불가')
  })
  it('디스크를 읽지 못해도 오류를 표시하고 없는 센서 값을 채우지 않는다', async () => {
    api.disks.nodes = [
      { node: 'pveB', connId: 'c1', disks: [], error: 'SMART unavailable' } as (typeof api.disks.nodes)[number] & { error: string },
    ]
    api.hardware.servers.forEach((r) => {
      r.status.temps = []
    })
    await show()
    expect(area('disks').getByText(/SMART unavailable/)).toBeVisible()
    expect(area('tempChart').getByText('정보 없음')).toBeVisible()
  })
  it('중복 새로 고침을 막고 1분마다 세 요약을 조회한다', async () => {
    const timer = vi.spyOn(window, 'setInterval')
    try {
      await show()
      const refresh = screen.getByRole('button', { name: '새로 고침' })
      fireEvent.click(refresh)
      expect(refresh).toBeDisabled()
      fireEvent.click(refresh)
      await waitFor(() => expect(refresh).toBeEnabled())
      expect(fetchMock).toHaveBeenCalledTimes(6)
      const tick = timer.mock.calls.find(([, ms]) => ms === 60_000)?.[0]
      expect(tick).toBeTypeOf('function')
      await act(async () => {
        await (tick as () => Promise<void>)()
      })
      expect(fetchMock).toHaveBeenCalledTimes(9)
    } finally {
      timer.mockRestore()
    }
  })
  it('서버 상세에서 선택한 BMC만 수정하며 기존 인증서·연결 시험 절차를 쓴다', async () => {
    await show()
    fireEvent.click(area('bmc').getByText('B'))
    click('BMC 수정')
    expect(await screen.findByDisplayValue('example.test')).toBeVisible()
    expect(screen.getByText('연결 시험')).toBeVisible()
    expect(screen.getByText('Redfish 진단')).toBeVisible()
    expect(fetchMock.mock.calls.filter(([url]) => url.includes('/hardware/servers'))).toHaveLength(1)
  })
  it('감시 설정에서 수명 규칙을 열고 닫아도 입력 내용을 유지한다', async () => {
    await show()
    click('감시 설정')
    const enabled = await screen.findByLabelText('하드웨어 감시 사용')
    expect(enabled).toBeChecked()
    fireEvent.click(enabled)
    click('디스크 수명 감시')
    expect(await screen.findByText('모델별 수명 규칙')).toBeVisible()
    click('규칙 추가')
    expect(screen.getByPlaceholderText('TOSHIBA*')).toBeVisible()
    click('닫기')
    expect(enabled).not.toBeChecked()
    expect(fetchMock.mock.calls.filter(([url]) => url.endsWith('/monitor'))).toHaveLength(1)
  })
  it('UPS 관리에서 기존 등록과 연결 시험 창을 연다', async () => {
    await show()
    click('UPS 관리')
    expect(await screen.findByText('UPS 등록')).toBeVisible()
    click('UPS 등록')
    expect(screen.getByDisplayValue('161')).toBeVisible()
    expect(screen.getByText('연결 시험')).toBeVisible()
  })
})
