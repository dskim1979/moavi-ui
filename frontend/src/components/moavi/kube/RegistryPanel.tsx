'use client'

// MOAVI 쿠버네티스 — 이미지 저장소 로그인 (Harbor 등)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useState } from 'react'

import useSWR from 'swr'
import { Alert, Box, Button, Checkbox, Chip, Dialog, DialogActions, DialogContent, FormControlLabel, MenuItem, TextField, Tooltip, Typography } from '@mui/material'

import AppDialogTitle from '@/components/ui/AppDialogTitle'
import type { RegistryRow } from '@/lib/moavi/kube/registry'

import { useNamespaces } from './CorePanels'
import type { PanelProps } from './MoaviKube'
import { api, ApiError, BASE, Confirm, explain, Loading, Section, useT } from './shared'

const EMPTY = { name: '', server: '', user: '', password: '', namespaces: [] as string[], attach: true }

function Edit({ id, row, onClose }: { id: string; row: RegistryRow | null; onClose: (changed: boolean) => void }) {
  const t = useT()
  const names = useNamespaces(id).filter(n => !/^kube-/.test(n))
  const [v, setV] = useState(row ? { ...EMPTY, name: row.name, server: row.server, user: row.user, namespaces: row.namespaces.map(x => x.ns), attach: row.namespaces.every(x => x.attached) } : EMPTY)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const save = async () => {
    setBusy(true); setErr('')
    try { await api(`${BASE}/${id}/registry`, { method: 'POST', body: JSON.stringify({ op: 'set', ...v, server: v.server.trim().replace(/^https?:\/\//, '').replace(/\/$/, '') }) }); onClose(true) } catch (e) {
      const c = (e as ApiError).code
      setErr(c === 'registry.server' ? t('저장소 주소를 확인하세요 (예: harbor.example.com).', 'Check the registry address (e.g. harbor.example.com).') : c === 'registry.user' ? t('사용자 이름에 빈칸이나 : 를 쓸 수 없습니다.', 'The user name cannot contain spaces or :.') : c === 'registry.invalid' ? t('빈 칸을 채우세요. 이름은 영문 소문자·숫자·- 만 씁니다.', 'Fill every field. The name uses lowercase letters, digits and - only.') : explain(e, t))
    } finally { setBusy(false) }
  }

  return (
    <Dialog open onClose={busy ? undefined : () => onClose(false)} maxWidth='sm' fullWidth>
      <AppDialogTitle onClose={busy ? undefined : () => onClose(false)} icon={<i className='ri-archive-stack-line' />}>{row ? t(`${row.name} 바꾸기`, `Change ${row.name}`) : t('이미지 저장소 로그인 추가', 'Add a registry login')}</AppDialogTitle>
      <DialogContent sx={{ display: 'grid', gap: 3, pt: '12px !important' }}>
        <TextField size='small' label={t('이름', 'Name')} value={v.name} disabled={!!row} onChange={e => setV({ ...v, name: e.target.value })} helperText={t('예: harbor', 'e.g. harbor')} />
        <TextField size='small' label={t('저장소 주소', 'Registry address')} value={v.server} onChange={e => setV({ ...v, server: e.target.value })} placeholder='harbor.example.com' />
        <TextField size='small' label={t('사용자 이름', 'User name')} value={v.user} onChange={e => setV({ ...v, user: e.target.value })} helperText={t('Harbor 는 로봇 계정(robot$...)을 권합니다.', 'For Harbor a robot account (robot$...) is recommended.')} />
        <TextField size='small' type='password' autoComplete='new-password' label={row ? t('비밀번호 (다시 적어야 합니다)', 'Password (enter it again)') : t('비밀번호 또는 토큰', 'Password or token')} value={v.password} onChange={e => setV({ ...v, password: e.target.value })} />
        <TextField select size='small' label={t('쓸 네임스페이스', 'Namespaces')} value={v.namespaces} onChange={e => setV({ ...v, namespaces: typeof e.target.value === 'string' ? e.target.value.split(',') : (e.target.value as string[]) })} slotProps={{ select: { multiple: true, renderValue: s => (s as string[]).join(', ') } }}>
          {names.map(n => <MenuItem key={n} value={n}><Checkbox size='small' checked={v.namespaces.includes(n)} />{n}</MenuItem>)}
        </TextField>
        <FormControlLabel control={<Checkbox checked={v.attach} onChange={e => setV({ ...v, attach: e.target.checked })} />} label={t('기본 서비스 계정에 붙이기 (앱 설정을 고치지 않아도 이 저장소의 이미지를 받음)', 'Attach to the default service account (apps pull from this registry without changing them)')} />
        <Typography variant='caption' color='text.secondary'>{t('비밀번호는 클러스터의 시크릿에만 저장하고 MOAVI 에는 남기지 않습니다.', 'The password is stored only as a secret in the cluster, never in MOAVI.')}</Typography>
        {err && <Alert severity='error'>{err}</Alert>}
      </DialogContent>
      <DialogActions>
        <Button onClick={() => onClose(false)} disabled={busy}>{t('취소', 'Cancel')}</Button>
        <Button variant='contained' disabled={busy || !v.name || !v.server || !v.user || !v.password || !v.namespaces.length} onClick={() => void save()}>{t('저장', 'Save')}</Button>
      </DialogActions>
    </Dialog>
  )
}

export default function RegistryPanel({ cluster, canManage }: PanelProps) {
  const t = useT()
  const url = `${BASE}/${cluster.id}/registry`
  const { data, error, isLoading, mutate } = useSWR<{ registries: RegistryRow[] }, ApiError>(url, (u: string) => api(u), { revalidateOnFocus: false, shouldRetryOnError: false })
  const [edit, setEdit] = useState<RegistryRow | null | undefined>(undefined)
  const [remove, setRemove] = useState<RegistryRow | null>(null)
  const list = data?.registries ?? []

  return (
    <Section title={t('이미지 저장소 로그인', 'Registry logins')} action={canManage && <Button size='small' variant='contained' startIcon={<i className='ri-add-line' />} onClick={() => setEdit(null)}>{t('추가', 'Add')}</Button>}>
      <Loading on={isLoading} />
      {error && <Alert severity='error'>{explain(error, t)}</Alert>}
      <Typography variant='body2' color='text.secondary' sx={{ mb: 3 }}>{t('회사 Harbor 처럼 로그인이 필요한 저장소의 이미지를 받게 합니다. 허용한 저장소만 쓰게 하려면 정책 화면의 “허용한 저장소의 이미지만” 을 함께 켜세요.', 'Lets apps pull images from registries that need a login, such as your company Harbor. To allow only those registries, also turn on “Images from allowed registries only” in Policies.')}</Typography>
      {data && !list.length && <Alert severity='info'>{t('아직 등록한 저장소가 없습니다.', 'No registry login yet.')}</Alert>}
      <Box sx={{ display: 'grid', gap: 3, gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))' }}>
        {list.map(r => (
          <Box key={r.name} sx={{ border: 1, borderColor: 'divider', borderRadius: 2, p: 3 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
              <i className='ri-archive-stack-line' style={{ fontSize: 22 }} />
              <Box sx={{ flex: 1, minWidth: 0 }}><Typography fontWeight={600}>{r.name}</Typography><Typography variant='body2' color='text.secondary' noWrap>{r.server} · {r.user}</Typography></Box>
              {canManage && <><Button size='small' onClick={() => setEdit(r)}>{t('바꾸기', 'Change')}</Button><Button size='small' color='error' onClick={() => setRemove(r)}>{t('삭제', 'Delete')}</Button></>}
            </Box>
            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mt: 2 }}>
              {r.namespaces.map(n => <Tooltip key={n.ns} title={n.attached ? t('기본 서비스 계정에 붙어 있음', 'Attached to the default service account') : t('붙어 있지 않음: 앱에 imagePullSecrets 로 적어야 함', 'Not attached: name it in imagePullSecrets')}><Chip size='small' label={n.ns} icon={<i className={n.attached ? 'ri-link' : 'ri-link-unlink'} />} /></Tooltip>)}
            </Box>
          </Box>
        ))}
      </Box>
      {edit !== undefined && <Edit id={cluster.id} row={edit} onClose={changed => { setEdit(undefined); if (changed) void mutate() }} />}
      {remove && <Confirm danger title={t(`${remove.name} 삭제`, `Delete ${remove.name}`)} button={t('삭제', 'Delete')} onClose={() => setRemove(null)}
        text={t(`${remove.namespaces.map(n => n.ns).join(', ')} 에서 로그인 정보를 지웁니다. 이미 받은 이미지는 남지만, 새로 받을 때 실패할 수 있습니다.`, `Removes the login from ${remove.namespaces.map(n => n.ns).join(', ')}. Images already pulled stay, new pulls may fail.`)}
        onRun={async () => { await api(url, { method: 'POST', body: JSON.stringify({ op: 'remove', name: remove.name }) }); await mutate() }} />}
    </Section>
  )
}
