// MOAVI 이상 트래픽 서버 판정 — 알림 생성 · 메일 · 다음 판정에서 해결 · 확인(엔진에 정상으로 표시) · 설정
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { prismaTest } from '@/__tests__/setup/prisma-test'

const engine = vi.hoisted(() => ({ pairs: [] as any[], talkers: [] as any[], acks: [] as any[], puts: [] as any[], ackDown: false, down: new Set<string>() }))
vi.mock('@/lib/orchestrator/client', () => ({
  orchestratorFetch: vi.fn(async (path: string, opts?: any) => {
    if ([...engine.down].some(c => path.includes(`connection_id=${c}`))) throw new Error('engine down')
    if (path.startsWith('/sflow/acks')) {
      if (opts?.method === 'PUT') { if (engine.ackDown) throw new Error('engine down'); engine.puts.push(opts.body); return {} }
      return engine.acks
    }
    if (path.startsWith('/sflow/top-talkers')) return path.includes('window=604800') ? engine.talkers.map(t => ({ ...t, bytes_out: t.bytes_out * 1.01 })) : engine.talkers
    if (path.startsWith('/sflow/ip-pairs')) return path.includes('window=604800') ? engine.pairs.map(p => ({ ...p, bytes: p.bytes * 1.01 })) : engine.pairs
    return []
  }),
}))
vi.mock('@/lib/auth/requireEnterprise', () => ({ hasServerFeature: vi.fn(async () => true) }))
const mail = vi.hoisted(() => ({ sent: [] as any[] }))
vi.mock('@/lib/moavi/bmc/monitor', () => ({
  getMonitorConfig: vi.fn(async () => ({})),
  mailSettingsFor: vi.fn(async () => ({ available: true, enabled: true, smtp: { host: 'mail' }, recipients: ['ops@example.com'] })),
}))
vi.mock('@/lib/moavi/mail/smtp', () => ({ sendMail: vi.fn(async (...a: any[]) => { mail.sent.push(a) }) }))

import { prisma } from '@/lib/db/prisma'
import { ackAlerts, deleteAlerts, escapeHtml, getSettings, listAlerts, runNetAnomalyCheck, saveSettings } from './monitor'

const MB = 1024 ** 2

beforeEach(async () => {
  await getSettings() // 표를 만들어 두고 비움
  await (prismaTest as any).$executeRawUnsafe(`TRUNCATE moavi_netanomaly_alerts, moavi_netanomaly_settings`)
  engine.pairs = []; engine.talkers = []; engine.acks = []; engine.puts = []; engine.ackDown = false; engine.down = new Set(); mail.sent = []
  vi.spyOn((prisma as any).connection, 'findMany').mockResolvedValue([{ id: 'pve1', name: 'DC1' }])
})
afterAll(async () => { await prismaTest.$disconnect() })

