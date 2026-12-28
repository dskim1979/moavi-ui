// MOAVI 엔터프라이즈 모듈 셸 — 상태·배지, 업무 묶음 전환(마지막으로 보던 탭 기억), 막힌 묶음·탭, 앱 바 제목은 그대로
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useState } from 'react'

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup } from '@testing-library/react'

import { renderWithProviders, screen, userEvent } from '@/__tests__/setup/renderWithProviders'
import { PageTitleProvider, usePageTitle } from '@/contexts/PageTitleContext'

import MoaviEnterpriseModule, { groupOf, tabForGroup, type MoaviModuleGroup } from './MoaviEnterpriseModule'

// 배지는 이 서버 라이선스의 판
const license = vi.hoisted(() => ({ edition: 'enterprise' as string | undefined }))
vi.mock('@/contexts/LicenseContext', () => ({ useLicense: () => ({ status: license.edition ? { edition: license.edition } : null }) }))

afterEach(cleanup)

const groups = (locked = false): MoaviModuleGroup[] => [
  { key: 'a', label: 'Protect', icon: 'ri-shield-line', tabs: [{ value: 0, label: 'Dashboard', disabled: locked }, { value: 1, label: 'Replication', disabled: locked }] },
  { key: 'b', label: 'Recover', icon: 'ri-first-aid-kit-line', tabs: [{ value: 3, label: 'Plans', disabled: locked }, { value: 4, label: 'Emergency', disabled: locked }] },
  { key: 'c', label: 'Validate', icon: 'ri-flask-line', tabs: [{ value: 5, label: 'Simulation' }] },
]

function Harness({ locked = false, start = 0 }: { locked?: boolean; start?: number }) {
  const [value, setValue] = useState(start)
  return (
    <MoaviEnterpriseModule title='Site Recovery'
      status={{ label: 'Protected', tone: 'ok' }} groups={groups(locked)} value={value} onChange={setValue}
      actions={<button type='button'>Create</button>}>
      <div>panel {value}</div>
    </MoaviEnterpriseModule>
  )
}

describe('helpers', () => {
  it('finds the group of a tab and the tab to open for a group', () => {
    expect(groupOf(groups(), 4)?.key).toBe('b')
    expect(groupOf(groups(), 9)).toBeUndefined()
    expect(tabForGroup(groups()[1], {})).toBe(3)
    expect(tabForGroup(groups()[1], { b: 4 })).toBe(4)
    expect(tabForGroup(groups(true)[1], {})).toBeUndefined()
  })
})

describe('MoaviEnterpriseModule', () => {
  it('names the edition of this server in the badge, and shows none without a license', () => {
    license.edition = 'standard'
    renderWithProviders(<Harness />)
    expect(screen.getByTestId('moavi-edition-badge')).toHaveTextContent('MOAVI STANDARD')
    cleanup()
    license.edition = undefined
    renderWithProviders(<Harness />)
    expect(screen.queryByTestId('moavi-edition-badge')).toBeNull()
    license.edition = 'enterprise'
  })

  it('shows the status, the badge and only the current section tabs, without repeating the page title', () => {
    renderWithProviders(<Harness />)
    expect(screen.queryByText('Site Recovery')).not.toBeInTheDocument()
    expect(screen.getByText('MOAVI ENTERPRISE')).toBeInTheDocument()
    expect(screen.getByText('Protected')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Protect' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: 'Dashboard' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.queryByRole('tab', { name: 'Plans' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create' })).toBeInTheDocument()
    expect(screen.getByText('panel 0')).toBeInTheDocument()
  })

  it('uses a single row when every section has one tab', () => {
    const flat = groups().map(g => ({ ...g, tabs: g.tabs.slice(0, 1) }))
    renderWithProviders(<MoaviEnterpriseModule title='DRS' groups={flat} value={0} onChange={() => {}} actions={<button type='button'>Create</button>} />)
    expect(screen.getAllByRole('tab')).toHaveLength(3)
    expect(screen.getAllByRole('button', { name: 'Create' })).toHaveLength(1)
  })

  it('switches sections and comes back to the tab last used there', async () => {
    renderWithProviders(<Harness />)
    await userEvent.click(screen.getByRole('tab', { name: 'Replication' }))
    await userEvent.click(screen.getByRole('tab', { name: 'Recover' }))
    expect(screen.getByText('panel 3')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('tab', { name: 'Emergency' }))
    await userEvent.click(screen.getByRole('tab', { name: 'Protect' }))
    expect(screen.getByText('panel 1')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('tab', { name: 'Recover' }))
    expect(screen.getByText('panel 4')).toBeInTheDocument()
  })

  it('locks sections whose tabs are all disabled', async () => {
    renderWithProviders(<Harness locked start={5} />)
    expect(screen.getByRole('tab', { name: 'Protect' })).toBeDisabled()
    expect(screen.getByRole('tab', { name: 'Recover' })).toBeDisabled()
    expect(screen.getByRole('tab', { name: 'Simulation' })).toHaveAttribute('aria-selected', 'true')
  })

  it('leaves the app bar title to the page (like every other screen)', () => {
    function AppBar() {
      const { title } = usePageTitle()
      return <div data-testid='appbar'>{title}</div>
    }
    function Page() {
      const { setPageInfo } = usePageTitle()
      useEffect(() => { setPageInfo('Site Recovery', 'subtitle', 'icon') }, [setPageInfo])
      return <Harness />
    }
    renderWithProviders(<PageTitleProvider><AppBar /><Page /></PageTitleProvider>)
    expect(screen.getByTestId('appbar')).toHaveTextContent('Site Recovery')
  })
})
