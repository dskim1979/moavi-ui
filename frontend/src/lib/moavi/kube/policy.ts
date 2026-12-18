// MOAVI 쿠버네티스 — 클러스터 정책: 들어오는 앱이 지켜야 할 규칙
//  쿠버네티스에 들어 있는 검사(ValidatingAdmissionPolicy, 1.30 이상)를 씀: 따로 설치하는 프로그램이 없음
//  규칙마다 '알리기'(만들되 경고를 돌려주고 감사 로그에 남김) 또는 '막기'
//  켜기 전에 지금 돌고 있는 앱 가운데 어긴 것을 보여 줌: 막기로 바꾸기 전에 고칠 수 있게
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { z } from "zod"

import { kube, KubeError, kubeList, type Kube } from "./client"

const API = "/apis/admissionregistration.k8s.io/v1"
const MANAGED = "moavi.io/policy"
const SETTING = "moavi.io/policy-setting"
const PREFIX = "moavi-"
/** 처음부터 빼 두는 네임스페이스: 쿠버네티스 자신과 노드를 다루는 드라이버들 */
export const SYSTEM = ["kube-system", "kube-public", "kube-node-lease", "csi-proxmox", "metallb-system", "moavi-cis", "longhorn-system", "tigera-operator", "calico-system", "cilium-system", "cattle-system"]

export type RuleId = "registries" | "noLatest" | "limits" | "privileged" | "label"
export const RULE_IDS: RuleId[] = ["registries", "noLatest", "limits", "privileged", "label"]

const k8sName = z.string().min(1).max(63).regex(/^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/)
/** 이미지 주소의 앞부분: 'harbor.example.com/' 처럼. 따옴표·역슬래시는 받지 않음 (CEL 에 그대로 넣음) */
const prefix = z.string().min(1).max(200).regex(/^[A-Za-z0-9][A-Za-z0-9._:/@-]*$/)
const labelKey = z.string().min(1).max(253).regex(/^([a-z0-9]([-a-z0-9.]*[a-z0-9])?\/)?[A-Za-z0-9]([-A-Za-z0-9_.]*[A-Za-z0-9])?$/)
export const ruleInput = z.object({
  id: z.enum(["registries", "noLatest", "limits", "privileged", "label"]),
  mode: z.enum(["off", "warn", "deny"]),
  registries: z.array(prefix).max(30).optional(),
  label: labelKey.optional(),
}).refine(r => r.mode === "off" || r.id !== "registries" || !!r.registries?.length, { message: "registries" }).refine(r => r.mode === "off" || r.id !== "label" || !!r.label, { message: "label" })
export const policyInput = z.object({ rules: z.array(ruleInput).max(RULE_IDS.length), skip: z.array(k8sName).max(100) })
export type RuleInput = z.infer<typeof ruleInput>
export type PolicyInput = z.infer<typeof policyInput>

export class PolicyError extends Error {
  constructor(public code: string, message = code) { super(message) }
}

// ---------- 규칙: 쿠버네티스가 검사하는 식(CEL)과, 지금 도는 앱을 MOAVI 가 같은 뜻으로 보는 함수 ----------

const lit = (xs: string[]) => `[${xs.map(x => `'${x}'`).join(", ")}]`
const imageTagged = (img: string) => img.includes("@") || (img.lastIndexOf(":") > img.lastIndexOf("/") && !img.endsWith(":latest"))
const has = (o: any, key: string) => !!o && Object.prototype.hasOwnProperty.call(o, key)

