# MC Server Manager

本機桌面端 Minecraft 伺服器管理系統，採用 **Electron + React + TypeScript + Tailwind CSS** 建置，專為個人與小圈子在本機管理 1–5 個 Java Minecraft 伺服器設計。

## 主要功能

- **五大核心一鍵建服與既有匯入**：內建 **Paper**、**Fabric**、**Forge**、**NeoForge**、**Vanilla** 官方 API 版本查詢與進度下載；Forge / NeoForge 自動執行 `--installServer` 並以 `@win_args.txt` 啟動；亦可直接匯入既有伺服器資料夾。
- **Modrinth 線上商店 + 本地模組插件管理**：支援在軟體內搜尋 Modrinth 並自動篩選伺服器相容版本一鍵安裝 `.jar`，亦支援拖曳本地檔案安裝、自動解析 `fabric.mod.json` / `mods.toml` / `neoforge.mods.toml` / `plugin.yml` 與一鍵啟用/停用。
- **玩家與權限管理面板**：視覺化檢視在線玩家（一鍵踢出 / 設 OP / 封鎖），離線與運行中皆可管理 `ops.json`、`whitelist.json`（含白名單總開關）與 `banned-players.json`。
- **內建檔案管理器與文字編輯器**：安全限制於實例目錄內瀏覽、建立資料夾、改名與刪除，點擊 `.yml` / `.json` / `.toml` / `.properties` / `.txt` 可直接編輯並以 `Ctrl+S` 儲存。
- **本機多版本 Java 自動偵測與 JVM 最佳化**：自動掃描環境變數與常見 JDK 目錄，依 Minecraft 版本建議 Java 8 / 17 / 21，內建一鍵啟用 Aikar's Flags。
- **即時彩色終端機 (Console)**：原生管理 Java 子進程並強制 UTF-8 編碼、ANSI 色彩渲染、日誌篩選、快捷指令與上下鍵指令歷史。
- **視覺化 `server.properties` 與世界熱備份還原**：無損保留既有檔案註解；支援運行中熱備份（`save-off` → `save-all flush` → 壓縮 → `save-on`）、定時排程與還原前防呆快照。
- **系統匣常駐與防誤關保護**：關閉視窗縮小至系統匣，結束程式前若尚有伺服器運行將提示安全關機。

## 常用指令

```bash
# 開發模式啟動桌面應用程式
npm run dev

# 執行 TypeScript 型別檢查
npm run typecheck

# 執行單元測試
npm test

# 建置產出
npm run build

# 打包 Windows 獨立安裝檔 (.exe)
npm run dist:win
```
