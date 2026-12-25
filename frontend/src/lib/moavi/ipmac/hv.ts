// MOAVI IP·MAC 관리 — 다른 하이퍼바이저 주소 읽기 등록부와 기억 (60초)
//  하이퍼바이저 현황(lib/moavi/hv, 30초)과 따로 기억: 주소는 현황보다 무겁고(VM 마다 카드 목록) 덜 자주 바뀜
//  화면은 직전 값을 바로 받고, 처음 읽는 연결은 waitMs 까지만 기다림 (느린 Hyper-V 하나가 나머지를 붙잡지 않게)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ipmac/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { QuickStore } from '../quickRead'
import type { HvConnRow, HvKind } from '../hv/types'
import type { HvAddresses } from './types'
import { readHypervAddresses } from './hyperv'
import { readNutanixAddresses } from './nutanix'
import { readVmwareAddresses } from './vmware'
import { readXcpngAddresses } from './xcpng'

export * from './types'

const READERS: Record<HvKind, (conn: HvConnRow) => Promise<HvAddresses>> = {
  vmware: readVmwareAddresses,
  hyperv: readHypervAddresses,
  nutanix: readNutanixAddresses,
  xcpng: readXcpngAddresses,
}

const G = globalThis as unknown as { __moaviIpMacStore?: QuickStore<HvAddresses> }
const store = (G.__moaviIpMacStore ??= new QuickStore<HvAddresses>(60_000))

// 주소·계정을 바꾸면 예전 값을 쓰지 않음 (현황 기억과 같은 규칙)
const keyOf = (c: HvConnRow) => [c.type, c.subType ?? '', c.baseUrl, c.apiTokenEnc, c.insecureTLS].join('|')

const readerOf = (conn: HvConnRow) => async () => {
  const read = READERS[conn.type as HvKind]
  if (!read) throw new Error(`Unsupported hypervisor: ${conn.type}`)
  return read(conn)
}

/** 화면용 — 직전 값을 바로, 처음이면 waitMs 까지만. force 면 기억을 버리고 새로 읽기 시작 */
export function hvAddressesQuick(conn: HvConnRow, waitMs: number, force = false) {
  if (force) store.forget(conn.id)
  return store.quick(conn.id, keyOf(conn), readerOf(conn), waitMs)
}
