// MOAVI 국가용 ③ — 노드에서 도는 도구(curl·VDDK)에 넘길 서버 인증서를 MOAVI 가 먼저 확인
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/peertls/ 로 복사합니다. 수정은 moavi/overlay 에서.
//
//  노드의 curl·nbdkit-vddk 는 MOAVI 의 고정 지문 표를 모르므로, MOAVI 가 확인한 인증서의 공개키(curl pinnedpubkey)
//  ·SHA-1 지문(VDDK thumbprint)을 넘겨 노드도 같은 인증서에만 붙게 함. 확인 순서:
//   1) vCenter 가 알려 주는 그 VM 의 ESXi 호스트 지문(HostSystem summary.config.sslThumbprint) — 확인된 vCenter 연결로 받은 값
//   2) 등록한 연결 주소에 고정한 인증서와 같은 인증서 (같은 ESXi 를 IP 로 부를 때 등)
//   국가용 모드에서는 3)만 (SHA-1 지문으로 확인하지 않고, 관리자가 확인한 인증서만)
//   3) 공인·등록 CA 또는 그 주소에 고정한 지문 (verifiedCert)

import { nationalMode } from "@/lib/moavi/national/mode"
import { decodeXmlText, soapRequest, type SoapSession } from "@/lib/vmware/soap"

import { getPin, probeCertificate, targetOfUrl, TlsTrustError, verifiedCert, type CertInfo } from "./trust"

const ENV = (inner: string) => `<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:urn="urn:vim25"><soapenv:Body>${inner}</soapenv:Body></soapenv:Envelope>`
const MOR = /^[A-Za-z0-9_.:-]{1,80}$/

export function sha1Hex(s: string): string {
  return s.replace(/[^0-9a-fA-F]/g, "").toUpperCase()
}

async function prop(session: SoapSession, type: string, mor: string, path: string): Promise<string> {
  if (!MOR.test(mor)) return ""
  const res = await soapRequest(session.baseUrl, ENV(`<urn:RetrievePropertiesEx><urn:_this type="PropertyCollector">${session.propertyCollector}</urn:_this><urn:specSet><urn:propSet><urn:type>${type}</urn:type><urn:pathSet>${path}</urn:pathSet></urn:propSet><urn:objectSet><urn:obj type="${type}">${mor}</urn:obj><urn:skip>false</urn:skip></urn:objectSet></urn:specSet><urn:options/></urn:RetrievePropertiesEx>`), session.cookie, session.insecureTLS)
  const m = /<propSet>\s*<name>[^<]*<\/name>\s*<val[^>]*>([^<]*)<\/val>/.exec(res.text)
  return m ? decodeXmlText(m[1].trim()) : ""
}

/** 그 VM 이 도는 ESXi 호스트의 SHA-1 지문 (vCenter 가 관리하는 호스트만, 없으면 "") */
export async function vmHostThumbprint(session: SoapSession, vmMor: string): Promise<string> {
  try {
    const host = await prop(session, "VirtualMachine", vmMor, "runtime.host")
    if (!host) return ""
    return sha1Hex(await prop(session, "HostSystem", host, "summary.config.sslThumbprint"))
  } catch {
    return ""
  }
}

/**
 * host:port 가 보내는 인증서를 확인해 돌려줌. 확인할 수 없으면 TlsTrustError
 *  session·vmMor: vSphere 소스 (vCenter 가 알려 주는 호스트 지문, 등록 주소의 고정 인증서로도 확인)
 */
export async function trustedPeerCert(args: {
  host: string; port: number; connectionId?: string | null; label?: string | null
  session?: SoapSession | null; vmMor?: string | null
}): Promise<CertInfo> {
  if (args.session && !(await nationalMode())) {
    const probe = await probeCertificate({ host: args.host, port: args.port }).catch(() => null)
    if (probe) {
      if (probe.caVerified) return probe.cert
      const tp = args.vmMor ? await vmHostThumbprint(args.session, args.vmMor) : ""
      if (tp && tp === sha1Hex(probe.cert.sha1)) return probe.cert
      try {
        const reg = targetOfUrl(args.session.baseUrl, 443)
        const pin = await getPin(reg.host, reg.port)
        if (pin?.fingerprint && pin.fingerprint === probe.cert.fingerprint) return probe.cert
      } catch {}
    }
  }
  try {
    return await verifiedCert({ host: args.host, port: args.port, connectionId: args.connectionId ?? null, label: args.label ?? null })
  } catch (e: any) {
    if (e instanceof TlsTrustError) throw e
    throw new TlsTrustError(`${args.host}:${args.port} 의 인증서를 확인하지 못했습니다: ${e?.message ?? e}`, { host: args.host, port: args.port })
  }
}

/** curl 설정 파일 줄: 노드의 curl 이 MOAVI 가 확인한 공개키에만 붙음 (자체 서명이어도 CA 확인은 끄고 키 고정은 지킴) */
export function curlPinLines(cert: CertInfo): string[] {
  return ["insecure", `pinnedpubkey = "sha256//${cert.spki}"`]
}

/** URL 의 서버를 확인하고 curl 설정 줄을 돌려줌 */
export async function curlTrustLines(url: string, opts: { connectionId?: string | null; session?: SoapSession | null; vmMor?: string | null; defaultPort?: number } = {}): Promise<string[]> {
  const { host, port } = targetOfUrl(url, opts.defaultPort ?? 443)
  return curlPinLines(await trustedPeerCert({ host, port, connectionId: opts.connectionId, session: opts.session, vmMor: opts.vmMor }))
}

/** 노드가 읽어 온 VDDK thumbprint 가 MOAVI 가 확인한 인증서와 같은지 확인 (다르면 TlsTrustError) */
export async function assertVddkThumbprint(args: { host: string; port?: number; thumbprint: string; connectionId?: string | null; session?: SoapSession | null; vmMor?: string | null }): Promise<void> {
  const port = args.port ?? 443
  const cert = await trustedPeerCert({ host: args.host, port, connectionId: args.connectionId, session: args.session, vmMor: args.vmMor })
  if (sha1Hex(cert.sha1) !== sha1Hex(args.thumbprint)) {
    throw new TlsTrustError(`${args.host}:${port} 가 Proxmox 노드에 보인 인증서(${args.thumbprint})가 MOAVI 가 확인한 인증서와 다릅니다 — 중간에 다른 서버가 끼어들었을 수 있어 복사를 멈춥니다`, { host: args.host, port })
  }
}
