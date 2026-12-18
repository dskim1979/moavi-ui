// MOAVI 쿠버네티스 — CIS 노드 점검 화면. 서버 응답만 가짜
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SWRConfig } from 'swr'

vi.mock('next-intl', () => ({ useLocale: () => 'ko', useTranslations: () => (k: string) => k }))

import CisTab from './CisPanel'

let posts = 0
let view: any
beforeEach(() => {
  posts = 0
  const item = { id: '4.2.1', text: 'anonymous-auth false', status: 'FAIL', fix: 'set --anonymous-auth=false', scored: true }
  view = { benchmark: 'k3s-cis-1.11', running: false, nodes: [{ node: 's1', role: 'server', state: 'done', at: '', pass: 50, fail: 1, warn: 0, items: [item] }, { node: 'w1', role: 'worker', state: 'done', at: '', pass: 20, fail: 1, warn: 0, items: [item] }, { node: 'w2', role: 'worker', state: 'failed', at: '', why: 'ErrImagePull', pass: 0, fail: 0, warn: 0, items: [] }] }
  vi.stubGlobal('fetch', vi.fn(async (_u: string, init?: RequestInit) => { if (init?.method) posts++; return new Response(JSON.stringify({ data: init?.method ? { nodes: 3 } : view })) }))
})
const show = (canManage = true) => render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><CisTab clusterId='k1' canManage={canManage} /></SWRConfig>)

describe('cis tab', () => {
  it('shows each node, groups the same finding, and explains how to fix it', async () => {
    show()
    expect(await screen.findByText('kube-bench 이미지를 받지 못함')).toBeTruthy()
    fireEvent.click(screen.getByText('anonymous-auth false'))
    expect(within(screen.getByRole('dialog')).getByText('set --anonymous-auth=false')).toBeTruthy()
    expect(within(screen.getByRole('dialog')).getByText('노드: s1, w1')).toBeTruthy()
  })
  it('runs the check again after asking', async () => {
    show()
    fireEvent.click(await screen.findByRole('button', { name: '다시 점검' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '점검' }))
    await waitFor(() => expect(posts).toBe(1))
  })
  it('lets a viewer only look', async () => {
    show(false)
    await screen.findByText('anonymous-auth false')
    expect(screen.queryByRole('button', { name: '다시 점검' })).toBeNull()
  })
})
