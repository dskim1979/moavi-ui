// MOAVI 관리 서버 이중화 3단계 — Proxmox 에 대기 서버 VM 을 새로 만듦 (1~3/8 단계, 나머지는 서버 도구 moavi-ha 가 SSH 로 설치·구성)
//  · 새 VM 번호(cluster/nextid)로 새 VM 만 만듦 — 기존 VM 은 읽지도 바꾸지도 않음
//  · VM 설명에 'moavi-ha-job:<작업번호>' 를 적어 두고, 실패해 지울 때는 그 표시가 있는 VM 만 지움
//  · 이미지: Ubuntu 24.04 LTS 공식 클라우드 이미지(날짜판 고정 + SHA-256 확인) — Proxmox 가 직접 받음.
//    격리망은 같은 이미지를 Proxmox 저장소(import)에 미리 올리고 imageVolid 로 지정
//  · cloud-init: 고정 IP · 계정 moavi · 이 서버 moavi-ha 의 SSH 공개키 (비밀번호 없음)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ha/ 로 복사합니다. 수정은 moavi/overlay 에서.

import net from 'net'

import { getConnectionById } from '@/lib/connections/getConnection'
import { pveFetch } from '@/lib/proxmox/client'
import { waitForTask, waitForTaskStopped } from '@/lib/proxmox/tasks'
import { prisma } from '@/lib/db/prisma'

import type { ProvisionInput } from './jobs'

const db = prisma as any

export const UBUNTU_IMAGE = {
  url: 'https://cloud-images.ubuntu.com/releases/noble/release-20261213/ubuntu-24.04-server-cloudimg-amd64.img',
  sha256: 'ce8aacfc51dca2628edf87901336f21d0443bb9961d8523e727f33d76c2c77e2',
  filename: 'moavi-ha-ubuntu-24.04-20261213.qcow2',
}

export const vmMarker = (jobId: number) => `moavi-ha-job:${jobId}`

const form = (o: Record<string, string | number | undefined>) =>
  new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)])).toString()
const post = (conn: any, path: string, body: Record<string, any>, method = 'POST') =>
  pveFetch<any>(conn, path, { method, body: form(body), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } })

async function stage(jobId: number, text: string) {
  const line = `[${new Date().toISOString().replace('T', ' ').slice(0, 19)}] ${text}\n`
  await db.$executeRawUnsafe(`UPDATE moavi_ha_jobs SET stage = $2, log = COALESCE(log, '') || $3 WHERE id = $1`, jobId, text, line).catch(() => {})
}

/** 그 IP 에 이미 무언가 있는지 — 연결되거나 거절(RST)되면 누가 쓰는 IP. 시간 초과면 비어 있다고 봄 */
export function ipLooksUsed(ip: string, ports = [22, 443, 80], timeoutMs = 1500): Promise<boolean> {
  const one = (port: number) => new Promise<boolean>(resolve => {
    const s = net.connect({ host: ip, port })
    const done = (v: boolean) => { s.destroy(); resolve(v) }
    s.setTimeout(timeoutMs, () => done(false))
    s.once('connect', () => done(true))
    s.once('error', (e: any) => done(e?.code === 'ECONNREFUSED'))
  })
  return Promise.all(ports.map(one)).then(r => r.some(Boolean))
}

/** PVE 의 sshkeys 값: URL 인코딩 (공백도 %20) */
export const pveSshKeys = (key: string) => encodeURIComponent(key.trim() + '\n')

export function vmCreateParams(p: ProvisionInput, vmid: number, imageVolid: string, sshPubKey: string, jobId: number) {
  const [ip] = p.vmIp.split('/')
  return {
    vmid,
    name: p.name,
    description: `MOAVI 관리 서버 이중화 대기 서버 (${ip}) — MOAVI 가 만듦 ${vmMarker(jobId)}`,
    tags: 'moavi-ha',
    ostype: 'l26',
    cores: p.cores,
    memory: p.memoryMb,
    scsihw: 'virtio-scsi-single',
    scsi0: `${p.storage}:0,import-from=${imageVolid},discard=on,iothread=1`,
    ide2: `${p.storage}:cloudinit`,
    boot: 'order=scsi0',
    serial0: 'socket',
    vga: 'serial0',
    net0: `virtio,bridge=${p.bridge}${p.vlan ? `,tag=${p.vlan}` : ''}`,
    ciuser: 'moavi',
    sshkeys: pveSshKeys(sshPubKey),
    ipconfig0: `ip=${p.vmIp},gw=${p.gateway}`,
    nameserver: p.dns,
    onboot: 1,
  }
}

