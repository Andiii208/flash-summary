/**
 * Locates ffmpeg/ffprobe binaries.
 *
 * 批1 (plan docs/plans/2026-10-18-ux-audit-remediation.md, P22-P25): the
 * packaged runtime trusts ONE source — the electron-builder extraResources
 * layout (<resources>/ffmpeg/*.exe). The previous npm require() fallbacks
 * (ffmpeg-static / ffprobe-static are devDependencies and build.files
 * excludes them from the asar) turned a missing packaged binary into
 * MODULE_NOT_FOUND inside the shipped app — exactly the v0.7.16 field bug
 * («音频提取失败: Cannot find module 'ffprobe-static'»). Dev and tests still
 * resolve the same binaries out of node_modules, by path only: no require()
 * (so the bundle cannot contain one — the zero-require gate in
 * scripts/verify-asar.mjs pins that) and no electron import (binaries.ts
 * stays dependency-free for its eight direct test dependents, none of which
 * mocks electron).
 */
import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
import { createHash } from 'crypto'

/** extraResources destination dir under <resources> (package.json build config). */
const FFMPEG_DIR = 'ffmpeg'

function resourcesPath(): string | null {
  return (process as unknown as { resourcesPath?: string }).resourcesPath ?? null
}

/**
 * electron-builder extraResources layout: <resources>/ffmpeg/<name>.exe.
 * Returns null when the variable is absent (plain node / vitest) or the
 * file is not there (dev: resourcesPath points at the electron dist
 * resources dir, which has no ffmpeg/ subdir — see inPackagedApp).
 */
function packagedBinary(name: string): string | null {
  const resourcesDir = resourcesPath()
  if (resourcesDir == null) return null
  const candidate = join(resourcesDir, FFMPEG_DIR, `${name}.exe`)
  return existsSync(candidate) ? candidate : null
}

/**
 * Dev/test only: the npm packages ship the binaries at fixed paths under
 * the project's node_modules (ffmpeg-static/ffmpeg.exe,
 * ffprobe-static/bin/win32/x64/ffprobe.exe). Resolved by path — never
 * require()'d, so the string can never reach the bundle.
 */
function nodeModulesBinary(name: string): string | null {
  const relative = name === 'ffmpeg'
    ? join('node_modules', 'ffmpeg-static', 'ffmpeg.exe')
    : join('node_modules', 'ffprobe-static', 'bin', 'win32', 'x64', 'ffprobe.exe')
  const candidate = join(process.cwd(), relative)
  return existsSync(candidate) ? candidate : null
}

/**
 * True only inside a packaged Electron app: resourcesPath is always set
 * there and Electron's default-app flag is absent. Dev runs the default
 * app (process.defaultApp === true) and tests run plain node
 * (resourcesPath undefined) — neither is packaged, so only they may take
 * the node_modules probe. A shipped build can never silently fall back.
 */
function inPackagedApp(): boolean {
  const defaultApp = (process as unknown as { defaultApp?: boolean }).defaultApp
  return resourcesPath() != null && defaultApp == null
}

function resolveBinary(name: 'ffmpeg' | 'ffprobe'): string {
  const packaged = packagedBinary(name)
  if (packaged != null) return packaged
  if (!inPackagedApp()) {
    const dev = nodeModulesBinary(name)
    if (dev != null) return dev
  }
  const resourcesDir = resourcesPath()
  const expected = join(resourcesDir ?? '<resources>', FFMPEG_DIR, `${name}.exe`)
  throw new Error(
    `${name} binary not found: expected at ${expected} ` +
    '(electron-builder extraResources). The npm ffmpeg-static/ffprobe-static ' +
    'packages are dev-only and are never shipped — reinstall the app or check the build.'
  )
}

let cachedFfmpeg: string | null = null
let cachedFfprobe: string | null = null

export function ffmpegPath(): string {
  if (cachedFfmpeg == null) cachedFfmpeg = resolveBinary('ffmpeg')
  return cachedFfmpeg
}

export function ffprobePath(): string {
  if (cachedFfprobe == null) cachedFfprobe = resolveBinary('ffprobe')
  return cachedFfprobe
}

/**
 * 批1 (P25): the caches are module-level state; a packaged-layout test
 * case must be able to drop resolutions made under a different layout in
 * the same worker (both layouts live in tests/media-binaries.test.ts).
 * Test-only seam — production never calls it.
 */
export function __resetBinaryCacheForTests(): void {
  cachedFfmpeg = null
  cachedFfprobe = null
}

/**
 * H3 (review): sha256 fingerprint of a resolved binary. Logged once at
 * startup so the shipped ffmpeg/ffprobe identity is auditable per install
 * (npm-side tampering of the static-binary packages shows up as a
 * fingerprint change in the field logs). A hard pin lives in
 * package-lock + release verification (scripts/release.md).
 */
export function binaryFingerprint(path: string): string {
  try {
    return createHash('sha256').update(readFileSync(path)).digest('hex').slice(0, 16)
  } catch {
    return 'unavailable'
  }
}
