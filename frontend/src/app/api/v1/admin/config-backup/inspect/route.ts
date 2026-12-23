export const dynamic = 'force-dynamic'

import { NextRequest, NextResponse } from 'next/server'

import { withAudit } from '@/lib/audit/withAudit'

import { summarizeBackup } from '@/lib/config-backup/engine'
import { openUpload, requireBackupOperator } from '@/lib/config-backup/http'
import { databaseSchema, prisma } from '@/lib/db/prisma'

// POST /api/v1/admin/config-backup/inspect (multipart: file, passphrase)
// Opens the file and describes it, without touching the configuration.
async function handlePost(req: NextRequest) {
  const denied = await requireBackupOperator()
  if (denied) return denied

  const opened = await openUpload(req)
  if (opened instanceof Response) return opened

  const summary = await summarizeBackup(prisma, databaseSchema, opened.payload)
  return NextResponse.json({ data: { createdAt: opened.createdAt, appVersion: opened.appVersion, ...summary } })
}

// MOAVI: 누가 어디서 백업 파일을 열어 보았는지(틀린 암호 포함) 감사 기록에 — 보안기능 확인서 7.1.1
export const POST = withAudit({ category: 'settings', action: 'read', resourceType: 'configuration', readOnly: true }, handlePost)
