// MOAVI 쿠버네티스 — 화면마다 실제 보기 코드(lib/moavi/kube/views.ts)의 결과로 그려 봄. 클러스터만 가짜
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SWRConfig } from 'swr'

const nav = vi.hoisted(() => ({ query: '', push: vi.fn(), can: true }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: nav.push }), usePathname: () => '/infrastructure/kubernetes', useSearchParams: () => new URLSearchParams(nav.query) }))
vi.mock('next-intl', () => ({ useLocale: () => 'ko', useTranslations: () => (k: string) => k }))
vi.mock('@/contexts/RBACContext', () => ({ useRBAC: () => ({ hasPermission: () => nav.can }) }))

const cluster = vi.hoisted(() => {
  const at = '2026-12-01T00:00:00Z'
  const meta = (name: string, more: object = {}) => ({ name, namespace: 'app', creationTimestamp: at, uid: name, ...more })
  const labels = { 'app.kubernetes.io/name': 'web', 'app.kubernetes.io/instance': 'web' }
  const lists: Record<string, any[]> = {
    '/api/v1/nodes': [{ metadata: { name: 'n1', labels: { 'node-role.kubernetes.io/control-plane': '' } }, spec: {}, status: { conditions: [{ type: 'Ready', status: 'True' }], allocatable: { cpu: '4', memory: '8Gi', pods: '110' }, nodeInfo: { kubeletVersion: 'v1.33.1', systemUUID: '' }, addresses: [{ type: 'InternalIP', address: '10.0.0.1' }] } }],
    '/api/v1/namespaces': [{ metadata: { name: 'app', creationTimestamp: at, labels: {} }, status: { phase: 'Active' } }],
    '/api/v1/pods': [{ metadata: meta('web-1', { labels: { ...labels, 'pod-template-hash': '5d' }, ownerReferences: [{ kind: 'ReplicaSet', name: 'web-5d', controller: true }] }), spec: { nodeName: 'n1', containers: [{ name: 'web', image: 'nginx', resources: { requests: { cpu: '500m', memory: '1Gi' } } }] }, status: { phase: 'Running', containerStatuses: [{ name: 'web', ready: false, restartCount: 7, state: { waiting: { reason: 'CrashLoopBackOff', message: 'back-off' } } }] } }],
    '/apis/apps/v1/deployments': [{ metadata: meta('web', { labels }), spec: { replicas: 1, selector: { matchLabels: labels }, template: { metadata: { labels }, spec: { containers: [{ name: 'web', image: 'nginx' }] } } }, status: { replicas: 1, readyReplicas: 0 } }],
    '/api/v1/services': [{ metadata: meta('web', { labels }), spec: { selector: labels, ports: [{ port: 80 }] } }],
    '/apis/velero.io/v1/backups': [{ metadata: meta('b1', { namespace: 'velero' }), spec: { includedNamespaces: ['app'] }, status: { phase: 'Completed', startTimestamp: at } }],
    '/apis/velero.io/v1/backupstoragelocations': [{ metadata: meta('default', { namespace: 'velero' }), status: { phase: 'Available' } }],
  }
  for (const [p, items] of Object.entries(lists)) { const m = /^(\/apis?\/(?:[^/]+\/)?v1)\/(.+)$/.exec(p); if (m) lists[`${m[1]}/namespaces/app/${m[2]}`] = items }

  return { lists, calls: [] as string[] }
})
vi.mock('@/lib/moavi/kube/client', () => {
  class KubeError extends Error { constructor(m: string, public status = 502, public reason?: string) { super(m) } }
  const kube = async (_k: unknown, path: string) => {
    cluster.calls.push(path)
    const p = path.split('?')[0]
    if (p === '/version') return { gitVersion: 'v1.33.1' }
    if (path.includes('/pods?limit=500') && p === '/api/v1/pods') return { columnDefinitions: [{ name: 'Name' }, { name: 'Status' }, { name: 'IP', priority: 1 }], rows: [{ cells: ['web-1', 'CrashLoopBackOff', '10.1.0.1'], object: { metadata: { name: 'web-1', namespace: 'app' } } }], metadata: {} }
    const hit = cluster.lists[p.slice(0, p.lastIndexOf('/'))]?.find(o => o.metadata.name === p.split('/').pop())
    if (hit) return hit
    throw new KubeError('not found', 404)
  }

  return { KubeError, kube, kubeList: async (_k: unknown, path: string) => { const items = cluster.lists[path.split('?')[0]]; if (!items) throw new KubeError('not found', 404); return { items, truncated: false } } }
})

