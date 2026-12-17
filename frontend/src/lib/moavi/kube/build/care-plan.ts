// MOAVI 쿠버네티스 관리 — 계획: 버전 올리기 규칙, 노드에서 돌릴 스크립트. 화면과 서버가 함께 씀 (Node 전용 모듈을 쓰지 않음)
//  셸 스크립트에 들어가는 값은 모두 여기서 글자 종류를 확인한 것만
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { z } from "zod"

import { VERSION } from "./plan"

const q = (s: string) => JSON.stringify(s)
const nums = (v: string) => (VERSION.exec(v)?.[0].match(/\d+/g) ?? []).map(Number)

/** 지금 버전에서 이 버전으로 갈 수 있는지. 쿠버네티스는 되돌리기와 한 단계를 건너뛰는 것을 지원하지 않음 */
export function stepTo(from: string, to: string): "same" | "up" | "older" | "skips" | "unknown" {
  const [a, b] = [nums(from), nums(to)]
  if (!a.length || !b.length) return "unknown"
  const i = a.findIndex((x, n) => x !== b[n])
  if (i < 0) return "same"
  if (b[i] < a[i]) return "older"

  // v1.<부 버전>.<수정>+k3s<n> → 숫자는 [1, 부 버전, 수정, 3, n]
  return a[0] !== b[0] || b[1] - a[1] > 1 ? "skips" : "up"
}
/** 고를 수 있는 버전: 오래된 것부터 */
export const choices = (from: string, all: string[]) => [...new Set(all)].filter(v => stepTo(from, v) === "up").sort((a, b) => (stepTo(a, b) === "older" ? 1 : -1))

// ---------- etcd 백업 ----------

export const SNAPSHOTS = "/var/lib/rancher/k3s/server/db/snapshots"
export const SNAPSHOT = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/
export const CRONS = { "6h": "0 */6 * * *", "12h": "0 */12 * * *", "24h": "0 18 * * *" } as const
const line = (max: number) => z.string().min(1).max(max).regex(/^[\x21-\x7e]+$/)
export const backupPlan = z.object({
  every: z.enum(["6h", "12h", "24h"]), keep: z.number().int().min(1).max(60),
  s3: z.object({
    endpoint: z.string().max(260).regex(/^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:\d{1,5})?$/), bucket: z.string().regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/), folder: z.string().max(200).regex(/^([A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*)?$/),
    region: z.string().max(60).regex(/^[A-Za-z0-9-]*$/), accessKey: line(256), secretKey: line(512), ca: z.string().max(64 * 1024).regex(/^-----BEGIN CERTIFICATE-----[A-Za-z0-9+/=\s-]+-----END CERTIFICATE-----\s*$/).nullish(),
  }).nullish(),
})
export type BackupPlan = z.infer<typeof backupPlan>
export const publicPlan = ({ s3, ...p }: BackupPlan) => ({ ...p, s3: s3 ? { endpoint: s3.endpoint, bucket: s3.bucket, folder: s3.folder, region: s3.region } : null })
export type PublicPlan = ReturnType<typeof publicPlan>

const CA = "/etc/rancher/k3s/moavi-s3-ca.crt"
/** 관리 노드마다 같은 설정 (/etc/rancher/k3s/config.yaml.d). S3 는 모든 노드의 것을 합쳐 세므로 노드 수만큼 곱함 */
export function backupConfig(p: BackupPlan, servers: number): string {
  return [
    `etcd-snapshot-schedule-cron: ${q(CRONS[p.every])}`, `etcd-snapshot-retention: ${p.keep}`,
    ...(p.s3 ? ["etcd-s3: true", `etcd-s3-endpoint: ${q(p.s3.endpoint)}`, `etcd-s3-bucket: ${q(p.s3.bucket)}`, ...(p.s3.folder ? [`etcd-s3-folder: ${q(p.s3.folder)}`] : []), ...(p.s3.region ? [`etcd-s3-region: ${q(p.s3.region)}`] : []), `etcd-s3-access-key: ${q(p.s3.accessKey)}`, `etcd-s3-secret-key: ${q(p.s3.secretKey)}`, `etcd-s3-retention: ${p.keep * servers}`, ...(p.s3.ca ? [`etcd-s3-endpoint-ca: ${q(CA)}`] : [])] : []),
  ].join("\n") + "\n"
}
export const backupScript = (p: BackupPlan, servers: number) => `set -euo pipefail
umask 077
mkdir -p /etc/rancher/k3s/config.yaml.d
${p.s3?.ca ? `cat > ${CA} <<'MOAVI_EOF'
${p.s3.ca.trim()}
MOAVI_EOF` : `rm -f ${CA}`}
cat > /etc/rancher/k3s/config.yaml.d/moavi-backup.yaml <<'MOAVI_EOF'
${backupConfig(p, servers)}MOAVI_EOF
systemctl restart k3s
`

