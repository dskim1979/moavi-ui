// MOAVI 쿠버네티스 — 정책 화면. 서버 응답만 가짜
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SWRConfig } from 'swr'

vi.mock('next-intl', () => ({ useLocale: () => 'ko', useTranslations: () => (k: string) => k }))

import PolicyPanel from './PolicyPanel'

let posts: any[]
let view: any
beforeEach(() => {
  posts = []
  view = { supported: true, skip: [], rules: ['registries', 'noLatest', 'limits', 'privileged', 'label'].map(id => ({ id, mode: 'off' })), preview: { registries: 0, noLatest: 2, limits: 0, privileged: 0, label: 0 }, violations: [] }
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method) { posts.push(JSON.parse(String(init.body))); return new Response(JSON.stringify({ data: {} })) }
    return new Response(JSON.stringify({ data: view }))
  }))
})
const go = vi.fn()
const show = (more: object = {}) => render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><PolicyPanel {...({ cluster: { id: 'k1', name: 'prod', connectionIds: [] }, canManage: true, go, ...more } as any)} /></SWRConfig>)

describe('policies', () => {
  it('turns rules on and warns before blocking apps that break them', async () => {
    show()
    expect(await screen.findByText('지금 어긴 앱 2개')).toBeTruthy()
    const latest = within(screen.getByRole('group', { name: '정해진 버전의 이미지만' }))
    fireEvent.click(latest.getByRole('button', { name: '막기' }))
    const reg = within(screen.getByRole('group', { name: '허용한 저장소의 이미지만' }))
    fireEvent.click(reg.getByRole('button', { name: '알리기' }))
    fireEvent.change(screen.getByLabelText('허용할 저장소 (쉼표로 나눔)'), { target: { value: 'harbor.local/, registry.k8s.io/' } })
    fireEvent.change(screen.getByLabelText('규칙을 보지 않을 네임스페이스 (쉼표로 나눔)'), { target: { value: 'dev' } })
    fireEvent.click(screen.getByRole('button', { name: '적용' }))
    const d = within(screen.getByRole('dialog'))
    expect(d.getByText(/지금 이 규칙을 어긴 앱이 있습니다/)).toBeTruthy()
    fireEvent.click(d.getByRole('button', { name: '적용' }))
    await waitFor(() => expect(posts[0]).toEqual({ rules: [{ id: 'registries', mode: 'warn', registries: ['harbor.local/', 'registry.k8s.io/'] }, { id: 'noLatest', mode: 'deny' }, { id: 'limits', mode: 'off' }, { id: 'privileged', mode: 'off' }, { id: 'label', mode: 'off' }], skip: ['dev'] }))
  })
  it('lists the apps that break a rule and opens one', async () => {
    view.rules[1].mode = 'warn'
    view.violations = [{ rule: 'noLatest', namespace: 'app', target: 'Deployment/web', detail: 'nginx' }]
    show()
    fireEvent.click(await screen.findByText('app/Deployment/web'))
    expect(go).toHaveBeenCalledWith('resources', { kind: 'Deployment', name: 'web', ns: 'app' })
  })
  it('explains old clusters, and lets a viewer only look', async () => {
    view.supported = false
    const { unmount } = show()
    expect(await screen.findByText(/1.30 이상으로 올리면/)).toBeTruthy()
    unmount()
    view.supported = true
    show({ canManage: false })
    await screen.findByText('지금 어긴 앱 2개')
    expect(screen.queryByRole('button', { name: '적용' })).toBeNull()
  })
})
