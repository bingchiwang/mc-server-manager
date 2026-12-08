# Project Rules

## GitHub 自動同步規則

- 本專案每次修改、新增或刪除任何受版本控制的檔案後，在完成該次變更與必要驗證（如 `npm run typecheck` / `npm test`）時，**必須**自動將變更提交並推送至 GitHub 遠端分支（`origin main`）。
- 提交訊息必須嚴格遵守 Conventional Commits 格式（`type(scope): subject`），例如 `feat(console): add log export button`、`fix(backup): handle missing world directory`。
- 推送前先以 `git status` 確認僅包含預期變更，切勿將 `node_modules/`、`out/`、`dist/` 或任何金鑰／個人敏感資料納入版本控制。
- 若因網路或權限導致 `git push` 失敗，必須明確回報失敗原因與尚未推送的 commit，不可宣稱已完成上傳。
