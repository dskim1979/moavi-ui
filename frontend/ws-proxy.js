#!/usr/bin/env node
/**
 * WebSocket Proxy pour noVNC/xterm.js -> Proxmox VNC/Terminal
 *
 * Can be used in two modes:
 *   1. Imported as module: require('./ws-proxy').handleWsConnection
 *   2. Standalone: node ws-proxy.js (for debugging)
 *
 * Routes:
 *   /ws/console/{sessionId} - Console VM/CT via session stockée
 *   /ws/shell/{sessionId}   - Shell node via session stockée
 */

// Load .env files before reading APP_SECRET / PORT / etc. ws-proxy
// runs under `node`, which (unlike `next dev`) does not auto-load .env,
// so process.env.APP_SECRET would be empty in local dev without this.
// @next/env is bundled with Next and silently no-ops in containers where
// no .env file is present (the secret is provided via the container env).
try {
  const path = require('node:path')
  require('@next/env').loadEnvConfig(path.join(__dirname))
} catch {
  // @next/env unavailable (standalone runtime build) — fall back to
  // whatever the container injected via env.
}

const { WebSocket } = require('ws')
const net = require('node:net')
const tls = require('node:tls')
const https = require('node:https')
// MOAVI: 국가용 ③ — Next 가 확인한 서버 인증서 지문(SHA-256, 또는 vCenter 티켓의 SHA-1)에만 붙는 Agent.
//  TLS 연결을 맺고 지문이 맞을 때만 소켓을 넘김 → 지문이 다르면 티켓·토큰이 담긴 요청을 보내지 않음
function moaviPinnedAgent(fp) {
  const want = String(fp || '').replace(/[^0-9a-fA-F]/g, '').toUpperCase()
  if (!want) return null
  const agent = new https.Agent({ keepAlive: false })
  agent.createConnection = (options, cb) => {
    let done = false
    const finish = (err, sock) => { if (!done) { done = true; cb(err, sock) } }
    const s = tls.connect({ ...options, rejectUnauthorized: false })
    s.once('secureConnect', () => {
      const c = s.getPeerCertificate()
      const got = String((want.length > 40 ? c && c.fingerprint256 : c && c.fingerprint) || '').replace(/[^0-9a-fA-F]/g, '').toUpperCase()
      if (got && got === want) return finish(null, s)
      const e = new Error(`server certificate does not match the confirmed fingerprint (${options.host})`)
      s.destroy(e)
      finish(e)
    })
    s.once('error', (e) => finish(e))
  }
  return agent
}

// Always use localhost for internal API calls (ws-proxy runs in same container as frontend)
const APP_PORT = process.env.PORT || 3000
const INTERNAL_API_URL = `http://localhost:${APP_PORT}`

// Shared secret used to authenticate ws-proxy against the Next.js
// /api/internal/* routes. process.env.APP_SECRET is set by the same
// .env that backs the rest of the app; without it the consume routes
// return 500 and no proxy session can be established.
// MOAVI: 봉인 값(APP_SECRET_SEALED)을 최종 키(KEK)로 풂 — 형식은 src/lib/moavi/keys/keyring.ts 와 같음 (국가용 8.3.1)
let moaviInternalSecret = null
function internalSecret() {
  if (moaviInternalSecret !== null) return moaviInternalSecret
  const sealed = process.env.APP_SECRET_SEALED || ''
  if (!sealed) return (moaviInternalSecret = process.env.APP_SECRET || '')
  const crypto = require('node:crypto')
  const src = process.env.MOAVI_KEK_SOURCE || 'file:/run/moavi/kek'
  const kek = Buffer.from(require('node:fs').readFileSync(src.replace(/^file:/, ''), 'utf8').trim(), 'hex')
  try {
    const [iv, tag, data] = sealed.slice(4).split('.').map(p => Buffer.from(p, 'base64'))
    // MOAVI: 잘린 GCM 태그 거부
    if (!tag || tag.length !== 16) throw new Error('APP_SECRET_SEALED: invalid authentication tag length')
    const d = crypto.createDecipheriv('aes-256-gcm', kek, iv, { authTagLength: 16 })
    d.setAAD(Buffer.from('APP_SECRET', 'utf8'))
    d.setAuthTag(tag)
    const plain = Buffer.concat([d.update(data), d.final()])
    moaviInternalSecret = plain.toString('utf8')
    plain.fill(0)
  } finally {
    kek.fill(0)
  }
  return moaviInternalSecret
}
function internalHeaders() {
  const secret = internalSecret()
  return {
    'Content-Type': 'application/json',
    'X-Internal-Caller': 'proxcenter-ws-proxy',
    ...(secret ? { 'X-Internal-Secret': secret } : {}),
  }
}

