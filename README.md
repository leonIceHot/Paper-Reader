# PaperTwin — Gemini 即時論文雙語翻譯閱讀器

一款串接 Google Gemini API（`@google/genai` 串流架構）的學術論文即時雙語閱讀器，支援 PDF 拖放解析、arXiv 論文直載、LaTeX/KaTeX 數學公式渲染、全篇術語一致性表、反白即時提問與全文結構化導讀。

## 核心功能

- **多來源論文匯入**：
  - 拖放本機 `.pdf`（自動辨識單欄／雙欄學術論文排版，保留頁碼對照）
  - 輸入 **arXiv 網址或編號**（例如 `1706.03762`）由本機後端直抓官方 PDF 與標題作者
  - 貼上 Markdown / LaTeX / 純文字論文段落
  - 內建 *Attention Is All You Need* 範例論文，一鍵試用
- **雙模式雙語閱讀**：
  - **雙欄結構對照模式**：左側原文、右側即時串流繁體中文譯文，逐段對齊並支援單段重譯、複製、匯出雙語 `.md`
  - **PDF 原稿 + 即時翻譯模式**：左側高解析度 PDF 頁面（支援翻頁與縮放），右側同步顯示當頁各段即時串流譯文
- **Gemini 學術導讀助手（Copilot）**：
  - **即時解析**：反白論文任意句子或公式，立即串流解析概念與推導
  - **全文導讀**：一鍵生成研究動機、核心創新、關鍵實驗與限制報告
  - **術語表**：AI 自動萃取全篇核心專有名詞並注入翻譯提示，確保全篇譯名一致
- **Gemini 4 模型與個人化設定**：
  - 預設串接最新 **Gemini 4** 系列：`gemini-4-neon`（極速串流預設）、`gemini-4-hydrogen`（穩定精讀）、`gemini-4-carbon`（旗艦深度推理），並相容 `gemini-2.5-flash` 與自訂模型 ID
  - 支援 Gemini 4 原生 `thinkingConfig.thinkingLevel`（`minimal` / `low` / `medium` / `high`），自動省略不適用的 `temperature` 參數
  - 支援「精準學術 / 流暢導讀 / 要點速讀」三種翻譯風格、平行串流數與本機翻譯快取
  - 跟隨系統深淺色主題，並可於頂部工具列或設定切換「系統 / 淺色 / 深色」

## 快速啟動

```bash
npm install
npm run dev
```

啟動後開啟瀏覽器前往 `http://localhost:5173`：
1. 在右上角「設定」填入您的 [Google AI Studio Gemini API Key](https://aistudio.google.com/apikey)（或複製 `.env.example` 為 `.env` 並填入 `GEMINI_API_KEY`）。
2. 拖放 PDF、輸入 arXiv 編號，或點擊「載入內建範例」即可開始即時雙語閱讀！

### 正式建置與單埠啟動

```bash
npm run build
npm start
```
