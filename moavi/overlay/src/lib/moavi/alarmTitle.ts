// 탭 제목이 경보 깜박임이 쓴 것인지 (MoaviAlarm 의 titleCrit·titleWarn — 🔴·🟠 로 시작)
export const isAlarmTitle = (title: string): boolean => /^(🔴|🟠) /u.test(title)