/**
 * Largest frame a browser may send to the proxy (ws `maxPayload`; a bigger
 * frame closes the socket with 1009). Only the browser-to-proxy direction is
 * capped: the upstream sockets we open to Proxmox keep ws's default, since a
 * VNC framebuffer update can weigh several MiB. Client-to-server console
 * traffic is small: noVNC sends key, pointer and clipboard events, xterm.js
 * keystrokes and pastes, spice-html5 input events and agent messages of at
 * most VD_AGENT_MAX_DATA_SIZE (2 KiB) even for file transfers. Before this cap
 * an unauthenticated client could push a 60 MiB frame through the upgrade.
 */
const WS_MAX_PAYLOAD_BYTES = 1024 * 1024

/**
 * Bytes a SPICE client may send before the upstream tunnel is ready. Those
 * frames are queued in memory while the session is resolved and the CONNECT +
 * TLS handshake completes; spice-html5 only sends its SpiceLinkMess (a few
 * dozen bytes) and then waits, so a client that keeps pushing is not a
 * console, and the queue is closed instead of growing with it.
 */
const SPICE_PREAUTH_BUFFER_MAX_BYTES = 64 * 1024

// Session fields that are credentials (PVE API token, VNC/termproxy ticket,
// spiceproxy ticket) or bulky (CA bundle). Logged sessions go through
// redactSession so a malformed consume answer never prints them.
const SENSITIVE_SESSION_KEYS = new Set([
  'apitoken', 'ticket', 'proxyticket', 'password', 'secret', 'token', 'authorization', 'ca',
])

/**
 * Copy of a session object safe for the log: credential fields replaced by
 * '***', other values kept so the shape of a bad answer stays diagnosable.
 * Non-object inputs are described, not printed.
 */
function redactSession(session) {
  if (session === null || typeof session !== 'object') return `<${session === null ? 'null' : typeof session}>`
  const out = Array.isArray(session) ? [] : {}
  for (const [key, value] of Object.entries(session)) {
    if (SENSITIVE_SESSION_KEYS.has(key.toLowerCase())) {
      out[key] = value === null || value === undefined ? value : '***'
    } else if (value !== null && typeof value === 'object') {
      out[key] = redactSession(value)
    } else {
      out[key] = value
    }
  }
  return out
}

/** Byte length of a ws 'message' payload, whatever binaryType produced. */
function frameByteLength(data) {
  if (Buffer.isBuffer(data)) return data.length
  if (data instanceof ArrayBuffer) return data.byteLength
  if (Array.isArray(data)) return data.reduce((n, chunk) => n + frameByteLength(chunk), 0)
  return Buffer.byteLength(String(data))
}

/**
 * Queue of frames bounded by their total byte size. push() returns false, and
 * drops everything, once a frame would take the queue past `maxBytes`; the
 * caller then closes the connection.
 */
function createBoundedQueue(maxBytes) {
  const frames = []
  let bytes = 0
  return {
    push(data) {
      bytes += frameByteLength(data)
      if (bytes > maxBytes) {
        frames.length = 0
        return false
      }
      frames.push(data)
      return true
    },
    drain(write) {
      for (const frame of frames) write(frame)
      frames.length = 0
      bytes = 0
    },
    get length() { return frames.length },
    get bytes() { return bytes },
  }
}

/**
 * Handle an incoming WebSocket connection.
 * Called by the unified server (start.js) or standalone wss.
 */
