import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { MoaviBackupCleanupDialog } from './MoaviBackupCleanup'

vi.mock('next-intl', async importOriginal => ({ ...(await importOriginal<object>()), useLocale: () => 'ko' }))
vi.mock('@/contexts/RBACContext', () => {
  const rbac = { hasPermission: () => true, hasPermissionOn: () => true }

  return { useRBAC: () => rbac }
})

const point = (t: number, extra = {}) => ({ id: `ds/vm/100/${t}`, source: 'pbs', backupTime: t, pbsId: 'p1', pbsName: 'PBS', datastore: 'ds', namespace: '', vmName: 'web', size: 1, ...extra })
const guest = { connId: 'c1', node: 'n1', type: 'qemu', vmid: '100', name: 'web' }
let points: any[]
let deleted: string[]

beforeEach(() => {
  deleted = []
  points = [point(1_700_000_000), point(1_700_100_000), point(1_700_200_000, { protected: true })]
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'DELETE') {
      deleted.push(url)
      points = points.filter(p => !url.includes(String(p.backupTime)))

      return new Response('{"success":true}')
    }

    return new Response(JSON.stringify({ data: { backups: points, warnings: [] } }))
  }))
})

describe('restore point cleanup dialog', () => {
  it('cannot select a protected point, and deletes the chosen ones through the audited route', async () => {
    const onDeleted = vi.fn()
    render(<MoaviBackupCleanupDialog guest={guest} onClose={() => {}} onDeleted={onDeleted} />)
    await waitFor(() => expect(screen.getAllByRole('checkbox')).toHaveLength(3))
    const boxes = screen.getAllByRole('checkbox')
    expect(boxes[0]).toBeDisabled()
    fireEvent.click(boxes[2])
    fireEvent.click(screen.getByRole('button', { name: '1개 삭제' }))
    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1))
    expect(deleted).toEqual(['/api/v1/pbs/p1/backups/ds%2Fvm%2F100%2F1700000000'])
    await waitFor(() => expect(screen.getAllByRole('checkbox')).toHaveLength(2))
  })

  it('asks for the VM number before the last restore point goes', async () => {
    points = [point(1_700_000_000)]
    render(<MoaviBackupCleanupDialog guest={guest} onClose={() => {}} />)
    fireEvent.click(await screen.findByRole('checkbox'))
    const button = screen.getByRole('button', { name: '1개 삭제' })
    expect(button).toBeDisabled()
    fireEvent.change(screen.getByLabelText('계속하려면 VM 번호 100 입력'), { target: { value: '100' } })
    expect(button).toBeEnabled()
  })
})
