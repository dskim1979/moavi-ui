import { describe, expect, it } from "vitest"

import {
  cloneFromPointCommand, deleteCommand, methodOfPath, parsePointPolicy, pointId, pointsToKeep, prunePoints, rollbackCommand, rollbackToPoint, snapCommand, takeRecoveryPoint,
  type RecoveryPoint,
} from "./recovery-points"

const pt = (at: string, id = `p-${at}`): RecoveryPoint => ({ id, at, method: "zfs", disks: [{ volumeId: "local-zfs:vm-100-disk-0", ref: `rpool/data/vm-100-disk-0@${id}` }] })

describe("recovery points", () => {
  it("parses the policy", () => {
    expect(parsePointPolicy(null)).toBeNull()
    expect(parsePointPolicy({ keep: 0 })).toBeNull()
    expect(parsePointPolicy({ keep: 24, dailyDays: 7 })).toEqual({ keep: 24, dailyDays: 7 })
    expect(parsePointPolicy({ keep: 999 })).toEqual({ keep: 168 })
  })

  it("names a point by time", () => {
    expect(pointId(new Date("2026-12-18T03:00:05.123Z"))).toBe("moavirp-20261218t030005z")
  })

  it("picks the method from the device path", () => {
    expect(methodOfPath("/dev/zvol/rpool/data/vm-100-disk-0")).toBe("zfs")
    expect(methodOfPath("rbd:ceph/vm-100-disk-0:conf=/etc/pve/ceph.conf")).toBe("rbd")
    expect(methodOfPath("/dev/rbd-pve/fsid/ceph/vm-100-disk-0")).toBe("rbd")
    expect(methodOfPath("/dev/pve/vm-100-disk-0", "thin")).toBe("lvmthin")
    expect(methodOfPath("/dev/pve/vm-100-disk-0", "linear")).toBeNull()
    expect(methodOfPath("/var/lib/vz/images/100/vm-100-disk-0.raw")).toBeNull()
  })

  it("builds snapshot, delete, rollback and clone commands", () => {
    expect(snapCommand("zfs", "/dev/zvol/rpool/data/vm-100-disk-0", "moavirp-x")).toEqual({ cmd: "zfs snapshot 'rpool/data/vm-100-disk-0@moavirp-x' 2>&1", ref: "rpool/data/vm-100-disk-0@moavirp-x" })
    const lv = snapCommand("lvmthin", "/dev/pve/vm-100-disk-0", "moavirp-x")
    expect(lv.ref).toBe("pve/snap_vm-100-disk-0_moavirp-x")
    expect(lv.cmd).toContain("lvcreate -s -n 'snap_vm-100-disk-0_moavirp-x' 'pve/vm-100-disk-0'")
    expect(snapCommand("rbd", "rbd:ceph/vm-100-disk-0:x", "moavirp-x").ref).toBe("ceph/vm-100-disk-0@moavirp-x")
    expect(deleteCommand("lvmthin", "pve/snap_vm-100-disk-0_moavirp-x")).toContain("lvremove -f")
    expect(rollbackCommand("zfs", "rpool/data/vm-100-disk-0@moavirp-x", "/dev/zvol/rpool/data/vm-100-disk-0")).toContain("zfs rollback -r")
    expect(rollbackCommand("lvmthin", "pve/snap_vm-100-disk-0_moavirp-x", "/dev/pve/vm-100-disk-0")).toContain("lvconvert --merge")
    expect(cloneFromPointCommand("zfs", "rpool/data/vm-100-disk-0@moavirp-x", "/dev/zvol/rpool/data/vm-100-disk-0", "vm-200-disk-0")).toContain("zfs clone 'rpool/data/vm-100-disk-0@moavirp-x' 'rpool/data/vm-200-disk-0'")
    expect(cloneFromPointCommand("lvmthin", "pve/snap_vm-100-disk-0_moavirp-x", "/dev/pve/vm-100-disk-0", "vm-200-disk-0")).toContain("lvcreate -s -kn -n 'vm-200-disk-0' 'pve/snap_vm-100-disk-0_moavirp-x'")
    expect(() => snapCommand("zfs", "/dev/zvol/rpool/data/x;rm", "s")).toThrow()
  })

  it("keeps the newest N and one point a day", () => {
    const now = new Date("2026-12-18T12:00:00Z")
    const points = [
      pt("2026-12-18T11:00:00Z"), pt("2026-12-18T10:00:00Z"), pt("2026-12-18T09:00:00Z"),
      pt("2026-12-17T20:00:00Z"), pt("2026-12-17T08:00:00Z"), pt("2026-12-10T08:00:00Z"),
    ]
    const { keep, drop } = pointsToKeep(points, { keep: 2, dailyDays: 3 }, now)
    // 날짜는 한국 시간 — 12-17T20:00Z 는 12-18 05:00 이라 18일, 12-17T08:00Z 가 17일의 지점
    expect(keep.map(p => p.at)).toEqual(["2026-12-18T11:00:00Z", "2026-12-18T10:00:00Z", "2026-12-17T08:00:00Z"])
    expect(drop.length).toBe(3)
  })

  it("takes a point on every disk and undoes a partial one", async () => {
    const cmds: string[] = []
    const run = async (cmd: string) => {
      cmds.push(cmd)
      if (cmd.startsWith("pvesm path 'z:a'")) return { success: true, output: "/dev/zvol/rpool/data/vm-1-disk-0" }
      if (cmd.startsWith("pvesm path 'z:b'")) return { success: true, output: "/dev/zvol/rpool/data/vm-1-disk-1" }
      if (cmd.includes("vm-1-disk-1@")) return { success: false, output: "out of space" }
      return { success: true, output: "" }
    }
    await expect(takeRecoveryPoint({ connectionId: "c", nodeIp: "n" as any, disks: [{ volumeId: "z:a" }, { volumeId: "z:b" }], at: new Date("2026-12-18T00:00:00Z"), run })).rejects.toThrow(/out of space/)
    expect(cmds.some(c => c.startsWith("zfs destroy 'rpool/data/vm-1-disk-0@moavirp-20261218t000000z'"))).toBe(true)
  })

  it("returns null when the storage has no snapshots", async () => {
    const run = async (cmd: string) => cmd.startsWith("pvesm path") ? { success: true, output: "/dev/vg/vm-1-disk-0" } : { success: true, output: "  linear" }
    expect(await takeRecoveryPoint({ connectionId: "c", nodeIp: "n" as any, disks: [{ volumeId: "lvm:vm-1-disk-0" }], run })).toBeNull()
  })

  it("prunes and keeps what could not be deleted", async () => {
    const points = [pt("2026-12-18T03:00:00Z", "a"), pt("2026-12-18T02:00:00Z", "b"), pt("2026-12-18T01:00:00Z", "c")]
    const run = async (cmd: string) => ({ success: !cmd.includes("@c"), output: cmd.includes("@c") ? "dataset is busy" : "" })
    const left = await prunePoints({ connectionId: "c", nodeIp: "n" as any, points, policy: { keep: 1 }, run })
    expect(left.map(p => p.id)).toEqual(["a", "c"])
  })

  it("removes every point when the policy is turned off (keep 0)", async () => {
    const points = [pt("2026-12-18T03:00:00Z", "a"), pt("2026-12-18T02:00:00Z", "b")]
    const run = async () => ({ success: true, output: "" })
    expect(await prunePoints({ connectionId: "c", nodeIp: "n" as any, points, policy: { keep: 0 }, run })).toEqual([])
  })

  it("rolls back and drops newer points", async () => {
    const points = [pt("2026-12-18T03:00:00Z", "a"), pt("2026-12-18T02:00:00Z", "b"), pt("2026-12-18T01:00:00Z", "c")]
    const cmds: string[] = []
    const run = async (cmd: string) => { cmds.push(cmd); return { success: true, output: cmd.startsWith("pvesm path") ? "/dev/zvol/rpool/data/vm-100-disk-0" : "" } }
    const left = await rollbackToPoint({ connectionId: "c", nodeIp: "n" as any, points, pointId: "b", disks: [{ volumeId: "local-zfs:vm-100-disk-0" }], run })
    expect(cmds.some(c => c.includes("zfs rollback -r 'rpool/data/vm-100-disk-0@b'"))).toBe(true)
    expect(left.map(p => p.id)).toEqual(["b", "c"])
  })
})
