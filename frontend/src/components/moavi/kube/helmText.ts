// MOAVI 쿠버네티스 앱 설치 — 오류와 주의를 할 일로 바꿔 말하기
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import type { Warn } from '@/lib/moavi/kube/helm/plan'

type T = (ko: string, en: string) => string

/** detail: 클러스터나 helm 이 한 말을 함께 보여 줄지 */
export function helmError(code: string, t: T): { text: string; detail: boolean } | null {
  const m: Record<string, [string, string, boolean?]> = {
    address: ['https:// 나 oci:// 로 시작하는 주소를 적으세요.', 'Give an address that starts with https:// or oci://.'],
    https: ['저장소가 암호화되지 않은 주소로 넘기려고 해서 멈췄습니다.', 'The repository sent us to an address without encryption, so we stopped.'],
    notRepo: ['Helm 저장소가 아니거나 열 수 없습니다. 주소를 확인하세요.', 'This is not a Helm repository, or it cannot be opened.', true],
    unreachable: ['저장소에 연결할 수 없습니다. MOAVI 서버가 인터넷에 나갈 수 없으면 차트 파일을 올려 설치하세요.', 'The repository cannot be reached. If the MOAVI server has no internet access, upload the chart file.', true],
    login: ["로그인이 필요한 저장소입니다. 앱 설치의 '저장소 주소'에서 계정을 저장한 뒤 다시 하세요.", "This repository needs a login. Save one under 'Repository' in the app installer, then try again."],
    badLogin: ['저장소가 로그인을 거부했습니다. 사용자 이름과 비밀번호(토큰)를 확인하세요.', 'The repository refused the login. Check the user name and the password or token.'],
    ca: ['인증 기관 인증서(PEM)를 읽을 수 없습니다.', 'The CA certificate (PEM) cannot be read.'], repoTwice: ['같은 이름이나 주소의 저장소가 있습니다.', 'A repository with this name or address exists.'], repoLimit: ['저장소는 50개까지 저장할 수 있습니다.', 'Up to 50 repositories can be saved.'],
    noChart: ['저장소에 이 차트가 없습니다.', 'The repository has no such chart.', true], noVersion: ['이 버전을 받을 수 없습니다.', 'This version cannot be fetched.', true],
    notChart: ['Helm 차트 파일(.tgz)이 아닙니다.', 'This is not a Helm chart file (.tgz).'], tooLarge: ['파일이 너무 큽니다 (차트는 5MB 까지).', 'The file is too large (charts up to 5 MB).'],
    digest: ['받은 파일이 저장소가 적어 둔 해시와 다릅니다. 설치하지 않았습니다.', 'The file does not match the checksum of the repository. Nothing was installed.'],
    changed: ['미리 본 뒤에 차트가 바뀌었습니다. 다시 미리 보세요.', 'The chart changed after the preview. Preview it again.'],
    crowded: ['다른 설치가 여러 개 진행 중입니다. 잠시 뒤에 다시 하세요.', 'Several installations are running. Try again in a moment.'],
    busy: ['이 앱은 지금 설치하거나 바꾸는 중입니다.', 'This app is being installed or changed right now.'],
    exists: ['같은 네임스페이스에 같은 이름의 앱이 이미 있습니다. 이름을 바꾸세요.', 'An app with this name exists in the namespace. Use another name.'],
    noRelease: ['설치된 앱을 찾을 수 없습니다.', 'The app is not installed.'], otherChart: ['설치된 앱과 다른 차트입니다.', 'This is a different chart than the one installed.', true],
    owned: ['같은 이름의 자원이 이미 있고 이 앱의 것이 아닙니다. 다른 방법으로 이미 설치돼 있는지 확인하세요.', 'A resource with this name exists and belongs to something else. Check whether it is already installed in another way.', true],
    schema: ['설정값이 이 차트의 규칙과 맞지 않습니다.', 'The values do not fit the rules of the chart.', true], values: ['설정값(YAML)을 읽을 수 없습니다.', 'The values (YAML) cannot be read.', true],
    masked: ["'••••••' 로 가려진 값이 새 자리에 있습니다. 실제 값을 적으세요.", "A value hidden as '••••••' is in a new place. Type the real value."],
    kubeVersion: ['이 차트는 지금 쿠버네티스 버전을 지원하지 않습니다.', 'The chart does not support this Kubernetes version.', true], noKind: ['클러스터가 모르는 종류의 자원이 있습니다. 먼저 설치해야 하는 앱이 있는지 확인하세요.', 'The cluster does not know one of the kinds. Another app may have to be installed first.', true],
    dependencies: ['함께 필요한 차트가 파일 안에 없습니다.', 'Charts it depends on are missing from the file.', true], forbidden: ['이 클러스터 접속 정보에 권한이 모자랍니다.', 'The credentials of this cluster lack a permission.', true],
    blocked: ['이 클러스터 주소는 쓸 수 없습니다.', 'This cluster address is not allowed.'], timeout: ['시간 안에 끝나지 않았습니다. 앱의 상태를 확인하세요.', 'It did not finish in time. Check the state of the app.', true],
    notInstalled: ['이 MOAVI 서버에 Helm 이 없습니다. 1.2.x 최신 화면 이미지로 올려 주세요.', 'This MOAVI server has no Helm. Update the UI image.'], unreadable: ['설치 기록을 읽을 수 없습니다.', 'The release record cannot be read.'],
    gitops: ['Git 으로 맞추는 앱입니다. 여기서 바꿔도 되돌아가므로 Git 에서 바꾸세요.', 'This app is kept in line with Git. Change it there.'],
    system: ['쿠버네티스 배포판이 관리하는 앱이라 여기서는 바꾸지 않습니다.', 'This app is managed by the Kubernetes distribution and is not changed here.'], setBusy: ['이 클러스터에 앱을 설치하는 중입니다. 끝난 뒤에 하세요.', 'Apps are being installed on this cluster. Wait until it is done.'], noRun: ['이어서 할 설치가 없습니다.', 'There is no installation to continue.'],
    unanswered: ['채우지 않은 값이 있습니다.', 'A value has not been filled in.', true], needed: ['먼저 있어야 하는 앱을 설치하지 못해 건너뛰었습니다.', 'Skipped, because an app it needs could not be installed.', true],
    readOnly: ['조회 전용 클러스터입니다.', 'This cluster is view only.'], takenOver: ['설치가 중단되었습니다.', 'The installation was stopped.'],
    failed: ['Helm 이 실패했습니다.', 'Helm failed.', true],
  }
  const x = m[code]

  return x ? { text: t(x[0], x[1]), detail: !!x[2] } : null
}

