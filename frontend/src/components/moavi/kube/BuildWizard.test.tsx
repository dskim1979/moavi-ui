// MOAVI 쿠버네티스 만들기 — 마법사를 처음부터 끝까지, 진행 카드, 작업 노드 더하기. 서버 응답만 가짜
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SWRConfig } from 'swr'

vi.mock('next-intl', () => ({ useLocale: () => 'ko', useTranslations: () => (k: string) => k }))

import { buildInput } from '@/lib/moavi/kube/build/plan'
import { STEPS } from '@/lib/moavi/kube/build/store'

import BuildProgress from './BuildProgress'
import { STEP_LIST } from './buildSteps'
import BuildWizard, { AddWorkers, freeVmids } from './BuildWizard'

vi.mock('@/lib/db/prisma', () => ({ prisma: {} }))
vi.mock('@/lib/crypto/secret', () => ({}))

const GB = 1024 ** 3
const hosts = ['pve1', 'pve2', 'pve3']
const options = { hosts: hosts.map(name => ({ name, online: true, free: 64 * GB, cores: 16, image: true })), storages: [{ name: 'ceph', hosts, shared: true, free: 900 * GB }, { name: 'local-lvm', hosts: ['pve1'], shared: false, free: 100 * GB }], bridges: [{ name: 'vmbr0', hosts }], nextVmid: 200, usedVmids: [201], unread: [] }
let posts: any[] = []
let answer: () => Response
const ok = (data: unknown) => new Response(JSON.stringify({ data }), { status: 200 })
beforeEach(() => {
  posts = []
  answer = () => ok({})
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method) { posts.push({ url, method: init.method, body: init.body ? JSON.parse(String(init.body)) : null }); return answer() }

    return ok(String(url).includes('/connections') ? [{ id: 'c1', name: 'Edge-DC' }] : options)
  }))
})
const show = (ui: React.ReactElement) => render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{ui}</SWRConfig>)
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const next = async () => { await waitFor(() => expect((screen.getByRole('button', { name: '다음' }) as HTMLButtonElement).disabled).toBe(false)); fireEvent.click(screen.getByRole('button', { name: '다음' })) }
const toPlacement = async () => {
  type('클러스터 이름', 'prod')
  await next()
  type('첫 노드 주소', '10.0.0.21')
  type('게이트웨이', '10.0.0.1')
  type('대표 주소', '10.0.0.23')
  await next()
}
const nodes = [{ name: 'prod-m1', role: 'server', host: 'pve1', vmid: 200, ip: '10.0.0.21' }, { name: 'prod-w2', role: 'worker', host: 'pve2', vmid: 202, ip: '10.0.0.22' }]
const build = (more: object = {}): any => ({ id: 'b1', status: 'running', stalled: false, step: 'vms', createdAt: new Date().toISOString(), log: [], nodes: { 'prod-m1': { state: 'vm' }, 'prod-w2': { state: 'wait' } }, input: { name: 'prod', connectionId: 'c1', image: 'ubuntu-2404', storage: 'ceph', bridge: 'vmbr0', gateway: '10.0.0.1', prefix: 24, dns: ['10.0.0.1'], vip: null, version: 'stable', serverSize: { cores: 2, memory: 4096, disk: 40 }, workerSize: { cores: 4, memory: 8192, disk: 60 }, nodes }, ...more })

