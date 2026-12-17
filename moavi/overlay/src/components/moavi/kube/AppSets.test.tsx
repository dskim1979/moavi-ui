// MOAVI 쿠버네티스 — 앱 한 번에 설치, 진행 상황, 앱 현황 표
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SWRConfig } from 'swr'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next-intl', () => ({ useLocale: () => 'ko' }))

import { appOf } from '@/lib/moavi/kube/helm/catalog'

import AppInstall from './AppInstall'
import AppSetDialog, { AppRunCard } from './AppSets'
import FleetApps, { cellOf } from './FleetApps'

let posts: any[] = []
let data: any = null
const plan = { rows: [{}], open: [], disks: [{ name: 'd', size: '10Gi', each: true }], images: ['a'], warnings: [], crds: 0, crdsLeft: 0 }
beforeEach(() => {
  posts = []
  data = null
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (!init?.method) return new Response(JSON.stringify({ data }))
    const b = init.body ? JSON.parse(String(init.body)) : {}
    posts.push({ url, method: init.method, ...b })

    return new Response(JSON.stringify({ data: b.op === 'check' ? b.apps.map((a: any) => ({ chart: a.chart, release: a.chart, namespace: 'n', version: '1', checked: true, plan })) : {} }))
  }))
})
const show = (ui: any) => render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{ui}</SWRConfig>)
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

describe('together', () => {
  it('asks for what is missing, checks, and only then installs the same', async () => {
    const started = vi.fn()
    show(<AppSetDialog id='k' installed={['cert-manager']} start={appOf('velero') ? ['cert-manager', 'loki', 'fluent-bit', 'velero'] : []} onClose={() => {}} onStarted={started} />)
    const check = () => screen.getByRole('button', { name: '앱 3개 확인' }) as HTMLButtonElement
    expect(check().disabled).toBe(true)
    type('Velero S3 주소', 'https://s3.example.com')
    type('Velero 버킷', 'kube')
    type('Velero 액세스 키', 'AKIA1')
    type('Velero 비밀 키', 'abc def')
    expect(check().disabled).toBe(true)
    type('Velero 비밀 키', 'abcdef')
    fireEvent.click(check())
    await screen.findByText(/아직 아무것도 바꾸지 않았습니다/)
    expect(posts).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: '설치' }))
    await waitFor(() => expect(started).toHaveBeenCalled())
    expect(posts[1].apps).toEqual(posts[0].apps)
    expect(posts[1].apps.map((a: any) => a.chart)).toEqual(['loki', 'fluent-bit', 'velero'])
    expect(posts[1].apps[2].values).toContain('aws_secret_access_key=abcdef')
  })
  it('an app that needs another one leads here', () => {
    const together = vi.fn()
    const { unmount } = show(<AppInstall id='k' installed={[]} onTogether={together} onClose={() => {}} onDone={() => {}} />)
    fireEvent.click(screen.getByText('사용 비용 계산'))
    expect(together).toHaveBeenCalledWith(['opencost'])
    unmount()
    show(<AppInstall id='k' installed={['kube-prometheus-stack']} onTogether={together} onClose={() => {}} onDone={() => {}} />)
    fireEvent.click(screen.getByText('사용 비용 계산'))
    expect(together).toHaveBeenCalledTimes(1)
  })
  it('taking out an app takes out what needs it', () => {
    show(<AppSetDialog id='k' installed={[]} start={['loki', 'fluent-bit']} onClose={() => {}} onStarted={() => {}} />)
    const box = (n: string) => screen.getByRole('checkbox', { name: n }) as HTMLInputElement
    fireEvent.click(box('Loki'))
    expect([box('Loki').checked, box('Fluent Bit').checked]).toEqual([false, false])
    fireEvent.click(box('Fluent Bit'))
    expect([box('Loki').checked, box('Loki').disabled]).toEqual([true, true])
  })
})

describe('progress', () => {
  it('says why an app failed and goes on', async () => {
    data = { clusterId: 'k', status: 'failed', stalled: false, startedAt: '', items: [{ chart: 'loki', state: 'failed', error: { code: 'timeout', detail: 'x' } }, { chart: 'fluent-bit', state: 'skipped', error: { code: 'needed', detail: 'Loki' } }] }
    show(<AppRunCard id='k' canManage onChanged={() => {}} />)
    expect(await screen.findByText(/시간 안에 끝나지 않았습니다/)).toBeTruthy()
    expect(screen.getByText('0/2')).toBeTruthy()
    expect(screen.getByText(/설치하지 못해 건너뛰었습니다. \(Loki\)/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '이어서 하기' }))
    await waitFor(() => expect(posts[0]).toMatchObject({ method: 'POST', op: 'resume' }))
  })
})

describe('all clusters', () => {
  const app = (chart: string, version: string, status = 'deployed') => ({ name: chart, namespace: 'n', chart, version, status })
  const row = (apps: any[], more = {}): any => ({ id: 'a', name: '가', readOnly: false, state: 'ok', apps, ...more })
  it('tells missing, old, broken and fine apart', () => {
    const a = appOf('cert-manager')!
    expect([[], [app('cert-manager', 'v1.0.0')], [app('cert-manager', a.version, 'failed')], [app('cert-manager', a.version)], [app('cert-manager', 'v99.0.0')]].map(x => cellOf(row(x), a).kind)).toEqual(['none', 'old', 'broken', 'ok', 'ok'])
  })
  it('installs what one cluster lacks; not where it may only look', async () => {
    data = [row([app('cert-manager', 'v1.0.0')]), row([], { id: 'b', name: '나', readOnly: true }), row([], { id: 'c', name: '다', state: 'down' })]
    show(<FleetApps canManage onOpen={() => {}} />)
    expect(await screen.findByText(/권장 v/)).toBeTruthy()
    expect(screen.getAllByRole('button', { name: /빠진 앱 설치/ })).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: '가 빠진 앱 설치' }))
    expect(screen.getByRole('button', { name: '앱 4개 확인' })).toBeTruthy()
  })
})
