import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'

// This check installs applications and writes a test preference in an isolated CI user profile.
assert.ok(
  process.platform === 'win32' && process.env.GITHUB_ACTIONS === 'true',
  'Installer QA runs only on an isolated Windows GitHub runner'
)
const root = resolve(import.meta.dirname, '..')
const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
const require = createRequire(import.meta.url)
const builderRequire = createRequire(require.resolve('electron-builder/package.json'))
const appRequire = createRequire(builderRequire.resolve('app-builder-lib/package.json'))
const asar = appRequire('@electron/asar')
const temporary = await mkdtemp(join(tmpdir(), 'hexbuddy-install-'))
const installDir = join(temporary, 'app')
const reportDir = join(root, '.qa', 'install-win32-x64')
const checks = []
const runId = randomUUID()
let prefsPath,
  previousPrefs,
  prefsWritten = false

async function run(executable, args, env = process.env) {
  await new Promise((done, reject) => {
    const child = spawn(executable, args, {
      env,
      stdio: 'inherit',
      windowsHide: true,
      timeout: 150_000
    })
    child.once('error', reject)
    child.once('exit', (code, signal) =>
      code === 0 && !signal
        ? done()
        : reject(new Error(`${basename(executable)} failed: ${code ?? signal}`))
    )
  })
}
function installedManifest() {
  const archive = join(installDir, 'resources', 'app.asar')
  // NSIS replaces this exact path. ASAR caches offsets by pathname, so a header
  // read before the upgrade must not be reused for the newly installed archive.
  asar.uncache(archive)
  return JSON.parse(asar.extractFile(archive, 'package.json').toString())
}

try {
  await mkdir(reportDir, { recursive: true })
  // Build an older Plus NSIS package on this isolated runner. Never install the upstream app.
  const baselineVersion = '0.0.1'
  const baselineDir = join(temporary, 'baseline')
  const { build, Platform, Arch } = require('electron-builder')
  await build({
    targets: Platform.WINDOWS.createTarget(['nsis'], Arch.x64),
    publish: 'never',
    projectDir: root,
    config: {
      ...manifest.build,
      directories: { ...manifest.build.directories, output: baselineDir },
      extraMetadata: { version: baselineVersion }
    }
  })
  const baselinePath = join(baselineDir, `HexBuddyPlus-Setup-${baselineVersion}.exe`)
  await run(baselinePath, ['/S', `/D=${installDir}`])
  const old = installedManifest()
  assert.equal(old.name, manifest.name)
  assert.equal(old.version, baselineVersion)
  checks.push({ name: 'isolated Plus baseline verified and installed', status: 'passed' })

  const appName = old.productName || old.name
  assert.ok(typeof appName === 'string' && appName !== '..' && basename(appName) === appName)
  assert.ok(process.env.APPDATA)
  const profile = join(process.env.APPDATA, appName)
  await mkdir(profile, { recursive: true })
  prefsPath = join(profile, 'hexbuddy-prefs-v3.json')
  previousPrefs = await readFile(prefsPath).catch((error) => {
    if (error.code !== 'ENOENT') throw error
    return null
  })
  const marker = JSON.stringify({ hudScale: 1.15, onboardingDismissed: true })
  await writeFile(prefsPath, marker)
  prefsWritten = true
  await run(join(root, 'release', `HexBuddyPlus-Setup-${manifest.version}.exe`), [
    '/S',
    `/D=${installDir}`
  ])
  assert.equal(installedManifest().version, manifest.version)
  assert.equal(await readFile(prefsPath, 'utf8'), marker)
  checks.push({ name: 'Plus NSIS upgrade preserves the preference file', status: 'passed' })
  await run(process.execPath, [
    join(root, 'scripts', 'verify-packaged-app.mjs'),
    installDir,
    '--report',
    join(reportDir, 'installed-package.json')
  ])
  checks.push({
    name: 'installed production entries, seed and native dependency load',
    status: 'passed'
  })

  const portableReport = join(temporary, 'portable.json')
  const probe = join(temporary, 'portable-probe.cjs')
  await writeFile(
    probe,
    `
    const assert = require('node:assert/strict');
    const { join } = require('node:path');
    const appRequire = require('node:module').createRequire(join(process.resourcesPath, 'app.asar', 'package.json'));
    assert.equal(appRequire('./package.json').version, ${JSON.stringify(manifest.version)});
    assert.equal(typeof appRequire('koffi').load, 'function');
    require('node:fs').writeFileSync(${JSON.stringify(portableReport)}, JSON.stringify({runId:${JSON.stringify(runId)},version:${JSON.stringify(manifest.version)},platform:process.platform,arch:process.arch,electron:process.versions.electron}));
  `
  )
  await run(join(root, 'release', `HexBuddyPlus-Portable-${manifest.version}.exe`), [probe], {
    ...process.env,
    ELECTRON_RUN_AS_NODE: '1'
  })
  const portable = JSON.parse(await readFile(portableReport, 'utf8'))
  assert.equal(portable.runId, runId)
  assert.equal(portable.platform, 'win32')
  assert.equal(portable.arch, 'x64')
  checks.push({
    name: 'actual Portable wrapper extracts and runs its packaged Electron and Koffi',
    status: 'passed',
    runtime: portable
  })
} catch (error) {
  checks.push({ name: 'Windows installer verification', status: 'failed', detail: String(error) })
  process.exitCode = 1
} finally {
  if (prefsWritten) {
    if (previousPrefs) await writeFile(prefsPath, previousPrefs)
    else await rm(prefsPath, { force: true })
  }
  const report = {
    runId,
    version: manifest.version,
    platform: process.platform,
    checks,
    pending: [
      '真实游戏与当前模式样本',
      '高 DPI／多屏与输入穿透',
      '真实在线更新交互及便携版手动替换流程'
    ]
  }
  await mkdir(reportDir, { recursive: true })
  await writeFile(join(reportDir, 'report.json'), JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report, null, 2))
  await rm(temporary, { recursive: true, force: true, maxRetries: 5 }).catch(() => {})
}