async function handleWsConnection(clientWs, req) {
  // ws emits 'error' on the client socket when a frame exceeds maxPayload (or
  // the peer misbehaves), and an EventEmitter with no 'error' listener turns
  // that into an uncaught exception. The route handlers below only attach
  // theirs after the session lookup has resolved, so this one covers the gap.
  clientWs.on('error', (err) => {
    console.error('[WS] Client socket error:', err && err.message ? err.message : err)
  })

  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`)

  // Normalize path: strip /api/internal prefix if present (for direct access without nginx)
  let pathname = url.pathname
  if (pathname.startsWith('/api/internal/')) {
    pathname = pathname.replace('/api/internal', '')
  }

  const pathParts = pathname.split('/')

  console.log(`[WS] New connection: ${url.pathname} -> ${pathname}`)

  // Route: /ws/shell/{sessionId}
  // The browser only ever sees a sessionId. We trade it for the actual
  // PVE termproxy parameters (including the apiToken) here, behind the
  // APP_SECRET-gated /api/internal/shell/consume endpoint.
  if (pathParts[1] === 'ws' && pathParts[2] === 'shell' && pathParts[3]) {
    const sessionId = pathParts[3]

    console.log(`[WS] Shell session: ${sessionId}`)

    let session
    try {
      const sessionRes = await fetch(`${INTERNAL_API_URL}/api/internal/shell/consume`, {
        method: 'POST',
        headers: internalHeaders(),
        body: JSON.stringify({ sessionId })
      })
      if (!sessionRes.ok) {
        const err = await sessionRes.text()
        console.error(`[WS] Shell session not found or expired: ${sessionId}`, err)
        clientWs.close(4001, 'Session not found or expired')
        return
      }
      session = await sessionRes.json()
    } catch (err) {
      console.error('[WS] Shell consume error:', err.message)
      clientWs.close(4004, 'Internal error')
      return
    }

    const { host, pvePort, port, ticket, node, user, apiToken, insecure } = session
    if (!host || !port || !ticket || !node) {
      console.error('[WS] Invalid shell session data:', redactSession(session))
      clientWs.close(4002, 'Invalid session data')
      return
    }

    // MOAVI: 국가용 ③ — Next 가 확인한 지문(tlsFingerprint)에 고정, 없으면 일반 CA 확인 (검증 끄기 없음)
    void insecure
    const rejectUnauthorized = true
    const pinAgent = moaviPinnedAgent(session.tlsFingerprint)

    console.log(`[WS] Shell connection to ${host}:${pvePort} (VNC port: ${port}, user: ${user}, tls_verify: ${rejectUnauthorized})`)

    try {
      const basePath = `/api2/json/nodes/${encodeURIComponent(node)}`
      const pveWsUrl = `wss://${host}:${pvePort}${basePath}/vncwebsocket?port=${port}&vncticket=${encodeURIComponent(ticket)}`

      console.log(`[WS] Connecting to Proxmox: ${pveWsUrl.replace(/vncticket=[^&]+/, 'vncticket=***')}`)

      const wsHeaders = {
        'Origin': `https://${host}:${pvePort}`
      }
      if (apiToken) {
        wsHeaders['Authorization'] = `PVEAPIToken=${apiToken}`
      }

      const pveWs = new WebSocket(pveWsUrl, ['binary'], {
        ...(pinAgent ? { agent: pinAgent } : { rejectUnauthorized }), // MOAVI: 국가용 ③
        headers: wsHeaders
      })

      // Proxmox termproxy handshake: send "user:ticket\n", wait for "OK"
      let authenticated = false

      pveWs.on('open', () => {
        console.log('[WS] Connected to Proxmox shell, sending auth handshake...')
        // Proxmox termproxy expects "user:ticket\n" as the first message
        // The ticket is bound to the full API token identity (user@realm!tokenname)
        const authUser = user || (apiToken ? apiToken.split('!')[0] : 'root@pam')
        pveWs.send(`${authUser}:${ticket}\n`)
      })

      pveWs.on('message', (data, isBinary) => {
        if (!authenticated) {
          // First message should be "OK" from Proxmox
          const text = Buffer.isBuffer(data) ? data.toString() :
                       data instanceof ArrayBuffer ? Buffer.from(data).toString() : String(data)
          if (text.startsWith('OK')) {
            authenticated = true
            console.log('[WS] Shell auth OK, session ready')
            return
          } else {
            console.error('[WS] Shell auth failed:', text)
            clientWs.close(4003, 'Proxmox auth failed')
            pveWs.close()
            return
          }
        }
        // After auth: relay data to client
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(data, { binary: isBinary })
        }
      })

      pveWs.on('close', (code, reason) => {
        console.log(`[WS] Proxmox shell closed: ${code} ${reason}`)
        if (clientWs.readyState === WebSocket.OPEN) {
          const safeCode = (code === 1000 || (code >= 3000 && code <= 4999)) ? code : 1000
          clientWs.close(safeCode, reason?.toString() || '')
        }
      })

      pveWs.on('error', (err) => {
        console.error('[WS] Proxmox shell error:', err.message)
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.close(4003, 'Proxmox connection error')
        }
      })

      // Relay client messages to Proxmox (only after auth)
      clientWs.on('message', (data, isBinary) => {
        if (pveWs.readyState === WebSocket.OPEN && authenticated) {
          pveWs.send(data, { binary: isBinary })
        }
      })

      clientWs.on('close', () => {
        console.log('[WS] Shell client disconnected')
        if (pveWs.readyState === WebSocket.OPEN) {
          pveWs.close()
        }
      })

      clientWs.on('error', (err) => {
        console.error('[WS] Shell client error:', err.message)
        if (pveWs.readyState === WebSocket.OPEN) {
          pveWs.close()
        }
      })

    } catch (err) {
      console.error('[WS] Shell error:', err)
      clientWs.close(4004, 'Internal error')
    }

    return
  }

  // Route: /ws/spice/{sessionId} - QEMU SPICE console (spice-html5).
  // spice-html5 opens one WS per channel; each WS maps to its own upstream:
  // TCP -> node:3128 -> HTTP CONNECT {proxyticket}:{tlsPort} -> TLS -> relay.
  if (pathParts[1] === 'ws' && pathParts[2] === 'spice' && pathParts[3]) {
    const sessionId = pathParts[3]
    console.log(`[WS] SPICE session: ${sessionId}`)

    // SPICE differs from VNC: the client (spice-html5) speaks FIRST, sending
    // its SpiceLinkMess the instant the WebSocket opens. Resolving the session
    // (the consume fetch below) is async, so if the 'message' listener were
    // attached only afterwards, that first frame would arrive during the await
    // with no listener and be dropped by ws — leaving the SPICE link half-open
    // and the console hanging forever. So wire up the client listeners and the
    // pre-upstream buffer BEFORE any await. Frames that arrive before the
    // upstream TLS tunnel is ready are queued and flushed once it connects.
    let upstream = null
    let upstreamReady = false
    let tcp = null
    const clientBuf = createBoundedQueue(SPICE_PREAUTH_BUFFER_MAX_BYTES)

    const closeAll = (code, reason) => {
      try { if (clientWs.readyState === WebSocket.OPEN) clientWs.close(code || 1000, reason || '') } catch {}
      try { upstream && upstream.destroy() } catch {}
      try { tcp && tcp.destroy() } catch {}
    }

    clientWs.on('message', (data) => {
      if (upstreamReady && upstream && upstream.writable) {
        upstream.write(data)
      } else if (!clientBuf.push(data)) {
        // Nothing has been authenticated yet (the session may not even have
        // resolved): a client flooding the queue at this point is not a
        // SPICE link handshake. 1009 is ws's own "message too big".
        console.error(`[WS] SPICE client sent more than ${SPICE_PREAUTH_BUFFER_MAX_BYTES} bytes before the upstream was ready; closing ${sessionId}`)
        closeAll(1009, 'Pre-auth buffer exceeded')
      }
    })
    clientWs.on('close', () => closeAll(1000, ''))
    clientWs.on('error', () => closeAll(1011, 'client error'))

    let session
    try {
      const r = await fetch(`${INTERNAL_API_URL}/api/internal/spice/consume`, {
        method: 'POST',
        headers: internalHeaders(),
        body: JSON.stringify({ sessionId }),
      })
      if (!r.ok) {
        const err = await r.text()
        console.error(`[WS] SPICE session not found/expired: ${sessionId}`, err)
        clientWs.close(4001, 'Session not found or expired')
        return
      }
      session = await r.json()
    } catch (err) {
      console.error('[WS] SPICE consume error:', err.message)
      clientWs.close(4004, 'Internal error')
      return
    }

    const { proxyticket, proxyHost, proxyPort, tlsPort, ca, hostSubject, insecure } = session
    if (!proxyticket || !proxyHost || !tlsPort) {
      console.error('[WS] Invalid SPICE session data:', redactSession(session))
      clientWs.close(4002, 'Invalid session data')
      return
    }

    // 1) Plain TCP to the spiceproxy daemon, then HTTP CONNECT.
    tcp = net.connect({ host: proxyHost, port: proxyPort })
    let connectAcked = false
    let connectBuf = ''

    tcp.on('connect', () => {
      // Proxmox's spiceproxy reads the connect string from the HOST HEADER
      // (verify_spice_connect_url($request->header('Host'))), NOT the CONNECT
      // request line. So the Host header MUST carry the proxyticket:tlsPort,
      // not the proxy host:3128 — otherwise it 401s "invalid ticket". A valid
      // ticket on any cluster node re-proxies to the VM's owning node.
      const target = `${proxyticket}:${tlsPort}`
      tcp.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`)
    })

    tcp.on('data', (chunk) => {
      if (connectAcked) return // shouldn't happen; tls owns the socket after upgrade
      connectBuf += chunk.toString('binary')
      const headerEnd = connectBuf.indexOf('\r\n\r\n')
      if (headerEnd === -1) return
      const statusLine = connectBuf.split('\r\n')[0]
      if (!/^HTTP\/1\.[01] 200/.test(statusLine)) {
        console.error('[WS] SPICE CONNECT rejected:', statusLine)
        closeAll(4003, 'CONNECT rejected')
        return
      }
      connectAcked = true
      // Any bytes after the header belong to TLS; net rarely delivers them
      // here for a fresh CONNECT, but guard anyway.
      const leftover = Buffer.from(connectBuf.slice(headerEnd + 4), 'binary')

      // 2) TLS over the established tunnel. Validate against host-subject;
      // never silently disable verification in production. A connection
      // flagged insecure (self-signed PVE certs) opts out of verification,
      // mirroring the VNC/shell relay; the flag is computed (not a literal
      // false) so it tracks the connection setting rather than hard-coding it.
      const verifyTls = true // MOAVI: 국가용 ③ — PVE 가 준 CA·host-subject 로 항상 확인
      void insecure
      const tlsOpts = { socket: tcp, servername: undefined, rejectUnauthorized: verifyTls }
      if (verifyTls) {
        if (!ca || !hostSubject) {
          console.error('[WS] SPICE TLS params missing; refusing to connect')
          closeAll(4003, 'TLS params missing')
          return
        }
        tlsOpts.ca = ca
        tlsOpts.checkServerIdentity = (_host, cert) => {
          // Proxmox host-subject is the expected certificate subject DN.
          const subj = cert && cert.subject
            ? Object.entries(cert.subject).map(([k, v]) => `${k}=${v}`).join(',')
            : ''
          // Compare on the CN at minimum; accept if host-subject CN matches.
          const wantCn = (hostSubject.match(/CN=([^,]+)/) || [])[1]
          const gotCn = cert && cert.subject ? cert.subject.CN : undefined
          if (wantCn && gotCn && wantCn === gotCn) return undefined
          return new Error(`SPICE host-subject mismatch (want ${hostSubject}, got ${subj})`)
        }
      }

      upstream = tls.connect(tlsOpts, () => {
        upstreamReady = true
        // Flush browser SPICE-link bytes buffered during the CONNECT + TLS
        // handshake; spice-html5 sends its link message the instant the WS
        // opens, so dropping these would stall the link and fail the console.
        console.log(`[WS] SPICE upstream TLS established for ${sessionId}, flushing ${clientBuf.length} queued frame(s)`)
        clientBuf.drain((m) => { try { upstream.write(m) } catch {} })
      })
      if (leftover.length) upstream.write(leftover)

      upstream.on('data', (d) => {
        if (clientWs.readyState === WebSocket.OPEN) clientWs.send(d, { binary: true })
      })
      upstream.on('close', () => closeAll(1000, ''))
      upstream.on('error', (e) => {
        console.error('[WS] SPICE upstream error:', e.message)
        closeAll(4003, 'Upstream error')
      })
    })

    tcp.on('error', (e) => {
      console.error('[WS] SPICE 3128 error:', e.message)
      closeAll(4003, '3128 unreachable')
    })

    return
  }

  // Route: /ws/console/{sessionId} - VM/CT console via session
  if (pathParts[1] === 'ws' && pathParts[2] === 'console' && pathParts[3]) {
    const sessionId = pathParts[3]

    console.log(`[WS] Console session: ${sessionId}`)

    try {
      // Récupérer les infos de session depuis l'API (internal call via localhost)
      const sessionRes = await fetch(`${INTERNAL_API_URL}/api/internal/console/consume`, {
        method: 'POST',
        headers: internalHeaders(),
        body: JSON.stringify({ sessionId })
      })

      if (!sessionRes.ok) {
        const err = await sessionRes.text()
        console.error(`[WS] Session not found or expired: ${sessionId}`, err)
        clientWs.close(4001, 'Session not found or expired')
        return
      }

      const session = await sessionRes.json()
      const { baseUrl, port, ticket, node, apiToken, insecure } = session

      if (!baseUrl || !port || !ticket) {
        console.error('[WS] Invalid session data:', redactSession(session))
        clientWs.close(4002, 'Invalid session data')
        return
      }

      // Construire l'URL WebSocket vers Proxmox
      const pveUrl = new URL(baseUrl)
      const wsProtocol = pveUrl.protocol === 'https:' ? 'wss:' : 'ws:'
      const pveWsUrl = `${wsProtocol}//${pveUrl.host}/api2/json/nodes/${encodeURIComponent(node)}/${session.type}/${session.vmid}/vncwebsocket?port=${port}&vncticket=${encodeURIComponent(ticket)}`

      // MOAVI: 국가용 ③ (VM 콘솔) — Next 가 확인한 지문(tlsFingerprint)에 고정, 없으면 일반 CA 확인 (검증 끄기 없음)
      void insecure
      const rejectUnauthorized = true
      const pinAgent = moaviPinnedAgent(session.tlsFingerprint)

      console.log(`[WS] Connecting to Proxmox: ${pveWsUrl.replace(/vncticket=[^&]+/, 'vncticket=***')} (tls_verify: ${rejectUnauthorized})`)

      // Headers d'authentification pour Proxmox
      const wsHeaders = {
        'Origin': baseUrl
      }

      // Ajouter le token API si disponible
      if (apiToken) {
        wsHeaders['Authorization'] = `PVEAPIToken=${apiToken}`
      }

      // Se connecter à Proxmox
      const pveWs = new WebSocket(pveWsUrl, ['binary'], {
        ...(pinAgent ? { agent: pinAgent } : { rejectUnauthorized }), // MOAVI: 국가용 ③ (VM 콘솔 연결)
        headers: wsHeaders
      })

      // Gérer la connexion Proxmox
      pveWs.on('open', () => {
        console.log(`[WS] Connected to Proxmox for session: ${sessionId}`)
      })

      pveWs.on('message', (data, isBinary) => {
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(data)
        }
      })

      pveWs.on('close', (code, reason) => {
        console.log(`[WS] Proxmox connection closed: ${code} ${reason}`)
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.close()
        }
      })

      pveWs.on('error', (err) => {
        console.error('[WS] Proxmox WebSocket error:', err.message)
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.close(4003, 'Proxmox connection error')
        }
      })

      // Relayer les messages du client vers Proxmox
      clientWs.on('message', (data, isBinary) => {
        if (pveWs.readyState === WebSocket.OPEN) {
          pveWs.send(data)
        }
      })

      clientWs.on('close', () => {
        console.log(`[WS] Client disconnected: ${sessionId}`)
        if (pveWs.readyState === WebSocket.OPEN) {
          pveWs.close()
        }
      })

      clientWs.on('error', (err) => {
        console.error('[WS] Client WebSocket error:', err.message)
        if (pveWs.readyState === WebSocket.OPEN) {
          pveWs.close()
        }
      })

    } catch (err) {
      console.error('[WS] Error:', err)
      clientWs.close(4004, 'Internal error')
    }

    return
  }

  // Route: /ws/vmconsole/{sessionId} — MOAVI VMware VM 콘솔 (ESXi WebMKS = 표준 VNC, 인증 단계 없음)
  // 세션 번호를 내부 경로로 ESXi 웹소켓 주소(티켓 포함)·인증서 지문과 바꾼 뒤 그대로 중계. 티켓은 브라우저로 나가지 않음
  if (pathParts[1] === 'ws' && pathParts[2] === 'vmconsole' && pathParts[3]) {
    relayVmwareConsole(clientWs, pathParts[3])
    return
  }

  // Route: /ws/kube/{sessionId} — MOAVI 쿠버네티스 파드 터미널
  if (pathParts[1] === 'ws' && pathParts[2] === 'kube' && pathParts[3]) {
    relayKubeShell(clientWs, pathParts[3])
    return
  }

  // Route inconnue
  console.error('[WS] Unknown route:', url.pathname)
  clientWs.close(4000, 'Invalid path')
}

