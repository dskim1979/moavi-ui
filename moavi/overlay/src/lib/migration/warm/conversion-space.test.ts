import { describe, expect, it } from "vitest"

import { CONVERSION_OVERLAY_BYTES, NODE_TMP_MIN_BYTES, VIRT_V2V_HOST_BYTES, conversionSpaceOf, describeSpaceShortage } from "./conversion-space"

const GiB = 1024 ** 3
const out = (varTmp: number, tmp: number) => `v2v-space=/var/tmp,${varTmp}\nv2v-space=/tmp,${tmp}\n`

describe("conversionSpaceOf (1.6.1 웜 이관 공간)", () => {
  it("/var/tmp 에 5 GiB, /tmp 에 64 MiB 가 있으면 됨", () => {
    expect(conversionSpaceOf(out(VIRT_V2V_HOST_BYTES + CONVERSION_OVERLAY_BYTES, NODE_TMP_MIN_BYTES))?.ok).toBe(true)
  })
  it("/var/tmp 가 모자라면 그 폴더와 필요량을 알려 줌", () => {
    const s = conversionSpaceOf(out(3 * GiB, GiB))!
    expect(s).toMatchObject({ ok: false, dir: "/var/tmp", requiredBytes: 5 * GiB })
    expect(describeSpaceShortage(s)).toBe("/var/tmp on the target node has 3.0 GB free and the guest conversion needs 5.0 GB")
  })
  it("/tmp 가 꽉 차면 /var/tmp 가 넉넉해도 안 됨", () => {
    expect(conversionSpaceOf(out(100 * GiB, 1024))).toMatchObject({ ok: false, dir: "/tmp" })
  })
  it("오버레이를 스토리지에 두는 시험은 virt-v2v 몫만", () => {
    expect(conversionSpaceOf(out(2 * GiB, GiB), { overlays: false })?.ok).toBe(true)
  })
  it("노드가 두 폴더 모두 답하지 않으면 판정하지 않음 (모자란 것으로 보지 않음)", () => {
    expect(conversionSpaceOf("v2v-space=/var/tmp,1")).toBeUndefined()
    expect(conversionSpaceOf("")).toBeUndefined()
  })
})