import { costs, VIEWS } from '@/lib/moavi/kube/views'

import { condense } from '@/lib/moavi/kube/dashboard'

import MoaviKube from './MoaviKube'

const row: any = { id: 'k1', name: '운영', server: 'https://10.0.0.1:6443', connectionIds: [], podAccess: false, health: { up: true, version: 'v1.33.1', nodes: 1, ready: 1, cpu: 4, memory: 8 * 1024 ** 3 } }
const k = { id: 'k1', target: { server: row.server, auth: {} } } as any
let posts: any[] = []
beforeEach(() => {
  posts = []
  row.readOnly = false
  delete row.health.accordion
  nav.can = true
  nav.push.mockReset()
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const ok = (data: unknown) => new Response(JSON.stringify({ data }), { status: 200 })
    const u = new URL(url, 'http://x')
    if (init?.method) { posts.push({ url: u.pathname, ...JSON.parse(String(init.body)) }); return ok(posts[posts.length - 1].check ? { contexts: [{ name: 'a' }], server: 'https://acc:6443', version: 'v1.33.1', nodes: 3, accordion: true, rights: { read: true, write: true, exec: true, nodes: true } } : posts[posts.length - 1].input?.dryRun ? { results: [{ target: 'ConfigMap/app/a', result: 'changed', diff: [{ op: '+', text: 'x: 2' }] }] } : { ok: true }) }
    if (u.pathname === '/api/v1/moavi/kube/clusters') return ok([row])
    if (u.pathname.endsWith('/dashboard')) return ok(u.searchParams.get('trend') ? { from: 'seen', cpu: [], memory: [] } : [{ id: 'k1', name: '운영', readOnly: false, state: condense(await VIEWS.overview(k, u.searchParams), []) }, { id: 'k2', name: '지점', readOnly: false, state: null }])
    if (u.pathname.endsWith('/apps')) return ok(u.pathname.includes('/clusters/') ? null : [{ id: 'k1', name: '운영', readOnly: false, state: 'ok', apps: [{ name: 'cm', namespace: 'x', chart: 'cert-manager', version: 'v1.0.0', status: 'deployed' }] }])
    if (u.pathname.endsWith('/outages')) return ok({ open: null, past: [] })
    if (u.pathname.endsWith('/placement')) return ok({ places: [{ node: 'n1', controlPlane: true, ready: true, pods: 1, vm: { connectionId: 'c', cluster: 'pve', host: 'host1', vmid: 101, name: 'n1', status: 'running', sure: false } }], risks: [{ level: 'bad', code: 'single-host', host: 'pve / host1', names: ['n1'] }], unreadable: [], apps: [{ kind: 'Deployment', namespace: 'app', name: 'shop', want: 0, at: [{ node: 'n1', ok: 2, bad: 0 }] }] })
    const view = u.searchParams.get('view')!
    if (view === 'access') return ok({ rows: [] })
    if (!view) return ok([])
    try { return ok(view === 'costs' ? await costs(k, { cpuHour: 10, memGbHour: 1, storageGbMonth: 1, currency: 'KRW' }) : await VIEWS[view](k, u.searchParams)) } catch (e: any) { return new Response(JSON.stringify({ error: e.message }), { status: e.status ?? 500 }) }
  }))
})
const open = (query: string) => { nav.query = query; return render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><MoaviKube /></SWRConfig>) }

