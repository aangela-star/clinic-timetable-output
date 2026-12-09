# 官網發布第一階段：實作與啟用交接

更新日期：2026-12-09。程式已在本機整合與測試；未部署、未變更官網、未建立 Google 資源。

## 已確認的使用方式

門診表產生器是班表統一管理入口。同仁從不同設備登入、載入並編輯雲端班表；儲存與發布分開。每個官網各自預覽、確認、查詢結果；成功的站點不因另一站失敗而重送。高清 PNG 與列印保留。

使用者已確認毅安目前是一張雙院完整月曆表，不再採用歷史四張圖假設。2026-12-09 只讀觀察 Safari 已登入毅安的 `admin/index.php?op=time&sub=set`，使用 CKEditor，可檢視原始碼；未編輯欄位、上傳或送出。兩站公開頁均標示 115 年 12 月。

使用者選擇優先使用固定圖片網址；目前電腦就是可作備援的 Mac mini。正常發布將由既有 Vercel／Apps Script／Google 儲存處理，不需要 Mac mini 開機或持續登入 CMS。固定圖片服務的線上效能與可用性仍須實測，不能用本機結果宣稱已可正式使用。

## 本次整合

分支 `codex/website-publish-phase1`，基底 `origin/feat/calendar-release` 的 `6a4dd4f`。原分支 `codex/calendar-visit-note` 的 `d8fd026` 保留。release 已移除主要測試／副本標示；本次補上本機模式文案、就診提醒與異動清單標題，保留未完成班表的草稿提示與 release 的雲端、停診與匯出修正。

- `calendar-export.js`：官網下載與發布共用 A4 PNG；同步固定月份、SVG、上方院別與檔名，非同步產生不受後續編輯影響。官網圖為 2480 × 3506，沿用 release 的 A4 比例；舊海報 2160 × 3840 驗證保持獨立。
- `website-publish.js`：兩站各自預覽與明確確認；未儲存或未完成班表阻擋發布。確認前保存待核對識別資料；不明結果只允許查詢，重新載入頁面仍保留保護。確認回應遺失或網路層重送時，伺服器同一筆核准最多更新一次。
- `api/website-publish.js`：既有伺服器登入、目的地白名單、每站獨立啟用條件。未啟用時明確拒絕，不啟用舊 CMS 寫入流程。
- `publish-core.js` 與 adapter：比對實際月曆班表／醫師／異動，修正舊程式只比較 clinics 中繼資料的缺口；預覽後、確認前重新核對雲端。讀取使用 `loadReadOnly` 並要求 readOnly 證據。
- 發布儲存：同一獨立紀錄簿內，晉安使用既有第 1 列、毅安第 2 列，工作以目標綁定；跨站核准不能通用。各站持久記錄發布月份、時間、版本、圖片雜湊與驗證結果。結果寫入失敗不重做圖片更新，先顯示待核對。
- 查詢：其他登入設備可查到各站目前的已驗證月份與圖片狀態，不傳回工作 nonce、伺服器身份或 Drive 檔案 ID。

## 固定網址與設定

| 官網 | 公開頁 | 固定圖片 |
|---|---|---|
| 晉安 | https://www.tainanrehab.com/time.html | https://clinic-timetable-output.vercel.app/api/publish-image |
| 毅安 | https://www.ian-tainan.com/time.html | https://clinic-timetable-output.vercel.app/api/publish-image?channel=yian-website |

晉安沿用 `PUBLISH_IMAGE_ENABLED`、`PUBLISH_FLOW_ENABLED`、`PUBLISH_PUBLIC_PAGE_URL`、`PUBLISH_PUBLIC_IMAGE_URL`、`PUBLISH_PUBLIC_TARGET_SHA256`。毅安使用同名加 `YIAN_` 前綴的獨立設定，不能繼承晉安開關。

Google 端沿用既有 Apps Script 與 server secret。發布資料必須使用獨立於正式班表的私人紀錄簿 `PUBLISH_SPREADSHEET_ID`、私人圖片資料夾 `PUBLISH_FOLDER_ID`，與 `PUBLISH_STORE_ENABLED`。不新增資料庫服務；不使用正式班表 Sheet 存放發布日誌。

2026-12-09 唯讀 Vercel CLI 確認連結為 `aangela-stars-projects/clinic-timetable-output`，Node 24.x。正式環境變數清單尚未出現上述圖片／發布開關。未讀出密鑰、未改任何設定。Vercel connector 對該專案回 404，既有 CLI 身份可正確讀取專案。

## 驗證證據

- `node --test tests/*.test.cjs`：562 通過、0 失敗、0 跳過（包含 localhost 測試）。
- Python runtime 的 `python3 -m unittest discover -s tests -p 'test_*.py'`：12 通過。系統 Python 缺 Pillow，改用既有 bundled runtime；未安裝新套件。
- `tests/website_publish.browser.cjs`：隔離 Chromium、只允許 localhost；兩站預覽／確認、更新後 502、重開頁面、僅查詢復原、各站 pointer 只增一次、手機無溢出均通過。使用歷史完整測試 fixture，不是這次正式發布內容。
- 桌面與手機截圖：`/private/tmp/clinic-website-phase1-evidence/`。
- `legacy.html`、`timetable-poster.js` 未修改；原高清下載／列印規格保留。

## 尚待正式啟用與驗收

1. 審核並批准正式程式部署與 Google 資源設定。先確認是否已有可用的獨立私人紀錄簿／圖片資料夾，沒有才建立；實際 ID 尚未查明。
2. 更新既有 Apps Script 部署，設定 Google 發布儲存。先維持兩站正常發布開關關閉；正式班表資料不得因設定或測試被改寫。
3. 由人員核對當月已存雲端班表與兩站實際 PNG，再初始化固定圖片。需使用明確核准的當月內容，不能以本機十一月 fixture 當正式資料。
4. 驗證兩個固定圖片網址可匿名讀取、PNG 雜湊／比例／文字正確、載入時間與連續讀取可靠。既有 Apps Script 回應延遲、Vercel 執行時間與流量容量需實測；失敗不切換官網。
5. 準備並確認兩站精確 CMS 修改：只替換既有月曆圖 src，使用等比例顯示，不保留 675 × 1200 的長型圖固定比例。頁面外層的固定月份文字與 SEO 若仍是十二月，應一併審閱改成不綁月份的「最新醫師門診表」，避免將來圖片已換月、標題仍舊月。
6. 保存原 HTML 與圖片還原資料，經核准後一次切換。公開頁核對成功後取得真實 target fingerprint，設定各站網址與 fingerprint，再啟用確認發布。
7. 用另一設備實測雲端載入、預覽、確認、各站結果與單站失敗復原。保留高清下載／列印驗收。

依 AGENTS.md：正式合併與正式部署需要明確人員批准。本文與本機測試不代表批准官網切換、資源建立或正式班表發布。