export const warnText = (code: Warn, t: T): string => ({
  'cluster-admin': t('클러스터의 모든 것을 바꿀 수 있는 권한을 받습니다', 'Gets full rights over the cluster'), 'wildcard-role': t('모든 자원에 대한 권한을 만듭니다', 'Creates rights over every resource'),
  privileged: t('노드를 마음대로 다룰 수 있는 컨테이너입니다', 'Runs a container with full control of the node'), 'host-namespace': t('노드의 네트워크나 프로세스를 함께 씁니다', 'Shares the network or processes of the node'),
  'host-path': t('노드의 폴더를 읽거나 씁니다', 'Reads or writes folders of the node'), 'dangerous-capability': t('노드에 영향을 주는 권한을 씁니다', 'Uses capabilities that affect the node'),
  webhook: t('이 앱이 멈추면 다른 앱의 배포도 막힐 수 있습니다', 'If this app stops, it can block other deployments'),
}[code])

export const releaseState = (s: string, t: T): [level: string, text: string] => (({
  deployed: ['ok', t('설치됨', 'Installed')], failed: ['bad', t('실패', 'Failed')], superseded: ['idle', t('지난 개정', 'Superseded')], uninstalling: ['warn', t('삭제 중', 'Uninstalling')], uninstalled: ['idle', t('삭제됨', 'Uninstalled')],
  'pending-install': ['warn', t('설치 중', 'Installing')], 'pending-upgrade': ['warn', t('바꾸는 중', 'Upgrading')], 'pending-rollback': ['warn', t('되돌리는 중', 'Rolling back')],
} as Record<string, [string, string]>)[s] ?? ['idle', s])
