// MOAVI 이상 트래픽 — 탐지마다 '막을지' 권고 (화면·알림 메일이 같이 씀, 시험 대상)
//  block    차단 권함        — 그대로 두면 피해가 날 수 있고 정상일 가능성이 낮음
//  restrict 출처 제한 권함   — 서비스는 필요하지만 아무 곳에서나 열려 있으면 안 됨 (관리자 IP 만 허용)
//  review   확인 후 판단     — 예정된 작업(백업·배포·업데이트)일 수 있음. 아니면 막음
//  watch    차단 불필요      — 지켜보기 · 서비스 상태 확인
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/traffic/ 로 복사합니다. 수정은 moavi/overlay 에서.

import type { Anomaly } from './anomalyModel'

export type Verdict = 'block' | 'restrict' | 'review' | 'watch'
export type Advice = { verdict: Verdict; title: string; reasons: string[]; /** 화면의 버튼 — 그 이상에 바로 쓸 수 있는 조치 */ action: 'block' | 'isolate' | 'restrict' | null }

const GB = 1024 ** 3
const MB = 1024 ** 2
const size = (b: number) => (b >= GB ? `${(b / GB).toFixed(1)} GiB` : `${Math.round(b / MB)} MiB`)
const times = (r?: number) => (r === undefined ? '' : r === Infinity ? '' : `${r >= 10 ? Math.round(r) : r.toFixed(1)}`)

/** 인터넷(바깥)에 열려 있으면 안 되는 서비스 — 보이면 차단 */
const NEVER_OPEN = new Set(['Telnet', 'FTP', 'SMB', 'NetBIOS', 'RPC', 'Redis', 'Elasticsearch', 'MongoDB', 'MSSQL', 'MySQL', 'PostgreSQL', 'VNC'])
/** 관리용 — 막기보다 출처 제한 */
const ADMIN = new Set(['SSH', 'RDP'])
/** 대량으로 나가면 더 의심스러운 전송 방식 (웹이 아닌 파일 전송·원격 접속) */
const BULK_RISKY = new Set(['SSH', 'FTP', 'SMB', 'RDP', 'Telnet'])

const TITLE: Record<Verdict, { ko: string; en: string }> = {
  block: { ko: '차단 권함', en: 'Block recommended' },
  restrict: { ko: '출처 제한 권함', en: 'Restrict the source' },
  review: { ko: '확인 후 판단', en: 'Check, then decide' },
  watch: { ko: '차단 불필요 · 지켜보기', en: 'No block needed · watch' },
}

