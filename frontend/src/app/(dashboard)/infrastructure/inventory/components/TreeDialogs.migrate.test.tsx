// MOAVI: 트리 오른쪽 클릭 메뉴의 마이그레이션 — 단독 서버에도 나오고, 배치를 못 하는 vDC 테넌트에는 안 나옵니다.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent } from '@testing-library/react'

import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'

let tenant = { loading: false, isFullClusterView: true }

vi.mock('@/contexts/TenantContext', async importOriginal => ({ ...(await importOriginal<object>()), useTenant: () => tenant }))
vi.mock('@/hooks/useTaskTracker', () => ({ useTaskTracker: () => ({ trackTask: vi.fn() }) }))
vi.mock('@/contexts/ToastContext', async importOriginal => ({ ...(await importOriginal<object>()), useToast: () => ({ error: vi.fn(), success: vi.fn() }) }))
vi.mock('@/components/MigrateVmDialog', () => ({
  MigrateVmDialog: ({ isCluster }: { isCluster?: boolean }) => <div data-testid='migrate-dialog' data-cluster={String(isCluster)} />,
}))

import TreeDialogs from './TreeDialogs'

const guest = (isCluster: boolean) => ({
  mouseX: 1, mouseY: 1, connId: 'c1', node: 'pve1', type: 'lxc', vmid: '101', name: 'ct-web', status: 'running',
  isCluster, template: false, sshEnabled: false,
})

function fill(over: Record<string, unknown>) {
  const lists = ['allVms', 'clusters', 'backupStorages', 'tagDialogTags']

  // 이 시험과 상관없는 값: 함수는 빈 함수, 목록은 빈 목록, 나머지는 닫힌 창
  const props = new Proxy(over, {
    get: (o, k: string) => {
      if (k in o) return o[k]
      if (lists.includes(k)) return []
      if (/^(set|handle|execute|on|open|get)[A-Z]/.test(k)) return k.startsWith('get') ? () => [] : vi.fn()
      if (['snapshotName', 'snapshotDesc', 'backupStorage', 'backupMode', 'backupCompress'].includes(k)) return ''
      if (k === 'snackbar' || k === 'bulkActionDialog' || k === 'shellDialog' || k === 'unlockErrorDialog' || k === 'tagDialog') return { open: false }

      return k.endsWith('Open') || /busy|loading|ing$/i.test(k) ? false : null
    },
  })

  return props
}

function render(over: Record<string, unknown>) {
  const props = fill(over)

  // 컴포넌트가 props 를 구조 분해하므로 Proxy 를 그대로 넘깁니다.
  const Direct = () => TreeDialogs(props as any)

  return renderWithProviders(<Direct />)
}

beforeEach(() => { tenant = { loading: false, isFullClusterView: true } })
afterEach(() => cleanup())

describe('트리 오른쪽 클릭 메뉴의 마이그레이션', () => {
  it.each([[true], [false]])('클러스터 여부(%s)와 상관없이 나오고, 누르면 그 VM 으로 창을 연다', isCluster => {
    const setMigrateTarget = vi.fn()
    const setMigrateDialogOpen = vi.fn()

    render({ contextMenu: guest(isCluster), setMigrateTarget, setMigrateDialogOpen })
    fireEvent.click(document.querySelector('.ri-exchange-line')!.closest('li')!)

    expect(setMigrateTarget).toHaveBeenCalledWith(expect.objectContaining({ vmid: '101', isCluster }))
    expect(setMigrateDialogOpen).toHaveBeenCalledWith(true)
  })

  it.each([[{ loading: false, isFullClusterView: false }], [{ loading: true, isFullClusterView: true }]])('테넌트 상태 %o 에서는 나오지 않는다', state => {
    tenant = state
    render({ contextMenu: guest(false) })

    expect(document.querySelector('.ri-terminal-box-line')).not.toBeNull()
    expect(document.querySelector('.ri-exchange-line')).toBeNull()
  })

  it.each([[true], [false]])('이동 창에 클러스터 여부(%s)를 넘긴다', isCluster => {
    render({ contextMenu: null, migrateTarget: guest(isCluster), migrateDialogOpen: true })

    expect(screen.getByTestId('migrate-dialog').getAttribute('data-cluster')).toBe(String(isCluster))
  })
})
