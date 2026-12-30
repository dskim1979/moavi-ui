import { cleanup } from '@testing-library/react'
import { SWRConfig } from 'swr'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { fireEvent, renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'
import { driftKey } from '@/app/(dashboard)/automation/network/components/microseg/driftLabels'
import { microsegBaseUrl } from '@/lib/microseg/api'
import type { MicrosegDrift } from '@/lib/microseg/types'
import ko from '@/messages/ko.json'
import en from '@/messages/en.json'
import de from '@/messages/de.json'
import es from '@/messages/es.json'
import fr from '@/messages/fr.json'
import zh from '@/messages/zh-CN.json'

import MoaviDriftNotice, { DriftTabLabel } from './MoaviDriftNotice'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.localStorage.removeItem('microseg.ignoredDrifts.c1')
})

const drift = (vmid: number): MicrosegDrift => ({ kind: 'unzoned_running', guest: { type: 'qemu', vmid, node: 'n1' } })

// 최초 렌더에서 실제 SWR 키에 응답을 채워 0건과 아직 로딩 중인 상태를 구분한다.
const translations = { ko, en, de, es, fr, 'zh-CN': zh }
function show(counts: number[], failed?: string, locale: keyof typeof translations = 'ko') {
  const connections = counts.map((_, i) => ({ id: 'c' + (i + 1) }))
  const clusters = [...connections, { id: 'hidden' }].map(({ id }) => ({ connection_id: id }))
  const fallback: Record<string, unknown> = { [microsegBaseUrl('c1') + '/clusters']: { clusters } }
  connections.forEach(({ id }, i) => {
    fallback[microsegBaseUrl(id) + '/drifts'] = {
      computed: true, drifts: Array.from({ length: counts[i] }, (_, n) => drift(100 + n)),
    }
  })
  vi.stubGlobal('fetch', vi.fn(async (url: string) => url === microsegBaseUrl(failed ?? '') + '/drifts'
    ? Response.json({ code: 'UNAVAILABLE' }, { status: 503 })
    : Response.json(fallback[url] ?? {})))
  const onOpenDrifts = vi.fn()
  renderWithProviders(
    <SWRConfig value={{ fallback, revalidateOnMount: !!failed, errorRetryCount: 0 }}>
      <DriftTabLabel connectionId='c1' connections={connections} />
      <MoaviDriftNotice connectionId='c1' connections={connections} onOpenDrifts={onOpenDrifts} />
    </SWRConfig>,
    { locale, messages: translations[locale] },
  )
  return onOpenDrifts
}

describe('현황 설정 불일치 안내', () => {
  it('0건이면 아무 자리도 남기지 않는다', () => {
    show([0])
    expect(screen.getByTestId('drift-tab')).toHaveTextContent(/^설정 불일치$/)
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('두 클러스터의 1건과 2건을 합산하고 확인을 누르면 상세로 이동한다', () => {
    const open = show([1, 2])
    expect(screen.getByTestId('drift-tab')).toHaveTextContent(/^설정 불일치3$/)
    expect(screen.getByRole('status')).toHaveTextContent('설정 불일치 3건 — Proxmox 방화벽 설정이 MOAVI 정책과 다릅니다.')
    fireEvent.click(screen.getByRole('button', { name: '확인' }))
    expect(open).toHaveBeenCalledOnce()
  })

  it('갱신 실패 시 이전 건수나 0건을 보여 주지 않는다', async () => {
    show([3], 'c1')
    await screen.findByText('설정 불일치 확인 못 함')
    expect(screen.getByTestId('drift-tab')).toHaveTextContent(/^설정 불일치확인 못 함$/)
    expect(screen.getByRole('status')).not.toHaveTextContent(/\d+건/)
  })

  it('일부 조회 실패 시 성공한 건수만 표시하고 보이지 않는 클러스터는 읽지 않는다', async () => {
    show([3, 2], 'c2')
    await screen.findByText(/일부 클러스터 확인 못 함/)
    expect(screen.getByRole('status')).toHaveTextContent('설정 불일치 3건')
    expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes('/hidden/'))).toBe(false)
  })

  it.each(Object.keys(translations) as (keyof typeof translations)[])('%s 안내와 확인 단추가 번역된다', locale => {
    show([3], undefined, locale)
    const labels = translations[locale].networkDrift
    expect(screen.getByRole('status')).toHaveTextContent('3')
    expect(screen.getByRole('status')).toHaveTextContent(labels.driftReason)
    expect(screen.getByRole('button', { name: labels.driftReview })).toBeEnabled()
  })

  it('같은 VM 번호여도 무시한 클러스터에서만 제외한다', () => {
    window.localStorage.setItem('microseg.ignoredDrifts.c1', JSON.stringify([driftKey(drift(100))]))
    show([1, 1])
    expect(screen.getByRole('status')).toHaveTextContent('설정 불일치 1건')
  })
})
