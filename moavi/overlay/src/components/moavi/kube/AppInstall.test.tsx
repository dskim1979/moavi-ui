// MOAVI 쿠버네티스 — 앱 설치 화면: 미리 보기 전에는 설치할 수 없고, 본 것과 같은 차트만 설치
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { existsSync } from 'node:fs'
import path from 'node:path'

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { SWRConfig } from 'swr'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next-intl', () => ({ useLocale: () => 'ko' }))

import { appOf, asksOf, CATALOG, fill, inOrder, SETS, startAnswers, unanswered } from '@/lib/moavi/kube/helm/catalog'

import { LOGOS, logoOf } from './AppLogo'
import AppInstall, { AppDetail } from './AppInstall'

const sha = 'a'.repeat(64)
const plan = { rows: [{ kind: 'Deployment', name: 'web', namespace: 'web', change: 'add' }], open: [{ kind: 'LoadBalancer', name: 'web', detail: '80' }], disks: [], images: ['web:1'], warnings: [{ code: 'cluster-admin', target: 'ClusterRoleBinding/x', detail: '' }], crds: 2, crdsLeft: 0 }
let posts: any[] = []
let reply: Record<string, (b: any) => any> = {}
beforeEach(() => {
  posts = []
  reply = {
    list: b => (b.chart ? { versions: [{ version: '2.0.0-rc.1', appVersion: '' }, { version: '1.2.3', appVersion: '9' }, { version: '1.2.2', appVersion: '8' }] } : { charts: [{ name: 'web', version: '1.2.3', description: '' }] }),
    chart: b => ({ name: b.ref.chart ?? 'web', version: b.ref.version ?? '3.0.0', appVersion: '9', description: 'd', home: '', library: false, values: 'replicas: 1' }),
    preview: () => ({ sha, plan, checked: false }), apply: () => ({ running: true }),
    current: () => ({ name: 'web', namespace: 'app', chart: 'web', chartVersion: '1.2.2', values: 'password: ••••••\n', source: { url: 'https://r', chart: 'web' }, blocked: '' }),
    removal: () => ({ rows: [{ kind: 'Deployment', name: 'web' }], kept: [], crds: ['a.b'], disks: ['data'] }), uninstall: () => ({ running: false }), rollback: () => ({ running: false }),
  }
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
    if (!init?.body) return new Response(JSON.stringify({ data: { workloads: [{ kind: 'Deployment', name: 'web', want: 2, ready: 1, level: 'warn' }], resources: ['Deployment'], notes: '', history: [{ revision: 2, status: 'deployed', chart: 'web', chartVersion: '1.2.2', updated: new Date().toISOString(), description: '' }, { revision: 1, status: 'superseded', chart: 'web', chartVersion: '1.2.1', updated: '', description: '' }] } }))
    const b = JSON.parse(String(init.body))
    posts.push(b)
    const r = reply[b.op](b)

    return r instanceof Response ? r : new Response(JSON.stringify({ data: r }))
  }))
})
const show = (ui: any) => render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{ui}</SWRConfig>)

