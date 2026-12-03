// MOAVI 엔터프라이즈 모듈 셸 — 헤더·상태, 업무 묶음 전환(마지막으로 보던 탭 기억), 막힌 묶음·탭
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useState } from 'react'

import { afterEach, describe, expect, it } from 'vitest'
import { cleanup } from '@testing-library/react'

import { renderWithProviders, screen, userEvent } from '@/__tests__/setup/renderWithProviders'
import { PageTitleProvider, usePageTitle } from '@/contexts/PageTitleContext'

import MoaviEnterpriseModule, { groupOf, tabForGroup, type MoaviModuleGroup } from './MoaviEnterpriseModule'

afterEach(cleanup)

const groups = (locked = false): MoaviModuleGroup[] => [
  { key: 'a', label: 'Protect', icon: 'ri-shield-line', tabs: [{ value: 0, label: 'Dashboard', disabled: locked }, { value: 1, label: 'Replication', disabled: locked }] },
  { key: 'b', label: 'Recover', icon: 'ri-first-aid-kit-line', tabs: [{ value: 3, label: 'Plans', disabled: locked }, { value: 4, label: 'Emergency', disabled: locked }] },
  { key: 'c', label: 'Validate', icon: 'ri-flask-line', tabs: [{ value: 5, label: 'Simulation' }] },
]

function Harness({ locked = false, start = 0 }: { locked?: boolean; start?: number }) {
  const [value, setValue] = useState(start)
  return (
    <MoaviEnterpriseModule icon='ri-shield-star-line' title='Site Recovery' subtitle='Replication between clusters'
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
  it('shows the product header, status and only the current section tabs', () => {
    renderWithProviders(<Harness />)
    expect(screen.getByRole('heading', { name: 'Site Recovery' })).toBeInTheDocument()
    expect(screen.getByText('MOAVI ENTERPRISE')).toBeInTheDocument()
    expect(screen.getByText('Protected')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Protect' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: 'Dashboard' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.queryByRole('tab', { name: 'Plans' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create' })).toBeInTheDocument()
    expect(screen.getByText('panel 0')).toBeInTheDocument()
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

  it('owns the page title: the app bar title is cleared while the module is shown', () => {
    function AppBar() {
      const { title } = usePageTitle()
      return <div data-testid='appbar'>{title}</div>
    }
    function Seed() {
      const { setPageInfo } = usePageTitle()
      // 페이지가 먼저 앱 바 제목을 넣어도(트리에서 셸보다 앞) 셸이 비움
      useEffect(() => { setPageInfo('Site Recovery', 'subtitle', 'icon') }, [setPageInfo])
      return null
    }
    renderWithProviders(<PageTitleProvider><Seed /><AppBar /><Harness /></PageTitleProvider>)
    expect(screen.getByTestId('appbar')).toBeEmptyDOMElement()
    expect(screen.getByRole('heading', { name: 'Site Recovery' })).toBeInTheDocument()
  })
})