const named = (name: string) => { if (!SNAPSHOT.test(name)) throw new Error("snapshot"); return name }
export const snapshotScript = (name: string) => `set -euo pipefail
/usr/local/bin/k3s etcd-snapshot save --name ${named(name)} >&2
`
/** 저장한 것이 S3 에도 올라갔는지 */
export const s3Script = (name: string) => `set -uo pipefail
out=$(/usr/local/bin/k3s etcd-snapshot ls 2>&1)
if echo "$out" | grep -q '^${named(name)}.*s3://'; then echo MOAVI_UPLOADED=yes; else echo "$out" | tail -n 5 >&2; fi
`
export const LIST_SCRIPT = `find ${SNAPSHOTS} -maxdepth 1 -type f -printf 'MOAVI_SNAP=%T@|%s|%f\\n' 2>/dev/null || true\n`
export interface Snapshot { name: string; size: number; at: string }
export const snapshotsOf = (lines: string[]): Snapshot[] => lines.flatMap(l => {
  const [at, size, name] = l.split("|")

  return SNAPSHOT.test(name ?? "") && Number(at) ? [{ name, size: Number(size) || 0, at: new Date(Number(at) * 1000).toISOString() }] : []
}).sort((a, b) => b.at.localeCompare(a.at))

// ---------- 되돌리기 ----------

export const STOP_SCRIPT = "systemctl stop k3s\n"
/** 이 노드 하나만 남기고 백업 시점으로. 지금 것은 k3s 가 etcd-old-… 로 옮겨 둠 */
export const restoreScript = (name: string) => `set -euo pipefail
f=${SNAPSHOTS}/${named(name)}
[ -f "$f" ]
systemctl stop k3s
rm -f /var/lib/rancher/k3s/server/db/reset-flag
# S3 설정이 있으면 k3s 가 이 파일 대신 S3 에서 찾으므로 잠깐 치움
c=/etc/rancher/k3s/config.yaml.d/moavi-backup.yaml
[ ! -f $c ] || mv -f $c $c.off
rc=0
/usr/local/bin/k3s server --cluster-reset --cluster-reset-restore-path="$f" >&2 || rc=$?
[ ! -f $c.off ] || mv -f $c.off $c
[ $rc = 0 ] || { systemctl start k3s || true; exit $rc; }
systemctl start k3s
`
/** 나머지 관리 노드: 옛 자료를 비우고 다시 들어감 (이 노드가 가진 백업 파일은 남김) */
export const REJOIN_SCRIPT = `set -euo pipefail
systemctl stop k3s
[ ! -d /var/lib/rancher/k3s/server/db ] || find /var/lib/rancher/k3s/server/db -mindepth 1 -maxdepth 1 ! -name snapshots -exec rm -rf {} +
systemctl start k3s
`
export const AGENT_SCRIPT = "systemctl restart k3s-agent\n"

// ---------- 작업 노드 빼기 ----------

export const LEAVE_SCRIPT = `[ ! -x /usr/local/bin/k3s-agent-uninstall.sh ] || /usr/local/bin/k3s-agent-uninstall.sh >&2\n`