describe('network anomaly monitor', () => {
  it('turns an outside SMB connection into an alert with a block advice, mails it once, resolves it when gone', async () => {
    engine.pairs = [{ src_ip: '198.51.100.7', dst_ip: '10.0.0.5', dst_vmid: 101, bytes: 5 * MB, protocol: 'tcp', dst_port: 445 }]
    engine.talkers = [{ vmid: 101, vm_name: 'file-01', bytes_in: 5 * MB, bytes_out: 0 }]
    expect(await runNetAnomalyCheck()).toMatchObject({ checked: 1, created: 1 })
    const [a] = await listAlerts()
    expect(a).toMatchObject({ connectionId: 'pve1', kind: 'risky', level: 'warn', status: 'active' })
    expect(a.messageKo).toMatch(/주의 포트/)
    expect(a.advice?.ko.verdict).toBe('block')
    expect(mail.sent).toHaveLength(1)
    expect(String(mail.sent[0][2])).toMatch(/이상 트래픽 1건/)

    // 그대로면 새 알림·메일 없음
    expect(await runNetAnomalyCheck()).toMatchObject({ created: 0 })
    expect(mail.sent).toHaveLength(1)

    // 사라지면 해결
    engine.pairs = []
    expect(await runNetAnomalyCheck()).toMatchObject({ resolved: 1 })
    expect((await listAlerts())[0].status).toBe('resolved')
  })

  it('acknowledging marks it normal in the engine for 7 days and skips it from then on', async () => {
    engine.pairs = [{ src_ip: '198.51.100.7', dst_ip: '10.0.0.5', dst_vmid: 101, bytes: 5 * MB, protocol: 'tcp', dst_port: 3389 }]
    await runNetAnomalyCheck()
    const [a] = await listAlerts()
    expect(a.advice?.ko.verdict).toBe('restrict')
    expect(await ackAlerts([a.id], 'kim')).toEqual({ acked: 1, failed: [] })
    expect(engine.puts[0]).toMatchObject({ id: a.anomalyId, connection_id: 'pve1', days: 7, by: 'kim' })
    expect((await listAlerts())[0]).toMatchObject({ status: 'acked', ackedBy: 'kim' })
    engine.acks = [{ id: a.anomalyId }]
    await runNetAnomalyCheck()
    expect((await listAlerts())[0].status).toBe('resolved')
  })

  it('an acknowledgement the engine did not store leaves the alert active and is reported', async () => {
    engine.pairs = [{ src_ip: '198.51.100.7', dst_ip: '10.0.0.5', dst_vmid: 101, bytes: 5 * MB, protocol: 'tcp', dst_port: 3389 }]
    await runNetAnomalyCheck()
    const [a] = await listAlerts()
    engine.ackDown = true
    expect(await ackAlerts([a.id], 'kim')).toEqual({ acked: 0, failed: [a.id] })
    expect((await listAlerts())[0]).toMatchObject({ status: 'active', ackedBy: null })
  })

  it('a connection whose sFlow could not be read keeps its alerts', async () => {
    engine.pairs = [{ src_ip: '198.51.100.7', dst_ip: '10.0.0.5', dst_vmid: 101, bytes: 5 * MB, protocol: 'tcp', dst_port: 445 }]
    await runNetAnomalyCheck()
    engine.down.add('pve1')
    expect(await runNetAnomalyCheck()).toMatchObject({ checked: 0, resolved: 0 })
    expect((await listAlerts())[0].status).toBe('active')
  })

  it('a deleted alert stays hidden and is not mailed again while the anomaly goes on; once it stops, a new one alerts again', async () => {
    engine.pairs = [{ src_ip: '198.51.100.7', dst_ip: '10.0.0.5', dst_vmid: 101, bytes: 5 * MB, protocol: 'tcp', dst_port: 445 }]
    await runNetAnomalyCheck()
    const [a] = await listAlerts()
    await deleteAlerts([a.id])
    expect(await listAlerts()).toEqual([])
    expect(await runNetAnomalyCheck()).toMatchObject({ created: 0 })
    expect(await listAlerts()).toEqual([])
    expect(mail.sent).toHaveLength(1)
    // 이상이 멈추면 감춤도 끝
    engine.pairs = []
    await runNetAnomalyCheck()
    engine.pairs = [{ src_ip: '198.51.100.7', dst_ip: '10.0.0.5', dst_vmid: 101, bytes: 5 * MB, protocol: 'tcp', dst_port: 445 }]
    expect(await runNetAnomalyCheck()).toMatchObject({ created: 1 })
    // 기한이 지나면 다시 알림
    const [b] = await listAlerts()
    await deleteAlerts([b.id])
    await (prismaTest as any).$executeRawUnsafe(`UPDATE moavi_netanomaly_alerts SET suppressed_until = now() - interval '1 minute'`)
    expect(await runNetAnomalyCheck()).toMatchObject({ created: 1 })
  })

  it('escapes what goes into the mail HTML', () => {
    expect(escapeHtml('<img src=x onerror="a">&\'')).toBe('&lt;img src=x onerror=&quot;a&quot;&gt;&amp;&#39;')
  })

  it('respects the settings: off, minimum level, thresholds', async () => {
    engine.pairs = [{ src_ip: '198.51.100.7', dst_ip: '10.0.0.5', dst_vmid: 101, bytes: 5 * MB, protocol: 'tcp', dst_port: 445 }]
    await saveSettings({ alerts: { enabled: false } }, 'kim')
    expect(await runNetAnomalyCheck()).toBeNull()
    await saveSettings({ alerts: { enabled: true, minLevel: 'danger' } }, 'kim')
    expect(await runNetAnomalyCheck()).toMatchObject({ created: 0 })          // 주의 포트는 '주의' 단계
    const s = await saveSettings({ thresholds: { exfilMB: 300 }, alerts: { windowS: 86400, mail: false } }, 'kim')
    expect(s).toMatchObject({ thresholds: { exfilMB: 300, scanTargets: 10 }, alerts: { enabled: true, windowS: 86400, minLevel: 'warn', mail: false }, updatedBy: 'kim' })
    expect((await getSettings()).thresholds.exfilMB).toBe(300)
  })

  it('policy: an exception or a kind turned off stops the alert, and saving only thresholds keeps the policy', async () => {
    engine.pairs = [{ src_ip: '198.51.100.7', dst_ip: '10.0.0.5', dst_vmid: 101, bytes: 5 * MB, protocol: 'tcp', dst_port: 445 }]
    await saveSettings({ rules: { exclude: ['198.51.100.0/24'] } }, 'kim')
    expect(await runNetAnomalyCheck()).toMatchObject({ created: 0 })
    await saveSettings({ thresholds: { exfilMB: 200 } }, 'kim')
    expect((await getSettings()).rules.exclude).toEqual(['198.51.100.0/24'])
    await saveSettings({ rules: { kinds: { risky: false } } }, 'kim')
    expect(await runNetAnomalyCheck()).toMatchObject({ created: 0 })
    await saveSettings({ rules: {} }, 'kim')
    expect(await runNetAnomalyCheck()).toMatchObject({ created: 1 })
  })
})
