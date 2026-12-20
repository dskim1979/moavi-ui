// MOAVI 데모 사이트 복구: 화면이 쓰는 칸(이름 · 저장소 방식)이 빠지면 구성도가 열리지 않음
import { describe, expect, it } from 'vitest'

import { pveMapModels } from '@/lib/moavi/dr/map-model'
import { byUrgency } from '@/components/moavi/enterprise/MoaviDrMap'

import { demoResponse } from './demo-api'

const get = async (path: string) => {
  process.env.DEMO_MODE = 'true'

  return (await demoResponse(new Request(`http://demo.test/api/v1/orchestrator/replication/${path}`))!).json()
}

describe('demo site recovery', () => {
  it('names every job and draws the map', async () => {
    const [jobs, status] = await Promise.all([get('jobs'), get('status')])

    expect(jobs.every((j: any) => j.name && j.storage_engine)).toBe(true)
    const [m] = pveMapModels({ ko: true, sites: status.sites, jobs })

    expect(byUrgency(m.groups).map(g => g.name)).toEqual(['Critical VMs', 'Database Servers', 'Web Frontends'])
    expect(m.storesA[0].name).toBe('Ceph RBD')
  })
})
