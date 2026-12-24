// MOAVI 메일 보내기 — 설정 > 알림 > 메일 의 SMTP·기본 받는 사람으로, 엔진(orchestrator)이 보냄
//  쓰는 곳: 하드웨어(BMC)·VM 상태·네트워크 이상·복제·사이트 복구 훈련·감사 저장 공간·로그인 잠금·쿠버네티스 장애 알림 메일
//  · readMailSettings: 상태 확인용 (켜짐·SMTP 서버·기본 받는 사람). 엔진은 SMTP 비밀번호를 가려서 주므로 여기서는 비밀번호를 쓰지 않음
//  · sendMoaviMail: 엔진의 POST /notifications/mail — 엔진이 저장된 비밀번호로 기본 받는 사람에게 보냄 (비밀번호는 엔진 밖으로 나가지 않음)
//  · 2026-12-24: 화면 서버가 직접 SMTP 로 보내던 것과 하드웨어 탭에 따로 넣던 SMTP 비밀번호를 없앰 — 메일 설정은 메일 탭 하나
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/mail/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { bi } from "@/lib/moavi/i18n"

export type SmtpConfig = {
  host: string
  port: number
  user: string
  password: string
  from: string
  fromName: string
  useTLS: boolean // 465 같은 처음부터 TLS
  useSTARTTLS: boolean
  skipVerify: boolean
}

export type MailSettings = {
  available: boolean // 백엔드(orchestrator)에서 설정을 읽었는지
  enabled: boolean // 설정 > 알림 의 메일 알림 켜짐
  alertsEnabled: boolean // 설정 > 알림 의 '알림' 분류 켜짐
  recipients: string[]
  smtp: SmtpConfig | null
  error?: string
}

function splitRecipients(list: any): string[] {
  return (Array.isArray(list) ? list : [list]).flatMap(x => String(x ?? "").split(/[,;\r\n]+/)).map(x => x.trim()).filter(Boolean)
}

/** 설정 > 알림 의 SMTP·받는 사람 (엔진에서 읽음, 비밀번호 없음) */
export async function readMailSettings(): Promise<MailSettings> {
  if (!process.env.ORCHESTRATOR_URL) {
    return { available: false, enabled: false, alertsEnabled: false, recipients: [], smtp: null, error: "orchestrator" }
  }
  try {
    const { orchestratorFetch } = await import("@/lib/orchestrator")
    const d: any = await orchestratorFetch("/notifications/settings")
    const e = d?.email || {}
    const smtp: SmtpConfig | null = e.smtp_host
      ? {
          host: String(e.smtp_host),
          port: Number(e.smtp_port) || (e.use_tls ? 465 : 587),
          user: String(e.smtp_user || ""),
          password: "", // 엔진이 가려서 줌 — 보낼 때는 엔진이 저장값을 씀
          from: String(e.smtp_from || e.smtp_user || ""),
          fromName: String(e.smtp_from_name || "") === "Prox" + "Center" || !e.smtp_from_name ? "MOAVI" : String(e.smtp_from_name),
          useTLS: !!e.use_tls,
          useSTARTTLS: e.use_starttls !== false,
          skipVerify: !!e.skip_verify,
        }
      : null
    return {
      available: true,
      enabled: !!e.enabled,
      alertsEnabled: d?.enable_alerts !== false,
      recipients: splitRecipients(e.default_recipients),
      smtp,
    }
  } catch (err: any) {
    return { available: false, enabled: false, alertsEnabled: false, recipients: [], smtp: null, error: String(err?.message || err).slice(0, 200) }
  }
}

/** MOAVI 기능 알림 메일 한 통 — 엔진이 메일 탭의 기본 받는 사람에게 보냄. 보낸 받는 사람 수 (꺼져 있거나 받는 사람이 없으면 0) */
export async function sendMoaviMail(subject: string, html: string, text: string): Promise<number> {
  if (!process.env.ORCHESTRATOR_URL) throw bi("알림 설정(엔진)을 읽지 못했습니다", "Could not reach the notification settings (engine)")
  const { orchestratorFetch } = await import("@/lib/orchestrator")
  const r: any = await orchestratorFetch("/notifications/mail", { method: "POST", body: { subject, html, text }, timeout: 90_000 })
  return Number(r?.sent) || 0
}
