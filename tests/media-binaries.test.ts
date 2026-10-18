import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import {
  ffmpegPath,
  ffprobePath,
  __resetBinaryCacheForTests
} from '../src/main/media/binaries'

/**
 * 批1 (plan docs/plans/2026-10-18-ux-audit-remediation.md, P22-P25):
 * binaries.ts 的 packaged 布局解析。process.resourcesPath 被 stub 到临时
 * 目录——正是这一步让解析走「打包形态」分支（resourcesPath 存在且无
 * Electron default-app 旗标），与真实安装包的运行时形状一致。不需要真
 * 二进制：布局探测只做 existsSync；也不需要 electron（其余 8 个直接依赖
 * 方无一 mock electron，本文件同样不 import）。
 */
describe('binaries.ts packaged 布局（批1 P22/P24/P25）', () => {
  let resourcesRoot: string
  const proc = process as unknown as { resourcesPath?: string }
  const originalResourcesPath = proc.resourcesPath

  beforeEach(() => {
    resourcesRoot = mkdtempSync(join(tmpdir(), 'seu-binaries-'))
    proc.resourcesPath = resourcesRoot
    __resetBinaryCacheForTests()
  })

  afterEach(() => {
    if (originalResourcesPath == null) delete proc.resourcesPath
    else proc.resourcesPath = originalResourcesPath
    rmSync(resourcesRoot, { recursive: true, force: true })
    __resetBinaryCacheForTests()
  })

  it('resources 优先：<resources>/ffmpeg/*.exe 存在时解析到那里（即使 node_modules 也有同名二进制）', () => {
    mkdirSync(join(resourcesRoot, 'ffmpeg'), { recursive: true })
    writeFileSync(join(resourcesRoot, 'ffmpeg', 'ffmpeg.exe'), 'stub')
    writeFileSync(join(resourcesRoot, 'ffmpeg', 'ffprobe.exe'), 'stub')

    expect(ffmpegPath()).toBe(join(resourcesRoot, 'ffmpeg', 'ffmpeg.exe'))
    expect(ffprobePath()).toBe(join(resourcesRoot, 'ffmpeg', 'ffprobe.exe'))
    // 「优先」的可证伪性：仓库 node_modules 里同样有这两个二进制，返回的却不是它们。
    expect(ffmpegPath()).not.toBe(join(process.cwd(), 'node_modules', 'ffmpeg-static', 'ffmpeg.exe'))
    expect(ffprobePath()).not.toBe(join(process.cwd(), 'node_modules', 'ffprobe-static', 'bin', 'win32', 'x64', 'ffprobe.exe'))
  })

  it('缺失时报清晰错误：消息带期望路径 <resources>/ffmpeg/<name>.exe，且不把打包缺失伪装成模块缺失', () => {
    expect(() => ffmpegPath()).toThrow(join(resourcesRoot, 'ffmpeg', 'ffmpeg.exe'))
    expect(() => ffprobePath()).toThrow(join(resourcesRoot, 'ffmpeg', 'ffprobe.exe'))
    // P24：错误必须指向「二进制没打进安装包」（extraResources 布局），
    // 而不是 v0.7.16 现场那条 Cannot find module 'ffprobe-static'。
    expect(() => ffmpegPath()).toThrow(/extraResources/)
    expect(() => ffmpegPath()).not.toThrow(/Cannot find module/)
    expect(() => ffprobePath()).not.toThrow(/Cannot find module/)
  })

  it('缓存重置缝：同一进程内布局切换后按新布局重新解析（__resetBinaryCacheForTests 生效）', () => {
    mkdirSync(join(resourcesRoot, 'ffmpeg'), { recursive: true })
    writeFileSync(join(resourcesRoot, 'ffmpeg', 'ffmpeg.exe'), 'stub')
    expect(ffmpegPath()).toBe(join(resourcesRoot, 'ffmpeg', 'ffmpeg.exe'))

    // 二进制被挪走但不重置缓存：仍返回旧值——这正是必须留缝的原因
    // （同一 worker 内先跑过一种布局的用例会污染后一种布局）。
    rmSync(join(resourcesRoot, 'ffmpeg'), { recursive: true, force: true })
    expect(ffmpegPath()).toBe(join(resourcesRoot, 'ffmpeg', 'ffmpeg.exe'))

    __resetBinaryCacheForTests()
    expect(() => ffmpegPath()).toThrow(join(resourcesRoot, 'ffmpeg', 'ffmpeg.exe'))
  })

  it('dev/测试布局：resourcesPath 缺失时按路径探测 node_modules 里的二进制（零 require、零 electron import）', () => {
    delete proc.resourcesPath
    __resetBinaryCacheForTests()

    expect(ffmpegPath()).toBe(join(process.cwd(), 'node_modules', 'ffmpeg-static', 'ffmpeg.exe'))
    expect(ffprobePath()).toBe(join(process.cwd(), 'node_modules', 'ffprobe-static', 'bin', 'win32', 'x64', 'ffprobe.exe'))
  })
})