interface Rule {
  cel: (r: RuleInput) => string
  message: (r: RuleInput) => string
  /** 하나의 파드 스펙에서 어긴 것 (빈 배열이면 지킴) */
  check: (spec: any, meta: any, kind: string, r: RuleInput) => string[]
  /** 파드가 아니라 앱(Deployment 등)에만 보는 규칙 */
  workloadOnly?: boolean
}
export const RULES: Record<RuleId, Rule> = {
  registries: {
    cel: r => `variables.containers.all(c, ${lit(r.registries ?? [])}.exists(p, c.image.startsWith(p)))`,
    message: r => `Images must come from: ${(r.registries ?? []).join(", ")}`,
    check: (s, _m, _k, r) => containers(s).filter(c => !(r.registries ?? []).some(p => String(c.image).startsWith(p))).map(c => c.image),
  },
  noLatest: {
    cel: () => "variables.containers.all(c, c.image.contains('@') || (c.image.lastIndexOf(':') > c.image.lastIndexOf('/') && !c.image.endsWith(':latest')))",
    message: () => "Images need a fixed tag or digest, not latest",
    check: s => containers(s).filter(c => !imageTagged(String(c.image))).map(c => c.image),
  },
  limits: {
    cel: () => "variables.spec.containers.all(c, has(c.resources) && has(c.resources.requests) && 'cpu' in c.resources.requests && 'memory' in c.resources.requests && has(c.resources.limits) && 'memory' in c.resources.limits)",
    message: () => "Every container needs CPU and memory requests and a memory limit",
    check: s => (s?.containers ?? []).filter((c: any) => !(has(c.resources?.requests, "cpu") && has(c.resources?.requests, "memory") && has(c.resources?.limits, "memory"))).map((c: any) => c.name),
  },
  privileged: {
    cel: () => "variables.containers.all(c, !has(c.securityContext) || !has(c.securityContext.privileged) || c.securityContext.privileged == false) && (!has(variables.spec.hostNetwork) || variables.spec.hostNetwork == false) && (!has(variables.spec.hostPID) || variables.spec.hostPID == false) && (!has(variables.spec.volumes) || variables.spec.volumes.all(v, !has(v.hostPath)))",
    message: () => "Privileged containers, host network, host PID and host folders are not allowed",
    check: s => [
      ...containers(s).filter(c => c.securityContext?.privileged === true).map(c => `privileged: ${c.name}`),
      ...(s?.hostNetwork ? ["hostNetwork"] : []), ...(s?.hostPID ? ["hostPID"] : []),
      ...(s?.volumes ?? []).filter((v: any) => v.hostPath).map((v: any) => `hostPath: ${v.hostPath.path}`),
    ],
  },
  label: {
    cel: r => `object.kind == 'Pod' || (has(object.metadata.labels) && '${r.label}' in object.metadata.labels)`,
    message: r => `Apps need the label ${r.label}`,
    check: (_s, m, kind, r) => (kind !== "Pod" && !has(m?.labels, r.label ?? "") ? [r.label ?? ""] : []),
    workloadOnly: true,
  },
}
function containers(spec: any): any[] { return [...(spec?.containers ?? []), ...(spec?.initContainers ?? [])] }

const KINDS = [
  { group: "apps", kind: "Deployment", resource: "deployments" }, { group: "apps", kind: "StatefulSet", resource: "statefulsets" }, { group: "apps", kind: "DaemonSet", resource: "daemonsets" },
  { group: "batch", kind: "Job", resource: "jobs" }, { group: "batch", kind: "CronJob", resource: "cronjobs" }, { group: "", kind: "Pod", resource: "pods" },
]
const specOf = (o: any, kind: string) => (kind === "Pod" ? o.spec : kind === "CronJob" ? o.spec?.jobTemplate?.spec?.template?.spec : o.spec?.template?.spec)

