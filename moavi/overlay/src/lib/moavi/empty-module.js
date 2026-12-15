// MOAVI: 빈 모듈 — next.config.mjs turbopack.resolveAlias 가 '@aws-sdk/client-s3' 를 여기로 바꿔 끼움
//  exceljs 의 unzipper(0.12, 국가용 9.2.1 취약점 수정판)가 'S3 에서 열기'를 쓸 때만 그 모듈을 부르는데,
//  MOAVI 는 엑셀을 만들기만 하고 S3 에서 열지 않음 → 빌드가 모듈을 찾지 못해 실패하는 것만 막음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.
module.exports = {}
