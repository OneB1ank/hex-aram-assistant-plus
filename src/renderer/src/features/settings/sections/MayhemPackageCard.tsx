import React, { useEffect, useState } from 'react'
import type { MayhemPackageStatus } from '@shared/mayhem'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card'

export function MayhemPackageCard({ onNotify }: { onNotify: (message: string) => void }) {
  const [status, setStatus] = useState<MayhemPackageStatus>()
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let active = true
    window.hexbuddy
      ?.mayhemExtension?.('status')
      .then((result) => {
        if (active) setStatus(result)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])
  async function run(action: 'status' | 'import' | 'restore') {
    setBusy(true)
    try {
      const result = await window.hexbuddy.mayhemExtension(action)
      setStatus(result)
      onNotify(result.message)
    } catch {
      onNotify('扩展操作未完成。请在对局外使用与版本清单及 SHA-256 一致的完整包。')
    } finally {
      setBusy(false)
    }
  }
  const source = status?.version
  return (
    <Card>
      <CardHeader>
        <CardTitle>强化联动与出装扩展</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        {source && (
          <p className="tabular-nums">
            {status?.active === 'local' ? '本地导入' : '内置'} · {source.patch} · {status?.heroes}{' '}
            位英雄
          </p>
        )}
        {source && (
          <p className="text-xs text-muted-foreground">
            ARAMKit {source.kitDate} · ARAMGG {source.trioDate}
            {source.resgDate ? ' · ResG ' + source.resgDate : ''}
          </p>
        )}
        <p>{status?.message ?? '尚未读取扩展信息'}</p>
        <p className="text-xs text-muted-foreground">
          按随应用提供的核验清单检查{status?.latest ? '（' + status.latest + '）' : ''}
          。仅在本地导入 .hbm，不自动下载第三方统计。
        </p>
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy} variant="secondary" size="sm" onClick={() => void run('status')}>
            检查版本
          </Button>
          {status?.available && (
            <Button disabled={busy} size="sm" onClick={() => void run('import')}>
              校验并导入
            </Button>
          )}
          {status?.canRestore && (
            <Button disabled={busy} size="sm" variant="outline" onClick={() => void run('restore')}>
              移除导入副本
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
