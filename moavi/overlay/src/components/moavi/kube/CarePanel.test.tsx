// MOAVI 쿠버네티스 — 클러스터 관리, 저장소 계정, 설치 묶음, 아코디언 연동 화면. 서버 응답만 가짜
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SWRConfig } from 'swr'

vi.mock('next-intl', () => ({ useLocale: () => 'ko', useTranslations: () => (k: string) => k }))
vi.mock('@/lib/db/prisma', () => ({ prisma: {} }))
vi.mock('@/lib/crypto/secret', () => ({}))

import { buildInput } from '@/lib/moavi/kube/build/plan'

import AccordionPanel, { AccordionServers, makeFirewall } from './AccordionPanel'
import BuildProgress from './BuildProgress'
import BuildWizard from './BuildWizard'
import CarePanel from './CarePanel'
import RepoLogins from './RepoLogins'

const GB = 1024 ** 3
const size = { cores: 2, memory: 4096, disk: 40 }
const nodes = [{ name: 'p-m1', role: 'server', host: 'pve1', vmid: 200, ip: '10.0.0.21' }, { name: 'p-w1', role: 'worker', host: 'pve2', vmid: 201, ip: '10.0.0.22' }]
const build = (more: object = {}): any => ({ id: 'b1', clusterId: 'k1', status: 'done', stalled: false, step: 'register', startedAt: 'x', createdAt: new Date().toISOString(), log: [], nodes: {}, input: { name: 'prod', connectionId: 'c1', nodes, serverSize: size, workerSize: size }, ...more })
let posts: any[] = []
let get: Record<string, any>
let refuse: any
beforeEach(() => {
  posts = []
  refuse = null
  get = {
    builds: [build()], 'builds/b1': { nodes: nodes.map(n => ({ name: n.name, ready: true, version: 'v1.37.3+k3s1' })), version: 'v1.37.3+k3s1', versions: ['v1.37.4+k3s1', 'v1.38.0+k3s1'], unread: false, offline: false, backup: null },
    'snapshots=1': [{ name: 'etcd-snapshot-a-1', size: 1000, at: new Date().toISOString() }], 'leaving=p-w1': { moves: 3, blocked: [], volumes: ['app/data'], ready: true, lastWorker: true }, repos: [], bundles: [],
    connections: [{ id: 'c1', name: 'dc' }], 'connection=c1': { hosts: ['pve1', 'pve2', 'pve3'].map(name => ({ name, online: true, free: 99 * GB, cores: 16, image: true })), storages: [{ name: 's', hosts: ['pve1', 'pve2', 'pve3'], shared: true, free: 900 * GB }], bridges: [{ name: 'vmbr0', hosts: ['pve1', 'pve2', 'pve3'] }], nextVmid: 300, usedVmids: [], unread: [] },
  }
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method) { posts.push({ url, method: init.method, body: init.body ? JSON.parse(String(init.body)) : null }); return refuse ? new Response(JSON.stringify(refuse), { status: 400 }) : new Response(JSON.stringify({ data: {} }), { status: 200 }) }
    const key = Object.keys(get).sort((a, b) => b.length - a.length).find(k => (k.includes('=') ? url.includes(k) : new URL(url, 'http://x').pathname.endsWith(k)))

    return new Response(JSON.stringify({ data: key ? get[key] : null }), { status: key ? 200 : 404 })
  }))
})
const show = (ui: React.ReactElement) => render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{ui}</SWRConfig>)
const props = (more: object = {}): any => ({ cluster: { id: 'k1', name: 'prod', server: '', connectionIds: [], podAccess: false, health: { up: true, accordion: true } }, canConfigure: true, canManage: true, canExec: false, reloadClusters: vi.fn(), go: vi.fn(), ...more })
const button = (name: string | RegExp) => screen.findByRole('button', { name })
const inDialog = (name: string) => within(screen.getByRole('dialog')).getByRole('button', { name }) as HTMLButtonElement

