import type { ServerPropertySchema } from './types'

/**
 * Aikar's Flags — Minecraft 社群公認的 G1GC 最佳化參數
 * 針對 > 12GB 記憶體會自動調整區段大小與門檻
 */
export function buildAikarFlags(maxMemoryMb: number): string[] {
  const isHighMemory = maxMemoryMb >= 12288
  return [
    '-XX:+UseG1GC',
    '-XX:+ParallelRefProcEnabled',
    '-XX:MaxGCPauseMillis=200',
    '-XX:+UnlockExperimentalVMOptions',
    '-XX:+DisableExplicitGC',
    '-XX:+AlwaysPreTouch',
    isHighMemory ? '-XX:G1NewSizePercent=40' : '-XX:G1NewSizePercent=30',
    isHighMemory ? '-XX:G1MaxNewSizePercent=50' : '-XX:G1MaxNewSizePercent=40',
    isHighMemory ? '-XX:G1HeapRegionSize=16M' : '-XX:G1HeapRegionSize=8M',
    isHighMemory ? '-XX:G1ReservePercent=15' : '-XX:G1ReservePercent=20',
    '-XX:G1HeapWastePercent=5',
    '-XX:G1MixedGCCountTarget=4',
    isHighMemory ? '-XX:InitiatingHeapOccupancyPercent=20' : '-XX:InitiatingHeapOccupancyPercent=15',
    '-XX:G1MixedGCLiveThresholdPercent=90',
    '-XX:G1RSetUpdatingPauseTimePercent=5',
    '-XX:SurvivorRatio=32',
    '-XX:+PerfDisableSharedMem',
    '-XX:MaxTenuringThreshold=1',
    '-Dusing.aikars.flags=https://mcflags.emc.gs',
    '-Daikars.new.flags=true'
  ]
}

/**
 * 依 Minecraft 版本推算建議的最低 Java 主版本號
 */
export function getRecommendedJavaMajor(mcVersion: string): number {
  const match = mcVersion.match(/^(\d+)\.(\d+)(?:\.(\d+))?/)
  if (!match) return 21
  const major = Number(match[1])
  const minor = Number(match[2])
  const patch = Number(match[3] ?? 0)

  if (major > 1) return 21
  if (minor >= 21) return 21
  if (minor === 20 && patch >= 5) return 21
  if (minor >= 18) return 17
  if (minor === 17) return 16
  return 8
}

