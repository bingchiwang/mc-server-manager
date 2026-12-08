# MC Server Manager

一款免費、開源、免指令列操作的 Windows 本機 **Minecraft 伺服器桌面管理系統**，專為個人與朋友小圈子快速開服打造。

## 快速下載安裝（一般使用者）

1. 前往 [**GitHub Releases 頁面**](https://github.com/bingchiwang/mc-server-manager/releases/latest) 下載最新的 `MC Server Manager Setup x.x.x.exe`。
2. 雙擊安裝檔完成安裝，從桌面捷徑啟動即可使用（**無需安裝 Node.js**）。

> **首次開啟 Windows 保護提示說明**  
> 本軟體為個人開源專案，未購買商業程式碼簽章憑證。若 Windows Defender SmartScreen 顯示「Windows 已保護您的電腦」，請點擊 **「其他資訊」→「仍要執行」** 即可正常安裝。

### 事前準備：安裝 Java

Minecraft 伺服器需要 Java 執行環境（軟體啟動後會自動偵測本機已安裝的所有 Java 版本）：
- **Minecraft 1.20.5 以上（含 1.21+）**：建議安裝 **Java 21**（推薦 [Eclipse Temurin 21](https://adoptium.net/)）
- **Minecraft 1.18 – 1.20.4**：建議安裝 **Java 17**
- **Minecraft 1.16.5 以下**：建議安裝 **Java 8**

### 三步驟開服

1. 開啟軟體後點擊左側 **「新增 / 匯入伺服器」**。
2. 選擇核心（推薦插件服選 **Paper**、模組服選 **Fabric / Forge / NeoForge**、原版選 **Vanilla**）與遊戲版本，點擊 **「下載核心並建立」**。
3. 建立完成後點擊右上角 **「啟動伺服器」**，待終端機顯示啟動完成，於遊戲中輸入 `localhost`（或你的 IP + 埠號）即可加入！

---

## 主要功能

- **六大核心一鍵建服與既有匯入**：內建 **Paper**、**Fabric**、**Forge**、**NeoForge**、**Vanilla** 與 **基岩版 (Bedrock Dedicated Server)** 官方 API 版本查詢與自動下載安裝；基岩版免 Java、預設 UDP `19132` 並支援 RakNet 即時人數查詢；Forge / NeoForge 自動執行 `--installServer` 並以 `@win_args.txt` 啟動；亦可直接匯入既有伺服器資料夾。
- **Modrinth 線上商店 + 本地模組插件管理**：支援在軟體內搜尋 Modrinth 並自動篩選伺服器相容版本一鍵安裝 `.jar`，亦支援拖曳本地檔案安裝、自動解析 `fabric.mod.json` / `mods.toml` / `neoforge.mods.toml` / `plugin.yml` 與一鍵啟用/停用。
- **玩家與權限管理面板**：視覺化檢視在線玩家（一鍵踢出 / 設 OP / 封鎖），離線與運行中皆可管理 `ops.json`、`whitelist.json`（含白名單總開關）與 `banned-players.json`。
- **內建檔案管理器與文字編輯器**：安全限制於實例目錄內瀏覽、建立資料夾、改名與刪除，點擊 `.yml` / `.json` / `.toml` / `.properties` / `.txt` 可直接編輯並以 `Ctrl+S` 儲存。
- **本機多版本 Java 自動偵測與 JVM 最佳化**：自動掃描環境變數與常見 JDK 目錄，依 Minecraft 版本建議 Java 版本，內建一鍵啟用 Aikar's Flags。
- **即時彩色終端機 (Console)**：原生管理 Java 子進程並強制 UTF-8 編碼、ANSI 色彩渲染、日誌篩選、快捷指令與上下鍵指令歷史。
- **視覺化 `server.properties` 與世界熱備份還原**：無損保留既有檔案註解；支援運行中熱備份（`save-off` → `save-all flush` → 壓縮 → `save-on`）、定時排程與還原前防呆快照。
- **免設路由器外網穿透（內建 playit.gg）**：於「總覽」頁面一鍵自動下載官方簽章版 `playit-agent`、開啟瀏覽器配對並自動擷取外網穿透位址（支援 Java TCP 與基岩版 UDP，手機／朋友免裝任何 VPN 軟體即可直連），並同步顯示本機、區網與外網公網 IP 一鍵複製。
- **基岩版自動維持最新版**：基岩版實例支援開服前自動檢查並無損更新至官方最新版（完整保留世界存檔與設定檔）。
- **系統匣常駐與防誤關保護**：關閉視窗縮小至系統匣，結束程式前若尚有伺服器運行將提示安全關機並自動清理背景穿透代理。

---

## 開發者指南

```bash
# 安裝依賴
npm install

# 開發模式啟動
npm run dev

# 型別檢查與單元測試
npm run typecheck
npm test

# 打包 Windows 安裝檔 (.exe)
npm run dist:win
```

## 授權條款

本專案採用 [MIT License](./LICENSE) 開源授權。
