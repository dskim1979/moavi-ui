'use client'

// MOAVI 쿠버네티스 — 인터넷이 없는 곳에서 쓰는 설치 묶음: 올려 둔 것과 나눠 올리기
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useState } from 'react'

import useSWR from 'swr'
import { Alert, Box, Button, IconButton, LinearProgress, Typography } from '@mui/material'

import type { Bundle } from '@/lib/moavi/kube/build/bundle'

import { buildText } from './buildText'
import { api, ApiError, Confirm, Problem, size, useT } from './shared'

const BUNDLES = '/api/v1/moavi/kube/bundles'

// MOAVI: crypto.randomUUID 는 보안 컨텍스트(HTTPS·localhost)에서만 있음 — HTTP 로 연 화면에서도 같은 UUID v4 형식을 getRandomValues 로 만듦
function uploadId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}
const CHUNK = 8 * 1024 ** 2
export const useBundles = (on: boolean) => useSWR<Bundle[], ApiError>(on ? BUNDLES : null, (url: string) => api<Bundle[]>(url), { revalidateOnFocus: false })

async function put(url: string, body: Blob): Promise<number> {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body })
      const j = await r.json().catch(() => null)
      if (!r.ok) throw new ApiError(j?.error || `HTTP ${r.status}`, r.status, j?.code, j)

      return j.data.next
    } catch (e) {
      // 네트워크가 잠깐 끊긴 것은 같은 조각을 다시 보냄
      if (e instanceof ApiError || i >= 4) throw e
      await new Promise(r => setTimeout(r, 2000 * (i + 1)))
    }
  }
}

export default function Bundles() {
  const t = useT()
  const { data, error, mutate } = useBundles(true)
  const [done, setDone] = useState<number | null>(null)
  const [problem, setProblem] = useState<unknown>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  const own = (problem as ApiError)?.code?.startsWith('build.') ? buildText((problem as ApiError).code!.slice(6), t) : null
  const send = async (f?: File) => {
    if (!f) return
    setProblem(null)
    setDone(0)
    const id = uploadId()
    try {
      for (let at = 0; at < f.size;) { at = await put(`${BUNDLES}?upload=${id}&offset=${at}`, f.slice(at, at + CHUNK)); setDone(at / f.size) }
      await api(BUNDLES, { method: 'POST', body: JSON.stringify({ upload: id }) })
      await mutate()
    } catch (e) { setProblem(e) } finally { setDone(null) }
  }

  return (
    <Box>
      <Problem error={error} />
      {own ? <Alert severity='error' sx={{ my: 2 }}>{own}</Alert> : <Problem error={problem} />}
      {data?.map(b => <Box key={b.version} sx={{ display: 'flex', alignItems: 'center', gap: 2 }}><i className='ri-archive-line' aria-hidden /><Typography variant='body2' sx={{ flex: 1 }}>{b.distro === 'rke2' ? 'RKE2' : 'k3s'} · {b.version} · {size(b.size)}{b.velero ? ` · Velero ${b.velero}` : ''}{b.metallb ? ` · MetalLB ${b.metallb}` : ''}</Typography><IconButton size='small' aria-label={t(`${b.version} 묶음 지우기`, `Remove bundle ${b.version}`)} onClick={() => setRemoving(b.version)}><i className='ri-delete-bin-line' /></IconButton></Box>)}
      {done !== null && <Box sx={{ my: 2 }}><LinearProgress variant={done < 1 ? 'determinate' : 'indeterminate'} value={done * 100} aria-label={t('올리는 중', 'Uploading')} /><Typography variant='caption' color='text.secondary'>{done < 1 ? t(`올리는 중 ${Math.floor(done * 100)}%. 이 창을 닫지 마세요.`, `Uploading ${Math.floor(done * 100)}%. Keep this window open.`) : t('파일을 확인하는 중', 'Checking the files')}</Typography></Box>}
      <Button component='label' size='small' variant='outlined' disabled={done !== null} sx={{ mt: 2 }}>{t('설치 묶음 올리기', 'Upload a bundle')}<input hidden type='file' accept='.tar' aria-label={t('설치 묶음 파일', 'Bundle file')} onChange={e => { void send(e.target.files?.[0]); e.target.value = '' }} /></Button>
      <Typography variant='caption' color='text.secondary' component='p' sx={{ display: 'block', mt: 2 }}>{t('인터넷이 되는 PC 에서 moavi/scripts/kube-offline-bundle.py 를 실행하면 묶음 파일이 만들어집니다 (Python 3 만 있으면 됨). k3s 는 그대로, RKE2 는 뒤에 rke2 를 붙여 실행하세요 (예: kube-offline-bundle.py rke2).', 'Run moavi/scripts/kube-offline-bundle.py on a computer with internet access to make the file (it only needs Python 3). Add rke2 for an RKE2 bundle (kube-offline-bundle.py rke2).')}</Typography>
      {removing && <Confirm danger title={t('설치 묶음 지우기', 'Remove the bundle')} button={t('지우기', 'Remove')} text={t(`${removing} 묶음을 지웁니다. 이 버전으로 만든 클러스터에 노드를 더하려면 다시 올려야 합니다.`, `Removes ${removing}. To add nodes to a cluster of this version, upload it again.`)} onClose={() => setRemoving(null)} onRun={async () => { await api(`${BUNDLES}?version=${encodeURIComponent(removing)}`, { method: 'DELETE' }); await mutate() }} />}
    </Box>
  )
}
