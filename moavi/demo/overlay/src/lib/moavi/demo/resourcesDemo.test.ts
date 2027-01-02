// 데모 리소스 화면 — 클러스터 고르기·네트워크 I/O·판단 정책(보기·미리 보기·저장 막힘)
// moavi/demo/apply-demo.py 가 데모 빌드 때 frontend/src 로 복사합니다.
import { describe, expect, it } from 'vitest'

import { moaviDemoResponse } from './moaviDemo'

const call = async (path: string, method = 'GET', body?: unknown) => {
  const req = new Request(`https://demo.test${path}`, { method, ...(body ? { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } } : {}) })
  const res = await moaviDemoResponse(req, new URL(req.url).pathname, method)
  if (!res) throw Error(`no demo answer for ${path}`)
  return { status: res.status, json: await res.json() }
}

describe('demo resources', () => {
  it('lists both clusters, network I/O, and narrows to one cluster', async () => {
    const all = (await call('/api/v1/resources/overview')).json.data
    expect(all.connections.length).toBe(2)
    expect(all.networkMetrics.trends.length).toBeGreaterThan(0)
    const dr = (await call('/api/v1/resources/overview?connectionId=demo-pve-dr-001')).json.data
    expect(dr.clusters.map((c: any) => c.id ?? c.connectionId)).toEqual(['demo-pve-dr-001'])
    expect(dr.kpis.vms.total).toBeLessThan(all.kpis.vms.total)
  })

  it('shows the judging policy, previews a change, and refuses to save', async () => {
    const got = (await call('/api/v1/moavi/rightsizing')).json
    expect(got.policy.updatedBy).toBe('admin')
    expect(got.results.length).toBeGreaterThan(0)
    const strict = { ...got.policy, cpuHeadroom: 300, memHeadroom: 300, minCpu: 8, minMemGiB: 64 }
    const loose = { ...got.policy, cpuHeadroom: 0, memHeadroom: 0, minCpu: 1, minMemGiB: 1 }
    const adjust = (r: any) => r.results.filter((v: any) => v.status === 'adjust').length
    const a = (await call('/api/v1/moavi/rightsizing', 'POST', { policy: strict })).json
    const b = (await call('/api/v1/moavi/rightsizing', 'POST', { policy: loose })).json
    expect(adjust(b)).toBeGreaterThan(adjust(a))
    expect(got.results.some((v: any) => v.status === 'hold')).toBe(true)
    const put = await call('/api/v1/moavi/rightsizing', 'PUT', { policy: loose })
    expect(put.status).toBe(403)
    const vm = got.results[0]
    const s = (await call(`/api/v1/moavi/rightsizing?series=1&connId=${vm.connId}&vmid=${vm.vmid}&days=14`)).json
    expect(s.points.length).toBeGreaterThan(0)
  })
})
