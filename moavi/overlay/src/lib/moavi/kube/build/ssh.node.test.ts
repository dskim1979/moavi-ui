// @vitest-environment node
// MOAVI 쿠버네티스 만들기 — 진짜 SSH 서버(시험 안에서 띄움)에 붙어 스크립트를 실행해 봄
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import net from "node:net"
import os from "node:os"
import path from "node:path"

import { Server, utils } from "ssh2"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/ssh/host-key-store", () => ({ hostKeyFingerprint: (k: Buffer) => k.toString("base64") }))

import { answers, openFile, runScript, sendFile, SshError } from "./ssh"

const user = utils.generateKeyPairSync("ed25519")
const other = utils.generateKeyPairSync("ed25519")
const commands: string[] = []
let server: Server
let port = 0
beforeAll(async () => {
  const allowed = utils.parseKey(user.public) as any
  server = new Server({ hostKeys: [utils.generateKeyPairSync("ed25519").private] }, c => {
    c.on("error", () => undefined)
    c.on("authentication", a => (a.method === "publickey" && a.username === "moavi" && a.key.data.equals(allowed.getPublicSSH()) ? a.accept() : a.reject(["publickey"])))
    c.on("session", accept => accept().on("exec", (ok, _no, info) => {
      commands.push(info.command)
      const s = ok()
      // 파일을 보내고 받는 명령은 sudo 없이 그대로 실행
      const p = info.command === "sudo -n bash -s" ? spawn("bash", ["-s"]) : spawn("bash", ["-c", info.command.replace(/^sudo -n /, "")])
      s.pipe(p.stdin)
      p.stdout.pipe(s, { end: false })
      p.stderr.pipe(s.stderr, { end: false })
      p.on("close", code => { s.exit(code ?? 1); s.end() })
    }))
  })
  await new Promise<void>(r => server.listen(0, "127.0.0.1", () => { port = (server.address() as net.AddressInfo).port; r() }))
})
afterAll(() => { server.close() })
const run = (script: string, more: object = {}) => runScript({ host: "127.0.0.1", port, key: user.private, timeoutMs: 10_000, ...more }, script)

describe("running a script on a node", () => {
  it("returns the output and exit code, and keeps the script off the command line", async () => {
    expect(await run("echo out; echo err >&2; exit 40")).toMatchObject({ code: 40, out: "out\n", err: "err\n" })
    await run("x=TOPSECRET")
    expect(commands.join()).not.toContain("TOPSECRET")
    expect(commands[0]).toBe("sudo -n bash -s")
  })
  it("a program that reads its input does not swallow the rest of the script", async () => {
    expect(await run("cat\ncat <<'E'\nheredoc\nE\necho after")).toMatchObject({ code: 0, out: "heredoc\nafter\n" })
  })
  it("stops at the first error when the script asks for it", async () => {
    expect((await run("set -euo pipefail\nfalse\necho no")).out).toBe("")
  })
  it("refuses a node whose host key changed, and a wrong login key", async () => {
    const { hostKey } = await run("true")
    expect((await run("true", { hostKey })).code).toBe(0)
    await expect(run("true", { hostKey: "other" })).rejects.toMatchObject({ code: "hostKey" })
    await expect(run("true", { key: other.private })).rejects.toBeInstanceOf(SshError)
  })
  it("gives up when nothing comes back in time", async () => {
    await expect(run("sleep 5", { timeoutMs: 700 })).rejects.toMatchObject({ code: "timeout" })
  })
  it("sends a file and reads it back; a damaged one does not get its name", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "send-"))
    const data = Buffer.alloc(3_000_000, "moavi")
    writeFileSync(path.join(dir, "a"), data)
    const node = { host: "127.0.0.1", port, key: user.private, hostKey: (await run("true")).hostKey }
    await sendFile(node, path.join(dir, "a"), path.join(dir, "b"), createHash("sha256").update(data).digest("hex"))
    expect(readFileSync(path.join(dir, "b")).equals(data)).toBe(true)
    await expect(sendFile(node, path.join(dir, "a"), path.join(dir, "c"), "0".repeat(64))).rejects.toThrow()
    expect(existsSync(path.join(dir, "c"))).toBe(false)
    const got: Buffer[] = []
    for await (const b of await openFile(node, path.join(dir, "b"))) got.push(b as Buffer)
    expect(Buffer.concat(got).equals(data)).toBe(true)
    await expect((async () => { for await (const _ of await openFile(node, path.join(dir, "none"))) ; })()).rejects.toThrow()
    await expect(openFile({ ...node, hostKey: undefined }, "/etc/hostname")).rejects.toMatchObject({ code: "hostKey" })
    await expect(openFile(node, "/a;reboot")).rejects.toThrow()
  })
  it("sees that an address is in use, also when the port is closed", async () => {
    expect(await answers("127.0.0.1", [port])).toBe(true)
    expect(await answers("127.0.0.1", [1])).toBe(true)
    expect(await answers("192.0.2.1", [22], 200)).toBe(false)
  })
})