describe('wizard', () => {
  it('opens even when another screen cached the same connection list as {data}', async () => {
    // DRS·사이트 복구는 같은 주소를 {data:[...]} 째로 캐시함. 같은 키를 쓰면 .map 이 깨졌음
    const cache = new Map<string, any>([['/api/v1/connections?type=pve', { data: { data: [{ id: 'x', name: 'Other' }] } }]])
    render(<SWRConfig value={{ provider: () => cache, dedupingInterval: 0 }}><BuildWizard onClose={vi.fn()} onStarted={vi.fn()} /></SWRConfig>)
    expect(await screen.findByText('Edge-DC')).toBeTruthy()
  })
  it('goes from a name to a plan the server takes, spread over the servers', async () => {
    const onStarted = vi.fn()
    show(<BuildWizard onClose={vi.fn()} onStarted={onStarted} />)
    await toPlacement()
    expect(await screen.findByText('서버 한 대가 멈추면')).toBeTruthy()
    expect(screen.getAllByText(/관리 기능이 이어짐/)).toHaveLength(3)
    await next()
    expect(screen.getByText(/나중에 설치해도 됩니다/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '만들기' }))
    await waitFor(() => expect(onStarted).toHaveBeenCalled())
    const { url, body } = posts[0]
    expect(url).toBe('/api/v1/moavi/kube/builds')
    expect(buildInput.safeParse(body).success).toBe(true)
    // 대표 주소와 쓰고 있는 VM 번호는 건너뜀
    expect(body.nodes.map((n: any) => [n.name, n.ip, n.vmid])).toEqual([['prod-m1', '10.0.0.21', 200], ['prod-m2', '10.0.0.22', 202], ['prod-m3', '10.0.0.24', 203], ['prod-w1', '10.0.0.25', 204], ['prod-w2', '10.0.0.26', 205]])
    expect(new Set(body.nodes.slice(0, 3).map((n: any) => n.host)).size).toBe(3)
    expect(body.dns).toEqual(['10.0.0.1'])
    // 백업(Velero)은 고르지 않아도 기본으로 함께, 저장소는 만든 뒤에 정함
    expect(body.apps.map((a: any) => a.chart)).toEqual(['velero'])
    expect(body.velero).toBeUndefined()
  })
  it('makes an RKE2 cluster when it is picked, with bigger management nodes', async () => {
    const onStarted = vi.fn()
    show(<BuildWizard onClose={vi.fn()} onStarted={onStarted} />)
    fireEvent.click(screen.getByRole('button', { name: /^RKE2/ }))
    expect(screen.getByText(/RKE2 쿠버네티스를 설치한 뒤/)).toBeTruthy()
    await toPlacement()
    await next()
    fireEvent.click(screen.getByRole('button', { name: '만들기' }))
    await waitFor(() => expect(onStarted).toHaveBeenCalled())
    const { body } = posts[0]
    expect(buildInput.safeParse(body).success).toBe(true)
    expect(body).toMatchObject({ distro: 'rke2', version: 'stable', serverSize: { cores: 4, memory: 8192 } })
    expect(body.offline).toBeUndefined()
  })
  it('sends the apps that were picked, with what they need', async () => {
    const onStarted = vi.fn()
    show(<BuildWizard onClose={vi.fn()} onStarted={onStarted} />)
    await toPlacement()
    await next()
    // Velero 만 기본으로 골라져 있어도 '운영 기본' 묶음 전체가 골라진 것처럼 보이지 않음
    expect(screen.getByRole('button', { name: /운영 기본/ }).getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(screen.getByRole('button', { name: /운영 기본/ }))
    expect(screen.getByRole('button', { name: /운영 기본/ }).getAttribute('aria-pressed')).toBe('true')
    // 백업은 저장소를 묻지 않으므로 바로 만들 수 있음
    expect((screen.getByRole('button', { name: '만들기' }) as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: '만들기' }))
    await waitFor(() => expect(onStarted).toHaveBeenCalled())
    expect(posts[0].body.apps.map((a: any) => a.chart)).toEqual(['cert-manager', 'kube-prometheus-stack', 'loki', 'fluent-bit', 'velero'])
    expect(JSON.stringify(posts[0].body.apps)).not.toContain('{{')
  })
  it('does not go on with an address outside the network', async () => {
    show(<BuildWizard onClose={vi.fn()} onStarted={vi.fn()} />)
    type('클러스터 이름', 'prod')
    await next()
    type('첫 노드 주소', '10.9.0.21')
    type('게이트웨이', '10.0.0.1')
    type('대표 주소', '10.0.0.50')
    expect(await screen.findByText('게이트웨이와 같은 대역의 주소가 아닙니다.')).toBeTruthy()
    expect((screen.getByRole('button', { name: '다음' }) as HTMLButtonElement).disabled).toBe(true)
  })
  it('says what to do when the server refuses', async () => {
    answer = () => new Response(JSON.stringify({ error: '10.0.0.21', code: 'build.ipUsed', node: 'prod-m1', detail: '10.0.0.21' }), { status: 400 })
    show(<BuildWizard onClose={vi.fn()} onStarted={vi.fn()} />)
    await toPlacement()
    await next()
    fireEvent.click(await screen.findByRole('button', { name: '만들기' }))
    expect(await screen.findByText(/prod-m1: 이 주소에서 이미 다른 장치가 답합니다.*10\.0\.0\.21/)).toBeTruthy()
  })
  it('finds free VM numbers', () => expect(freeVmids(100, [101, 102], 3)).toEqual([100, 103, 104]))
})

describe('progress', () => {
  const card = (b: any, canManage = true) => show(<BuildProgress builds={[b]} canManage={canManage} reload={vi.fn()} onDone={vi.fn()} />)
  it('knows every step of the server', () => expect(STEP_LIST.map(s => s[0])).toEqual([...STEPS]))
  it('shows where it is', () => {
    card(build())
    expect(screen.getByText('VM 켜짐')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '이어서 하기' })).toBeNull()
  })
  it('explains a failure and goes on from there', async () => {
    card(build({ status: 'failed', error: { code: 'internet', node: 'prod-m1', text: 'x' } }))
    expect(screen.getByText(/인터넷\(설치 주소 get\.k3s\.io·get\.rke2\.io\)에 연결할 수 없습니다/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '이어서 하기' }))
    await waitFor(() => expect(posts[0]).toMatchObject({ url: '/api/v1/moavi/kube/builds/b1', body: { action: 'resume' } }))
  })
  it('tells the page when it is finished, so that new nodes show at once', () => {
    const onDone = vi.fn()
    const ui = (b: any) => <BuildProgress builds={[b]} canManage reload={vi.fn()} onDone={onDone} />
    const { rerender, container } = render(ui(build()))
    expect(onDone).not.toHaveBeenCalled()
    rerender(ui(build({ status: 'done' })))
    expect(onDone).toHaveBeenCalledTimes(1)
    expect(container.textContent).toBe('')
  })
  it('offers nothing to someone who may only look', () => {
    card(build({ stalled: true }), false)
    expect(screen.getByText(/진행이 멈췄습니다/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: '이어서 하기' })).toBeNull()
  })
})

describe('more workers', () => {
  it('go on counting from the last one', async () => {
    const onStarted = vi.fn()
    show(<AddWorkers build={build({ status: 'done' })} onClose={vi.fn()} onStarted={onStarted} />)
    type('첫 노드 주소', '10.0.0.22')
    await screen.findAllByText('prod-w3')
    fireEvent.click(screen.getByRole('button', { name: '더하기' }))
    await waitFor(() => expect(onStarted).toHaveBeenCalled())
    expect(posts[0]).toMatchObject({ url: '/api/v1/moavi/kube/builds/b1', body: { action: 'add', nodes: [{ name: 'prod-w3', role: 'worker', host: 'pve3', ip: '10.0.0.23', vmid: 203 }] } })
  })
})