describe('MoaviKube', () => {
  it('lists the clusters and opens one', async () => {
    open('')
    fireEvent.click(await screen.findByRole('tab', { name: '클러스터' }))
    fireEvent.click(await screen.findByText('운영'))
    expect(nav.push).toHaveBeenCalledWith(expect.stringContaining('cluster=k1'))
  })
  it('starts with the dashboard: the worst first, and one press from the cause', async () => {
    open('')
    expect(await screen.findByText('지점 클러스터에 연결할 수 없습니다')).toBeTruthy()
    // 닿는 클러스터 가운데 급한 것이 먼저 골라져 있음
    expect(screen.getByRole('button', { name: '운영: 문제 있음, 노드 1대, 파드 0/1' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('img', { name: '정상 파드 0%' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'web: 정상 0, 문제 1' }))
    expect(nav.push).toHaveBeenLastCalledWith(expect.stringMatching(/cluster=k1&tab=resources&kind=Deployment&ns=app&name=web/))
    fireEvent.click(screen.getByText('web 앱이 실행되지 않습니다'))
    expect(nav.push).toHaveBeenLastCalledWith(expect.stringMatching(/cluster=k1&tab=resources&kind=Pod&name=web-1&ns=app/))
    fireEvent.click(screen.getByRole('button', { name: '지점: 연결할 수 없음' }))
    expect(screen.getByText(/클러스터가 답하지 않습니다/)).toBeTruthy()
    expect(screen.queryByText('앱 지도')).toBeNull()
  })
  it.each([
    ['overview', /CrashLoopBackOff/], ['topology', /VM 101/], ['placement', /VM 101/], ['apps', /nginx|web/], ['resources', /web-1/], ['namespaces', /정하지 않음/], ['metrics', /metrics-server 가 없어/], ['security', /네트워크 정책 없음/],
    ['deploy', /설치한 앱이 없습니다/], ['backup', /Completed/], ['cost', /4,380 KRW/], ['access', /발급한 접속이 없습니다/], ['settings', /파드 터미널과 파일/],
  ])('draws %s from what the cluster answers', async (tab, text) => {
    open(`cluster=k1&tab=${tab}`)
    expect((await screen.findAllByText(text)).length).toBeGreaterThan(0)
    expect(screen.queryByText(/not found/)).toBeNull()
  })
  it('hides what a viewer may not do', async () => {
    nav.can = false
    open('cluster=k1&tab=settings')
    await screen.findByText('클러스터 사용률')
    expect(screen.queryByRole('tab', { name: '설정' })).toBeNull()
    expect(screen.queryByRole('tab', { name: '개인 접속' })).toBeNull()
  })
  it('a view only cluster offers no change, and can be switched back', async () => {
    row.readOnly = true
    row.health.accordion = true
    const { unmount } = open('cluster=k1&tab=resources&kind=Pod&ns=app&name=web-1')
    await screen.findByRole('tab', { name: '로그' })
    expect(screen.getByText('조회 전용')).toBeTruthy()
    expect(screen.getByText('아코디언')).toBeTruthy()
    for (const name of ['삭제', 'YAML 적용']) expect(screen.queryByRole('button', { name })).toBeNull()
    expect(screen.queryByRole('tab', { name: '터미널' })).toBeNull()
    unmount()
    open('cluster=k1&tab=settings')
    fireEvent.click(await screen.findByRole('switch', { name: /바꾸지 못하게/ }))
    await waitFor(() => expect(posts).toMatchObject([{ readOnly: false }]))
  })
  it('an Accordion cluster is added view only unless the user says otherwise', async () => {
    open('')
    fireEvent.click(await screen.findByRole('button', { name: '클러스터 등록' }))
    fireEvent.change(await screen.findByRole('textbox', { name: 'kubeconfig' }), { target: { value: 'x' } })
    fireEvent.click(screen.getByRole('button', { name: '연결 확인' }))
    await screen.findByText(/아코디언\(Accordion\)이 관리하는/)
    fireEvent.click(screen.getByRole('button', { name: '등록' }))
    await waitFor(() => expect(posts[1]).toMatchObject({ readOnly: true, name: 'kubernetes' }))
  })
  it('a Deployment is deleted only after its name is typed', async () => {
    open('cluster=k1&tab=resources&kind=Deployment&ns=app&name=web')
    fireEvent.click(await screen.findByRole('button', { name: '삭제' }))
    const dialog = (await screen.findByText('Deployment 삭제 — app/web')).closest('[role=dialog]') as HTMLElement
    const go = within(dialog).getByRole('button', { name: '삭제' })
    expect((go as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'web' } })
    fireEvent.click(go)
    await waitFor(() => expect(posts).toMatchObject([{ action: 'remove', input: { kind: 'Deployment', ns: 'app', name: 'web' } }]))
  })
  it('a Pod delete names the pod it deletes', async () => {
    open('cluster=k1&tab=resources&kind=Pod&ns=app&name=web-1')
    fireEvent.click(await screen.findByRole('button', { name: '삭제' }))
    expect(await screen.findByText('Pod 삭제 — app/web-1')).toBeTruthy()
    expect(screen.getByText(/"app\/web-1" 파드를 삭제할까요/)).toBeTruthy()
  })
  it('YAML is applied only after the preview', async () => {
    open('cluster=k1&tab=resources')
    fireEvent.click(await screen.findByRole('button', { name: 'YAML 적용' }))
    fireEvent.change(await screen.findByRole('textbox', { name: 'YAML' }), { target: { value: 'a: 1' } })
    expect(screen.queryByRole('button', { name: '적용' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '바뀌는 것 보기' }))
    fireEvent.click(await screen.findByRole('button', { name: '적용' }))
    await waitFor(() => expect(posts.map(p => p.input.dryRun)).toEqual([true, false]))
  })
  it('says what is wrong first, and opens the log of that pod', async () => {
    open('cluster=k1&tab=overview')
    expect(await screen.findByText('web 앱이 실행되지 않습니다')).toBeTruthy()
    expect(await screen.findByText('서버 한 대가 멈추면 전체가 멈춥니다')).toBeTruthy()
    expect(screen.getByText('확인할 것 2개')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '로그 보기' }))
    expect(nav.push).toHaveBeenCalledWith(expect.stringMatching(/tab=resources&kind=Pod&ns=app&name=web-1&show=logs/))
  })
  it('works out what stops with a server, without sending anything', async () => {
    open('cluster=k1&tab=placement')
    fireEvent.click(await screen.findByRole('button', { name: '멈추면?' }))
    expect(await screen.findByText('pve / host1 서버가 멈추면')).toBeTruthy()
    expect(screen.getByText('배포와 자동 복구를 할 수 없음')).toBeTruthy()
    expect(screen.getByText(/옮겨 갈 수 없음/)).toBeTruthy()
    expect(posts).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: '되돌리기' }))
    expect(screen.queryByText('pve / host1 서버가 멈추면')).toBeNull()
  })
  it('the map keeps only what hangs on the thing that is pressed', async () => {
    open('cluster=k1&tab=topology')
    fireEvent.click(await screen.findByRole('button', { name: /^pve \/ host1/ }))
    const said = await screen.findByRole('status')
    expect(said.textContent).toMatch(/앱 1 · web/)
    expect(said.textContent).toMatch(/서비스 1 · web/)
    expect(screen.getAllByText('연결된 파드가 모두 비정상입니다').length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: /^web\s*파드 0\/1/ }))
    fireEvent.click(screen.getByRole('button', { name: '자세히' }))
    expect(nav.push).toHaveBeenCalledWith(expect.stringContaining('tab=resources&kind=Deployment&name=web&ns=app'))
    fireEvent.click(screen.getByRole('button', { name: '모두 보기' }))
    expect(screen.queryByRole('status')).toBeNull()
  })
  it('groups the screens, and opens the first one of a group', async () => {
    open('cluster=k1&tab=overview')
    fireEvent.click(await screen.findByRole('tab', { name: '운영' }))
    expect(nav.push).toHaveBeenCalledWith(expect.stringContaining('tab=storage'))
  })
})
