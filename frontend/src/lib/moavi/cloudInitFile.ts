// MOAVI 초기 설정 파일(cloud-init): 관리자가 Proxmox 스니펫 저장소에 올려 둔 파일을 VM 배포에 덧붙임
//  - Proxmox 의 cicustom 을 vendor= 로만 씀: 배포 화면에서 넣은 계정·SSH 키·IP 는 그대로 살고, 파일 내용이 더해짐
//    (user= 로 바꾸면 화면에 입력한 값이 조용히 무시되므로 쓰지 않음)
//  - 고객 테넌트는 파일을 직접 고르지 못하고, 관리 쪽이 만든 블루프린트에 적힌 파일만 그대로 씀
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { pveFetch } from '@/lib/proxmox/client'

/** <저장소>:snippets/<파일>.yaml — 쉼표·줄바꿈·하위 폴더가 들어갈 수 없는 모양만 */
const VOLID = /^([A-Za-z][A-Za-z0-9._-]{0,99}):snippets\/([A-Za-z0-9][A-Za-z0-9._-]{0,199}\.(?:ya?ml|cfg))$/i

export interface InitFile {
  volid: string
  name: string
  storage: string
  /** 공유 저장소가 아니면 그 노드에서만 시작·이동할 수 있음 */
  shared: boolean
}

export function parseInitFile(volid: unknown): { storage: string; name: string } | null {
  const m = typeof volid === 'string' ? VOLID.exec(volid) : null

  return m ? { storage: m[1], name: m[2] } : null
}

/** PVE config 의 cicustom 값 */
export function cicustomFor(volid: string): string {
  if (!parseInitFile(volid)) throw new Error('invalid cloud-init file')

  return `vendor=${volid}`
}

export interface InitFileRequest {
  requested: unknown
  callerIsProvider: boolean
  /** 배포에 쓰인 블루프린트와 그것이 관리(provider) 테넌트 것인지 */
  blueprint?: { providerOwned: boolean; cloudInit: unknown } | null
}

export type InitFileDecision = { ok: true; volid: string | null } | { ok: false; reason: 'format' | 'forbidden' }

export function decideInitFile({ requested, callerIsProvider, blueprint }: InitFileRequest): InitFileDecision {
  if (requested === undefined || requested === null || requested === '') return { ok: true, volid: null }
  if (!parseInitFile(requested)) return { ok: false, reason: 'format' }
  if (callerIsProvider) return { ok: true, volid: requested as string }
  const stored = (blueprint?.cloudInit as { initFile?: unknown } | null | undefined)?.initFile
  if (blueprint?.providerOwned && stored === requested) return { ok: true, volid: requested as string }

  return { ok: false, reason: 'forbidden' }
}

/** 이 노드에서 보이는 초기 설정 파일. 저장소 하나를 못 읽어도 나머지는 보여 줌 */
export async function listInitFiles(conn: any, node: string, only?: string): Promise<{ files: InitFile[]; unread: string[] }> {
  const base = `/nodes/${encodeURIComponent(node)}/storage`
  const storages = (await pveFetch<any[]>(conn, `${base}?content=snippets&enabled=1`)) || []
  const unread: string[] = []
  const lists = await Promise.all(storages.filter(s => !only || s.storage === only).map(async s => {
    if (s.active === 0) { unread.push(s.storage); return [] }
    try {
      const items = (await pveFetch<any[]>(conn, `${base}/${encodeURIComponent(s.storage)}/content?content=snippets`)) || []

      return items.flatMap(i => {
        const p = parseInitFile(i?.volid)

        return p ? [{ volid: i.volid as string, name: p.name, storage: p.storage, shared: s.shared === 1 }] : []
      })
    } catch {
      unread.push(s.storage)

      return []
    }
  }))

  return { files: lists.flat().sort((a, b) => a.name.localeCompare(b.name)), unread }
}