async function ensureImage(conn: any, p: ProvisionInput, jobId: number): Promise<string> {
  if (p.imageVolid) return p.imageVolid
  const node = encodeURIComponent(p.node)
  const stores: any[] = await pveFetch<any[]>(conn, `/nodes/${node}/storage?enabled=1&content=import`)
  const store = (stores || []).find(s => s.storage === p.storage) ?? (stores || [])[0]
  if (!store) throw new Error(`노드 ${p.node} 에 이미지를 받을 저장소가 없습니다 — Proxmox 의 디렉터리 저장소(예: local)에 '가져오기(import)' 콘텐츠를 켜세요 (Proxmox VE 8.2 이상)`)
  const volid = `${store.storage}:import/${UBUNTU_IMAGE.filename}`
  const have: any[] = await pveFetch<any[]>(conn, `/nodes/${node}/storage/${encodeURIComponent(store.storage)}/content?content=import`).catch(() => [])
  if ((have || []).some(v => v.volid === volid)) {
    await stage(jobId, `2/8 이미지가 이미 있음 (${volid})`)
    return volid
  }
  await stage(jobId, `2/8 Proxmox 가 Ubuntu 24.04 클라우드 이미지를 받는 중 (약 600MB, SHA-256 확인) → ${store.storage}`)
  const upid = await post(conn, `/nodes/${node}/storage/${encodeURIComponent(store.storage)}/download-url`, {
    url: UBUNTU_IMAGE.url, content: 'import', filename: UBUNTU_IMAGE.filename, checksum: UBUNTU_IMAGE.sha256, 'checksum-algorithm': 'sha256',
  })
  await waitForTask(conn, p.node, String(upid), { timeoutMs: 30 * 60_000, intervalMs: 5_000 })
  return volid
}

/** 1~3/8: VM 만들기 → 끝나면 작업을 서버 도구에 넘김 (state pending). 실패하면 state failed (VM 정리는 cleanupFailed) */
export async function runProvisionVm(jobId: number, p: ProvisionInput): Promise<void> {
  try {
    const agent: any[] = await db.$queryRawUnsafe(`SELECT ssh_pubkey FROM moavi_ha_agent WHERE seen_at > now() - interval '2 minutes' AND ssh_pubkey LIKE 'ssh-ed25519 %' ORDER BY seen_at DESC LIMIT 1`)
    const key = agent?.[0]?.ssh_pubkey as string | undefined
    if (!key) throw new Error('이 서버의 이중화 도구(moavi-ha-agent)가 응답하지 않습니다')
    const conn = await getConnectionById(p.connectionId)
    const [ip] = p.vmIp.split('/')
    await stage(jobId, `1/8 IP ${ip} 가 비어 있는지 확인`)
    if (await ipLooksUsed(ip)) throw new Error(`IP ${ip} 에 이미 응답하는 장비가 있습니다 — 빈 IP 를 고르세요`)
    const imageVolid = await ensureImage(conn, p, jobId)
    const vmid = Number(await pveFetch<any>(conn, '/cluster/nextid'))
    if (!Number.isInteger(vmid) || vmid < 100) throw new Error('새 VM 번호를 받지 못했습니다')
    // 지울 수 있는 것은 이 기록에 남긴 VM 뿐 — 만들기 전에 적어 둠 (만들다 실패해도 같은 번호만 확인)
    await db.$executeRawUnsafe(`UPDATE moavi_ha_jobs SET vm = $2::jsonb WHERE id = $1`, jobId, JSON.stringify({ connectionId: p.connectionId, node: p.node, vmid, ip }))
    await stage(jobId, `3/8 새 VM ${vmid} (${p.name}) 만들기 — vCPU ${p.cores}, 메모리 ${p.memoryMb}MB, 디스크 ${p.diskGb}GB, ${p.bridge}${p.vlan ? ` VLAN ${p.vlan}` : ''}`)
    const node = encodeURIComponent(p.node)
    const up1 = await post(conn, `/nodes/${node}/qemu`, vmCreateParams(p, vmid, imageVolid, key, jobId))
    await waitForTask(conn, p.node, String(up1), { timeoutMs: 20 * 60_000, intervalMs: 3_000 })
    await post(conn, `/nodes/${node}/qemu/${vmid}/resize`, { disk: 'scsi0', size: `${p.diskGb}G` }, 'PUT')
      .then(u => (typeof u === 'string' && u.startsWith('UPID') ? waitForTask(conn, p.node, u, { timeoutMs: 5 * 60_000 }) : undefined))
    const up2 = await post(conn, `/nodes/${node}/qemu/${vmid}/status/start`, {})
    await waitForTask(conn, p.node, String(up2), { timeoutMs: 5 * 60_000 })
    await stage(jobId, `3/8 VM ${vmid} 을(를) 켰습니다 — 이 서버의 이중화 도구가 설치를 이어 갑니다`)
    await db.$executeRawUnsafe(`UPDATE moavi_ha_jobs SET state = 'pending', at = now() WHERE id = $1 AND state = 'vm'`, jobId)
  } catch (e: any) {
    const msg = String(e?.message || e).slice(0, 500)
    await stage(jobId, `실패: ${msg}`)
    await db.$executeRawUnsafe(`UPDATE moavi_ha_jobs SET state = 'failed', result = $2, done_at = now() WHERE id = $1`, jobId, msg).catch(() => {})
  }
}

