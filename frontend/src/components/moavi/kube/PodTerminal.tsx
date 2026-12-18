'use client'

// MOAVI 쿠버네티스 — 파드 터미널. 브라우저는 한 번 쓰는 번호만 받고, 클러스터 접속 정보는 서버(ws-proxy)에만 있음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useRef, useState } from 'react'

import { Box, Button } from '@mui/material'

import { api, BASE, Problem, useT } from './shared'

/** open: 세션 번호를 받는 다른 방법 (브라우저 kubectl). 없으면 이 파드의 셸 */
export default function PodTerminal({ clusterId, ns, pod, container, open }: { clusterId: string; ns?: string; pod?: string; container?: string; open?: () => Promise<{ sessionId: string }> }) {
  const t = useT()
  const box = useRef<HTMLDivElement>(null)
  const [round, setRound] = useState(0)
  const [ended, setEnded] = useState(false)
  const [error, setError] = useState<unknown>(null)
  // 여는 방법은 처음 것을 씀: 매번 새 함수가 와도 다시 연결하지 않게
  const opener = useRef(open)

  useEffect(() => {
    let live = true
    let cleanup = () => {}
    void (async () => {
      try {
        const { sessionId } = opener.current ? await opener.current() : await api<{ sessionId: string }>(`${BASE}/${clusterId}/pod`, { method: 'POST', body: JSON.stringify({ do: 'shell', ns, pod, container }) })
        const [{ Terminal }, { FitAddon }] = await Promise.all([import('xterm'), import('@xterm/addon-fit'), import('xterm/css/xterm.css')])
        if (!live || !box.current) return
        const term = new Terminal({ cursorBlink: true, fontSize: 13, scrollback: 5000, theme: { background: '#0c0c0c' } })
        const fit = new FitAddon()
        term.loadAddon(fit as any)
        term.open(box.current)
        fit.fit()
        const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/internal/ws/kube/${sessionId}`)
        ws.binaryType = 'arraybuffer'
        const size = () => { fit.fit(); if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ resize: { cols: term.cols, rows: term.rows } })) }
        ws.onopen = () => { size(); term.focus() }
        ws.onmessage = e => term.write(typeof e.data === 'string' ? e.data : new Uint8Array(e.data))
        ws.onclose = () => { if (live) setEnded(true) }
        // 입력은 바이너리, 창 크기는 글자로 — 사용자가 친 JSON 이 명령으로 오해되지 않게
        const enc = new TextEncoder()
        term.onData(x => { if (ws.readyState === WebSocket.OPEN) ws.send(enc.encode(x)) })
        const ro = new ResizeObserver(size)
        ro.observe(box.current)
        cleanup = () => { ro.disconnect(); ws.close(); term.dispose() }
      } catch (e) { if (live) setError(e) }
    })()

    return () => { live = false; cleanup() }
  }, [clusterId, ns, pod, container, round])

  return (
    <Box>
      <Problem error={error} />
      <Box ref={box} sx={{ height: '60vh', bgcolor: '#0c0c0c', p: 1, borderRadius: 1, display: error ? 'none' : 'block' }} />
      {(ended || !!error) && <Button sx={{ mt: 2 }} onClick={() => { setEnded(false); setError(null); setRound(n => n + 1) }}>{t('다시 연결', 'Connect again')}</Button>}
    </Box>
  )
}