/** 인증서 지문 비교용 — 대문자 16진수만 (vSphere 는 "AB:CD:…" SHA-1, 최근 버전은 SHA-256 일 수 있음) */
function normalizeThumbprint(s) {
  return String(s || '').replace(/[^0-9a-fA-F]/g, '').toUpperCase()
}

/** 티켓의 지문과 ESXi 가 내민 인증서가 같은지 (지문 길이로 SHA-1·SHA-256 구분) */
function certMatchesThumbprint(cert, thumbprint) {
  const want = normalizeThumbprint(thumbprint)
  if (!want || !cert) return false
  const got = normalizeThumbprint(want.length > 40 ? cert.fingerprint256 : cert.fingerprint)
  return got.length > 0 && got === want
}

/** MOAVI VMware 콘솔 중계 — 브라우저(noVNC) ⇄ MOAVI ⇄ ESXi wss://<호스트>/ticket/<티켓> */
async function relayVmwareConsole(clientWs, sessionId) {
  let session
  try {
    const r = await fetch(`${INTERNAL_API_URL}/api/internal/vmconsole/consume`, {
      method: 'POST',
      headers: internalHeaders(),
      body: JSON.stringify({ sessionId }),
    })
    if (!r.ok) {
      console.error(`[WS] VMware console session not found or expired: ${sessionId}`)
      clientWs.close(4001, 'Session not found or expired')
      return
    }
    session = await r.json()
  } catch (err) {
    console.error('[WS] VMware console consume error:', err.message)
    clientWs.close(4004, 'Internal error')
    return
  }

  const { wsUrl, thumbprint, insecure } = session || {}
  let target
  try { target = new URL(wsUrl) } catch { target = null }
  if (!target || target.protocol !== 'wss:') {
    console.error('[WS] Invalid VMware console session')
    clientWs.close(4002, 'Invalid session data')
    return
  }

  // 지문이 있으면 그 인증서로 고정 확인 (ESXi 자체 서명 인증서도 안전하게), 없으면 연결 설정(인증서 확인 안 함)을 따름
  // MOAVI: 국가용 ③ — 티켓의 지문(vCenter 가 알려 줌)이나 Next 가 확인한 지문에 고정, 확인이 끝난 뒤에만 티켓 주소로 요청
  const pinFp = normalizeThumbprint(thumbprint) || normalizeThumbprint(session.tlsFingerprint)
  const pinned = false
  const rejectUnauthorized = true
  void insecure
  console.log(`[WS] VMware console → ${target.host} (pinned: ${pinned}, tls_verify: ${rejectUnauthorized})`)

  const esx = new WebSocket(wsUrl, ['binary'], {
    ...(pinFp ? { agent: moaviPinnedAgent(pinFp) } : { rejectUnauthorized }), // MOAVI: 국가용 ③
    headers: { Origin: `https://${target.host}` },
  })
  let trusted = !pinned

  esx.on('upgrade', (res) => {
    if (!pinned) return
    const cert = res.socket && typeof res.socket.getPeerCertificate === 'function' ? res.socket.getPeerCertificate() : null
    if (certMatchesThumbprint(cert, thumbprint)) {
      trusted = true
    } else {
      console.error(`[WS] VMware console: certificate of ${target.host} does not match the ticket thumbprint`)
      esx.terminate()
      if (clientWs.readyState === WebSocket.OPEN) clientWs.close(4003, 'ESXi certificate mismatch')
    }
  })

  esx.on('message', (data) => {
    if (trusted && clientWs.readyState === WebSocket.OPEN) clientWs.send(data)
  })
  esx.on('close', (code) => {
    console.log(`[WS] VMware console closed by ESXi: ${code}`)
    if (clientWs.readyState === WebSocket.OPEN) clientWs.close()
  })
  esx.on('error', (err) => {
    // 연결 실패는 message 가 비는 경우가 있어(AggregateError 등) 코드·주소까지
    const detail = [err && err.code, err && err.message, err && err.errors && err.errors.map(e => e.code || e.message).join(',')].filter(Boolean).join(' ')
    console.error(`[WS] VMware console ESXi error (${target.host}):`, detail || String(err))
    if (clientWs.readyState === WebSocket.OPEN) clientWs.close(4003, 'ESXi connection error')
  })

  clientWs.on('message', (data) => {
    if (trusted && esx.readyState === WebSocket.OPEN) esx.send(data)
  })
  clientWs.on('close', () => {
    if (esx.readyState === WebSocket.OPEN || esx.readyState === WebSocket.CONNECTING) esx.terminate()
  })
}