/** 한 규칙의 ValidatingAdmissionPolicy 와 Binding */
export function policyObjects(r: RuleInput, skip: string[]) {
  const rule = RULES[r.id]
  const name = `${PREFIX}${r.id.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`)}`
  const labels = { [MANAGED]: r.id }
  const annotations = { [SETTING]: JSON.stringify({ registries: r.registries, label: r.label }) }

  return {
    name,
    policy: {
      apiVersion: "admissionregistration.k8s.io/v1", kind: "ValidatingAdmissionPolicy", metadata: { name, labels, annotations },
      spec: {
        failurePolicy: "Fail",
        matchConstraints: { resourceRules: [...new Set(KINDS.map(x => x.group))].map(g => ({ apiGroups: [g], apiVersions: ["*"], operations: ["CREATE", "UPDATE"], resources: KINDS.filter(x => x.group === g && (!rule.workloadOnly || x.kind !== "Pod")).map(x => x.resource) })).filter(x => x.resources.length) },
        // 앱이 만든 파드는 앱에서 이미 봤음: 홀로 만든 파드만 따로 봄
        matchConditions: [{ name: "not-owned-pod", expression: "object.kind != 'Pod' || !has(object.metadata.ownerReferences)" }],
        variables: [
          { name: "spec", expression: "object.kind == 'Pod' ? object.spec : object.kind == 'CronJob' ? object.spec.jobTemplate.spec.template.spec : object.spec.template.spec" },
          { name: "containers", expression: "variables.spec.containers + (has(variables.spec.initContainers) ? variables.spec.initContainers : [])" },
        ],
        validations: [{ expression: rule.cel(r), message: `MOAVI: ${rule.message(r)}` }],
      },
    },
    binding: {
      apiVersion: "admissionregistration.k8s.io/v1", kind: "ValidatingAdmissionPolicyBinding", metadata: { name, labels },
      spec: {
        policyName: name, validationActions: r.mode === "deny" ? ["Deny", "Audit"] : ["Warn", "Audit"],
        matchResources: { namespaceSelector: { matchExpressions: [{ key: "kubernetes.io/metadata.name", operator: "NotIn", values: [...new Set([...SYSTEM, ...skip])] }] } },
      },
    },
  }
}

// ---------- 보기 ----------

export interface Violation { rule: RuleId; namespace: string; target: string; detail: string }
export interface PolicyView {
  supported: boolean
  rules: { id: RuleId; mode: "off" | "warn" | "deny"; registries?: string[]; label?: string }[]
  skip: string[]
  violations: Violation[]
  /** 규칙을 켜지 않았어도 미리 보기용으로 어긴 것을 셈 */
  preview: Record<RuleId, number>
}
const missing = (e: unknown) => { if (e instanceof KubeError && e.status === 404) return null; throw e }

/** 지금 도는 앱 가운데 규칙을 어긴 것 */
export function violations(objects: { kind: string; items: any[] }[], rules: RuleInput[], skip: string[]): Violation[] {
  const out: Violation[] = []
  const off = new Set([...SYSTEM, ...skip])
  for (const { kind, items } of objects) for (const o of items) {
    const ns = o.metadata?.namespace ?? ""
    if (off.has(ns) || (kind === "Pod" && o.metadata?.ownerReferences?.length) || (kind === "Job" && o.metadata?.ownerReferences?.length)) continue
    for (const r of rules) {
      if (r.mode === "off" || (RULES[r.id].workloadOnly && kind === "Pod")) continue
      const bad = RULES[r.id].check(specOf(o, kind), o.metadata, kind, r)
      if (bad.length) out.push({ rule: r.id, namespace: ns, target: `${kind}/${o.metadata.name}`, detail: [...new Set(bad)].slice(0, 5).join(", ") })
    }
  }

  return out
}

async function readObjects(k: Kube) {
  return Promise.all(KINDS.map(async x => ({ kind: x.kind, items: (await kubeList(k, `${x.group ? `/apis/${x.group}/v1` : "/api/v1"}/${x.resource}`)).items })))
}

export async function policyView(k: Kube): Promise<PolicyView> {
  const ok = await kubeList(k, `${API}/validatingadmissionpolicies`).catch(missing)
  if (!ok) return { supported: false, rules: [], skip: [], violations: [], preview: { registries: 0, noLatest: 0, limits: 0, privileged: 0, label: 0 } }
  const binds = (await kubeList(k, `${API}/validatingadmissionpolicybindings`)).items.filter(b => b.metadata.labels?.[MANAGED])
  const rules = RULE_IDS.map(id => {
    const p = ok.items.find(x => x.metadata.labels?.[MANAGED] === id)
    const b = binds.find(x => x.metadata.labels?.[MANAGED] === id)
    const setting = (() => { try { return JSON.parse(p?.metadata.annotations?.[SETTING] ?? "{}") } catch { return {} } })()

    return { id, mode: !p || !b ? "off" as const : (b.spec?.validationActions ?? []).includes("Deny") ? "deny" as const : "warn" as const, ...(setting.registries ? { registries: setting.registries } : {}), ...(setting.label ? { label: setting.label } : {}) }
  })
  const skip = [...new Set(binds.flatMap(b => (b.spec?.matchResources?.namespaceSelector?.matchExpressions ?? []).flatMap((e: any) => e.values ?? [])))].filter(n => !SYSTEM.includes(n)).sort()
  const objects = await readObjects(k)
  // 꺼진 규칙도 미리 셈 (저장소 규칙은 목록이 있어야 셀 수 있음)
  const sample = rules.map(r => ({ ...r, mode: "warn" as const, registries: r.registries, label: r.label ?? "owner" }))
  const preview = Object.fromEntries(RULE_IDS.map(id => [id, 0])) as Record<RuleId, number>
  for (const v of violations(objects, sample.filter(r => r.id !== "registries" || r.registries?.length), skip)) preview[v.rule]++

  return { supported: true, rules, skip, violations: violations(objects, rules, skip), preview }
}

// ---------- 바꾸기 ----------

export async function applyPolicies(k: Kube, v: PolicyInput): Promise<void> {
  if (!(await kubeList(k, `${API}/validatingadmissionpolicies`).catch(missing))) throw new PolicyError("unsupported")
  const apply = (path: string, body: object) => kube(k, `${path}?fieldManager=moavi&force=true`, { method: "PATCH", contentType: "application/apply-patch+yaml", body })
  const drop = (path: string) => kube(k, path, { method: "DELETE" }).catch(missing)
  for (const id of RULE_IDS) {
    const r: RuleInput = v.rules.find(x => x.id === id) ?? { id, mode: "off" }
    const o = policyObjects(r, v.skip)
    if (r.mode === "off") {
      // Binding 을 먼저 지워 잠깐이라도 정책 없이 묶인 상태가 없게
      await drop(`${API}/validatingadmissionpolicybindings/${o.name}`)
      await drop(`${API}/validatingadmissionpolicies/${o.name}`)
      continue
    }
    await apply(`${API}/validatingadmissionpolicies/${o.name}`, o.policy)
    await apply(`${API}/validatingadmissionpolicybindings/${o.name}`, o.binding)
  }
}
