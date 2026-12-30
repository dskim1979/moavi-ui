// 설정과 네트워크 보안의 에이전트 표가 같은 번역과 열 순서를 사용한다.
export const agentColumns = [
  'networkOne.agentNode',
  'networkOne.agentIp',
  'networkOne.agentSwitch',
  'networkFlows.telemetryColumn',
  'settings.sflow.target',
  'settings.sflow.sampling',
  'settings.sflow.flowRate',
  'settings.sflow.samples',
  'networkFlows.lastReceived',
] as const
