import { describe, it, expect, afterEach } from 'vitest'
import { promises as fs } from 'fs'
import path from 'path'
import os from 'os'
import { parseProperties, serializeProperties } from '../src/shared/properties'
import { BEDROCK_PROPERTY_SCHEMAS, buildAikarFlags, getRecommendedJavaMajor } from '../src/shared/constants'
import { InstanceStore, resolveSafeChildPath } from '../src/main/services/instanceStore'
import { extractBedrockVersionFromUrl, inferMcVersionFromNeoForge } from '../src/main/services/coreDownloader'
import { buildOfflineUuid } from '../src/main/services/playerService'
import { getLocalLanAddresses } from '../src/main/services/networkService'
import { parsePlayitLine } from '../src/main/services/playitService'
import { parsePlayerConnectionEvent } from '../src/main/services/processManager'
import {
  createInstanceFolder,
  deleteInstancePath,
  listInstanceFiles,
  readInstanceTextFile,
  renameInstancePath,
  writeInstanceTextFile
} from '../src/main/services/fileService'

describe('server.properties 無損解析與序列化', () => {
  it('能正確解析鍵值並保留既有註解與未修改欄位', () => {
    const raw = [
      '#Minecraft server properties',
      '#Mon Dec 08 10:00:00 CST 2026',
      'motd=Hello World',
      'server-port=25565',
      'custom-mod-option=keep-me',
      ''
    ].join('\n')

    const parsed = parseProperties(raw)
    expect(parsed['motd']).toBe('Hello World')
    expect(parsed['server-port']).toBe('25565')
    expect(parsed['custom-mod-option']).toBe('keep-me')

    const serialized = serializeProperties(raw, {
      motd: 'Updated MOTD',
      'max-players': '50'
    })

    expect(serialized).toContain('#Minecraft server properties')
    expect(serialized).toContain('motd=Updated MOTD')
    expect(serialized).toContain('server-port=25565')
    expect(serialized).toContain('custom-mod-option=keep-me')
    expect(serialized).toContain('max-players=50')
  })
})

