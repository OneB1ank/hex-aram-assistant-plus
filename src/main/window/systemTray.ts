import { APP_NAME } from '@shared/appBrand'
import { app, Menu, nativeImage, Notification, Tray } from 'electron'
import { notifyDiagnosticsReadinessChanged, runtime, updateService } from '../state/runtimeStore'

export interface SystemTrayActions {
  showMainWindow: () => void
  toggleHud: () => void
  manualOcr: () => void
}

let actions: SystemTrayActions | null = null
let elevationWarningActive = false

function trayTitle(): string {
  return elevationWarningActive
    ? `${APP_NAME} · 权限冲突，请以管理员身份重启`
    : `${APP_NAME} · 海克斯大乱斗助手`
}

function refreshMenu(): void {
  if (!runtime.tray || !actions) return
  runtime.tray.setContextMenu(
    Menu.buildFromTemplate([
      ...(elevationWarningActive
        ? [{ label: `权限冲突：请以管理员身份重启 ${APP_NAME}`, enabled: false }]
        : []),
      { label: '打开海斗攻略图鉴与设置中心', click: actions.showMainWindow },
      { label: '显示/隐藏局内原位 HUD', click: actions.toggleHud },
      { label: '手动识别当前强化', click: actions.manualOcr },
      {
        label: '检查软件版本更新...',
        click: () => {
          actions?.showMainWindow()
          updateService.checkForUpdates().catch(() => {})
        }
      },
      { type: 'separator' },
      {
        label: `彻底退出 ${APP_NAME}`,
        click: () => {
          runtime.isQuitting = true
          app.quit()
        }
      }
    ])
  )
}

export function createSystemTray(iconPath: string, nextActions: SystemTrayActions): void {
  try {
    actions = nextActions
    runtime.tray = new Tray(nativeImage.createFromPath(iconPath).resize({ width: 18, height: 18 }))
    elevationWarningActive = runtime.elevationMismatchActive
    runtime.tray.setToolTip(trayTitle())
    refreshMenu()
    runtime.tray.on('double-click', actions.showMainWindow)
  } catch (err) {
    console.warn('[Tray] Failed to create tray:', err)
  }
}

export function updateSystemElevationWarning(active: boolean, showMainWindow: () => void): void {
  runtime.elevationMismatchActive = active
  if (active === elevationWarningActive) return
  elevationWarningActive = active
  notifyDiagnosticsReadinessChanged()
  if (runtime.tray && !runtime.tray.isDestroyed()) {
    runtime.tray.setToolTip(trayTitle())
    refreshMenu()
  }
  if (!active) {
    if (runtime.mainWindow && !runtime.mainWindow.isDestroyed())
      runtime.mainWindow.setTitle(APP_NAME)
    return
  }

  showMainWindow()
  runtime.mainWindow?.setTitle(`${APP_NAME} · 权限冲突：请以管理员身份重启`)
  if (Notification.isSupported()) {
    new Notification({
      title: `${APP_NAME} 检测到权限冲突`,
      body: `英雄联盟以管理员权限运行。请右键 ${APP_NAME}，选择“以管理员身份运行”，否则游戏内 HUD 无法显示。`
    }).show()
  }
}
