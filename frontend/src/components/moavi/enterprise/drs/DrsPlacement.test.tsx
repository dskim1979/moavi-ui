import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, within } from '@testing-library/react'

import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'
import ko from '@/messages/ko.json'
import { DrsPlacement, useDrsRuleChecks } from './DrsPlacement'

afterEach(cleanup)

const rule = { connectionId: 'a', id: '1', type: 'anti-affinity' as const, required: true, enabled: true,
  name: '서비스 이중화', nodes: [], vmids: [1, 2] }
const guest = { vmid: 3, node: '서울', connection_id: 'a', name: '감사' }
const jump = vi.fn()

function Example({ node = '서울' }: { node?: string }) {
  const [open, setOpen] = useState(false)
  const vms = rule.vmids.map(vmid => ({ connectionId: 'a', vmid, node: vmid === 1 ? '서울' : node, type: 'qemu' as const, name: '주문-' + vmid }))
  const checks = useDrsRuleChecks(vms)
  return <>
    <button onClick={() => checks.record(rule, false)}>점검</button>
    <DrsPlacement rules={[rule]} vms={vms} checked={checks.result} loading={false} error={false}
      open={open} onOpen={setOpen} onRules={jump} connectionNames={{ a: '서울 운영' }}
      pinnedGuests={[{ ...guest, reason: '고정' }]} balancingDomains={[]}
      restrictedGuests={[{ ...guest, nodes: ['서울'], limits: [{ kind: 'storage', resource: '전용', nodes: ['서울'] }] }]}
      excludedGuests={[{ ...guest, vmid: 4, name: '기록', reason: 'tag', detail: '예외' }]} />
  </>
}

describe('노드 상세 배치 제약', () => {
  it('점검 결과를 같은 배치에만 표시하고 규칙 칸으로 이동한다', () => {
    const { rerender } = renderWithProviders(<Example />, { locale: 'ko', messages: ko })
    expect(screen.getByText('미점검')).toBeInTheDocument()
    fireEvent.click(screen.getByText('점검'))
    expect(screen.getByText('위반')).toBeInTheDocument()
    rerender(<Example node="부산" />)
    expect(screen.getByText('미점검')).toBeInTheDocument()
    fireEvent.click(screen.getByText('배치 규칙 보기'))
    expect(jump).toHaveBeenCalledOnce()
  })

  it('고정과 제한 중복을 제거하고 상세에서도 자원과 제외 태그를 보존한다', () => {
    renderWithProviders(<Example />, { locale: 'ko', messages: ko })
    expect(screen.getAllByText('감사')).toHaveLength(1)
    expect(screen.getByText('이동 불가')).toBeInTheDocument()
    expect(screen.getByText('태그 예외')).toBeInTheDocument()
    fireEvent.click(screen.getByText('제약 상세 보기'))
    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.getAllByText('감사')).toHaveLength(1)
    expect(dialog.getByText(/전용/)).toBeInTheDocument()
    expect(dialog.getByText('태그 예외')).toBeInTheDocument()
  })
})
