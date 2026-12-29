// MOAVI 정책 및 경로 검색 칸 — 검색 · 경로 표 · 관찰된 통신 허용
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, waitFor } from '@testing-library/react'

import { renderWithProviders, screen } from '@/__tests__/setup/renderWithProviders'
import type { MicrosegFlow, MicrosegSuggestion, MicrosegZone } from '@/lib/microseg/types'

import MoaviPathSearch from './MoaviPathSearch'

afterEach(cleanup)

const zone = (id: string): MicrosegZone => ({ id, name: id, color: '#38bdf8', state: 'enforce', egress_state: 'off', isolate_members: false } as unknown as MicrosegZone)
const flows = [{ id: 'f', src_zone_id: 'web', dst_zone_id: 'db', src_cidr: '', dst_cidr: '', proto: 'tcp', dport: '3306', comment: 'web to db' } as MicrosegFlow]
const seen = { id: 's1', status: 'pending', kind: 'blocked', src_zone_id: 'web', dst_zone_id: 'db', proto: 'tcp', dport: '22', hits: 7, src_ip: '', src_key: '', dst_ip: '' } as unknown as MicrosegSuggestion

describe('MoaviPathSearch', () => {
  it('finds the allowed flow and offers to allow an observed blocked one', async () => {
    const onResolve = vi.fn().mockResolvedValue(true)
    renderWithProviders(<MoaviPathSearch zones={[zone('web'), zone('db')]} flows={flows} suggestions={[seen]} canWrite onResolve={onResolve} onOpenPolicy={() => {}} onClose={() => {}} />)
    fireEvent.change(screen.getByTestId('path-svc'), { target: { value: 'tcp/3306' } })
    fireEvent.click(screen.getByTestId('path-go'))
    expect(screen.getByTestId('path-result').querySelector('[data-verdict]')).toHaveAttribute('data-verdict', 'pass')
    expect(screen.getAllByTestId('path-hop')[1]).toHaveTextContent('web to db')
    fireEvent.change(screen.getByTestId('path-svc'), { target: { value: '22' } })
    fireEvent.click(screen.getByTestId('path-go'))
    expect(screen.getByTestId('path-result').querySelector('[data-verdict]')).toHaveAttribute('data-verdict', 'block')
    fireEvent.click(screen.getByTestId('path-allow'))
    await waitFor(() => expect(onResolve).toHaveBeenCalledWith(['s1']))
  })

  it('marks missing addresses on the IP fields and leaves the valid service alone', () => {
    renderWithProviders(<MoaviPathSearch zones={[]} flows={[]} onOpenPolicy={vi.fn()} onClose={vi.fn()} />)
    fireEvent.change(screen.getByTestId('path-svc'), { target: { value: '443' } })
    fireEvent.click(screen.getByTestId('path-go'))
    expect(screen.getByTestId('path-src-ip')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByTestId('path-dst-ip')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByTestId('path-svc')).toHaveAttribute('aria-invalid', 'false')
  })

  it('says when the service cannot be read', () => {
    renderWithProviders(<MoaviPathSearch zones={[zone('web'), zone('db')]} flows={flows} onOpenPolicy={() => {}} onClose={() => {}} />)
    fireEvent.change(screen.getByTestId('path-svc'), { target: { value: 'web' } })
    fireEvent.click(screen.getByTestId('path-go'))
    expect(screen.queryByTestId('path-result')).toBeNull()
    expect(screen.getByText('Unknown service')).toBeInTheDocument()
  })
})