describe('logos', () => {
  it('known apps have theirs, and a lookalike name does not', () => {
    expect(['kube-prometheus-stack', 'argo-cd', 'cloudnative-pg', 'trivy-operator', 'traefik-crd', 'redis'].map(logoOf)).toEqual(['prometheus', 'argo', 'cloudnativepg', 'trivy', 'traefik', 'redis'])
    expect(['predis', 'web'].map(logoOf)).toEqual([null, null])
  })
  it('every logo is in the product, and every suggested app has one', () => {
    for (const l of LOGOS) expect(existsSync(path.join(process.cwd(), `public/images/moavi-apps/${l}.svg`)), l).toBe(true)
    expect(CATALOG.filter(a => !logoOf(a.chart)).map(a => a.chart)).toEqual([])
  })
  it('never starts with the public default password of a chart', () => {
    const [a, b] = [1, 2].map(() => fill(appOf('harbor'), appOf('harbor')!.values, startAnswers(appOf('harbor')!)))
    expect(a).toMatch(/harborAdminPassword: [A-Za-z0-9]{20}\n/)
    expect(a).not.toBe(b)
  })
  it('Velero installs without storage: nothing to ask, no keys in the values', () => {
    const v = appOf('velero')!
    expect(asksOf(v)).toEqual([])
    expect(v.values).toContain('backupStorageLocation: []')
    expect(v.values).toContain('useSecret: false')
    expect(v.values).not.toMatch(/aws_secret_access_key|\{\{/)
  })
  it('every place in the values of an app is asked for, and only once', () => {
    for (const a of CATALOG) expect([...new Set([...a.values.matchAll(/\{\{(\w+)\}\}/g)].map(m => m[1]))].sort(), a.chart).toEqual(asksOf(a).map(q => q.key).sort())
  })
  it('an answer cannot change the rest of the values', () => {
    // 주소·키를 묻는 앱 (Velero 는 저장소를 설치 뒤에 정하므로 묻지 않음): 물어보는 틀만 시험
    const v = { ...appOf('velero')!, ask: [{ key: 's3', kind: 'url', label: ['S3 주소', 'S3 address'] }, { key: 'bucket', kind: 'word', label: ['버킷', 'Bucket'] }, { key: 'access', kind: 'key', label: ['액세스 키', 'Access key'] }, { key: 'secret', kind: 'key', label: ['비밀 키', 'Secret key'], secret: true }] as any, values: 's3Url: {{s3}}\nbucket: {{bucket}}\ncloud: |\n  aws_access_key_id={{access}}\n  aws_secret_access_key={{secret}}' }
    const good = { s3: 'https://s3.example.com:9000', bucket: 'b', access: 'AK', secret: 'a/b+c=' }
    expect(unanswered(v, v.values, good).map(q => q.key)).toEqual(['access'])
    for (const bad of ['x\nevil: 1', 'a b', '{{s3}}', "'", '#']) expect(unanswered(v, v.values, { ...good, access: 'AKI', secret: bad })).toHaveLength(1)
    expect(fill(v, v.values, { ...good, access: 'AKI' })).not.toMatch(/\{\{/)
  })
  it('what an app needs comes before it, and sets name only known apps', () => {
    expect(inOrder(['fluent-bit', 'keycloakx', 'opencost', 'istiod']).map(a => a.chart)).toEqual(['loki', 'fluent-bit', 'cloudnative-pg', 'keycloakx', 'kube-prometheus-stack', 'opencost', 'base', 'istiod'])
    for (const s of SETS) expect(s.charts.every(c => appOf(c)), s.id).toBe(true)
    for (const a of CATALOG) for (const c of a.with ?? []) expect(appOf(c), c).toBeTruthy()
  })
  it('the list narrows to a category', () => {
    show(<AppInstall id='k' installed={[]} onClose={() => {}} onDone={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: '보안' }))
    fireEvent.change(screen.getByLabelText('앱 찾기'), { target: { value: 'cert' } })
    expect(screen.queryByText('Falco')).toBeNull()
    expect(screen.getByText('인증서 자동 발급')).toBeTruthy()
    expect(screen.queryByText('분산 저장소')).toBeNull()
  })
})

describe('install', () => {
  it('goes from a suggested app through a preview to the same chart', async () => {
    const done = vi.fn()
    show(<AppInstall id='k' installed={['trivy-operator']} onClose={() => {}} onDone={done} />)
    expect(screen.getAllByText('설치됨')).toHaveLength(1)
    fireEvent.click(screen.getByText('인증서 자동 발급'))
    await screen.findByText('바꿀 설정값만 적기')
    expect(posts.find(p => p.op === 'chart').ref.version).toBe('1.2.3')
    expect((screen.getByLabelText('설정값 (YAML)') as HTMLTextAreaElement).value).toContain('crds:')
    fireEvent.click(screen.getByRole('button', { name: '미리 보기' }))
    await screen.findByText(/클러스터의 모든 것을 바꿀 수 있는 권한/)
    expect(screen.getByText(/새 자원 종류 2개/)).toBeTruthy()
    expect(screen.getByText(/설치할 때 확인됩니다/)).toBeTruthy()
    expect(posts.some(p => p.op === 'apply')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: '설치' }))
    await waitFor(() => expect(done).toHaveBeenCalledWith({ namespace: 'cert-manager', name: 'cert-manager' }))
    expect(posts.at(-1)).toMatchObject({ op: 'apply', sha, upgrade: false })
  })
  it('says what to do when the repository cannot be reached', async () => {
    reply.list = () => new Response(JSON.stringify({ error: 'x', code: 'helm.unreachable', detail: 'charts: ENOTFOUND' }), { status: 400 })
    show(<AppInstall id='k' installed={[]} onClose={() => {}} onDone={() => {}} />)
    fireEvent.click(screen.getByText('분산 저장소'))
    expect(await screen.findByText(/차트 파일을 올려 설치하세요/)).toBeTruthy()
    expect(screen.getByText('charts: ENOTFOUND')).toBeTruthy()
  })
  it('a change starts from the values in use and the place the chart came from', async () => {
    show(<AppInstall id='k' installed={[]} app={{ namespace: 'app', name: 'web' }} onClose={() => {}} onDone={() => {}} />)
    const box = await screen.findByLabelText('설정값 (YAML)') as HTMLTextAreaElement
    expect(box.value).toContain('••••••')
    expect((screen.getByLabelText('앱 이름') as HTMLInputElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: '미리 보기' }))
    await screen.findByText(/1\.2\.2 → 1\.2\.3/)
    expect(posts.at(-1)).toMatchObject({ op: 'preview', upgrade: true, ns: 'app', release: 'web' })
  })
})

