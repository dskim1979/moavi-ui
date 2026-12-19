// MOAVI 쿠버네티스 만들기 — 인터넷이 없는 곳에서 쓰는 설치 묶음 (moavi/scripts/kube-offline-bundle.py 로 만듦, k3s·RKE2)
//  브라우저가 나눠 올린 것을 이 서버의 자료 폴더에 테넌트마다 따로 두고, 노드에는 SSH 로 보냄
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { createReadStream } from "node:fs"
import { lstat, mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises"
import path from "node:path"

import { DIST, distOfVersion, type Distro } from "./distro"
import { ANY_VERSION, bundleFiles, DROP, METALLB_CHART, METALLB_FILES, METALLB_IMAGES, VELERO_CHART, VELERO_FILES, VELERO_IMAGES, type Role } from "./plan"
import { sendFile, type NodeLogin } from "./ssh"
import { BuildError } from "./store"

const ROOT = () => process.env.MOAVI_KUBE_BUNDLES || "/app/data/moavi-kube"
export const MAX_BUNDLE = 2 * 1024 ** 3
export const CHUNK = 16 * 1024 ** 2
/** 버전 모양으로 배포판을 앎 (v1.37.4+k3s1 · v1.37.4+rke2r1) */
const distroOf = (version: string): Distro => distOfVersion(version) ?? "k3s"
const filesOf = (version: string) => bundleFiles(DIST[distroOf(version)])
/** velero · metallb: 묶음에 든 차트 버전 (없으면 그것이 없는 묶음) */
export interface Bundle { version: string; size: number; kubeVip: string; addedAt: string; distro?: Distro; velero?: string; metallb?: string }
interface Kept extends Bundle { sums: Record<string, string> }

const dirOf = (tenantId: string) => {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(tenantId)) throw new BuildError("bundle")

  return path.join(ROOT(), tenantId)
}
const at = (tenantId: string, version: string) => {
  if (!ANY_VERSION.test(version)) throw new BuildError("bundleMissing", version)

  return path.join(dirOf(tenantId), version)
}

const kept = async (dir: string): Promise<Kept> => JSON.parse(await readFile(path.join(dir, "kept.json"), "utf8"))
export async function listBundles(tenantId: string): Promise<Bundle[]> {
  const names = await readdir(dirOf(tenantId)).catch(() => [] as string[])
  const rows = await Promise.all(names.filter(n => ANY_VERSION.test(n)).map(n => kept(path.join(dirOf(tenantId), n)).then(({ sums: _s, ...b }) => ({ ...b, distro: distroOf(b.version) }), () => null)))

  return rows.filter(r => r !== null).sort((a, b) => b.version.localeCompare(a.version, undefined, { numeric: true }))
}
export const hasBundle = async (tenantId: string, version: string) => (await listBundles(tenantId)).some(b => b.version === version)
export const dropBundle = (tenantId: string, version: string) => rm(at(tenantId, version), { recursive: true, force: true })

const sha = (file: string) => new Promise<string>((resolve, reject) => {
  const h = createHash("sha256")
  createReadStream(file).on("data", d => h.update(d as any)).on("error", reject).on("end", () => resolve(h.digest("hex")))
})
const untar = (file: string, to: string, names: readonly string[]) => new Promise<void>((resolve, reject) => {
  // 이름을 정해 꺼내므로 묶음에 다른 것이 들어 있어도 풀지 않음
  const p = spawn("tar", ["-xf", file, "-C", to, ...names], { stdio: "ignore", env: { PATH: "/usr/bin:/bin" } as any })
  p.on("error", reject)
  p.on("close", code => (code === 0 ? resolve() : reject(new BuildError("bundle"))))
})

/** 조각은 순서대로만. 같은 자리를 다시 보내면 그 자리부터 덮어씀 (답을 잃고 다시 보낸 경우) */
export async function addChunk(tenantId: string, upload: string, offset: number, data: Uint8Array): Promise<number> {
  if (!/^[0-9a-f-]{36}$/.test(upload) || data.length > CHUNK || offset + data.length > MAX_BUNDLE) throw new BuildError("bundle")
  const dir = dirOf(tenantId)
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const file = path.join(dir, `${upload}.part`)
  if (offset === 0) {
    // 올리다 만 지난 것 치우기
    for (const n of await readdir(dir)) if (/\.(part|new)$/.test(n) && n !== `${upload}.part` && Date.now() - (await stat(path.join(dir, n))).mtimeMs > 6 * 3600_000) await rm(path.join(dir, n), { recursive: true, force: true })
  }
  const f = await open(file, offset === 0 ? "w" : "r+").catch(() => { throw new BuildError("bundleLost") })
  try {
    if ((await f.stat()).size < offset) throw new BuildError("bundleLost")
    await f.truncate(offset)
    await f.write(data as any, 0, data.length, offset)

    return offset + data.length
  } finally { await f.close() }
}

