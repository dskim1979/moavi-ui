'use client'

// MOAVI 쿠버네티스 앱 설치 — 저장해 둔 저장소(로그인이 필요한 곳)와 더하기
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useState } from 'react'

import useSWR from 'swr'
import { Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, TextField, Typography } from '@mui/material'

import AppDialogTitle from '@/components/ui/AppDialogTitle'
import type { Repo } from '@/lib/moavi/kube/helm/repos'

import { helmError } from './helmText'
import { api, ApiError, Confirm, explain, Loading, Problem, useT } from './shared'

const REPOS = '/api/v1/moavi/kube/repos'

function AddRepo({ onClose, onAdded }: { onClose: () => void; onAdded: () => void }) {
  const t = useT()
  const [v, setV] = useState({ name: '', url: '', username: '', password: '', ca: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const own = error?.code?.startsWith('helm.') ? helmError(error.code.slice(5), t) : null
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV(x => ({ ...x, [k]: e.target.value }))
  const save = async () => {
    setBusy(true)
    setError(null)
    try { await api(REPOS, { method: 'POST', body: JSON.stringify({ ...v, url: v.url.trim(), username: v.username.trim(), ca: v.ca.trim() || null }) }); onAdded() } catch (e) { setError(e as ApiError) } finally { setBusy(false) }
  }

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth='sm' fullWidth>
      <AppDialogTitle onClose={busy ? undefined : onClose} icon={<i className='ri-lock-2-line' />}>{t('로그인이 필요한 저장소', 'Repository with a login')}</AppDialogTitle>
      <DialogContent>
        <Loading on={busy} />
        {error && <Alert severity='error' sx={{ mb: 3 }}>{own ? `${own.text}${own.detail && error.body?.detail ? ` (${error.body.detail})` : ''}` : explain(error, t)}</Alert>}
        <Box sx={{ display: 'grid', gap: 4, mt: 2 }}>
          <TextField size='small' label={t('이름', 'Name')} value={v.name} onChange={set('name')} slotProps={{ htmlInput: { maxLength: 60 } }} />
          <TextField size='small' label={t('주소', 'Address')} placeholder='oci://harbor.example.com/charts' value={v.url} onChange={set('url')} helperText={t('https:// 저장소, 또는 oci:// 레지스트리의 폴더나 차트. 이 주소로 시작하는 요청에만 계정을 씁니다', 'An https:// repository, or a folder or chart in an oci:// registry. The login is only used below this address')} slotProps={{ htmlInput: { spellCheck: false, autoComplete: 'off' } }} />
          <TextField size='small' label={t('사용자 이름', 'User name')} value={v.username} onChange={set('username')} slotProps={{ htmlInput: { autoComplete: 'off' } }} />
          <TextField size='small' type='password' label={t('비밀번호나 토큰', 'Password or token')} value={v.password} onChange={set('password')} slotProps={{ htmlInput: { autoComplete: 'new-password' } }} />
          <TextField size='small' multiline minRows={2} maxRows={6} label={t('인증 기관 인증서 (사설 인증서일 때)', 'CA certificate (for a private one)')} value={v.ca} onChange={set('ca')} slotProps={{ htmlInput: { spellCheck: false } }} />
        </Box>
        <Typography variant='body2' color='text.secondary' sx={{ mt: 3 }}>{t('계정은 암호화해 저장하고 다시 보여 주지 않습니다. 차트를 받을 때만 쓰며, 앱 이미지도 로그인이 필요하면 클러스터에 이미지 받기 시크릿(imagePullSecret)을 따로 두어야 합니다.', 'The login is stored encrypted and never shown again. It only fetches charts: if the app images need a login too, the cluster needs its own image pull secret.')}</Typography>
      </DialogContent>
      <DialogActions><Button onClick={onClose} disabled={busy}>{t('취소', 'Cancel')}</Button><Button variant='contained' disabled={busy || !v.name.trim() || !v.url.trim()} onClick={save}>{t('확인하고 저장', 'Check and save')}</Button></DialogActions>
    </Dialog>
  )
}

export default function RepoLogins({ busy, onOpen }: { busy: boolean; onOpen: (url: string) => void }) {
  const t = useT()
  const { data, error, mutate } = useSWR<Repo[], ApiError>(REPOS, (u: string) => api<Repo[]>(u), { revalidateOnFocus: false })
  const [adding, setAdding] = useState(false)
  const [gone, setGone] = useState<Repo | null>(null)
  const [oci, setOci] = useState<{ base: string; chart: string } | null>(null)

  return (
    <Box sx={{ mt: 4 }}>
      <Problem error={error} />
      <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', alignItems: 'center' }}>
        {data?.map(r => <Chip key={r.id} icon={<i className='ri-lock-2-line' aria-hidden />} label={r.name} title={r.url} disabled={busy} onClick={() => (r.url.startsWith('oci://') ? setOci({ base: r.url, chart: '' }) : onOpen(r.url))} onDelete={() => setGone(r)} />)}
        <Button size='small' startIcon={<i className='ri-add-line' />} onClick={() => setAdding(true)}>{t('로그인이 필요한 저장소 더하기', 'Add a repository with a login')}</Button>
      </Box>
      {oci && <Box sx={{ display: 'flex', gap: 3, mt: 3, alignItems: 'flex-start' }}>
        <TextField size='small' sx={{ flex: 1 }} label={t('차트 이름', 'Chart name')} value={oci.chart} onChange={e => setOci({ ...oci, chart: e.target.value.trim() })} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); onOpen([oci.base, oci.chart].filter(Boolean).join('/')) } }} helperText={`${oci.base}/… · ${t('oci:// 레지스트리는 차트 목록을 주지 않습니다. 저장한 주소가 차트 자체면 비워 두세요', 'An oci:// registry gives no list. Leave empty if the saved address is the chart itself')}`} />
        <Button variant='outlined' disabled={busy} onClick={() => onOpen([oci.base, oci.chart].filter(Boolean).join('/'))}>{t('열기', 'Open')}</Button>
      </Box>}
      {adding && <AddRepo onClose={() => setAdding(false)} onAdded={() => { setAdding(false); void mutate() }} />}
      {gone && <Confirm danger title={t('저장소 지우기', 'Remove the repository')} button={t('지우기', 'Remove')} text={t(`${gone.name} (${gone.url}) 의 주소와 계정을 지웁니다. 설치한 앱은 그대로 돌지만, 여기서 버전을 올릴 때 다시 로그인이 필요합니다.`, `Removes the address and login of ${gone.name} (${gone.url}). Installed apps keep running, but need a login again to change their version.`)} onClose={() => setGone(null)} onRun={async () => { await api(`${REPOS}?id=${gone.id}`, { method: 'DELETE' }); await mutate() }} />}
    </Box>
  )
}
