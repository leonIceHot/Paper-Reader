export type TranslationStyle = 'academic' | 'accessible' | 'summary';
export type ThinkingLevelOption = 'minimal' | 'low' | 'medium' | 'high';
export type DisplayLangMode = 'both' | 'zh' | 'en' | 'pdf';
export type FontSizeMode = 'sm' | 'md' | 'lg';
export type ColorSchemePreference = 'system' | 'light' | 'dark';

export interface GlossaryItem {
  id: string;
  term: string;
  fullEn?: string;
  translation: string;
  note?: string;
}

export interface PaperSegment {
  id: string;
  page: number;
  index: number;
  type: 'title' | 'heading' | 'subheading' | 'paragraph';
  text: string;
}

export interface PaperDocument {
  id: string;
  title: string;
  titleZh?: string;
  authors?: string;
  venue?: string;
  keywords?: string[];
  source: 'pdf' | 'arxiv' | 'text' | 'sample';
  arxivId?: string;
  totalPages: number;
  segments: PaperSegment[];
  initialGlossary?: GlossaryItem[];
  pdfBytes?: ArrayBuffer;
}

export interface TranslationEntry {
  text: string;
  status: 'idle' | 'streaming' | 'done' | 'error';
  error?: string;
  style: TranslationStyle;
  targetLanguage: string;
}

export interface AppSettings {
  apiKey: string;
  model: string;
  customModel: string;
  thinkingLevel: ThinkingLevelOption;
  targetLanguage: string;
  style: TranslationStyle;
  concurrency: number;
}

export interface HealthStatus {
  status: string;
  hasServerApiKey: boolean;
  defaultModel: string;
}

export interface ExplainMessage {
  id: string;
  selection: string;
  question: string;
  answer: string;
  status: 'streaming' | 'done' | 'error';
  error?: string;
}