/** 다 올린 것을 풀어 해시를 확인하고 제자리에 */
export async function finishBundle(tenantId: string, upload: string): Promise<Bundle> {
  if (!/^[0-9a-f-]{36}$/.test(upload)) throw new BuildError("bundle")
  const dir = dirOf(tenantId)
  const [file, fresh] = [path.join(dir, `${upload}.part`), path.join(dir, `${upload}.new`)]
  try {
    await mkdir(fresh, { recursive: true, mode: 0o700 })
    // 먼저 설명만 꺼내 어느 배포판의 묶음인지 보고, 그 배포판의 파일만 꺼냄
    await untar(file, fresh, ["bundle.json"])
    if (!(await lstat(path.join(fresh, "bundle.json"))).isFile()) throw new BuildError("bundle")
    const raw = await readFile(path.join(fresh, "bundle.json"), "utf8")
    let info: any
    try { info = JSON.parse(raw) } catch { throw new BuildError("bundle") }
    if (!ANY_VERSION.test(String(info?.version)) || info.arch !== "amd64" || (info.distro ?? "k3s") !== distroOf(info.version)) throw new BuildError("bundle")
    // Velero · MetalLB 는 묶음에 있을 때만 (설명에 해시가 둘 다 있어야 함)
    const has = (names: readonly string[]) => names.every(n => typeof info.sha256?.[n] === "string")
    const files = [...filesOf(info.version), ...(has(VELERO_FILES) ? VELERO_FILES : []), ...(has(METALLB_FILES) ? METALLB_FILES : [])]
    await untar(file, fresh, files)
    // 링크가 들어 있으면 이 서버의 다른 파일을 노드로 보내게 됨
    for (const n of files) if (!(await lstat(path.join(fresh, n))).isFile()) throw new BuildError("bundle")
    const sums: Record<string, string> = {}
    let size = 0
    for (const n of files) {
      sums[n] = await sha(path.join(fresh, n))
      if (sums[n] !== info.sha256?.[n]) throw new BuildError("bundleSum", n)
      size += (await stat(path.join(fresh, n))).size
    }
    const chartOf = (file: string, x: any) => (files.includes(file) ? String(x?.chart ?? "?").replace(/[^0-9A-Za-z.+-]/g, "").slice(0, 40) : undefined)
    const [velero, metallb] = [chartOf(VELERO_CHART, info.velero), chartOf(METALLB_CHART, info.metallb)]
    const row: Kept = { version: info.version, size, kubeVip: String(info.kubeVip ?? "").slice(0, 40), addedAt: new Date().toISOString(), sums, ...(velero ? { velero } : {}), ...(metallb ? { metallb } : {}) }
    await writeFile(path.join(fresh, "kept.json"), JSON.stringify(row), { mode: 0o600 })
    const to = at(tenantId, row.version)
    await rm(to, { recursive: true, force: true })
    await rename(fresh, to)
    const { sums: _s, ...b } = row

    return { ...b, distro: distroOf(b.version) }
  } finally { await Promise.all([rm(file, { force: true }), rm(fresh, { recursive: true, force: true })]) }
}

/** velero: 묶음에 Velero 가 있으면 그 이미지도 보냄 (노드마다: 백업 도우미 node-agent 가 모든 노드에서 돎)
 *  metallb: 외부 주소를 쓰는 클러스터에 노드를 더할 때. MetalLB 이미지 (speaker 가 모든 노드에서 돎). 이 묶음에 없으면 다른 묶음에서 */
export async function sendBundle(tenantId: string, version: string, node: NodeLogin, role: Role, velero = false, metallb = false): Promise<void> {
  const dir = at(tenantId, version)
  const b = await kept(dir).catch(() => { throw new BuildError("bundleMissing", version) })
  for (const n of filesOf(version)) if (n !== "kube-vip.tar" || role === "server") await sendFile(node, path.join(dir, n), `${DROP}/${n}`, b.sums[n])
  if (velero && b.velero && b.sums[VELERO_IMAGES]) await sendFile(node, path.join(dir, VELERO_IMAGES), `${DROP}/${VELERO_IMAGES}`, b.sums[VELERO_IMAGES])
  if (metallb) { const m = await metallbBundle(tenantId); if (m) await sendMetallbImages(tenantId, m, node) }
}

/** 묶음에 든 차트 (해시를 다시 확인). 없으면 null */
async function bundledChart(tenantId: string, version: string, file: string, has: (b: Kept) => boolean): Promise<Buffer | null> {
  const dir = at(tenantId, version)
  const b = await kept(dir).catch(() => null)
  if (!b || !has(b) || !b.sums[file]) return null
  const data = await readFile(path.join(dir, file))
  if (createHash("sha256").update(data as any).digest("hex") !== b.sums[file]) throw new BuildError("bundleSum", file)

  return data
}
export const bundledVeleroChart = (tenantId: string, version: string) => bundledChart(tenantId, version, VELERO_CHART, b => !!b.velero)

/** MetalLB 가 든 묶음 중 가장 새것 (MetalLB 는 쿠버네티스 버전·배포판과 상관없이 같음). 없으면 null */
export async function metallbBundle(tenantId: string): Promise<string | null> {
  return (await listBundles(tenantId)).find(b => b.metallb)?.version ?? null
}
export const bundledMetallbChart = (tenantId: string, version: string) => bundledChart(tenantId, version, METALLB_CHART, b => !!b.metallb)
/** MetalLB 이미지를 노드의 받는 폴더로 */
export async function sendMetallbImages(tenantId: string, version: string, node: NodeLogin): Promise<void> {
  const dir = at(tenantId, version)
  const b = await kept(dir).catch(() => { throw new BuildError("bundleMissing", version) })
  if (!b.metallb || !b.sums[METALLB_IMAGES]) throw new BuildError("lbOffline")
  await sendFile(node, path.join(dir, METALLB_IMAGES), `${DROP}/${METALLB_IMAGES}`, b.sums[METALLB_IMAGES])
}
