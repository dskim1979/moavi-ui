'use client'

// MOAVI 백업 콘솔 화면 문구 (한국어·영문)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/backup/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useLocale } from 'next-intl'

import { describeSchedule } from '@/lib/moavi/backupConsole'

const TEXT = {
  ko: {
    navJobsGroup: '백업 홈', navDashboard: '대시보드', navJobs: '작업',
    dbProtection: '보호율', dbProtectionSub: 'VM {covered} / {total}대', dbSuccess: '최근 24시간 성공률', dbSuccessSub: '성공 {ok} · 경고 {warning} · 실패 {failed}', dbNoRuns: '실행 없음', dbRunning: '실행 중', dbRunningSub: '작업 {count}개', dbJobs: '활성 작업', dbJobsSub: '전체 {total}개', dbNext: '다음 {when}', dbPoints: '복구 지점', dbPointsSub: '백업 서버 {count}대', dbStorage: '저장소 사용률', dbStorageSub: '{used} / {total}',
    srvHint: '연결된 백업 서버(PBS) 현황입니다. 서버 등록·수정·삭제는 설정 화면에서 합니다.', srvManage: '설정에서 관리', srvName: '이름', srvAddress: '주소', srvTape: '테이프', srvTapeCount: '드라이브 {drives} · 테이프 {tapes}', srvNone: '등록된 백업 서버가 없습니다.',
    dedupTimes: '{n}배', dsDedup: '데이터 절감', dsDedupNote: '원본 {original} → 디스크 {disk}', dsDedupNone: '공간 정리(GC)가 끝나면 계산됩니다.', dsDedupHint: '중복 제거와 압축을 합친 값입니다. 마지막 공간 정리(GC) 기준입니다.', dbCapacityDedup: '절감 {n}배', dbDedupSub: '원본 {original} → {disk}', colBackupSize: '최근 백업 크기', colDedup: '저장소 절감', protectedSizeHint: '백업 크기는 VM 원본 기준입니다. 같은 데이터는 VM끼리 공유해 저장하므로 VM별 실제 디스크 사용량은 따로 계산되지 않으며, 저장소 절감은 데이터스토어 전체의 값입니다.',
    sch_daily: '매일 {time}', sch_weekdays: '평일 {time}', sch_weekend: '주말 {time}', sch_days: '매주 {days} {time}', sch_monthly: '매월 {day}일 {time}', sch_yearly: '매년 1월 1일 00:00', sch_quarterly: '분기마다', sch_hourly: '매시간', sch_hourlyAt: '매시간 {minute}분', sch_minutely: '매분', sch_everyMin: '{n}분마다', sch_everyHour: '{n}시간마다', day_mon: '월', day_tue: '화', day_wed: '수', day_thu: '목', day_fri: '금', day_sat: '토', day_sun: '일', daySep: '·',
    policyHint: '작업마다 저장된 일정과 보존 규칙을 모아 봅니다. 수정하면 해당 작업에 바로 적용됩니다.', policyRules: '미보호 판정 규칙', policyName: '작업', policyType: '종류', policyTarget: '대상 저장소', policySchedule: '일정', policyRetention: '보존 규칙', policyState: '상태', policyOn: '사용', policyOff: '꺼짐', policyNone: '정책을 가진 작업이 없습니다.', policyStorageDefault: '저장소 기본값', keep_last: '최근 {n}개', keep_hourly: '시간별 {n}', keep_daily: '일별 {n}', keep_weekly: '주별 {n}', keep_monthly: '월별 {n}', keep_yearly: '연별 {n}', keep_outdated: '{n}일마다 재검증',
    hl_ok: '전체 상태: 정상', hl_warning: '전체 상태: 주의', hl_critical: '전체 상태: 위험', hlAllGood: '실패한 작업, 미보호 VM, 용량 부족 저장소가 없습니다.', hlFailed: '실패 {count}건', hlWarning: '경고 {count}건', hlUncovered: '미보호 VM {count}대', hlStores: '용량 부족 저장소 {count}개', hlRunning: '실행 중 {count}개',
    dbCapacity: '저장소 용량', dbCapacityFree: '남은 용량 {free}', dbNoCapacity: '연결된 데이터스토어가 없습니다.', dbUpcoming: '다음 실행 예정', dbNoUpcoming: '예약된 작업이 없습니다.', dbRecent: '최근 실행', dbNoRecent: '실행 기록이 없습니다.',
    dsActions: '작업', dsRunGc: 'GC 실행', dsGcSchedule: 'GC 일정', dsGcStarted: 'GC를 시작했습니다.', dsAdd: '데이터스토어 추가', dsEdit: '수정', dsAddTitle: '데이터스토어 추가 — {name}', dsEditTitle: '데이터스토어 수정 — {name}', dsFieldName: '이름', dsFieldNameHelp: '영문·숫자·._- 3~32자. 만든 뒤에는 바꿀 수 없습니다.', dsFieldPath: '경로', dsFieldPathHelp: 'PBS 서버의 절대 경로입니다. 비어 있는 디렉터리를 쓰세요. 기존 자료가 있으면 PBS가 거부합니다.', dsFieldComment: '설명', dsBadComment: '한 줄 128자까지 입력할 수 있습니다.', dsLocked: 'PBS에서 만든 뒤에는 바꿀 수 없습니다.', dsAddHint: 'GC 일정은 매일로 시작합니다. 표의 GC 일정에서 바꿀 수 있습니다.', dsCreating: 'PBS에서 데이터스토어를 만드는 중입니다. 디스크에 따라 몇 분 걸릴 수 있습니다.', dsCreated: '데이터스토어 {name}을(를) 만들었습니다.', dsSaved: '저장했습니다.', dsStillRunning: '아직 PBS에서 진행 중입니다. 서버 상세의 작업 탭에서 결과를 확인하세요.', dsCreateFailed: '만들지 못했습니다: {detail}', dsSave: '저장', dsCreate: '추가', dsClose: '닫기', rmSource: '복제 원본 서버', rmGroupRemote: '이 서버에 등록된 원격', rmGroupConn: '설정에 등록된 백업 서버', rmNeedLink: '연결 필요', rmNoPerm: '연결하려면 서버 연결 관리 권한이 필요합니다.', rmLinkText: '{target}이(가) {name}에서 백업을 가져올 수 있도록 원격으로 등록합니다. 기본으로 설정에 저장된 {name}의 토큰이 {target}에 함께 저장됩니다. 그 토큰의 권한이 넓다면 읽기 권한만 준 복제 전용 토큰을 쓰세요.', rmUseToken: '복제 전용 토큰 사용', rmAuthId: '토큰 ID (사용자@영역!토큰)', rmSecret: '토큰 비밀값', rmLink: '연결', rmLinking: '연결 확인 중…', rmLinked: '원격 {remote}(으)로 연결했습니다. 원본 데이터스토어를 고르세요.', rmReused: '이미 등록된 원격 {remote}을(를) 사용합니다. 원본 데이터스토어를 고르세요.', rmDemo: '데모에서는 변경되지 않습니다.', rmStore: '원본 데이터스토어', rmErrPermission: '{target}의 PBS 토큰 권한이 부족합니다. Remote.Modify와 Remote.Audit 권한이 필요합니다.', rmErrScan: '{target}에서 {name}에 접속하거나 인증하지 못했습니다. 두 서버 사이의 8007 포트, 토큰 권한, 인증서를 확인하세요. ({detail})', rmErrExists: '이 서버를 가리키는 원격 {remote}이(가) 이미 있어 덮어쓰지 않았습니다. 목록에서 그 원격을 고르세요.', rmErrToken: '토큰 형식이 맞지 않습니다. 복제 전용 토큰을 입력하세요.', rmErrAddress: '{name}의 주소는 PBS 원격으로 쓸 수 없습니다. 설정에서 https://주소:포트 형식인지 확인하세요.', rmErrGeneric: '연결하지 못했습니다.', addMenuPve: 'VM·CT 백업', addMenuPbs: '{name} 작업',
    dbLoading: '불러오는 중…', dbTrend: '최근 7일 작업 결과', dbAttention: '주의할 항목', dbAllGood: '주의할 항목이 없습니다.', dbUncovered: '백업 작업에 없는 VM {count}대', dbDsFull: '{name} 저장소 사용률 {pct}%', dbTotalRuns: '{date} · 전체 {total}건',
    dbFlow: '백업 데이터 흐름', dbFlowHint: '실제 작업 기준입니다. 선이 움직이는 속도는 전송량이 아니라 상태를 나타냅니다.', dbNoFlow: '표시할 백업 작업이 없습니다.', flow_backup: '백업', flow_replication: '복제', flow_tape: '테이프', flowRun_backup: '백업 중', flowRun_replication: '복제 중', flowRun_tape: '테이프에 쓰는 중', flow_ok: '대기', flow_warning: '경고', flow_failed: '실패', flow_off: '꺼짐', flow_running: '실행 중',
    dbTape: '테이프 장치', dbLibrary: '라이브러리', dbDrive: '드라이브', dbIdleDrive: '대기', tapeInLibrary: '라이브러리 안 {count}개', tapeVault: '외부 보관 {count}개', tapeOffline: '분리됨 {count}개', tapeNone: '등록된 테이프가 없습니다.', tapeMore: '외 {count}개',
    act_writing: '쓰는 중', act_reading: '읽는 중', act_rewinding: '되감는 중', act_loading: '넣는 중', act_unloading: '꺼내는 중', act_cleaning: '청소 중', act_other: '동작 중',
    ms_writable: '쓰기 가능', ms_full: '가득 참', ms_unknown: '미확인', ms_damaged: '손상', ms_retired: '폐기', navRunning: '실행 중',
    nav24Group: '최근 24시간', navOk: '성공', navWarning: '경고', navFailed: '실패',
    navRecoveryGroup: '복구', navPoints: '복구 지점', navDrills: '복구 테스트',
    navProtectionGroup: '보호 범위', navProtected: '보호된 VM', navUncovered: '미보호 VM',
    navStorageGroup: '백업 인프라', navServers: '백업 서버', navDatastores: '데이터스토어', navPbsAdmin: '서버 상세', navPolicies: '백업 정책',
    navHistoryGroup: '기록', navHistory: '전체 작업 이력',
    viewPick: '보기',
    addJob: '백업 작업', addBackupJob: '백업 작업', addSync: '복사 (동기화)', addVerify: '검증', addPrune: '보존 정리', addTape: '테이프',
    restore: '복구', start: '시작', stop: '중지', edit: '편집', clone: '복제', disable: '끄기', enable: '켜기', remove: '삭제', stats: '통계', refresh: '새로 고침',
    selectJobHint: '작업을 선택하면 시작·편집 같은 동작을 쓸 수 있습니다.',
    colName: '이름', colType: '유형', colState: '상태', colLast: '마지막 결과', colLastAt: '마지막 실행', colNext: '다음 실행', colTarget: '대상', colSchedule: '일정',
    search: '검색', allTypes: '모든 유형', allStatus: '모든 결과', allClusters: '모든 연결', noJobs: '등록된 작업이 없습니다.', noSessions: '표시할 실행 기록이 없습니다.',
    type_backup: '백업', type_sync: '복사 (동기화)', type_verify: '검증', type_prune: '보존 정리', type_gc: '공간 정리 (GC)', type_tape: '테이프',
    st_ok: '성공', st_warning: '경고', st_failed: '실패', st_running: '실행 중', st_none: '기록 없음', idle: '대기', off: '꺼짐', manualBackup: '수동 백업',
    colStart: '시작', colDuration: '소요', colResult: '결과', colCluster: '연결', colVms: '처리 VM', colNode: '노드', colEnd: '종료',
    detailTitle: '실행 상세', detailHint: '작업이나 실행 기록을 선택하면 VM별 결과가 여기에 나옵니다.', recentRuns: '최근 실행', noRunYet: '아직 실행 기록이 없습니다.',
    vmUnit: '대', noLog: '이 실행의 상세 로그는 없습니다.', pickTask: '노드를 선택하면 VM별 결과와 로그를 볼 수 있습니다.', showLog: '로그 보기', logLoadError: '로그를 읽지 못했습니다.',
    historyWindow: '최근 {days}일 기록. PBS 작업은 최근 태스크 기준입니다.',
    unreachable: '응답하지 않는 노드: {nodes} — 이 노드의 기록이 빠져 있을 수 있습니다.', truncated: '기록이 많아 일부만 표시한 노드: {nodes}', loadPartial: '일부 연결을 읽지 못했습니다: {names}',
    confirmDeleteTitle: '작업 삭제', confirmDelete: '"{name}" 작업을 삭제할까요? 일정이 사라지며, 이미 만들어진 복구 지점은 지워지지 않습니다.',
    confirmStopTitle: '실행 중지', confirmStop: '"{name}" 의 실행 중인 백업을 중지할까요? 처리 중이던 VM 의 복구 지점은 만들어지지 않습니다.',
    jobMissing: '이 작업을 찾지 못했습니다. 화면을 새로 고친 뒤 다시 시도하세요.', cancel: '취소', close: '닫기', started: '작업을 시작했습니다.', stopped: '중지를 요청했습니다.', saved: '저장했습니다.', removed: '삭제했습니다.', toggled: '변경했습니다.', errorPrefix: '실패',
    runPartial: '일부만 시작했습니다. 시작하지 못한 노드: {nodes}', runUnresolved: '켜진 노드에서 찾지 못해 백업하지 않은 VM: {vmids}', runNoGuestOnline: '선택한 VM 이 켜진 노드에 없어 시작하지 못했습니다. VM: {vmids}', runNoNode: '백업을 실행할 수 있는 켜진 노드가 없습니다.', runFailedNodes: '어느 노드에서도 백업을 시작하지 못했습니다. 노드: {nodes}',
    protectedHint: '활성 백업 작업에 포함된 VM 입니다. 작업 결과는 그 작업의 마지막 실행입니다.', colVm: 'VM', colJobs: '포함 작업', colPool: '풀', loadingVms: 'VM 목록을 읽는 중입니다.', noProtected: '백업 작업에 포함된 VM 이 없습니다.',
    dsTitle: '데이터스토어', dsName: '이름', dsTotal: '용량', dsUsed: '사용', dsFree: '여유', dsUsage: '사용률', dsGroups: '백업 대상', dsGc: '마지막 GC', pbsServer: '백업 서버', noDatastore: '데이터스토어가 없습니다.',
    // 작업 마법사
    jwNew: '새 백업 작업', jwEdit: '백업 작업 편집', jwClone: '백업 작업 복제', cloneSuffix: ' (복사)',
    jwStepGeneral: '일반', jwStepTarget: '대상 VM', jwStepStorage: '저장소', jwStepSchedule: '일정', jwStepRetention: '보존·옵션', jwStepSummary: '요약',
    jwCluster: '클러스터', jwName: '작업 이름', jwNameHint: 'Proxmox 작업 설명으로 저장되며 목록에 이름으로 표시됩니다.', jwNameRequired: '작업 이름을 입력하세요.',
    jwScope: '백업할 대상', jwAll: '모든 VM', jwAllHint: '새로 만든 VM 도 자동으로 포함합니다.', jwInclude: '선택한 VM', jwIncludeHint: '아래에서 고른 VM 만 백업합니다.', jwExclude: '제외하고 전체', jwExcludeHint: '아래에서 고른 VM 을 빼고 모두 백업합니다.', jwPool: '리소스 풀', jwPoolHint: '풀에 속한 VM 을 백업합니다.',
    jwRunNode: '실행 노드', jwVmFilter: 'VM 검색', jwSelected: '{count}대 선택', jwPickVm: 'VM 을 1대 이상 선택하세요.', jwPickPool: '리소스 풀을 선택하세요.',
    jwStorage: 'PBS 저장소', jwPickStorage: '저장소를 선택하세요.', jwNoStorage: '이 클러스터에 등록된 PBS 저장소가 없습니다.', jwNamespace: '네임스페이스', jwBackupMode: '백업 방식', jwCompress: '압축',
    jwEnabled: '일정에 따라 자동 실행', jwEnabledHint: '끄면 작업은 저장되지만 직접 시작할 때만 실행됩니다.',
    jwRetention: '복구 지점 보존', jwRetentionHint: '조건을 함께 지정하면 하나라도 해당하는 복구 지점을 보존합니다.', jwKeepLast: '최근 N개', jwKeepHourly: '시간별', jwKeepDaily: '일별', jwKeepWeekly: '주별', jwKeepMonthly: '월별', jwKeepYearly: '연별', jwKeepNeed: '보존 조건을 하나 이상 입력하세요.', jwKeepKeep: '입력하지 않으면 저장소의 보존 설정을 따릅니다.',
    jwNotify: '알림', jwMail: '알림 이메일', jwMailWhen: '알림 시점', jwRunAfter: '완료 후 바로 실행',
    jwRunAfterMissing: '작업은 만들었지만 바로 실행하지 못했습니다. 목록에서 시작하세요.', prev: '이전', next: '다음', finish: '완료', jwSaveDone: '작업을 저장했습니다.',
    sumName: '이름', sumCluster: '클러스터', sumScope: '대상', sumNode: '실행 노드', sumStorage: '저장소', sumMode: '백업 방식', sumCompress: '압축', sumSchedule: '일정', sumAuto: '자동 실행', sumRetention: '보존', sumNotify: '알림', yes: '예', no: '아니오', allNodes: '모든 노드', sumNone: '저장소 설정 따름',
    // 복구 마법사
    rwTitle: '복구', rwStepVm: 'VM', rwStepPoint: '복구 지점', rwStepMode: '복구 방식', rwStepTarget: '대상', rwStepOptions: '옵션', rwStepSummary: '요약',
    rwSearch: 'VM 이름 또는 ID 검색', rwPoints: '복구 지점 {count}개', rwLatest: '최신', rwNoVm: '조건에 맞는 백업이 없습니다.', rwBulk: '여러 VM 일괄 복원', rwPickVm: 'VM 을 선택하세요.', rwPickPoint: '복구 지점을 선택하세요.',
    rwCalendarHint: '점 표시 날짜에 복구 지점이 있습니다.', rwAllDays: '전체 날짜', rwVerified: '검증됨', rwVerifyFailed: '검증 실패', rwNotVerified: '검증 전', rwProtected: '보호됨',
    rwFull: '전체 복구', rwFullHint: '복구 지점의 데이터를 모두 내려받은 뒤 VM 을 시작할 수 있습니다.',
    rwLive: '즉시 복구', rwLiveHint: 'VM 을 먼저 시작하고 데이터는 실행 중에 복사합니다. 복사 중에는 느릴 수 있고, 복사가 실패하면 그동안 쓴 내용을 잃을 수 있습니다. VM 만 가능합니다.',
    rwFiles: '파일 단위 복구', rwFilesHint: '복구 지점의 파일을 찾아 내려받거나 실행 중인 VM 으로 되돌립니다. 탐색 화면으로 이동합니다.',
    rwDrill: '복구 테스트', rwDrillHint: '운영에 영향 없이 격리 환경에서 복구해 부팅을 확인합니다. 복구 테스트 화면으로 이어집니다.',
    rwOpenFiles: '파일 탐색 열기', rwOpenDrill: '복구 테스트 열기',
    rwCluster: '대상 클러스터', rwNode: '대상 노드', rwVmid: 'VM ID', rwStorage: '대상 스토리지', rwStorageDefault: '백업 당시 스토리지', rwVmidBad: '100 이상의 VM ID 를 입력하세요.', rwPickCluster: '대상 클러스터를 선택하세요.', rwPickNode: '대상 노드를 선택하세요.',
    rwExists: 'VM {vmid} 이(가) 이미 있어 백업 내용으로 대체됩니다.', rwExistsBlocked: 'VM {vmid} 이(가) 이미 있고 덮어쓸 권한(vm.delete)이 없습니다. 다른 ID 를 쓰세요.',
    rwUnique: 'MAC 주소 새로 만들기', rwUniqueHint: '다른 VM ID 로 복구하면 원본과 충돌하지 않도록 기본으로 켜집니다.', rwStart: '복구 후 시작', rwRename: '새 이름 사용', rwNewName: '새 이름', rwBw: '대역폭 제한 (KiB/s)', rwBwNone: '제한 없음',
    rwConfirmOverwrite: 'VM {vmid} 을(를) 백업 내용으로 대체하는 데 동의합니다.', rwRun: '복구 시작', rwDone: '복구를 시작했습니다. 진행 상황은 아래 작업 표시줄에서 볼 수 있습니다.',
    sumVm: 'VM', sumPoint: '복구 지점', sumRestoreMode: '복구 방식', sumTargetCluster: '대상 클러스터', sumTargetNode: '대상 노드', sumTargetVmid: 'VM ID', sumTargetStorage: '대상 스토리지', sumOptions: '옵션', sumOverwrite: '기존 VM 대체',
  },
  en: {
    navJobsGroup: 'Backup home', navDashboard: 'Dashboard', navJobs: 'Jobs',
    dbProtection: 'Protected', dbProtectionSub: '{covered} of {total} VMs', dbSuccess: 'Success, last 24 hours', dbSuccessSub: 'Success {ok} · Warning {warning} · Failed {failed}', dbNoRuns: 'No runs', dbRunning: 'Running', dbRunningSub: '{count} jobs', dbJobs: 'Enabled jobs', dbJobsSub: '{total} in total', dbNext: 'Next {when}', dbPoints: 'Restore points', dbPointsSub: '{count} backup servers', dbStorage: 'Storage used', dbStorageSub: '{used} of {total}',
    srvHint: 'Backup servers (PBS) connected to MOAVI. Register, edit or remove them in Settings.', srvManage: 'Manage in Settings', srvName: 'Name', srvAddress: 'Address', srvTape: 'Tape', srvTapeCount: '{drives} drives · {tapes} tapes', srvNone: 'No backup servers registered.',
    dedupTimes: '{n}x', dsDedup: 'Data reduction', dsDedupNote: 'Original {original} → on disk {disk}', dsDedupNone: 'Calculated after garbage collection finishes.', dsDedupHint: 'Deduplication and compression combined, as of the last garbage collection.', dbCapacityDedup: 'Reduction {n}x', dbDedupSub: '{original} → {disk}', colBackupSize: 'Latest backup size', colDedup: 'Store reduction', protectedSizeHint: 'Backup size is the original size of the VM. VMs share identical data on disk, so real disk use per VM cannot be calculated. Store reduction is the value of the whole datastore.',
    sch_daily: 'Daily at {time}', sch_weekdays: 'Weekdays at {time}', sch_weekend: 'Weekends at {time}', sch_days: '{days} at {time}', sch_monthly: 'Day {day} of each month at {time}', sch_yearly: 'Yearly on Jan 1 at 00:00', sch_quarterly: 'Quarterly', sch_hourly: 'Hourly', sch_hourlyAt: 'Hourly at :{minute}', sch_minutely: 'Every minute', sch_everyMin: 'Every {n} minutes', sch_everyHour: 'Every {n} hours', day_mon: 'Mon', day_tue: 'Tue', day_wed: 'Wed', day_thu: 'Thu', day_fri: 'Fri', day_sat: 'Sat', day_sun: 'Sun', daySep: ', ',
    policyHint: 'Schedules and retention rules saved on each job. Changes apply to that job right away.', policyRules: 'Unprotected VM rules', policyName: 'Job', policyType: 'Type', policyTarget: 'Target', policySchedule: 'Schedule', policyRetention: 'Retention', policyState: 'State', policyOn: 'On', policyOff: 'Off', policyNone: 'No jobs with a policy.', policyStorageDefault: 'Storage default', keep_last: 'Last {n}', keep_hourly: 'Hourly {n}', keep_daily: 'Daily {n}', keep_weekly: 'Weekly {n}', keep_monthly: 'Monthly {n}', keep_yearly: 'Yearly {n}', keep_outdated: 'Re-verify every {n} days',
    hl_ok: 'Overall status: healthy', hl_warning: 'Overall status: attention', hl_critical: 'Overall status: critical', hlAllGood: 'No failed jobs, unprotected VMs or full datastores.', hlFailed: '{count} failed', hlWarning: '{count} warnings', hlUncovered: '{count} unprotected VMs', hlStores: '{count} datastores low on space', hlRunning: '{count} running',
    dbCapacity: 'Datastore capacity', dbCapacityFree: '{free} free', dbNoCapacity: 'No datastores connected.', dbUpcoming: 'Next scheduled runs', dbNoUpcoming: 'No scheduled jobs.', dbRecent: 'Recent runs', dbNoRecent: 'No runs yet.',
    dsActions: 'Actions', dsRunGc: 'Run GC', dsGcSchedule: 'GC schedule', dsGcStarted: 'Garbage collection started.', dsAdd: 'Add datastore', dsEdit: 'Edit', dsAddTitle: 'Add datastore — {name}', dsEditTitle: 'Edit datastore — {name}', dsFieldName: 'Name', dsFieldNameHelp: '3 to 32 letters, digits or ._-. Cannot be changed later.', dsFieldPath: 'Path', dsFieldPathHelp: 'Absolute path on the PBS server. Use an empty directory: PBS refuses one that holds data.', dsFieldComment: 'Comment', dsBadComment: 'One line, up to 128 characters.', dsLocked: 'PBS does not allow changing this after creation.', dsAddHint: 'Garbage collection starts on a daily schedule. Change it with GC schedule in the table.', dsCreating: 'PBS is creating the datastore. This can take a few minutes depending on the disk.', dsCreated: 'Datastore {name} created.', dsSaved: 'Saved.', dsStillRunning: 'Still running on PBS. Check the result in the Tasks tab of Server details.', dsCreateFailed: 'Could not create it: {detail}', dsSave: 'Save', dsCreate: 'Add', dsClose: 'Close', rmSource: 'Replication source server', rmGroupRemote: 'Remotes on this server', rmGroupConn: 'Backup servers in Settings', rmNeedLink: 'needs linking', rmNoPerm: 'Linking requires the connection management permission.', rmLinkText: 'Registers {name} as a remote so that {target} can pull backups from it. By default the token stored in Settings for {name} is also stored on {target}. If that token has broad rights, use a dedicated read-only replication token.', rmUseToken: 'Use a dedicated replication token', rmAuthId: 'Token ID (user@realm!token)', rmSecret: 'Token secret', rmLink: 'Link', rmLinking: 'Checking the link…', rmLinked: 'Linked as remote {remote}. Choose the source datastore.', rmReused: 'Using existing remote {remote}. Choose the source datastore.', rmDemo: 'Nothing is changed in the demo.', rmStore: 'Source datastore', rmErrPermission: 'The PBS token of {target} lacks permissions. It needs Remote.Modify and Remote.Audit.', rmErrScan: '{target} could not reach or log in to {name}. Check port 8007 between the servers, the token rights and the certificate. ({detail})', rmErrExists: 'Remote {remote} already points to this server and was not overwritten. Choose it from the list.', rmErrToken: 'This is not a usable token. Enter a dedicated replication token.', rmErrAddress: 'The address of {name} cannot be used as a PBS remote. Check in Settings that it is https://host:port.', rmErrGeneric: 'Could not link.', addMenuPve: 'VM and CT backup', addMenuPbs: '{name} jobs',
    dbLoading: 'Loading…', dbTrend: 'Job results, last 7 days', dbAttention: 'Needs attention', dbAllGood: 'Nothing needs attention.', dbUncovered: '{count} VMs in no backup job', dbDsFull: 'Datastore {name} is {pct}% full', dbTotalRuns: '{date}: {total} runs',
    dbFlow: 'Backup data flow', dbFlowHint: 'Drawn from the actual jobs. Line speed shows state, not throughput.', dbNoFlow: 'No backup jobs to show.', flow_backup: 'Backup', flow_replication: 'Replication', flow_tape: 'Tape', flowRun_backup: 'Backing up', flowRun_replication: 'Replicating', flowRun_tape: 'Writing to tape', flow_ok: 'Idle', flow_warning: 'Warning', flow_failed: 'Failed', flow_off: 'Disabled', flow_running: 'Running',
    dbTape: 'Tape devices', dbLibrary: 'Library', dbDrive: 'Drive', dbIdleDrive: 'Idle', tapeInLibrary: '{count} in library', tapeVault: '{count} in vault', tapeOffline: '{count} offline', tapeNone: 'No tapes registered.', tapeMore: '{count} more',
    act_writing: 'Writing', act_reading: 'Reading', act_rewinding: 'Rewinding', act_loading: 'Loading', act_unloading: 'Unloading', act_cleaning: 'Cleaning', act_other: 'Busy',
    ms_writable: 'Writable', ms_full: 'Full', ms_unknown: 'Unknown', ms_damaged: 'Damaged', ms_retired: 'Retired', navRunning: 'Running',
    nav24Group: 'Last 24 hours', navOk: 'Success', navWarning: 'Warning', navFailed: 'Failed',
    navRecoveryGroup: 'Recovery', navPoints: 'Restore points', navDrills: 'Restore tests',
    navProtectionGroup: 'Protection', navProtected: 'Protected VMs', navUncovered: 'Unprotected VMs',
    navStorageGroup: 'Backup infrastructure', navServers: 'Backup servers', navDatastores: 'Datastores', navPbsAdmin: 'Server details', navPolicies: 'Backup policies',
    navHistoryGroup: 'History', navHistory: 'All job runs',
    viewPick: 'View',
    addJob: 'Backup job', addBackupJob: 'Backup job', addSync: 'Copy (sync)', addVerify: 'Verify', addPrune: 'Prune', addTape: 'Tape',
    restore: 'Restore', start: 'Start', stop: 'Stop', edit: 'Edit', clone: 'Clone', disable: 'Disable', enable: 'Enable', remove: 'Delete', stats: 'Statistics', refresh: 'Refresh',
    selectJobHint: 'Select a job to start, edit or manage it.',
    colName: 'Name', colType: 'Type', colState: 'State', colLast: 'Last result', colLastAt: 'Last run', colNext: 'Next run', colTarget: 'Target', colSchedule: 'Schedule',
    search: 'Search', allTypes: 'All types', allStatus: 'All results', allClusters: 'All connections', noJobs: 'No jobs yet.', noSessions: 'No runs to show.',
    type_backup: 'Backup', type_sync: 'Copy (sync)', type_verify: 'Verify', type_prune: 'Prune', type_gc: 'Garbage collection', type_tape: 'Tape',
    st_ok: 'Success', st_warning: 'Warning', st_failed: 'Failed', st_running: 'Running', st_none: 'No runs', idle: 'Idle', off: 'Disabled', manualBackup: 'Manual backup',
    colStart: 'Start', colDuration: 'Duration', colResult: 'Result', colCluster: 'Connection', colVms: 'VMs', colNode: 'Node', colEnd: 'End',
    detailTitle: 'Run details', detailHint: 'Select a job or a run to see per-VM results here.', recentRuns: 'Recent runs', noRunYet: 'No runs yet.',
    vmUnit: '', noLog: 'No detailed log for this run.', pickTask: 'Select a node to see per-VM results and the log.', showLog: 'Show log', logLoadError: 'Could not read the log.',
    historyWindow: 'Last {days} days. PBS jobs are read from recent tasks.',
    unreachable: 'Nodes not responding: {nodes}. Their runs may be missing.', truncated: 'Too many runs, partly shown for nodes: {nodes}', loadPartial: 'Could not read some connections: {names}',
    confirmDeleteTitle: 'Delete job', confirmDelete: 'Delete job "{name}"? The schedule goes away; existing restore points stay.',
    confirmStopTitle: 'Stop run', confirmStop: 'Stop the running backup of "{name}"? The VM in progress gets no restore point.',
    jobMissing: 'This job was not found. Refresh the page and try again.', cancel: 'Cancel', close: 'Close', started: 'Job started.', stopped: 'Stop requested.', saved: 'Saved.', removed: 'Deleted.', toggled: 'Updated.', errorPrefix: 'Failed',
    runPartial: 'Started only in part. Could not start on: {nodes}', runUnresolved: 'Not backed up, not found on an online node: VM {vmids}', runNoGuestOnline: 'The selected VMs are not on an online node: VM {vmids}', runNoNode: 'No online node can run the backup.', runFailedNodes: 'The backup did not start on any node. Nodes: {nodes}',
    protectedHint: 'VMs included in an enabled backup job. The result is the last run of that job.', colVm: 'VM', colJobs: 'Jobs', colPool: 'Pool', loadingVms: 'Reading VMs.', noProtected: 'No VM is included in a backup job.',
    dsTitle: 'Datastores', dsName: 'Name', dsTotal: 'Capacity', dsUsed: 'Used', dsFree: 'Free', dsUsage: 'Usage', dsGroups: 'Backed-up guests', dsGc: 'Last GC', pbsServer: 'Backup server', noDatastore: 'No datastores.',
    jwNew: 'New backup job', jwEdit: 'Edit backup job', jwClone: 'Clone backup job', cloneSuffix: ' (copy)',
    jwStepGeneral: 'General', jwStepTarget: 'Target VMs', jwStepStorage: 'Storage', jwStepSchedule: 'Schedule', jwStepRetention: 'Retention and options', jwStepSummary: 'Summary',
    jwCluster: 'Cluster', jwName: 'Job name', jwNameHint: 'Saved as the Proxmox job comment and shown as the name in the list.', jwNameRequired: 'Enter a job name.',
    jwScope: 'What to back up', jwAll: 'All VMs', jwAllHint: 'New VMs are included automatically.', jwInclude: 'Selected VMs', jwIncludeHint: 'Only the VMs picked below.', jwExclude: 'All except', jwExcludeHint: 'Everything but the VMs picked below.', jwPool: 'Resource pool', jwPoolHint: 'The VMs in a pool.',
    jwRunNode: 'Run on node', jwVmFilter: 'Search VMs', jwSelected: '{count} selected', jwPickVm: 'Select at least one VM.', jwPickPool: 'Select a resource pool.',
    jwStorage: 'PBS storage', jwPickStorage: 'Select a storage.', jwNoStorage: 'This cluster has no PBS storage.', jwNamespace: 'Namespace', jwBackupMode: 'Backup mode', jwCompress: 'Compression',
    jwEnabled: 'Run automatically on schedule', jwEnabledHint: 'When off, the job is saved and runs only when started by hand.',
    jwRetention: 'Restore point retention', jwRetentionHint: 'A restore point is kept when it matches any rule.', jwKeepLast: 'Last N', jwKeepHourly: 'Hourly', jwKeepDaily: 'Daily', jwKeepWeekly: 'Weekly', jwKeepMonthly: 'Monthly', jwKeepYearly: 'Yearly', jwKeepNeed: 'Enter at least one retention rule.', jwKeepKeep: 'Left empty, the storage retention applies.',
    jwNotify: 'Notifications', jwMail: 'Notification email', jwMailWhen: 'Notify', jwRunAfter: 'Run when finished',
    jwRunAfterMissing: 'The job was created but could not start. Start it from the list.', prev: 'Back', next: 'Next', finish: 'Finish', jwSaveDone: 'Job saved.',
    sumName: 'Name', sumCluster: 'Cluster', sumScope: 'Target', sumNode: 'Run on node', sumStorage: 'Storage', sumMode: 'Backup mode', sumCompress: 'Compression', sumSchedule: 'Schedule', sumAuto: 'Automatic', sumRetention: 'Retention', sumNotify: 'Notifications', yes: 'Yes', no: 'No', allNodes: 'All nodes', sumNone: 'From storage',
    rwTitle: 'Restore', rwStepVm: 'VM', rwStepPoint: 'Restore point', rwStepMode: 'Restore mode', rwStepTarget: 'Target', rwStepOptions: 'Options', rwStepSummary: 'Summary',
    rwSearch: 'Search by VM name or ID', rwPoints: '{count} restore points', rwLatest: 'Latest', rwNoVm: 'No backups match.', rwBulk: 'Bulk restore', rwPickVm: 'Select a VM.', rwPickPoint: 'Select a restore point.',
    rwCalendarHint: 'Dotted days have restore points.', rwAllDays: 'All days', rwVerified: 'Verified', rwVerifyFailed: 'Verify failed', rwNotVerified: 'Not verified', rwProtected: 'Protected',
    rwFull: 'Full restore', rwFullHint: 'Copies all data of the restore point, then the VM can start.',
    rwLive: 'Instant restore', rwLiveHint: 'Starts the VM first and copies data while it runs. It can be slow meanwhile, and writes can be lost if the copy fails. VMs only.',
    rwFiles: 'File-level restore', rwFilesHint: 'Find files in the restore point, download them or put them back into a running VM. Opens the browser.',
    rwDrill: 'Restore test', rwDrillHint: 'Restores into an isolated environment and checks the boot, with no production impact. Opens the restore test.',
    rwOpenFiles: 'Open file browser', rwOpenDrill: 'Open restore test',
    rwCluster: 'Target cluster', rwNode: 'Target node', rwVmid: 'VM ID', rwStorage: 'Target storage', rwStorageDefault: 'Storage at backup time', rwVmidBad: 'Enter a VM ID of 100 or more.', rwPickCluster: 'Select a target cluster.', rwPickNode: 'Select a target node.',
    rwExists: 'VM {vmid} exists and will be replaced by the backup.', rwExistsBlocked: 'VM {vmid} exists and you lack vm.delete to replace it. Use another ID.',
    rwUnique: 'Generate new MAC addresses', rwUniqueHint: 'On by default for another VM ID so it does not clash with the source.', rwStart: 'Start after restore', rwRename: 'Use a new name', rwNewName: 'New name', rwBw: 'Bandwidth limit (KiB/s)', rwBwNone: 'Unlimited',
    rwConfirmOverwrite: 'I agree to replace VM {vmid} with the backup.', rwRun: 'Start restore', rwDone: 'Restore started. Follow it in the task bar below.',
    sumVm: 'VM', sumPoint: 'Restore point', sumRestoreMode: 'Restore mode', sumTargetCluster: 'Target cluster', sumTargetNode: 'Target node', sumTargetVmid: 'VM ID', sumTargetStorage: 'Target storage', sumOptions: 'Options', sumOverwrite: 'Replace existing VM',
  },
}

/** 데이터 절감 배수 문구 ('12.3배'), 자료가 없으면 — */
export function dedupLabel(efficiency, tx) {
  return efficiency ? tx('dedupTimes', { n: efficiency.factor.toFixed(1) }) : '—'
}

/** 일정 표현식을 화면 언어로 ('sat 03:00' → '매주 토 03:00'). 뜻을 확실히 알 수 없는 값은 원래 값 그대로 */
export function scheduleText(expr, tx) {
  const d = describeSchedule(expr)

  if (!d) return expr || ''
  const days = d.days ? d.days.map(day => tx(`day_${day}`)).join(tx('daySep')) : undefined

  return tx(d.key, { ...d.vars, days })
}

/** 화면 언어의 문구. tx('rwExists', { vmid }) 처럼 {이름} 을 채움 */
export function useBackupText() {
  const locale = useLocale()
  const dict = locale === 'en' ? TEXT.en : TEXT.ko

  return (key, vars) => {
    const s = dict[key] ?? key

    return vars ? s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? '')) : s
  }
}
