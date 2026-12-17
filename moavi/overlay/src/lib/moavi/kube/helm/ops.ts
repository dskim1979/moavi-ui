// MOAVI 쿠버네티스 앱 설치 — 하나씩 설치와 묶음 설치가 함께 쓰는 것: 지금 상태, 건드려도 되는지, 미리 보기
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import yaml from "js-yaml"

import { decodeRelease, latestSecrets, releaseView, type Release } from "../addons"
import { kubeList, type Kube } from "../client"
import { hasMask } from "../mask"
import type { KubeCluster } from "../store"
import { broughtBy, planOf, secretsIn, unmaskValues, type Plan } from "./plan"
import { helm } from "./run"
import { HelmError } from "./source"

/** 지금 설치된 것 (가장 최근 개정). 없으면 null */
export async function current(k: Kube, ns: string, release: string): Promise<any | null> {
  const list = await kubeList(k, `/api/v1/namespaces/${ns}/secrets?labelSelector=${encodeURIComponent(`owner=helm,name=${release}`)}`)
  const [last] = latestSecrets(list.items)
  if (!last) return null
  const r = decodeRelease(last)
  if (!r) throw new HelmError("unreadable")

  return r
}

/** 하는 중이면 막음. 시간이 한참 지난 것은 중간에 끊긴 것이므로(MOAVI 가 다시 시작됨 등) 되돌리거나 지울 수 있어야 함 */
export const isPending = (r: any) => /^(pending|uninstalling)/.test(r?.info?.status ?? "")
export const inProgress = (r: any) => isPending(r) && Date.now() - Date.parse(r.info?.last_deployed ?? "") < 16 * 60_000

/** Git 도구가 맞추는 앱은 여기서 바꿔도 되돌아가고, MOAVI 가 설치하지 않은 시스템 앱은 배포판이 관리함 */
export function assertOurs(r: any, c: KubeCluster, ns: string, release: string) {
  if (/helm\.toolkit\.fluxcd\.io\/name|argocd\.argoproj\.io\/(instance|tracking-id)/.test(String(r.manifest ?? ""))) throw new HelmError("gitops")
  if (ns === "kube-system" && !c.charts?.[`${ns}/${release}`]) throw new HelmError("system")
}

export function parseValues(text: string, old?: any): { text: string; secrets: string[] } {
  let v: any
  try { v = yaml.load(text) ?? {} } catch (e) { throw new HelmError("values", (e as Error).message.split("\n")[0]) }
  if (typeof v !== "object" || Array.isArray(v)) throw new HelmError("values")
  const full = unmaskValues(v, old)
  if (hasMask(full)) throw new HelmError("masked")
  // 가린 것이 없으면 사람이 쓴 글 그대로 (주석은 helm 이 무시함)

  return { text: hasMask(v) ? yaml.dump(full) : text, secrets: secretsIn(full) }
}

/** 오류 문구에 섞인 비밀값을 지움 */
export const scrub = (text: string, secrets: string[]) => secrets.reduce((t, s) => t.split(s).join("***"), text)

export const upgradeArgs = (o: { ns: string; release: string; upgrade: boolean }) => ["upgrade", o.release, "{chart}", "-n", o.ns, "-f", "{values}", "--reset-values", ...(o.upgrade ? [] : ["--install", "--create-namespace"])]

/** loose: 함께 설치할 앱이 가져올 종류가 아직 없을 수 있음 */
export async function previewOf(k: Kube, o: { ns: string; release: string; upgrade: boolean; now: any; chart: Buffer; values: string; loose?: boolean }): Promise<{ checked: boolean; chart: Release; plan: Plan }> {
  const files = { chart: o.chart, values: o.values }
  const args = upgradeArgs(o)
  const crds = await helm(null, ["show", "crds", "{chart}"], { chart: o.chart })
  let checked = true
  const out = await helm(k, [...args, "--dry-run=server", "-o", "json"], files).catch(e => {
    // 차트가 함께 가져오는 종류는 아직 클러스터에 없어 서버 확인이 실패함: 이때만 클러스터 확인 없이 펼쳐 봄
    if (!(e instanceof HelmError) || e.code !== "noKind" || !(o.loose || broughtBy(crds, e.message))) throw e
    checked = false

    return helm(k, [...args, "--dry-run=client", "-o", "json"], files)
  })
  const r = JSON.parse(out)
  const chart = releaseView(r)
  if (o.upgrade && releaseView(o.now).chart !== chart.chart) throw new HelmError("otherChart", `${releaseView(o.now).chart} ≠ ${chart.chart}`)

  return { checked, chart, plan: planOf({ namespace: o.ns, manifest: r.manifest ?? "", hooks: (r.hooks ?? []).filter((h: any) => !(h.events ?? []).every((x: string) => x === "test")).map((h: any) => h.manifest ?? ""), crds, ...(o.upgrade ? { previous: String(o.now.manifest ?? "") } : {}) }) }
}