/** MOAVI 쿠버네티스 파드 터미널 — 브라우저(xterm) ⇄ MOAVI ⇄ 클러스터 exec. 접속 정보는 브라우저로 나가지 않음
 *  클러스터 쪽은 첫 바이트가 통로 번호 (0 입력, 1 출력, 2 오류, 3 결과, 4 창 크기). 브라우저는 입력을 바이너리, 창 크기를 글자(JSON)로 보냄 */
async function relayKubeShell(clientWs, sessionId) {
  const waiting = [] // 클러스터에 붙기 전에 온 입력 (창 크기 등) — 조금만 모아 둠
  let pod = null
  const forward = (data, isBinary) => {
    if (isBinary) return pod.send(Buffer.concat([Buffer.from([0]), Buffer.from(data)]))
    let size
    try { size = JSON.parse(data.toString()).resize } catch { return }
    const ok = n => Number.isInteger(n) && n > 0 && n < 2000
    if (size && ok(size.cols) && ok(size.rows)) pod.send(Buffer.concat([Buffer.from([4]), Buffer.from(JSON.stringify({ Width: size.cols, Height: size.rows }))]))
  }
  clientWs.on('message', (data, isBinary) => {
    if (pod && pod.readyState === WebSocket.OPEN) forward(data, isBinary)
    else if (waiting.length < 64 && frameByteLength(data) < 4096) waiting.push([data, isBinary])
  })
  clientWs.on('close', () => { if (pod && pod.readyState <= WebSocket.OPEN) pod.terminate() })

  let session
  try {
    const r = await fetch(`${INTERNAL_API_URL}/api/internal/kube/consume`, { method: 'POST', headers: internalHeaders(), body: JSON.stringify({ sessionId }) })
    if (!r.ok) return clientWs.close(4001, 'Session not found or expired')
    session = await r.json()
  } catch (err) {
    console.error('[WS] Kubernetes consume error:', err.message)
    return clientWs.close(4004, 'Internal error')
  }
  if (clientWs.readyState !== WebSocket.OPEN) return
  if (!String(session.url).startsWith('wss://')) return clientWs.close(4002, 'Invalid session data')

  pod = new WebSocket(session.url, session.protocols, { ca: session.ca, cert: session.cert, key: session.key, servername: session.servername, headers: session.headers, rejectUnauthorized: true, handshakeTimeout: 10000 })
  const end = (code, reason) => { if (clientWs.readyState === WebSocket.OPEN) clientWs.close(code, reason) }
  pod.on('open', () => { for (const [d, b] of waiting.splice(0)) forward(d, b) })
  pod.on('message', data => {
    if (clientWs.readyState !== WebSocket.OPEN || !data.length) return
    if (data[0] === 1 || data[0] === 2) clientWs.send(data.subarray(1), { binary: true })
    else if (data[0] === 3) end(1000, 'Shell ended')
  })
  pod.on('close', () => end(1000, 'Shell ended'))
  pod.on('error', err => {
    console.error('[WS] Kubernetes shell error:', err.code || err.message)
    end(4003, 'Cluster connection error')
  })
}

// Export for use by start.js; the guards are exported for their unit tests.
module.exports = {
  handleWsConnection,
  certMatchesThumbprint,
  WS_MAX_PAYLOAD_BYTES,
  SPICE_PREAUTH_BUFFER_MAX_BYTES,
  redactSession,
  frameByteLength,
  createBoundedQueue,
}

// Standalone mode (for debugging): node ws-proxy.js
if (require.main === module) {
  const http = require('http')
  const { WebSocketServer } = require('ws')

  const PORT = process.env.WS_PORT || 3001

  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain' })
    res.end('WebSocket Proxy for noVNC/xterm.js (standalone debug mode)\n')
  })

  const wss = new WebSocketServer({ server, maxPayload: WS_MAX_PAYLOAD_BYTES })
  wss.on('connection', handleWsConnection)

  server.listen(PORT, () => {
    console.log(`[WS] Standalone proxy listening on port ${PORT}`)
  })
}