describe('care', () => {
  it('upgrades to the version that was picked', async () => {
    show(<CarePanel {...props()} />)
    fireEvent.click(await button('올리기'))
    expect(screen.getByText(/관리 노드가 1대라/)).toBeTruthy()
    fireEvent.click(inDialog('올리기'))
    await waitFor(() => expect(posts[0]).toMatchObject({ url: '/api/v1/moavi/kube/builds/b1', body: { action: 'upgrade', to: 'v1.38.0+k3s1' } }))
  })
  it('removes a worker only after its name is typed, and warns about its disks', async () => {
    show(<CarePanel {...props()} />)
    expect(screen.queryByRole('button', { name: 'p-m1 빼기' })).toBeNull()
    fireEvent.click(await button('p-w1 빼기'))
    expect(await screen.findByText(/app\/data/)).toBeTruthy()
    expect(screen.getByText(/마지막 작업 노드/)).toBeTruthy()
    expect(inDialog('빼기').disabled).toBe(true)
    fireEvent.change(screen.getByLabelText(/확인을 위해/), { target: { value: 'p-w1' } })
    refuse = { error: 'x', code: 'build.busy', detail: 'busy' }
    fireEvent.click(inDialog('빼기'))
    expect(await screen.findByText('이미 진행 중입니다.')).toBeTruthy()
    expect(posts[0].body).toEqual({ action: 'remove', node: 'p-w1', force: false, deleteVm: true })
  })
  it('restores only after the name of the cluster is typed', async () => {
    show(<CarePanel {...props()} />)
    fireEvent.click(await button('etcd-snapshot-a-1 되돌리기'))
    expect(inDialog('되돌리기').disabled).toBe(true)
    fireEvent.change(screen.getByLabelText(/확인을 위해/), { target: { value: 'prod' } })
    fireEvent.click(inDialog('되돌리기'))
    await waitFor(() => expect(posts[0].body).toEqual({ action: 'restore', snapshot: 'etcd-snapshot-a-1' }))
  })
  it('sets a schedule with S3', async () => {
    show(<CarePanel {...props()} />)
    await screen.findByText(/12시간마다 \(기본값\)/)
    fireEvent.click(await button('자동 백업 설정'))
    fireEvent.click(screen.getByRole('switch', { name: 'S3 저장소에도 보관' }))
    expect(inDialog('저장').disabled).toBe(true)
    for (const [l, v] of [['S3 주소', 'minio:9000'], ['버킷', 'etcd'], ['접근 키', 'a'], ['비밀 키', 'b']]) fireEvent.change(screen.getByLabelText(l), { target: { value: v } })
    fireEvent.click(inDialog('저장'))
    await waitFor(() => expect(posts[0].body).toMatchObject({ action: 'backup', plan: { every: '12h', keep: 5, s3: { endpoint: 'minio:9000', bucket: 'etcd', ca: null } } }))
  })
  it('changes nothing for someone who may only look, or while a job runs', async () => {
    show(<CarePanel {...props({ canManage: false })} />)
    await screen.findByText('etcd-snapshot-a-1')
    expect(screen.queryByRole('button', { name: /빼기|지금 백업|되돌리기/ })).toBeNull()
  })
  it('shows the parts of a job, and can give it up without removing the record', async () => {
    show(<BuildProgress builds={[build({ status: 'failed', job: { kind: 'upgrade', to: 'v1.37.4+k3s1', done: ['snapshot'] }, error: { code: 'upgrade', node: 'p-m1', text: 'x' } })]} canManage reload={vi.fn()} onDone={vi.fn()} />)
    expect(screen.getByText('prod 을(를) v1.37.4+k3s1 로 올리는 중')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '기록 지우기' })).toBeNull()
    fireEvent.click(await button('그만두기'))
    fireEvent.click(inDialog('그만두기'))
    await waitFor(() => expect(posts[0]).toMatchObject({ method: 'POST', body: { action: 'dismiss' } }))
  })
})

describe('repositories with a login', () => {
  it('saves one, and asks for the chart name of a saved OCI folder', async () => {
    get.repos = [{ id: 'r1', name: 'harbor', url: 'oci://harbor.x/charts', username: 'bob', hasCa: false }]
    const onOpen = vi.fn()
    show(<RepoLogins busy={false} onOpen={onOpen} />)
    fireEvent.click(await button('harbor'))
    fireEvent.change(screen.getByLabelText('차트 이름'), { target: { value: 'web' } })
    fireEvent.click(await button('열기'))
    expect(onOpen).toHaveBeenCalledWith('oci://harbor.x/charts/web')
    fireEvent.click(await button('로그인이 필요한 저장소 더하기'))
    for (const [l, v] of [['이름', 'b'], ['주소', 'https://b.x']]) fireEvent.change(screen.getByLabelText(l), { target: { value: v } })
    refuse = { error: 'badLogin', code: 'helm.badLogin' }
    fireEvent.click(inDialog('확인하고 저장'))
    expect(await screen.findByText(/저장소가 로그인을 거부했습니다/)).toBeTruthy()
  })
})

