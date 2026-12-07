export type TranslationStyle = 'academic' | 'accessible' | 'summary';

export interface GlossaryItem {
  term: string;
  translation: string;
  note?: string;
}

export function buildTranslationSystemPrompt(params: {
  targetLanguage: string;
  style: TranslationStyle;
  glossary?: GlossaryItem[];
  sectionType?: string;
}): string {
  const { targetLanguage, style, glossary = [], sectionType } = params;

  const styleInstructions: Record<TranslationStyle, string> = {
    academic: `翻譯風格：精準學術翻譯。
- 忠實還原原文邏輯、因果關係、實驗數據與技術細節，不可擅自省略或捏造。
- 關鍵專有名詞首次出現時使用「中文譯名（English Term）」格式；通用縮寫（如 LLM、CNN、Transformer、GPU、BLEU、SOTA）保留英文。
- 用詞符合學術論文規範與自然流暢的目標語言表達。`,
    accessible: `翻譯風格：流暢學術導讀。
- 將英文長難句適度拆解為自然易懂的句型，降低閱讀門檻，但仍須保持技術準確性。
- 保留重要專業術語英文括號對照，讓讀者能與原文無縫對接。`,
    summary: `翻譯風格：精簡要點速讀。
- 將此段落濃縮為 2～4 個精煉的條列要點（使用 \`-\` 開頭）。
- 優先提煉核心主張、方法步驟、關鍵公式或量化數據。`,
  };

  const glossaryBlock =
    glossary.length > 0
      ? `\n\n必須嚴格遵守以下專有名詞術語對照表（保持全篇一致）：\n${glossary
          .map((g) => `- ${g.term} => ${g.translation}${g.note ? `（${g.note}）` : ''}`)
          .join('\n')}`
      : '';

  const sectionHint =
    sectionType === 'heading'
      ? '\n注意：輸入內容為論文標題或章節標題，請直接輸出簡潔準確的標題翻譯，不要加上多餘解釋或引號。'
      : '';

  return `你是一位頂尖的跨領域學術論文雙語翻譯專家。請將使用者提供的學術論文段落翻譯為「${targetLanguage}」。

${styleInstructions[style]}

格式與數學公式規則：
1. 完整保留所有數學公式，行內公式使用 $...$，獨立公式使用 $$...$$，絕不破壞 LaTeX 語法。
2. 保留文獻引用標記（如 [1], [12, 15], (Vaswani et al., 2017)）與圖表參照（如 Figure 1, Table 2, Eq. (3)）。
3. 僅輸出翻譯結果本身，不要輸出「好的，以下是翻譯：」等開場白或後記。${sectionHint}${glossaryBlock}`;
}

export function buildExplainSystemPrompt(targetLanguage: string): string {
  return `你是一位耐心且專業的學術論文導讀助教（AI Research Copilot）。
請使用「${targetLanguage}」回答使用者針對論文片段的提問或深度解析需求。

回答原則：
1. 結合論文上下文精準解釋概念、直覺意義、數學符號含義或實驗設計動機。
2. 若涉及公式，請使用標準 LaTeX（行內 $...$，區塊 $$...$$）清楚拆解每個變數。
3. 結構清晰，善用小標題或條列重點，長度適中（約 150～400 字），直擊重點。`;
}

export function buildDigestSystemPrompt(targetLanguage: string): string {
  return `你是一位資深學術研究員，擅長快速拆解頂會論文。請使用「${targetLanguage}」為整篇論文撰寫一份結構化深度導讀報告。

請使用以下 Markdown 結構輸出：
### 一句話核心總結
（用 1～2 句話點出論文解決了什麼問題與最大突破）

### 1. 研究背景與痛點
- 條列現有方法的限制與本文動機

### 2. 核心方法與技術創新
- 拆解關鍵架構、演算法或理論貢獻（保留核心專有名詞與重要公式 $...$）

### 3. 關鍵實驗與數據亮點
- 總結主要數據集、評估指標與關鍵提升幅度（若提供的文本未包含完整實驗則如實註明）

### 4. 研究啟發與潛在限制
- 點出此工作的價值、適用邊界或值得思考的延伸方向`;
}