export const SERVER_PROPERTY_SCHEMAS: ServerPropertySchema[] = [
  {
    key: 'motd',
    label: '伺服器標語 (MOTD)',
    description: '顯示在多人遊戲伺服器列表中的副標題',
    type: 'text',
    category: 'basic',
    defaultValue: 'A Minecraft Server'
  },
  {
    key: 'max-players',
    label: '最大玩家數',
    description: '同時可上線的玩家人數上限',
    type: 'number',
    category: 'basic',
    defaultValue: '20'
  },
  {
    key: 'online-mode',
    label: '正版驗證',
    description: '開啟後僅允許登入 Mojang/Microsoft 正版帳號的玩家加入',
    type: 'boolean',
    category: 'basic',
    defaultValue: 'true'
  },
  {
    key: 'white-list',
    label: '啟用白名單',
    description: '僅允許白名單內的玩家連線進入伺服器',
    type: 'boolean',
    category: 'basic',
    defaultValue: 'false'
  },
  {
    key: 'enforce-whitelist',
    label: '強制重載白名單',
    description: '重載白名單時將不在名單中的在線玩家踢出',
    type: 'boolean',
    category: 'basic',
    defaultValue: 'false'
  },
  {
    key: 'gamemode',
    label: '預設遊戲模式',
    description: '新玩家加入時的預設遊玩模式',
    type: 'select',
    category: 'gameplay',
    options: [
      { value: 'survival', label: '生存 (Survival)' },
      { value: 'creative', label: '創造 (Creative)' },
      { value: 'adventure', label: '冒險 (Adventure)' },
      { value: 'spectator', label: '旁觀 (Spectator)' }
    ],
    defaultValue: 'survival'
  },
  {
    key: 'difficulty',
    label: '遊戲難度',
    description: '決定怪物生成與傷害強度',
    type: 'select',
    category: 'gameplay',
    options: [
      { value: 'peaceful', label: '和平 (Peaceful)' },
      { value: 'easy', label: '簡單 (Easy)' },
      { value: 'normal', label: '普通 (Normal)' },
      { value: 'hard', label: '困難 (Hard)' }
    ],
    defaultValue: 'normal'
  },
  {
    key: 'hardcore',
    label: '極限模式 (Hardcore)',
    description: '玩家死亡後將轉為旁觀模式且難度鎖定困難',
    type: 'boolean',
    category: 'gameplay',
    defaultValue: 'false'
  },
  {
    key: 'pvp',
    label: '允許玩家對戰 (PVP)',
    description: '玩家之間是否可以互相造成傷害',
    type: 'boolean',
    category: 'gameplay',
    defaultValue: 'true'
  },
  {
    key: 'allow-flight',
    label: '允許飛行',
    description: '允許使用模組或飛行功能而不被系統誤判踢出',
    type: 'boolean',
    category: 'gameplay',
    defaultValue: 'false'
  },
  {
    key: 'enable-command-block',
    label: '啟用指令方塊',
    description: '是否允許指令方塊執行指令',
    type: 'boolean',
    category: 'gameplay',
    defaultValue: 'false'
  },
  {
    key: 'spawn-protection',
    label: '重生點保護半徑',
    description: '非管理員無法破壞重生點周圍方塊的範圍（0 代表關閉）',
    type: 'number',
    category: 'gameplay',
    defaultValue: '16'
  },
  {
    key: 'level-name',
    label: '世界資料夾名稱',
    description: '主世界存檔目錄名稱（預設 world）',
    type: 'text',
    category: 'world',
    defaultValue: 'world'
  },
  {
    key: 'level-seed',
    label: '世界種子碼',
    description: '留空將隨機生成新世界種子',
    type: 'text',
    category: 'world',
    defaultValue: ''
  },
  {
    key: 'view-distance',
    label: '可視距離 (Chunks)',
    description: '伺服器傳送給玩家的最大區塊半徑（建議 8–12）',
    type: 'number',
    category: 'world',
    defaultValue: '10'
  },
  {
    key: 'simulation-distance',
    label: '模擬距離 (Chunks)',
    description: '生物與紅石會運作的區塊半徑（建議 6–10）',
    type: 'number',
    category: 'world',
    defaultValue: '10'
  },
  {
    key: 'allow-nether',
    label: '啟用地獄 (Nether)',
    description: '是否允許玩家透過傳送門進入地獄',
    type: 'boolean',
    category: 'world',
    defaultValue: 'true'
  },
  {
    key: 'server-port',
    label: '伺服器埠號 (Port)',
    description: '預設為 25565；同時開多個伺服器請設定不同埠號',
    type: 'number',
    category: 'network',
    defaultValue: '25565'
  },
  {
    key: 'server-ip',
    label: '綁定 IP 位址',
    description: '通常留空以監聽所有網路介面',
    type: 'text',
    category: 'network',
    defaultValue: ''
  },
  {
    key: 'enable-status',
    label: '回應狀態查詢',
    description: '允許用戶端與本面板查詢在線人數與延遲',
    type: 'boolean',
    category: 'network',
    defaultValue: 'true'
  },
  {
    key: 'max-tick-time',
    label: '單 Tick 最大容忍時間 (ms)',
    description: '超過此時間視為卡死並自動關閉（設為 -1 停用看門狗）',
    type: 'number',
    category: 'network',
    defaultValue: '60000'
  }
]

