'use client'

// MOAVI VMware VM 요약 탭 — 콘솔 미리보기 (30초마다 화면 갱신, 누르면 콘솔 창)
//  미리보기는 /api/v1/moavi/hv/<연결>/vms/<VM>/screenshot, 콘솔 창은 /novnc/vmware-console.html (티켓은 서버 안에서만)
//  화면 내용이 보이므로 콘솔 권한(vm.console)이 있을 때만 그림. 창이 안 보일 때는 갱신하지 않음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/vmware/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useRef, useState } from 'react'

import { Box, Card, Typography } from '@mui/material'

import { useKo } from './MoaviVmwareParts'

const REFRESH_MS = 30_000

export function vmwareConsoleUrl(connId: string, vmMor: string, name?: string) {
  const q = new URLSearchParams({ connId, vm: vmMor })
  if (name) q.set('name', name)
  return `/novnc/vmware-console.html?${q.toString()}`
}

export function openVmwareConsole(connId: string, vmMor: string, name?: string) {
  window.open(vmwareConsoleUrl(connId, vmMor, name), `vmw-console-${connId}-${vmMor}`, 'width=1024,height=768,menubar=no,toolbar=no,location=no,status=no')
}

export default function MoaviVmwareConsolePreview({ connId, vmMor, vmName, on, height = 170 }: { connId: string; vmMor: string; vmName: string; on: boolean; height?: number }) {
  const ko = useKo()
  const [url, setUrl] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const urlRef = useRef<string | null>(null)

  useEffect(() => {
    if (!on) return
    let alive = true
    const load = async () => {
      if (document.visibilityState === 'hidden') return
      try {
        const r = await fetch(`/api/v1/moavi/hv/${encodeURIComponent(connId)}/vms/${encodeURIComponent(vmMor)}/screenshot`, { cache: 'no-store' })
        if (!alive) return
        if (!r.ok || !(r.headers.get('content-type') || '').startsWith('image/')) { setFailed(true); return }
        const u = URL.createObjectURL(await r.blob())
        if (!alive) { URL.revokeObjectURL(u); return }
        if (urlRef.current) URL.revokeObjectURL(urlRef.current)
        urlRef.current = u
        setUrl(u)
        setFailed(false)
      } catch {
        if (alive) setFailed(true)
      }
    }
    load()
    const t = setInterval(load, REFRESH_MS)
    return () => {
      alive = false
      clearInterval(t)
      if (urlRef.current) { URL.revokeObjectURL(urlRef.current); urlRef.current = null }
      setUrl(null)
      setFailed(false)
    }
  }, [connId, vmMor, on])

  const label = on ? (ko ? '눌러서 콘솔 열기' : 'Click to open the console') : (ko ? 'VM 이 꺼져 있어 콘솔을 열 수 없습니다' : 'The VM is powered off')

  return (
    <Card variant='outlined' sx={{ borderRadius: 2, p: 1.5, display: 'flex', flexDirection: 'column', gap: 0.75 }} data-testid='vmw-console-preview'>
      <Typography sx={{ fontSize: 12, fontWeight: 700 }}>{ko ? '콘솔' : 'Console'}</Typography>
      <Box
        role={on ? 'button' : undefined}
        tabIndex={on ? 0 : -1}
        aria-label={label}
        title={label}
        onClick={on ? () => openVmwareConsole(connId, vmMor, vmName) : undefined}
        onKeyDown={on ? e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openVmwareConsole(connId, vmMor, vmName) } } : undefined}
        data-testid='vmw-console-open'
        sx={{
          position: 'relative', height, borderRadius: 1, overflow: 'hidden', bgcolor: '#0b0b0b',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          cursor: on ? 'pointer' : 'default',
          '&:hover .vmw-console-hint': { opacity: on ? 1 : 0 },
        }}
      >
        {on && url && !failed ? (
          <Box component='img' src={url} alt='' sx={{ width: '100%', height: '100%', objectFit: 'contain' }} />
        ) : (
          <Box sx={{ textAlign: 'center', color: '#9ca3af', px: 2 }}>
            <i className={on ? 'ri-computer-line' : 'ri-shut-down-line'} style={{ fontSize: 28 }} />
            <Typography sx={{ fontSize: 12, mt: 0.5, color: '#9ca3af' }}>{label}</Typography>
          </Box>
        )}
        {on && url && !failed && (
          <Box className='vmw-console-hint' sx={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', bgcolor: 'rgba(0,0,0,0.45)', color: '#fff', fontSize: 13, fontWeight: 600, opacity: 0, transition: 'opacity .15s' }}>
            <i className='ri-external-link-line' style={{ marginRight: 6 }} />{label}
          </Box>
        )}
      </Box>
    </Card>
  )
}
