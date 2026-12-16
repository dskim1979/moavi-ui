'use client'

// MOAVI 초기 설정 파일(cloud-init) 고르기 — VM 배포 마법사·블루프린트
//  MoaviInitFilePicker: 배포할 노드에 있는 파일 목록에서 고름 (관리자). 고객 테넌트에는 블루프린트에 적힌 파일 이름만 보임
//  MoaviInitFileText: 블루프린트는 클러스터가 정해지지 않아 '저장소:snippets/파일' 을 직접 적음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/deploy/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useState } from 'react'

import { useLocale } from 'next-intl'
import { Alert, MenuItem, TextField, Typography } from '@mui/material'

import type { InitFile } from '@/lib/moavi/cloudInitFile'

const T = {
  ko: {
    label: '초기 설정 파일 (선택)', none: '사용 안 함', loading: '읽는 중…',
    help: '관리자가 스니펫 저장소에 올려 둔 cloud-init 파일을 위 설정에 덧붙입니다.',
    empty: '이 노드의 스니펫 저장소에 cloud-init 파일(.yaml)이 없습니다.',
    local: '공유 저장소의 파일이 아니므로 이 VM은 다른 노드로 옮기기 전에 파일을 그 노드에도 두어야 합니다.',
    missing: '선택한 파일이 이 노드에 없습니다. 다른 파일을 고르세요.', unread: '읽지 못한 저장소', failed: '파일 목록을 읽지 못했습니다',
    fixed: '이 템플릿은 관리자가 지정한 초기 설정 파일을 함께 적용합니다', format: '저장소:snippets/파일.yaml 형식으로 적으세요.',
  },
  en: {
    label: 'Initial setup file (optional)', none: 'None', loading: 'Loading…',
    help: 'Adds a cloud-init file an administrator placed on a snippet storage to the settings above.',
    empty: 'No cloud-init file (.yaml) on the snippet storages of this node.',
    local: 'The file is not on shared storage: copy it to another node before moving this VM there.',
    missing: 'The selected file is not on this node. Pick another one.', unread: 'Storages that could not be read', failed: 'The file list could not be read',
    fixed: 'This template also applies the initial setup file chosen by the administrator', format: 'Write it as storage:snippets/file.yaml.',
  },
}
const useText = () => T[useLocale() === 'en' ? 'en' : 'ko']

const FORMAT = /^[A-Za-z][A-Za-z0-9._-]*:snippets\/[A-Za-z0-9][A-Za-z0-9._-]*\.(ya?ml|cfg)$/i

interface PickerProps {
  connectionId: string
  node: string
  canPick: boolean
  value: string
  onChange: (value: string) => void
}

export function MoaviInitFilePicker({ connectionId, node, canPick, value, onChange }: PickerProps) {
  const L = useText()
  const [state, setState] = useState<{ files: InitFile[]; unread: string[]; error?: string } | null>(null)

  useEffect(() => {
    if (!canPick || !connectionId || !node) return
    const ctl = new AbortController()
    setState(null)
    fetch(`/api/v1/moavi/cloudinit-files?${new URLSearchParams({ connectionId, node })}`, { signal: ctl.signal })
      .then(async res => {
        const json = await res.json().catch(() => null)
        if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`)
        setState({ files: json?.data?.files || [], unread: json?.data?.unread || [] })
      })
      .catch(e => { if (!ctl.signal.aborted) setState({ files: [], unread: [], error: (e as Error).message }) })

    return () => ctl.abort()
  }, [canPick, connectionId, node])

  if (!canPick) return value ? <Alert severity='info' variant='outlined'>{L.fixed}: {value}</Alert> : null

  const files = state?.files ?? []
  const picked = files.find(f => f.volid === value)
  const missing = !!value && !!state && !picked
  let help = L.help
  if (!state) help = L.loading
  else if (state.error) help = `${L.failed}: ${state.error}`
  else if (missing) help = L.missing
  else if (picked && !picked.shared) help = L.local
  else if (files.length === 0) help = L.empty

  return (
    <div>
      <TextField select fullWidth size='small' label={L.label} value={value} onChange={e => onChange(e.target.value)} helperText={help} error={missing || !!state?.error}>
        <MenuItem value=''>{L.none}</MenuItem>
        {value && !picked && <MenuItem value={value}>{value}</MenuItem>}
        {files.map(f => <MenuItem key={f.volid} value={f.volid}>{f.name} · {f.storage}</MenuItem>)}
      </TextField>
      {!!state?.unread.length && <Typography variant='caption' color='warning.main'>{L.unread}: {state.unread.join(', ')}</Typography>}
    </div>
  )
}

export function MoaviInitFileText({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const L = useText()
  const bad = !!value && !FORMAT.test(value.trim())

  return (
    <TextField
      size='small' fullWidth label={L.label} value={value} placeholder='cephfs:snippets/base.yaml'
      onChange={e => onChange(e.target.value.trim())} error={bad} helperText={bad ? L.format : L.help}
    />
  )
}
