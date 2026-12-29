import { describe, it, expect, vi, beforeEach } from "vitest"

vi.mock("@/lib/ssh/exec", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/ssh/exec")>()
  return { ...actual, executeSSH: vi.fn() }
})
import { executeSSH } from "@/lib/ssh/exec"
import { mapRbdDevice } from "./pvesm-alloc"

const mockSSH = executeSSH as unknown as ReturnType<typeof vi.fn>

// MOAVI: 복제 실패 "Invalid device path ... rbd: warning: image already mapped as /dev/rbd40 /dev/rbd63"
describe("mapRbdDevice — 이미 연결된 RBD 이미지", () => {
  beforeEach(() => mockSSH.mockReset())

  it("이미 연결돼 있으면 rbd map 하지 않고 그 장치를 다시 씀", async () => {
    mockSSH.mockResolvedValueOnce({ success: true, output: "MOAVI_REUSED\n/dev/rbd40\n" })
    const r = await mapRbdDevice("c", "10.0.0.1", "ceph-vm/vm-122-disk-4")
    expect(r).toEqual({ devicePath: "/dev/rbd40", reused: true })
    expect(mockSSH).toHaveBeenCalledTimes(1)
    // 찾기는 /sys/bus/rbd 로, 없을 때만 rbd map
    expect(mockSSH.mock.calls[0][2]).toContain("/sys/bus/rbd/devices")
    expect(mockSSH.mock.calls[0][2]).toContain("rbd map 'ceph-vm/vm-122-disk-4'")
  })

  it("같은 이미지 연결이 여럿 남아 있으면 첫 장치만 두고 나머지를 풂", async () => {
    mockSSH
      .mockResolvedValueOnce({ success: true, output: "MOAVI_REUSED\n/dev/rbd40\n/dev/rbd62\n/dev/rbd63\n" })
      .mockResolvedValue({ success: true, output: "" })
    const logs: string[] = []
    const r = await mapRbdDevice("c", "10.0.0.1", "ceph-vm/vm-122-disk-4", l => { logs.push(l) })
    expect(r.devicePath).toBe("/dev/rbd40")
    expect(mockSSH.mock.calls.slice(1).map(c => c[2])).toEqual(["rbd unmap '/dev/rbd62' 2>&1", "rbd unmap '/dev/rbd63' 2>&1"])
    expect(logs.some(l => l.includes("leftover /dev/rbd62"))).toBe(true)
  })

  it("rbd map 출력에 경고가 섞여도 장치 줄만 읽음", async () => {
    mockSSH.mockResolvedValueOnce({ success: true, output: "rbd: warning: image already mapped as /dev/rbd40 /dev/rbd63\n/dev/rbd64\n" })
    const r = await mapRbdDevice("c", "10.0.0.1", "ceph-vm/vm-122-disk-4")
    expect(r).toEqual({ devicePath: "/dev/rbd64", reused: false })
  })

  it("장치 줄이 없으면 실패로 알림", async () => {
    mockSSH.mockResolvedValueOnce({ success: false, output: "rbd: map failed: (2) No such file or directory" })
    await expect(mapRbdDevice("c", "10.0.0.1", "ceph-vm/vm-1-disk-0")).rejects.toThrow(/Failed to rbd map ceph-vm\/vm-1-disk-0/)
  })

  it("namespace 가 있는 spec(pool/ns/image)도 나눠서 찾음", async () => {
    mockSSH.mockResolvedValueOnce({ success: true, output: "/dev/rbd1\n" })
    await mapRbdDevice("c", "10.0.0.1", "pool/tenant-a/vm-9-disk-0")
    const cmd = mockSSH.mock.calls[0][2] as string
    expect(cmd).toContain(`= 'pool' ]`)
    expect(cmd).toContain(`= 'vm-9-disk-0' ]`)
    expect(cmd).toContain(`= 'tenant-a' ]`)
  })
})