describe('installed app', () => {
  const detail = (more = {}) => show(<AppDetail id='k' app={{ namespace: 'app', name: 'web' }} canManage onChange={() => {}} onClose={() => {}} onGone={() => {}} onShow={() => {}} {...more} />)
  it('is removed only after showing what goes with it and typing its name', async () => {
    const gone = vi.fn()
    detail({ onGone: gone })
    fireEvent.click(await screen.findByRole('button', { name: '삭제' }))
    const box = (await screen.findByText(/안의 자료가 없어집니다/)).closest('[role=dialog]') as HTMLElement
    expect(within(box).getByText(/다른 네임스페이스에 만든 것까지/)).toBeTruthy()
    const button = within(box).getByRole('button', { name: '삭제' }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
    fireEvent.change(within(box).getByRole('textbox'), { target: { value: 'web' } })
    fireEvent.click(button)
    await waitFor(() => expect(gone).toHaveBeenCalled())
  })
  it('rolls back to an earlier revision', async () => {
    detail()
    fireEvent.click(await screen.findByRole('button', { name: '이걸로 되돌리기' }))
    fireEvent.click(screen.getByRole('button', { name: '되돌리기' }))
    await waitFor(() => expect(posts.at(-1)).toMatchObject({ op: 'rollback', revision: 1 }))
  })
  it('an app of the distribution or of Git is only shown', async () => {
    reply.current = () => ({ chart: 'web', blocked: 'gitops', source: null })
    detail()
    expect(await screen.findByText(/Git 에서 바꾸세요/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: '삭제' })).toBeNull()
    expect(screen.queryByRole('button', { name: '이걸로 되돌리기' })).toBeNull()
  })
  it('viewers do not ask for the values', async () => {
    detail({ canManage: false })
    await screen.findByText('1/2')
    expect(posts).toEqual([])
  })
})