describe('JVM、Java 與核心版本推算工具', () => {
  it('依據 Minecraft 版本推薦正確的 Java 主版本', () => {
    expect(getRecommendedJavaMajor('1.16.5')).toBe(8)
    expect(getRecommendedJavaMajor('1.18.2')).toBe(17)
    expect(getRecommendedJavaMajor('1.20.4')).toBe(17)
    expect(getRecommendedJavaMajor('1.20.5')).toBe(21)
    expect(getRecommendedJavaMajor('1.21.4')).toBe(21)
  })

  it('Aikar Flags 依記憶體門檻切換 G1HeapRegionSize', () => {
    expect(buildAikarFlags(4096)).toContain('-XX:G1HeapRegionSize=8M')
    expect(buildAikarFlags(16384)).toContain('-XX:G1HeapRegionSize=16M')
  })

  it('正確從 NeoForge 版本號推算 Minecraft 版本', () => {
    expect(inferMcVersionFromNeoForge('21.1.119')).toBe('1.21.1')
    expect(inferMcVersionFromNeoForge('21.0.167')).toBe('1.21')
    expect(inferMcVersionFromNeoForge('20.4.237')).toBe('1.20.4')
  })

  it('產生標準格式的 Minecraft 離線 UUID v3', () => {
    const uuid = buildOfflineUuid('Steve')
    expect(uuid).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-3[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(buildOfflineUuid('Steve')).toBe(uuid)
  })

  it('正確從基岩版官方下載網址提取版本號並具備專屬設定欄位', () => {
    expect(
      extractBedrockVersionFromUrl(
        'https://www.minecraft.net/bedrockdedicatedserver/bin-win/bedrock-server-1.26.66.1.zip'
      )
    ).toBe('1.26.66.1')
    expect(BEDROCK_PROPERTY_SCHEMAS.some((s) => s.key === 'allow-list')).toBe(true)
    expect(BEDROCK_PROPERTY_SCHEMAS.some((s) => s.key === 'server-portv6')).toBe(true)
  })

  it('區網 IP 偵測能安全回傳 IPv4 陣列格式', () => {
    const lans = getLocalLanAddresses()
    expect(Array.isArray(lans)).toBe(true)
    for (const item of lans) {
      expect(item.address).toMatch(/^\d{1,3}(\.\d{1,3}){3}$/)
    }
  })

  it('正確解析 playit.gg 輸出中的 Claim URL 與基岩/Java 外網通道位址', () => {
    const claim = parsePlayitLine('\x1b[32mVisit https://playit.gg/claim/abc123XYZ to setup\x1b[0m')
    expect(claim.claimUrl).toBe('https://playit.gg/claim/abc123XYZ')

    const bedrock = parsePlayitLine('cool-tiger.gl.at.ply.gg:45678 => 127.0.0.1:19132 (minecraft-bedrock)')
    expect(bedrock.tunnel?.address).toBe('cool-tiger.gl.at.ply.gg:45678')
    expect(bedrock.tunnel?.host).toBe('cool-tiger.gl.at.ply.gg')
    expect(bedrock.tunnel?.port).toBe(45678)
    expect(bedrock.tunnel?.localPort).toBe(19132)

    const java = parsePlayitLine('my-world.gl.joinmc.link => 127.0.0.1:25565 (minecraft-java)')
    expect(java.tunnel?.address).toBe('my-world.gl.joinmc.link')
    expect(java.tunnel?.localPort).toBe(25565)
  })

  it('正確解析基岩版與 Java 版的玩家進出日誌', () => {
    expect(
      parsePlayerConnectionEvent('[2026-12-08 22:00:00:000 INFO] Player connected: Alex, xuid: 2535412345')
    ).toEqual({ type: 'join', name: 'Alex' })
    expect(
      parsePlayerConnectionEvent('[2026-12-08 22:05:00:000 INFO] Player disconnected: Alex, xuid: 2535412345')
    ).toEqual({ type: 'leave', name: 'Alex' })
    expect(parsePlayerConnectionEvent('[22:00:00 INFO]: Steve joined the game')).toEqual({
      type: 'join',
      name: 'Steve'
    })
    expect(parsePlayerConnectionEvent('[22:05:00 INFO]: Steve left the game')).toEqual({
      type: 'leave',
      name: 'Steve'
    })
  })
})

describe('安全路徑校驗、InstanceStore 與檔案服務', () => {
  let tempRoot: string | null = null

  afterEach(async () => {
    if (tempRoot) {
      await fs.rm(tempRoot, { recursive: true, force: true })
      tempRoot = null
    }
  })

  it('阻擋路徑遍歷攻擊並允許合法子路徑', () => {
    const base = path.resolve('C:/mc-test-base')
    expect(resolveSafeChildPath(base, 'world')).toBe(path.join(base, 'world'))
    expect(() => resolveSafeChildPath(base, '../secret.txt')).toThrow()
  })

  it('能建立、持久化載入、更新與刪除伺服器實例', async () => {
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'mc-mgr-test-'))
    const store = new InstanceStore(tempRoot)

    const created = await store.create({
      name: '測試伺服器',
      directory: path.join(tempRoot, 'srv-1'),
      coreType: 'neoforge',
      mcVersion: '1.21.1',
      jarFile: 'neoforge.jar',
      launchMode: 'args-file',
      argsFile: 'libraries/net/neoforged/neoforge/21.1.119/win_args.txt',
      javaPath: 'java',
      minMemoryMb: 2048,
      maxMemoryMb: 4096,
      useAikarFlags: true
    })

    const reloaded = new InstanceStore(tempRoot)
    const list = await reloaded.load()
    expect(list).toHaveLength(1)
    expect(list[0].id).toBe(created.id)
    expect(list[0].launchMode).toBe('args-file')
    expect(list[0].argsFile).toContain('win_args.txt')

    const updated = await reloaded.update({ id: created.id, maxMemoryMb: 6144 })
    expect(updated.maxMemoryMb).toBe(6144)

    await reloaded.remove(created.id, true)
    expect(reloaded.getAll()).toHaveLength(0)
  })

  it('檔案服務能安全讀寫文字檔、管理資料夾並拒絕二進位與越權存取', async () => {
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'mc-files-test-'))
    const store = new InstanceStore(tempRoot)
    const inst = await store.create({
      name: '檔案測試',
      directory: path.join(tempRoot, 'srv-files'),
      coreType: 'paper',
      mcVersion: '1.21.4',
      jarFile: 'paper.jar',
      javaPath: 'java',
      minMemoryMb: 1024,
      maxMemoryMb: 2048,
      useAikarFlags: false
    })

    await createInstanceFolder(inst, 'config')
    await writeInstanceTextFile(inst, 'config/test.yml', 'enabled: true\n')

    const readRes = await readInstanceTextFile(inst, 'config/test.yml')
    expect(readRes.content).toBe('enabled: true\n')

    await renameInstancePath(inst, 'config/test.yml', 'renamed.yml')
    const list = await listInstanceFiles(inst, 'config')
    expect(list.map((e) => e.name)).toEqual(['renamed.yml'])

    // 二進位檔應拒絕以文字編輯器開啟
    await fs.writeFile(path.join(inst.directory, 'bin.dat'), Buffer.from([0, 1, 2, 3]))
    await expect(readInstanceTextFile(inst, 'bin.dat')).rejects.toThrow(/二進位/)

    // 越權路徑應被拒絕
    await expect(readInstanceTextFile(inst, '../escape.txt')).rejects.toThrow(/安全邊界/)

    await deleteInstancePath(inst, 'config/renamed.yml')
    expect(await listInstanceFiles(inst, 'config')).toHaveLength(0)
  })
})