export function adviceOf(a: Anomaly, ko = true): Advice {
  const t = (k: string, e: string) => (ko ? k : e)
  const mk = (verdict: Verdict, reasons: string[], action: Advice['action']): Advice => ({ verdict, title: TITLE[verdict][ko ? 'ko' : 'en'], reasons, action })
  const svc = a.service ?? ''
  switch (a.kind) {
    case 'exfil': {
      const bytes = a.bytes ?? 0
      const r: string[] = []
      if (a.isNew) r.push(t(`지난 7일 동안 한 번도 보낸 적 없는 바깥 주소(${a.target})입니다`, `The outside address ${a.target} was never contacted in the last 7 days`))
      else r.push(t(`평소에도 보내던 주소(${a.target})지만 양이 평소의 ${times(a.ratio)}배입니다`, `A known address (${a.target}), but ${times(a.ratio)}× the usual volume`))
      r.push(t(`이 기간에 ${size(bytes)} 를 보냈습니다${svc ? ` (${svc})` : ''}`, `${size(bytes)} sent in this window${svc ? ` (${svc})` : ''}`))
      if (BULK_RISKY.has(svc)) r.push(t(`${svc} 로 바깥에 대량 전송하는 것은 업무에서 드뭅니다`, `Bulk transfer to the outside over ${svc} is unusual`))
      if (a.isNew) {
        r.push(t('백업·업데이트처럼 예정된 전송이 아니면 이 주소로 나가는 것을 막으세요. 예정된 것이면 \'정상으로 표시\'', 'Unless it is a planned transfer (backup, update), block traffic to this address. If planned, mark it as normal'))
        return mk('block', r, 'block')
      }
      r.push(t('백업·배치 시간인지 확인하세요. 아니면 막기, 맞으면 \'정상으로 표시\'', 'Check whether a backup or batch job runs now. If not, block it; if so, mark it as normal'))
      return mk(BULK_RISKY.has(svc) || bytes >= 10 * GB ? 'block' : 'review', r, 'block')
    }
    case 'scan': {
      const n = a.targets ?? a.count ?? 0
      if (a.external) {
        return mk('block', [
          t(`바깥 주소 ${a.srcIp ?? a.who} 가 이 기간에 대상 ${n}곳(또는 여러 포트)에 접속했습니다`, `Outside address ${a.srcIp ?? a.who} reached ${n} targets (or many ports) in this window`),
          t('취약한 서비스를 찾는 탐색일 가능성이 큽니다', 'This is most likely probing for vulnerable services'),
          t('데이터센터 방화벽의 차단 IP 세트에 이 주소를 넣으세요', 'Add this address to a block IP set in the datacenter firewall'),
        ], 'block')
      }
      const many = n >= 50
      return mk(many ? 'block' : 'review', [
        t(`내부 VM ${a.who} 가 대상 ${n}곳(또는 여러 포트)에 접속했습니다`, `Internal VM ${a.who} reached ${n} targets (or many ports)`),
        t('감시·백업·취약점 점검 서버라면 정상입니다. 아니면 악성코드 감염이나 잘못된 설정일 수 있습니다', 'Normal for a monitoring, backup or scanner server; otherwise possibly malware or a misconfiguration'),
        many
          ? t('대상이 아주 많습니다 — 원인을 찾을 때까지 이 VM 을 격리(마이크로세그멘테이션 차단)하세요', 'Very many targets — isolate this VM (micro-segmentation enforce) until the cause is known')
          : t('역할을 확인하세요. 모르는 VM 이면 격리, 알면 \'정상으로 표시\'', 'Check its role. Isolate it if unknown, mark it as normal if expected'),
      ], 'isolate')
    }
    case 'risky': {
      const n = a.count ?? 0
      if (ADMIN.has(svc)) {
        return mk('restrict', [
          t(`바깥 ${n}곳에서 ${a.who} 의 ${svc} 로 접속했습니다`, `${n} outside sources reached ${svc} on ${a.who}`),
          t(`${svc} 는 관리용이라 필요할 수 있지만, 인터넷 어디서나 열려 있으면 무차별 대입 공격 대상이 됩니다`, `${svc} is for administration and may be needed, but open to everyone it invites brute-force attacks`),
          t('관리자·VPN 주소만 허용하고 나머지는 막으세요', 'Allow only admin or VPN addresses and block the rest'),
        ], 'restrict')
      }
      return mk(NEVER_OPEN.has(svc) ? 'block' : 'review', [
        t(`바깥 ${n}곳에서 ${a.who} 의 ${svc} 로 접속했습니다`, `${n} outside sources reached ${svc} on ${a.who}`),
        NEVER_OPEN.has(svc)
          ? t(`${svc} 는 인터넷에 직접 열어 두면 안 되는 서비스입니다 (데이터 노출·랜섬웨어 경로)`, `${svc} should never be open to the Internet (data exposure, ransomware entry point)`)
          : t('외부에 열 필요가 있는 서비스인지 확인하세요', 'Check whether this service must be reachable from outside'),
        t('들어오는 접속을 막거나, 꼭 필요하면 허용할 주소만 남기세요', 'Block inbound access, or keep only the addresses that need it'),
      ], 'block')
    }
    case 'spike':
      return mk(a.level === 'danger' ? 'review' : 'watch', [
        t(`평소의 ${times(a.ratio) || '여러'}배를 보냈습니다 (${size(a.bytes ?? 0)})`, `Sent ${times(a.ratio) || 'many'}× the usual (${size(a.bytes ?? 0)})`),
        t('백업·배포·업데이트·배치 작업 시간이면 정상입니다', 'Normal during backups, deployments, updates or batch jobs'),
        a.level === 'danger'
          ? t('예정된 작업이 아니면 \'주로 어디로\' 에서 바깥 주소로 가는지 보고, 그렇다면 그 주소를 막으세요', 'If nothing was planned, check where it goes; block the destination if it is outside')
          : t('막을 일은 아닙니다. 계속되면 확인하세요', 'Nothing to block; check if it keeps going'),
      ], null)
    case 'drop':
      return mk('watch', [
        t('평소보다 갑자기 크게 줄었습니다', 'Traffic dropped sharply below the usual'),
        t('서비스가 멈췄거나 VM·네트워크에 문제가 있을 수 있습니다 — VM 과 서비스 상태를 확인하세요 (막을 대상 아님)', 'The service may have stopped, or the VM or network has a problem — check them (nothing to block)'),
      ], null)
    case 'new':
    default:
      return mk('watch', [
        t(`지난 7일 동안 없던 연결 ${a.count ?? 0}개가 생겼습니다`, `${a.count ?? 0} links unseen for 7 days appeared`),
        t('새로 배포·설정한 것이면 정상입니다. 모르는 연결이면 흐름 지도에서 어디서 어디로인지 확인하세요', 'Normal after a new deployment; otherwise check them on the flow map'),
      ], null)
  }
}