export const BEDROCK_PROPERTY_SCHEMAS: ServerPropertySchema[] = [
  {
    key: 'server-name',
    label: '伺服器名稱',
    description: '顯示在基岩版多人遊戲列表中的伺服器標題',
    type: 'text',
    category: 'basic',
    defaultValue: 'Dedicated Server'
  },
  {
    key: 'max-players',
    label: '最大玩家數',
    description: '同時可上線的玩家人數上限',
    type: 'number',
    category: 'basic',
    defaultValue: '10'
  },
  {
    key: 'online-mode',
    label: 'Xbox Live 正版驗證',
    description: '開啟後僅允許登入 Xbox Live 帳號的玩家加入',
    type: 'boolean',
    category: 'basic',
    defaultValue: 'true'
  },
  {
    key: 'allow-list',
    label: '啟用白名單 (Allowlist)',
    description: '僅允許 allowlist.json 內的玩家連線進入',
    type: 'boolean',
    category: 'basic',
    defaultValue: 'false'
  },
  {
    key: 'gamemode',
    label: '預設遊戲模式',
    description: '新玩家加入時的預設遊玩模式',
    type: 'select',
    category: 'gameplay',
    options: [
      { value: 'survival', label: '生存 (Survival)' },
      { value: 'creative', label: '創造 (Creative)' },
      { value: 'adventure', label: '冒險 (Adventure)' }
    ],
    defaultValue: 'survival'
  },
  {
    key: 'force-gamemode',
    label: '強制套用預設遊戲模式',
    description: '玩家每次登入時是否強制切換回預設遊戲模式',
    type: 'boolean',
    category: 'gameplay',
    defaultValue: 'false'
  },
  {
    key: 'difficulty',
    label: '遊戲難度',
    description: '決定怪物生成與傷害強度',
    type: 'select',
    category: 'gameplay',
    options: [
      { value: 'peaceful', label: '和平 (Peaceful)' },
      { value: 'easy', label: '簡單 (Easy)' },
      { value: 'normal', label: '普通 (Normal)' },
      { value: 'hard', label: '困難 (Hard)' }
    ],
    defaultValue: 'easy'
  },
  {
    key: 'allow-cheats',
    label: '允許作弊與指令',
    description: '開啟後管理員可在遊戲內使用作弊指令',
    type: 'boolean',
    category: 'gameplay',
    defaultValue: 'false'
  },
  {
    key: 'default-player-permission-level',
    label: '新玩家預設權限',
    description: '首次加入伺服器的玩家權限等級',
    type: 'select',
    category: 'gameplay',
    options: [
      { value: 'visitor', label: '訪客 (Visitor)' },
      { value: 'member', label: '成員 (Member)' },
      { value: 'operator', label: '管理員 (Operator)' }
    ],
    defaultValue: 'member'
  },
  {
    key: 'level-name',
    label: '世界資料夾名稱',
    description: '位於 worlds/ 目錄下的世界名稱',
    type: 'text',
    category: 'world',
    defaultValue: 'Bedrock level'
  },
  {
    key: 'level-seed',
    label: '世界種子碼',
    description: '留空將隨機生成新世界種子',
    type: 'text',
    category: 'world',
    defaultValue: ''
  },
  {
    key: 'view-distance',
    label: '可視距離 (Chunks)',
    description: '玩家端最大可視區塊半徑（基岩版預設 32）',
    type: 'number',
    category: 'world',
    defaultValue: '32'
  },
  {
    key: 'tick-distance',
    label: '模擬距離 (Chunks)',
    description: '區塊模擬更新範圍（4–12，預設 4）',
    type: 'number',
    category: 'world',
    defaultValue: '4'
  },
  {
    key: 'texturepack-required',
    label: '強制要求資源包',
    description: '要求加入的玩家必須下載並套用伺服器資源包',
    type: 'boolean',
    category: 'world',
    defaultValue: 'false'
  },
  {
    key: 'server-port',
    label: 'IPv4 連接埠 (UDP / TCP)',
    description: '基岩版預設 19132（RakNet 走 UDP、NetherNet 信令走 TCP）',
    type: 'number',
    category: 'network',
    defaultValue: '19132'
  },
  {
    key: 'transport',
    label: '網路傳輸協議 (Transport)',
    description: '使用 playit.gg 或傳統單一 UDP 埠轉發請選 raknet；1.26+ 預設為 nethernet',
    type: 'select',
    category: 'network',
    options: [
      { value: 'raknet', label: 'RakNet (UDP，推薦搭配 playit.gg / 埠轉發)' },
      { value: 'nethernet', label: 'NetherNet (1.26+ 新版 WebRTC 協議)' }
    ],
    defaultValue: 'raknet'
  },
  {
    key: 'server-portv6',
    label: 'IPv6 連接埠 (UDP)',
    description: '基岩版預設 IPv6 UDP 19133',
    type: 'number',
    category: 'network',
    defaultValue: '19133'
  },
  {
    key: 'player-idle-timeout',
    label: '閒置踢出時間 (分鐘)',
    description: '玩家掛機超過此分鐘數自動踢出（0 代表停用）',
    type: 'number',
    category: 'network',
    defaultValue: '30'
  }
]
