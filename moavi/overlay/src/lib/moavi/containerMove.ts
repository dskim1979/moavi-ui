// MOAVI 컨테이너(LXC) 다른 클러스터로 옮기기 — 계산만 (Proxmox 호출은 api/v1/moavi/container-move)
//  Proxmox 의 LXC remote_migrate 는 켜진 채로 옮기지 못함: 켜져 있으면 끄고(restart) 전부 복사한 뒤 대상에서 켬
//  저장소와 네트워크는 하나로 몰지 않고 원본마다 대상을 정함 (원본:대상, 원본2:대상2)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

export interface ContainerShape {
  storages: string[]
  bridges: string[]
  /** 저장소가 아니라 서버의 폴더·장치를 그대로 쓰는 항목 (mp0, dev0 …) */
  hostBound: string[]
  lock: string | null
}

export interface MoveFacts {
  shape: ContainerShape
  running: boolean
  haManaged: boolean
  replicated: boolean
  snapshots: string[]
  /** 고객 vDC 안의 컨테이너 */
  inVdc: boolean
}

export type MoveBlocker =
  | { code: 'locked'; detail: string }
  | { code: 'hostBound'; detail: string }
  | { code: 'ha' }
  | { code: 'replication' }
  | { code: 'snapshots'; detail: string }
  | { code: 'vdc' }

const option = (value: string, key: string) => new RegExp(`(?:^|,)${key}=([^,]+)`).exec(value)?.[1]

export function readContainer(config: Record<string, unknown>): ContainerShape {
  const storages = new Set<string>()
  const bridges = new Set<string>()
  const hostBound: string[] = []
  for (const [key, raw] of Object.entries(config)) {
    const value = String(raw ?? '')
    if (key === 'rootfs' || /^mp\d+$/.test(key)) {
      const volume = option(value, 'volume') ?? value.split(',')[0]
      const storage = /^([A-Za-z][A-Za-z0-9._-]*):/.exec(volume)?.[1]
      if (storage) storages.add(storage)
      else hostBound.push(key)
    } else if (/^dev\d+$/.test(key)) {
      hostBound.push(key)
    } else if (/^net\d+$/.test(key)) {
      const bridge = option(value, 'bridge')
      if (bridge) bridges.add(bridge)
    }
  }

  return { storages: [...storages].sort(), bridges: [...bridges].sort(), hostBound: hostBound.sort(), lock: config.lock ? String(config.lock) : null }
}

export function moveBlockers(f: MoveFacts): MoveBlocker[] {
  const out: MoveBlocker[] = []
  if (f.shape.lock) out.push({ code: 'locked', detail: f.shape.lock })
  if (f.shape.hostBound.length) out.push({ code: 'hostBound', detail: f.shape.hostBound.join(', ') })
  if (f.haManaged) out.push({ code: 'ha' })
  if (f.replicated) out.push({ code: 'replication' })
  if (f.snapshots.length) out.push({ code: 'snapshots', detail: f.snapshots.join(', ') })
  if (f.inVdc) out.push({ code: 'vdc' })

  return out
}

export interface MoveChoice {
  storageMap: Record<string, string>
  bridgeMap: Record<string, string>
  targetVmid: number
  deleteSource: boolean
  running: boolean
  bwlimitKib?: number
}

/** 'a:x,b:y'. 원본 항목이 빠졌거나 대상 목록에 없는 이름이면 null */
export function mapping(sources: string[], chosen: Record<string, string>, allowed: Iterable<string>): string | null {
  const known = new Set(allowed)
  const pairs: string[] = []
  for (const source of sources) {
    const target = Object.hasOwn(chosen, source) ? chosen[source] : undefined
    if (!target || !known.has(target)) return null
    pairs.push(`${source}:${target}`)
  }

  return pairs.join(',')
}

/** Proxmox LXC remote_migrate 에 보낼 값 */
export function moveParams(endpoint: string, storage: string, bridge: string, c: MoveChoice): URLSearchParams {
  const p = new URLSearchParams({ 'target-endpoint': endpoint, 'target-storage': storage, 'target-bridge': bridge, 'target-vmid': String(c.targetVmid) })
  if (c.running) p.set('restart', '1')
  if (c.deleteSource) p.set('delete', '1')
  if (c.bwlimitKib) p.set('bwlimit', String(c.bwlimitKib))

  return p
}
