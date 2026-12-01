import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import MoaviBackupConsole, { MoaviBackupSection } from './MoaviBackupConsole'

vi.mock('@/lib/moavi/backupConsole', async importOriginal => ({ ...(await importOriginal<object>()), MOAVI_BACKUP_CONSOLE: false }))

// 스위치를 끄면 기존 화면과 똑같아야 함: 탐색·동작 모음 없이 모든 조각을 차례로 그림
describe('backup console switched off', () => {
  it('renders every section with no console frame', () => {
    render(
      <MoaviBackupConsole>
        <MoaviBackupSection view='storage'><div>kpis</div></MoaviBackupSection>
        <MoaviBackupSection view='classic'><div>jobs tabs</div></MoaviBackupSection>
        <MoaviBackupSection view='uncovered'><div>coverage</div></MoaviBackupSection>
        <MoaviBackupSection view='points'><div>list</div></MoaviBackupSection>
      </MoaviBackupConsole>,
    )

    for (const text of ['kpis', 'jobs tabs', 'coverage', 'list']) expect(screen.getByText(text)).toBeInTheDocument()
    expect(screen.queryByRole('navigation')).toBeNull()
  })
})