/** 실패한 3단계 작업이 만든 VM 만 지움 — VM 설명의 작업 표시를 확인한 뒤 (없으면 손대지 않음) */
export async function cleanupFailedVm(jobId: number, vm: { connectionId: string; node: string; vmid: number }): Promise<string> {
  const conn = await getConnectionById(vm.connectionId)
  const base = `/nodes/${encodeURIComponent(vm.node)}/qemu/${Number(vm.vmid)}`
  let cfg: any
  try { cfg = await pveFetch<any>(conn, `${base}/config`) } catch { return 'VM 이 없음 (만들기 전에 실패)' }
  if (!String(cfg?.description || '').includes(vmMarker(jobId))) return `VM ${vm.vmid} 에 이 작업의 표시가 없어 지우지 않았습니다`
  const st = await pveFetch<any>(conn, `${base}/status/current`).catch(() => null)
  if (st?.status === 'running') {
    const u = await post(conn, `${base}/status/stop`, {})
    await waitForTaskStopped(conn, vm.node, String(u), { timeoutMs: 120_000 })
  }
  const u = await pveFetch<any>(conn, `${base}?purge=1&destroy-unreferenced-disks=1`, { method: 'DELETE' })
  await waitForTask(conn, vm.node, String(u), { timeoutMs: 5 * 60_000 })
  return `만든 VM ${vm.vmid} 을(를) 지웠습니다`
}

let cleaning = false
/** 상태 조회 때 불림: 실패한 3단계 작업의 VM 정리 + 화면 프로세스가 다시 켜져 멈춘 VM 단계 작업을 실패로 */
export async function sweepProvisionJobs(): Promise<void> {
  if (cleaning) return
  cleaning = true
  try {
    await db.$executeRawUnsafe(`UPDATE moavi_ha_jobs SET state = 'failed', result = '화면이 다시 켜져 VM 만들기가 끊겼습니다', done_at = now()
      WHERE kind = 'provision' AND state = 'vm' AND COALESCE(started_at, at) < now() - interval '45 minutes'`)
    const rows: any[] = await db.$queryRawUnsafe(`SELECT id, vm FROM moavi_ha_jobs WHERE kind = 'provision' AND state = 'failed' AND vm IS NOT NULL AND vm->>'cleaned' IS NULL ORDER BY id LIMIT 3`)
    for (const r of rows) {
      const id = Number(r.id)
      let note: string
      // 그 VM 이 이미 대기 서버로 복제받고 있으면 지우지 않음 (작업 기록만 실패여도 실제 대기 서버일 수 있음)
      const live: any[] = r.vm?.ip ? await db.$queryRawUnsafe(`SELECT 1 FROM pg_stat_replication WHERE host(client_addr) = $1 LIMIT 1`, String(r.vm.ip)) : []
      if (live.length) note = `VM ${r.vm.vmid} 이(가) 대기 서버로 복제받고 있어 지우지 않았습니다`
      else try { note = await cleanupFailedVm(id, r.vm) } catch (e: any) { note = `VM 정리 실패: ${String(e?.message || e).slice(0, 200)} — Proxmox 에서 VM ${r.vm?.vmid} 을(를) 직접 지우세요` }
      await db.$executeRawUnsafe(`UPDATE moavi_ha_jobs SET vm = vm || jsonb_build_object('cleaned', $2::text), log = COALESCE(log, '') || $3 WHERE id = $1`, id, note, `[정리] ${note}\n`)
    }
  } catch { /* 다음 조회 때 다시 */ } finally { cleaning = false }
}
