// MOAVI 쿠버네티스 앱 설치 — 로그인이 필요한 차트 저장소 (settings 'moavi_kube_repos', 테넌트마다)
//  계정은 암호화해 저장하고 화면·로그로 돌려주지 않음. 저장한 주소로 시작하는 요청에만 씀
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import crypto, { X509Certificate } from "node:crypto"

import { z } from "zod"

import { decryptSecret, encryptSecret } from "@/lib/crypto/secret"
import { prisma } from "@/lib/db/prisma"

import { HelmError, type Login } from "./source"

const KEY = "moavi_kube_repos"
const MAX = 50
const pem = (v: string) => { try { return !!new X509Certificate(v) } catch { return false } }
export const repoInput = z.object({
  name: z.string().trim().min(1).max(60), url: z.string().trim().max(500).regex(/^(https|oci):\/\/[A-Za-z0-9][A-Za-z0-9.-]*(:\d{1,5})?(\/[^\s?#@]*)?$/).refine(v => !/(^|\/)\.\.?(\/|$)|%2e/i.test(v)),
  username: z.string().max(200).regex(/^[^:\r\n]*$/), password: z.string().max(4000).regex(/^[^\r\n]*$/), ca: z.string().max(64 * 1024).refine(pem).nullish(),
})
export type RepoInput = z.infer<typeof repoInput>
interface Row { id: string; name: string; url: string; username: string; hasCa: boolean; secret: string; createdAt: string }
export type Repo = Omit<Row, "secret">
const open = ({ secret: _s, ...r }: Row): Repo => r

async function read(tenantId: string, db: Pick<typeof prisma, "setting"> = prisma): Promise<Row[]> {
  const row = await db.setting.findUnique({ where: { key_tenantId: { key: KEY, tenantId } } })
  const v = row?.value as { repos?: Row[] } | null | undefined

  return Array.isArray(v?.repos) ? v.repos : []
}
async function change(tenantId: string, fn: (list: Row[]) => Row[]): Promise<void> {
  await prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${KEY + tenantId}))`
    const value = { repos: fn(await read(tenantId, tx as any)) } as any
    await tx.setting.upsert({ where: { key_tenantId: { key: KEY, tenantId } }, create: { key: KEY, tenantId, value }, update: { value } })
  })
}

export const listRepos = async (tenantId: string): Promise<Repo[]> => (await read(tenantId)).map(open)
export async function addRepo(tenantId: string, v: RepoInput): Promise<Repo> {
  const url = v.url.replace(/\/+$/, "")
  const row: Row = { id: crypto.randomUUID(), name: v.name, url, username: v.username, hasCa: !!v.ca, secret: encryptSecret(JSON.stringify({ password: v.password, ca: v.ca ?? undefined })), createdAt: new Date().toISOString() }
  await change(tenantId, list => {
    if (list.length >= MAX) throw new HelmError("repoLimit")
    if (list.some(r => r.url === url || r.name === v.name)) throw new HelmError("repoTwice")

    return [...list, row]
  })

  return open(row)
}
export async function dropRepo(tenantId: string, id: string): Promise<Repo | null> {
  let gone: Row | null = null
  await change(tenantId, list => { gone = list.find(r => r.id === id) ?? null; return list.filter(r => r.id !== id) })

  return gone && open(gone)
}

/** 이 주소에 쓸 계정: 저장한 주소와 같거나 그 아래. 여러 개면 더 자세히 적은 것 */
export async function loginFor(tenantId: string, url: string): Promise<Login | undefined> {
  const hit = (await read(tenantId)).filter(r => url === r.url || url.startsWith(`${r.url}/`)).sort((a, b) => b.url.length - a.url.length)[0]
  if (!hit) return undefined

  return { id: hit.id, username: hit.username, ...JSON.parse(decryptSecret(hit.secret)) }
}