describe('wizard', () => {
  const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
  const next = async () => { await waitFor(() => expect(inDialog('다음').disabled).toBe(false)); fireEvent.click(inDialog('다음')) }
  const fill = async () => { type('클러스터 이름', 'acc'); await next(); type('첫 노드 주소', '10.0.0.21'); type('게이트웨이', '10.0.0.1'); type('대표 주소', '10.0.0.50') }
  it('prepares servers for Accordion: needs an SSH key and asks for no apps', async () => {
    show(<BuildWizard forAccordion onClose={vi.fn()} onStarted={vi.fn()} />)
    await fill()
    expect(inDialog('다음').disabled).toBe(true)
    type('내 SSH 공개키', `ssh-ed25519 ${'A'.repeat(68)} me`)
    await next()
    fireEvent.click(await button('만들기'))
    await waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0].body).toMatchObject({ purpose: 'accordion', image: 'rocky-9' })
    expect(buildInput.safeParse(posts[0].body).success).toBe(true)
  })
  it('installs without internet access from a bundle, with an image registry', async () => {
    get.bundles = [{ version: 'v1.37.4+k3s1', size: 1, kubeVip: '', addedAt: '' }]
    show(<BuildWizard onClose={vi.fn()} onStarted={vi.fn()} />)
    fireEvent.click(screen.getByRole('switch', { name: '인터넷이 없는 곳에 설치' }))
    await screen.findByText(/v1\.37\.4\+k3s1 ·/)
    await fill()
    type('저장소 주소', 'https://harbor.x/proxy')
    await next()
    await next()
    expect(screen.getByText(/다른 앱은 함께 설치하지 않습니다/)).toBeTruthy()
    expect(screen.getByText(/이 설치 묶음에는 Velero 가 없습니다/)).toBeTruthy()
    fireEvent.click(await button('만들기'))
    await waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0].body).toMatchObject({ offline: true, version: 'v1.37.4+k3s1', mirror: { url: 'https://harbor.x/proxy' } })
    expect(posts[0].body.apps).toBeUndefined()
    expect(posts[0].body.velero).toBeUndefined()
    expect(buildInput.safeParse(posts[0].body).success).toBe(true)
  })
  it('installs Velero from the bundle when the bundle carries it, unless unticked', async () => {
    get.bundles = [{ version: 'v1.37.4+k3s1', size: 1, kubeVip: '', addedAt: '', velero: '12.2.6' }]
    show(<BuildWizard onClose={vi.fn()} onStarted={vi.fn()} />)
    fireEvent.click(screen.getByRole('switch', { name: '인터넷이 없는 곳에 설치' }))
    await screen.findByText(/v1\.37\.4\+k3s1 ·.*Velero 12\.2\.6/)
    await fill()
    await next()
    await next()
    const box = screen.getByRole('checkbox', { name: /Velero 12\.2\.6 함께 설치/ }) as HTMLInputElement
    expect(box.checked).toBe(true)
    fireEvent.click(await button('만들기'))
    await waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0].body).toMatchObject({ offline: true, velero: true })
    expect(posts[0].body.apps).toBeUndefined()
    expect(buildInput.safeParse(posts[0].body).success).toBe(true)
  })
})

describe('Accordion', () => {
  it('opens the console and shows its alerts and backups', async () => {
    get.accordion = { nodes: [{ name: 'n1', ip: '10.0.0.5', controlPlane: true, ready: true }], consoles: [{ kind: 'host', urls: ['https://10.0.0.5:30000'] }], backups: [{ name: 'etcd-backup', schedule: '0 1 * * *', last: new Date().toISOString(), ok: new Date().toISOString(), suspended: false }], alerts: [{ name: 'KubePodCrash', severity: 'critical', namespace: 'app', text: 'x', since: new Date().toISOString() }] }
    show(<AccordionPanel {...props()} />)
    expect((await screen.findByRole('link', { name: /콘솔 열기/ })).getAttribute('href')).toBe('https://10.0.0.5:30000')
    expect(screen.getByText('KubePodCrash')).toBeTruthy()
    expect(screen.getByText('etcd-backup')).toBeTruthy()
  })
  it('lists what the installer asks for, and makes the rule that keeps masters apart', async () => {
    get['drs/rules'] = []
    const three = [1, 2, 3].map(i => ({ name: `acc-m${i}`, role: 'server', host: `pve${i}`, vmid: 300 + i, ip: `10.0.0.3${i}` }))
    show(<AccordionServers builds={[build({ clusterId: undefined, nodes: { 'acc-m1': { state: 'ready', nic: 'eth0' } }, input: { name: 'acc', purpose: 'accordion', connectionId: 'c1', nodes: three } })]} canManage onPrepare={vi.fn()} onAdd={vi.fn()} reload={vi.fn()} />)
    expect(screen.getByText('eth0')).toBeTruthy()
    await waitFor(() => expect((screen.getByRole('button', { name: '마스터 분산 규칙 만들기' }) as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(await button('마스터 분산 규칙 만들기'))
    fireEvent.click(inDialog('만들기'))
    await waitFor(() => expect(posts[0]).toMatchObject({ url: '/api/v1/orchestrator/drs/rules', body: { type: 'anti-affinity', connectionId: 'c1', vmids: [301, 302, 303] } }))
  })
  it('opens ports between nodes only for the nodes, and does not add a rule twice', async () => {
    get['ipsets/c1'] = [{ name: 'acc-prod', members: [{ cidr: '10.0.0.5' }] }]
    get['groups/c1'] = [{ group: 'acc-prod', rules: [{ proto: 'tcp', dport: '80,443' }, { proto: 'icmp' }] }]
    expect(await makeFirewall('c1', 'prod', [{ name: 'a', ip: '10.0.0.5', vmid: 1, master: true }, { name: 'b', ip: '10.0.0.6', vmid: 2, master: false }])).toBe('acc-prod')
    expect(posts.filter(p => p.url.endsWith('/entries')).map(p => p.body.cidr)).toEqual(['10.0.0.6'])
    const rules = posts.filter(p => p.url.endsWith('/rules')).map(p => p.body)
    expect(rules.some(r => r.dport === '80,443' || r.proto === 'icmp')).toBe(false)
    for (const r of rules) if (!r.source) expect(r.dport).toBe('30000,31000')
  })
})
