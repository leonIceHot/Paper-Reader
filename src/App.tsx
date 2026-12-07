import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  Copy,
  Download,
  FileText,
  FolderPlus,
  KeyRound,
  Lightbulb,
  Loader2,
  Menu,
  MessageSquarePlus,
  Moon,
  PanelRight,
  Play,
  RotateCw,
  Search,
  Settings,
  Sparkles,
  Square,
  Sun,
  Wand2,
  X,
} from 'lucide-react';
import {
  AppSettings,
  ColorSchemePreference,
  DisplayLangMode,
  ExplainMessage,
  FontSizeMode,
  GlossaryItem,
  HealthStatus,
  PaperDocument,
  PaperSegment,
  TranslationEntry,
  TranslationStyle,
} from './types';
import { SAMPLE_PAPER } from './data/samplePaper';
import {
  extractGlossary,
  fetchHealth,
  streamDigest,
  streamExplain,
  streamTranslate,
} from './utils/geminiClient';
import {
  applyColorScheme,
  getStoredColorScheme,
  getSystemColorScheme,
  subscribeColorSchemeStorage,
} from './utils/theme';
import { parsePdfToDocument } from './utils/pdfParser';
import { HighlightText } from './utils/highlightDom';
import { ImportDialog } from './components/ImportDialog';
import { SettingsDialog } from './components/SettingsDialog';
import { PdfPageCanvas } from './components/PdfPageCanvas';
import { RichAcademicText } from './components/RichAcademicText';
import { CopilotDrawer, CopilotTab } from './components/CopilotDrawer';
import { TermModal } from './components/TermModal';

const SETTINGS_STORAGE_KEY = 'gemini-paper-reader:settings:v2';
const LEGACY_SETTINGS_KEY = 'gemini-paper-reader:settings:v1';

const DEFAULT_SETTINGS: AppSettings = {
  apiKey: '',
  model: 'gemini-4-neon',
  customModel: '',
  thinkingLevel: 'low',
  targetLanguage: '繁體中文（台灣學術用語）',
  style: 'academic',
  concurrency: 2,
};

function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (raw) {
      return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    }
    const legacy = localStorage.getItem(LEGACY_SETTINGS_KEY);
    if (legacy) {
      const parsed = JSON.parse(legacy) as Partial<AppSettings>;
      return {
        ...DEFAULT_SETTINGS,
        apiKey: parsed.apiKey ?? '',
        targetLanguage: parsed.targetLanguage ?? DEFAULT_SETTINGS.targetLanguage,
        style: parsed.style ?? DEFAULT_SETTINGS.style,
        concurrency: parsed.concurrency ?? DEFAULT_SETTINGS.concurrency,
      };
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_SETTINGS;
}

function getCacheKey(paperId: string, style: TranslationStyle, targetLanguage: string) {
  return `gemini-paper-reader:cache:${paperId}:${style}:${targetLanguage}`;
}

interface SectionGroup {
  id: string;
  heading: PaperSegment | null;
  items: PaperSegment[];
}

interface TocEntry {
  id: string;
  label: string;
  zhLabel?: string;
  level: 'heading' | 'subheading';
  page: number;
}

export function App() {
  const [settings, setSettings] = useState<AppSettings>(loadSettings);
  const [colorScheme, setColorScheme] = useState<ColorSchemePreference>(getStoredColorScheme);
  const [health, setHealth] = useState<HealthStatus | null>(null);

  // Paper state — preloaded with SAMPLE_PAPER so the reader workspace matches the template immediately
  const [paper, setPaper] = useState<PaperDocument>(SAMPLE_PAPER);
  const [displayMode, setDisplayMode] = useState<DisplayLangMode>('both');
  const [fontSize, setFontSize] = useState<FontSizeMode>('md');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [showAllPages, setShowAllPages] = useState<boolean>(true);
  const [activeSegmentId, setActiveSegmentId] = useState<string | null>(null);
  const [activeTocId, setActiveTocId] = useState<string>('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Live bilingual search
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [searchCount, setSearchCount] = useState(0);
  const [searchCursor, setSearchCursor] = useState(0);

  // Translations & caching
  const [translations, setTranslations] = useState<Record<string, TranslationEntry>>({});
  const [isBatchTranslating, setIsBatchTranslating] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Dialogs & modals
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [selectedTerm, setSelectedTerm] = useState<GlossaryItem | null>(null);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [globalDragOver, setGlobalDragOver] = useState(false);

  // Copilot drawer
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [copilotTab, setCopilotTab] = useState<CopilotTab>('explain');
  const [explainMessages, setExplainMessages] = useState<ExplainMessage[]>([]);
  const [pendingSelection, setPendingSelection] = useState('');
  const [pendingContext, setPendingContext] = useState('');
  const [digestText, setDigestText] = useState('');
  const [digestStatus, setDigestStatus] = useState<'idle' | 'streaming' | 'done' | 'error'>('idle');
  const [digestError, setDigestError] = useState<string | undefined>();

  // Glossary (seeded from paper.initialGlossary)
  const [glossary, setGlossary] = useState<GlossaryItem[]>(SAMPLE_PAPER.initialGlossary ?? []);
  const [extractingGlossary, setExtractingGlossary] = useState(false);
  const [glossaryError, setGlossaryError] = useState<string | undefined>();

  // Floating text selection toolbar
  const [selectionPopup, setSelectionPopup] = useState<{
    text: string;
    context: string;
    x: number;
    y: number;
  } | null>(null);

  const readerMainRef = useRef<HTMLElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const batchAbortRef = useRef<AbortController | null>(null);
  const segmentAbortsRef = useRef<Map<string, AbortController>>(new Map());
  const copilotAbortRef = useRef<AbortController | null>(null);

  const effectiveModel =
    settings.model === 'custom'
      ? settings.customModel.trim() || 'gemini-4-neon'
      : settings.model;

  const hasApiKey = Boolean(settings.apiKey.trim() || health?.hasServerApiKey);

  const isDarkEffective =
    colorScheme === 'dark' || (colorScheme === 'system' && getSystemColorScheme() === 'dark');

  // Persist settings
  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // ignore
    }
  }, [settings]);

  // Cross-tab color scheme sync
  useEffect(() => {
    return subscribeColorSchemeStorage(setColorScheme);
  }, []);

  const handleColorSchemeChange = (pref: ColorSchemePreference) => {
    setColorScheme(pref);
    applyColorScheme(pref);
  };

  const handleQuickThemeToggle = () => {
    handleColorSchemeChange(isDarkEffective ? 'light' : 'dark');
  };

  // Health check
  useEffect(() => {
    fetchHealth()
      .then((h) => setHealth(h))
      .catch(() => setHealth(null));
  }, []);

  // Debounce search input (200ms like template)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setSearchCursor(0);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // Count rendered <mark class="search-hit"> and scroll to first hit
  useEffect(() => {
    if (!debouncedSearch) {
      setSearchCount(0);
      return;
    }
    const timer = window.setTimeout(() => {
      const container = readerMainRef.current;
      if (!container) return;
      const hits = container.querySelectorAll<HTMLElement>('mark.search-hit');
      setSearchCount(hits.length);
      if (hits.length > 0) {
        hits[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 80);
    return () => window.clearTimeout(timer);
  }, [debouncedSearch, displayMode, showAllPages, currentPage, paper]);

  const jumpToNextSearchHit = () => {
    const container = readerMainRef.current;
    if (!container || !debouncedSearch) return;
    const hits = container.querySelectorAll<HTMLElement>('mark.search-hit');
    if (hits.length === 0) return;
    const nextIdx = (searchCursor + 1) % hits.length;
    setSearchCursor(nextIdx);
    hits[nextIdx].scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  // Load cached translations whenever paper / style / language changes
  useEffect(() => {
    try {
      const cached = localStorage.getItem(
        getCacheKey(paper.id, settings.style, settings.targetLanguage)
      );
      if (cached) {
        setTranslations(JSON.parse(cached));
        return;
      }
    } catch {
      // ignore
    }
    setTranslations({});
  }, [paper, settings.style, settings.targetLanguage]);

  // Save completed translations to local cache
  useEffect(() => {
    const doneEntries: Record<string, TranslationEntry> = {};
    for (const [k, v] of Object.entries(translations)) {
      if (v.status === 'done' && v.text) {
        doneEntries[k] = v;
      }
    }
    if (Object.keys(doneEntries).length > 0) {
      try {
        localStorage.setItem(
          getCacheKey(paper.id, settings.style, settings.targetLanguage),
          JSON.stringify(doneEntries)
        );
      } catch {
        // ignore quota errors
      }
    }
  }, [translations, paper, settings.style, settings.targetLanguage]);

  // Abort ongoing streams on unmount
  useEffect(() => {
    return () => {
      batchAbortRef.current?.abort();
      copilotAbortRef.current?.abort();
      segmentAbortsRef.current.forEach((ctrl) => ctrl.abort());
    };
  }, []);

  const stopAllTranslations = useCallback(() => {
    batchAbortRef.current?.abort();
    batchAbortRef.current = null;
    segmentAbortsRef.current.forEach((ctrl) => ctrl.abort());
    segmentAbortsRef.current.clear();
    setIsBatchTranslating(false);
    setTranslations((prev) => {
      const next = { ...prev };
      for (const key of Object.keys(next)) {
        if (next[key].status === 'streaming') {
          next[key] = {
            ...next[key],
            status: next[key].text ? 'done' : 'idle',
          };
        }
      }
      return next;
    });
  }, []);

  const handleLoadPaper = useCallback(
    (doc: PaperDocument) => {
      stopAllTranslations();
      setPaper(doc);
      setCurrentPage(1);
      setShowAllPages(doc.totalPages <= 6);
      setDisplayMode('both');
      setActiveSegmentId(null);
      setActiveTocId('');
      setExplainMessages([]);
      setDigestText('');
      setDigestStatus('idle');
      setDigestError(undefined);
      setGlossary(doc.initialGlossary ?? []);
      setGlossaryError(undefined);
      setPendingSelection('');
      setSelectionPopup(null);
      setSearchInput('');
      setDebouncedSearch('');
      setMobileMenuOpen(false);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [stopAllTranslations]
  );

  // Global drag-and-drop PDF directly onto reader
  const handleGlobalDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setGlobalDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') return;
    try {
      const buffer = await file.arrayBuffer();
      const doc = await parsePdfToDocument(buffer, {
        title: file.name.replace(/\.pdf$/i, ''),
        source: 'pdf',
      });
      if (doc.segments.length > 0) {
        handleLoadPaper(doc);
      }
    } catch {
      setImportOpen(true);
    }
  };

  const visibleSegments = useMemo(() => {
    if (displayMode === 'pdf' || !showAllPages) {
      return paper.segments.filter((s) => s.page === currentPage);
    }
    return paper.segments;
  }, [paper, displayMode, showAllPages, currentPage]);

  // Build section groups for clean semantic <section> rendering (matching template)
  const sections = useMemo<SectionGroup[]>(() => {
    const groups: SectionGroup[] = [];
    let current: SectionGroup | null = null;

    for (const seg of visibleSegments) {
      if (seg.type === 'heading') {
        current = {
          id: `sec-${seg.id}`,
          heading: seg,
          items: [],
        };
        groups.push(current);
      } else {
        if (!current) {
          current = {
            id: `sec-intro-${seg.page}`,
            heading: null,
            items: [],
          };
          groups.push(current);
        }
        current.items.push(seg);
      }
    }
    return groups;
  }, [visibleSegments]);

  // Build Table of Contents from ALL paper headings/subheadings
  const tocEntries = useMemo<TocEntry[]>(() => {
    return paper.segments
      .filter((s) => s.type === 'heading' || s.type === 'subheading')
      .map((s) => ({
        id: s.type === 'heading' ? `sec-${s.id}` : `sub-${s.id}`,
        label: s.text,
        zhLabel: translations[s.id]?.text?.trim(),
        level: s.type === 'heading' ? 'heading' : 'subheading',
        page: s.page,
      }));
  }, [paper, translations]);

  // Track active TOC section while scrolling
  useEffect(() => {
    if (displayMode === 'pdf') return;
    const targets = document.querySelectorAll<HTMLElement>('[data-toc-anchor]');
    if (targets.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setActiveTocId(entry.target.id);
          }
        }
      },
      { rootMargin: '-96px 0px -65% 0px', threshold: 0 }
    );

    targets.forEach((t) => observer.observe(t));
    return () => observer.disconnect();
  }, [sections, displayMode, glossary.length]);

  const handleTocClick = (entry: TocEntry) => {
    setMobileMenuOpen(false);
    if (!showAllPages && entry.page !== currentPage) {
      setCurrentPage(entry.page);
      window.setTimeout(() => {
        document.getElementById(entry.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    } else {
      document.getElementById(entry.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    setActiveTocId(entry.id);
  };

  const translatedCount = useMemo(() => {
    return paper.segments.filter((s) => translations[s.id]?.status === 'done').length;
  }, [paper, translations]);

  const progressPct =
    paper.segments.length > 0 ? Math.round((translatedCount / paper.segments.length) * 100) : 0;

  const translateSingleSegment = useCallback(
    async (segment: PaperSegment, externalSignal?: AbortSignal): Promise<boolean> => {
      if (!hasApiKey) {
        setSettingsOpen(true);
        return false;
      }

      segmentAbortsRef.current.get(segment.id)?.abort();
      const ctrl = new AbortController();
      segmentAbortsRef.current.set(segment.id, ctrl);

      const onExternalAbort = () => ctrl.abort();
      externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

      const prevSeg = paper.segments[segment.index - 1];
      const context = prevSeg ? prevSeg.text : '';

      setTranslations((prev) => ({
        ...prev,
        [segment.id]: {
          text: '',
          status: 'streaming',
          style: settings.style,
          targetLanguage: settings.targetLanguage,
        },
      }));

      let succeeded = false;

      try {
        await streamTranslate({
          text: segment.text,
          context,
          targetLanguage: settings.targetLanguage,
          style: settings.style,
          glossary,
          model: effectiveModel,
          thinkingLevel: settings.thinkingLevel,
          sectionType: segment.type,
          apiKey: settings.apiKey,
          signal: ctrl.signal,
          onDelta: (delta) => {
            setTranslations((prev) => {
              const cur = prev[segment.id];
              return {
                ...prev,
                [segment.id]: {
                  text: (cur?.text ?? '') + delta,
                  status: 'streaming',
                  style: settings.style,
                  targetLanguage: settings.targetLanguage,
                },
              };
            });
          },
          onDone: () => {
            setTranslations((prev) => {
              const cur = prev[segment.id];
              if (!cur) return prev;
              if (!cur.text.trim()) {
                return {
                  ...prev,
                  [segment.id]: {
                    ...cur,
                    status: 'error',
                    error: '模型未回傳任何譯文，請點「設定 → 測試連線」檢查 API Key 與所選模型權限。',
                  },
                };
              }
              succeeded = true;
              return {
                ...prev,
                [segment.id]: { ...cur, status: 'done' },
              };
            });
          },
          onError: (msg) => {
            setTranslations((prev) => ({
              ...prev,
              [segment.id]: {
                text: prev[segment.id]?.text ?? '',
                status: 'error',
                error: msg,
                style: settings.style,
                targetLanguage: settings.targetLanguage,
              },
            }));
          },
        });
      } catch (err) {
        if (!(err instanceof DOMException && err.name === 'AbortError')) {
          setTranslations((prev) => ({
            ...prev,
            [segment.id]: {
              text: prev[segment.id]?.text ?? '',
              status: 'error',
              error: err instanceof Error ? err.message : '翻譯請求發生未預期錯誤。',
              style: settings.style,
              targetLanguage: settings.targetLanguage,
            },
          }));
        }
      } finally {
        externalSignal?.removeEventListener('abort', onExternalAbort);
        if (segmentAbortsRef.current.get(segment.id) === ctrl) {
          segmentAbortsRef.current.delete(segment.id);
        }
      }

      return succeeded;
    },
    [paper, hasApiKey, settings, glossary, effectiveModel]
  );

  const translateBatch = useCallback(
    async (segmentsToRun: PaperSegment[]) => {
      if (!hasApiKey) {
        setSettingsOpen(true);
        return;
      }

      const pending = segmentsToRun.filter((s) => {
        const entry = translations[s.id];
        return !entry || entry.status === 'idle' || entry.status === 'error';
      });

      const queue = pending.length > 0 ? pending : segmentsToRun;
      if (queue.length === 0) return;

      batchAbortRef.current?.abort();
      const batchCtrl = new AbortController();
      batchAbortRef.current = batchCtrl;
      setIsBatchTranslating(true);

      let cursor = 0;
      const workerCount = Math.min(Math.max(1, settings.concurrency), queue.length);

      const worker = async () => {
        while (!batchCtrl.signal.aborted) {
          const nextIdx = cursor++;
          if (nextIdx >= queue.length) break;
          const seg = queue[nextIdx];
          await translateSingleSegment(seg, batchCtrl.signal);
        }
      };

      try {
        await Promise.all(Array.from({ length: workerCount }, () => worker()));
      } finally {
        if (batchAbortRef.current === batchCtrl) {
          batchAbortRef.current = null;
          setIsBatchTranslating(false);
        }
      }
    },
    [hasApiKey, translations, settings.concurrency, translateSingleSegment]
  );

  // Floating selection popup for Gemini explain
  const handleReaderMouseUp = useCallback(() => {
    const sel = window.getSelection();
    const text = sel?.toString().trim() ?? '';
    if (!text || text.length < 2) {
      setSelectionPopup(null);
      return;
    }

    const range = sel?.rangeCount ? sel.getRangeAt(0) : null;
    if (!range) return;

    const anchorEl =
      range.commonAncestorContainer instanceof HTMLElement
        ? range.commonAncestorContainer
        : range.commonAncestorContainer.parentElement;
    const segCard = anchorEl?.closest<HTMLElement>('[data-segment-id]');
    if (!segCard) {
      setSelectionPopup(null);
      return;
    }

    const segId = segCard.dataset.segmentId;
    const seg = paper.segments.find((s) => s.id === segId);
    const rect = range.getBoundingClientRect();

    setSelectionPopup({
      text: text.slice(0, 1200),
      context: seg?.text ?? text,
      x: Math.min(window.innerWidth - 160, Math.max(80, rect.left + rect.width / 2)),
      y: Math.max(72, rect.top - 10),
    });
  }, [paper]);

  const handleAskExplain = useCallback(
    async (selection: string, question: string, paragraphContext?: string) => {
      if (!hasApiKey) {
        setSettingsOpen(true);
        return;
      }

      setCopilotOpen(true);
      setCopilotTab('explain');
      setSelectionPopup(null);

      const msgId = `exp-${Date.now()}`;
      setExplainMessages((prev) => [
        ...prev,
        {
          id: msgId,
          selection,
          question,
          answer: '',
          status: 'streaming',
        },
      ]);
      setPendingSelection('');

      copilotAbortRef.current?.abort();
      const ctrl = new AbortController();
      copilotAbortRef.current = ctrl;

      await streamExplain({
        selection,
        paragraphContext: paragraphContext ?? pendingContext,
        paperTitle: paper.title,
        question,
        targetLanguage: settings.targetLanguage,
        model: effectiveModel,
        thinkingLevel: settings.thinkingLevel === 'minimal' ? 'low' : settings.thinkingLevel,
        apiKey: settings.apiKey,
        signal: ctrl.signal,
        onDelta: (delta) => {
          setExplainMessages((prev) =>
            prev.map((m) => (m.id === msgId ? { ...m, answer: m.answer + delta } : m))
          );
        },
        onDone: () => {
          setExplainMessages((prev) =>
            prev.map((m) => (m.id === msgId ? { ...m, status: 'done' } : m))
          );
        },
        onError: (err) => {
          setExplainMessages((prev) =>
            prev.map((m) => (m.id === msgId ? { ...m, status: 'error', error: err } : m))
          );
        },
      });
    },
    [hasApiKey, pendingContext, paper, settings, effectiveModel]
  );

  const handleGenerateDigest = useCallback(async () => {
    if (!hasApiKey) {
      setSettingsOpen(true);
      return;
    }

    setDigestText('');
    setDigestError(undefined);
    setDigestStatus('streaming');

    copilotAbortRef.current?.abort();
    const ctrl = new AbortController();
    copilotAbortRef.current = ctrl;

    const fullText = paper.segments.map((s) => s.text).join('\n\n');

    await streamDigest({
      title: paper.title,
      fullText,
      targetLanguage: settings.targetLanguage,
      model: effectiveModel,
      thinkingLevel: settings.thinkingLevel === 'minimal' ? 'medium' : settings.thinkingLevel,
      apiKey: settings.apiKey,
      signal: ctrl.signal,
      onDelta: (delta) => setDigestText((prev) => prev + delta),
      onDone: () => setDigestStatus('done'),
      onError: (err) => {
        setDigestError(err);
        setDigestStatus('error');
      },
    });
  }, [paper, hasApiKey, settings, effectiveModel]);

  const handleExtractGlossary = useCallback(async () => {
    if (!hasApiKey) {
      setSettingsOpen(true);
      return;
    }

    setExtractingGlossary(true);
    setGlossaryError(undefined);
    try {
      const sampleText = paper.segments.map((s) => s.text).join('\n\n');
      const items = await extractGlossary({
        title: paper.title,
        sampleText,
        targetLanguage: settings.targetLanguage,
        model: effectiveModel,
        thinkingLevel: settings.thinkingLevel,
        apiKey: settings.apiKey,
      });
      setGlossary(items);
    } catch (err) {
      setGlossaryError(err instanceof Error ? err.message : '術語萃取失敗');
    } finally {
      setExtractingGlossary(false);
    }
  }, [paper, hasApiKey, settings, effectiveModel]);

  const handleCopyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500);
    } catch {
      // ignore
    }
  };

  const handleExportMarkdown = () => {
    const lines: string[] = [
      `# ${paper.title}`,
      paper.titleZh ? `> ${paper.titleZh}` : '',
      paper.authors ? `> Authors: ${paper.authors}` : '',
      paper.venue ? `> Venue: ${paper.venue}` : '',
      paper.arxivId ? `> arXiv: https://arxiv.org/abs/${paper.arxivId}` : '',
      '',
    ].filter((l, i, arr) => !(l === '' && arr[i - 1] === ''));

    for (const seg of paper.segments) {
      const trans = translations[seg.id]?.text?.trim();
      if (seg.type === 'heading') {
        lines.push(`## ${seg.text}${trans ? `｜${trans}` : ''}`, '');
      } else if (seg.type === 'subheading') {
        lines.push(`### ${seg.text}${trans ? `｜${trans}` : ''}`, '');
      } else {
        lines.push(seg.text, '');
        if (trans) {
          lines.push(`> **譯文**：${trans.replace(/\n/g, '\n> ')}`, '');
        }
      }
    }

    if (glossary.length > 0) {
      lines.push('## Glossary｜專業術語表', '');
      for (const g of glossary) {
        lines.push(`- **${g.term}** (${g.fullEn || g.term}) — **${g.translation}**：${g.note || ''}`);
      }
      lines.push('');
    }

    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${paper.title.slice(0, 48).replace(/[^a-zA-Z0-9\u4e00-\u9fff_-]+/g, '_')}_bilingual.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const sourceBadgeLabel =
    paper.source === 'arxiv'
      ? `arXiv:${paper.arxivId} · Open Access`
      : paper.source === 'pdf'
        ? `PDF 原稿 · ${paper.totalPages} 頁`
        : paper.source === 'sample'
          ? '內建範例 · Open Access'
          : '自訂文本 / LaTeX';

  const tipSampleTerm = glossary[0] ?? null;

  const renderPairCard = (seg: PaperSegment) => {
    const entry = translations[seg.id];
    const isActive = activeSegmentId === seg.id;
    const isStreaming = entry?.status === 'streaming';
    const hasTranslation = Boolean(entry?.text);

    return (
      <article
        key={seg.id}
        data-segment-id={seg.id}
        className={`pair-row ${isActive ? 'is-active' : ''}`}
        onClick={(e) => {
          const target = e.target as HTMLElement;
          if (target.closest('.term-badge, button, a')) return;
          setActiveSegmentId((prev) => (prev === seg.id ? null : seg.id));
        }}
      >
        <div className="pair-grid reader-text">
          <div className="col-en">
            <RichAcademicText
              text={seg.text}
              glossary={glossary}
              searchQuery={debouncedSearch}
              onTermClick={setSelectedTerm}
            />
          </div>

          <div className="col-zh">
            {entry?.status === 'error' ? (
              <div className="seg-error-box">
                <AlertCircle size={15} />
                <span>{entry.error || '翻譯失敗，請重試。'}</span>
                <button
                  type="button"
                  className="btn-inline"
                  onClick={() => translateSingleSegment(seg)}
                >
                  重試
                </button>
              </div>
            ) : hasTranslation ? (
              <RichAcademicText
                text={entry?.text || ''}
                isStreaming={isStreaming}
                glossary={glossary}
                searchQuery={debouncedSearch}
                onTermClick={setSelectedTerm}
              />
            ) : isStreaming ? (
              <div className="col-zh-streaming-wait">
                <Loader2 size={15} className="spin" />
                <span>{effectiveModel} 思考與翻譯中…</span>
              </div>
            ) : (
              <div className="col-zh-placeholder">
                <p>尚未翻譯此段落</p>
                <button
                  type="button"
                  className="btn-translate-inline"
                  onClick={() => translateSingleSegment(seg)}
                >
                  <Sparkles size={13} />
                  使用 Gemini 即時翻譯此段
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="pair-row-toolbar">
          <span className="pair-meta-tag">
            P.{seg.page} · #{seg.index + 1}
          </span>
          <div className="pair-row-actions">
            <button
              type="button"
              className="micro-btn"
              disabled={isStreaming}
              onClick={() => translateSingleSegment(seg)}
              title={hasTranslation ? '重新翻譯此段' : '翻譯此段'}
            >
              <RotateCw size={12} className={isStreaming ? 'spin' : ''} />
              <span>{hasTranslation ? '重譯' : '翻譯'}</span>
            </button>
            {hasTranslation && (
              <button
                type="button"
                className="micro-btn"
                onClick={() => handleCopyText(seg.id, entry!.text)}
                title="複製中文譯文"
              >
                {copiedId === seg.id ? <Check size={12} /> : <Copy size={12} />}
                <span>{copiedId === seg.id ? '已複製' : '複製'}</span>
              </button>
            )}
            <button
              type="button"
              className="micro-btn"
              onClick={() => handleAskExplain(seg.text, '', seg.text)}
              title="呼叫 Gemini 深入解析此段"
            >
              <Sparkles size={12} />
              <span>AI 解析</span>
            </button>
          </div>
        </div>
      </article>
    );
  };

  return (
    <div
      className={`app-root mode-${displayMode} font-${fontSize}`}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setGlobalDragOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setGlobalDragOver(false);
      }}
      onDrop={handleGlobalDrop}
    >
      {globalDragOver && (
        <div className="global-drop-overlay">
          <div className="global-drop-card">
            <FolderPlus size={36} />
            <strong>放開滑鼠以立即解析 PDF 論文</strong>
            <span>將自動辨識章節目錄與雙欄排版</span>
          </div>
        </div>
      )}

      {/* 頂部導覽與工具列（對齊參考版面） */}
      <header className="site-header">
        <div className="header-inner">
          {/* 品牌與論文副標題 */}
          <div className="header-brand-group">
            <button
              type="button"
              className="mobile-menu-btn"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="開啟目錄"
            >
              <Menu size={18} />
            </button>
            <div className="brand-badge" aria-hidden="true">
              <BookOpen size={18} />
            </div>
            <div className="brand-titles">
              <h1>即時論文雙語翻譯閱讀器</h1>
              <p title={paper.title}>{paper.venue || paper.title}</p>
            </div>
          </div>

          {/* 即時中英文搜尋框 */}
          <div className="header-search">
            <Search size={14} className="search-icon" aria-hidden="true" />
            <input
              ref={searchInputRef}
              id="search-input"
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  jumpToNextSearchHit();
                } else if (e.key === 'Escape') {
                  setSearchInput('');
                }
              }}
              placeholder="搜尋中英文關鍵字 (如 Transformer, 注意力)..."
              aria-label="搜尋中英文關鍵字"
            />
            {debouncedSearch && (
              <span className="search-count-pill" title="按 Enter 跳至下一筆">
                {searchCount} 筆
              </span>
            )}
            {searchInput && (
              <button
                type="button"
                className="search-clear-btn"
                onClick={() => {
                  setSearchInput('');
                  searchInputRef.current?.focus();
                }}
                aria-label="清除搜尋"
              >
                <X size={13} />
              </button>
            )}
          </div>

          {/* 右側控制按鈕群組 */}
          <div className="header-controls">
            {/* 檢視模式切換：雙語 / 僅中文 / 僅英文 (+ PDF 原稿) */}
            <div className="pill-group" role="group" aria-label="閱讀模式">
              <button
                type="button"
                className={`pill-btn ${displayMode === 'both' ? 'is-active' : ''}`}
                onClick={() => setDisplayMode('both')}
              >
                雙語
              </button>
              <button
                type="button"
                className={`pill-btn ${displayMode === 'zh' ? 'is-active' : ''}`}
                onClick={() => setDisplayMode('zh')}
              >
                僅中文
              </button>
              <button
                type="button"
                className={`pill-btn ${displayMode === 'en' ? 'is-active' : ''}`}
                onClick={() => setDisplayMode('en')}
              >
                僅英文
              </button>
              {paper.pdfBytes && (
                <button
                  type="button"
                  className={`pill-btn ${displayMode === 'pdf' ? 'is-active' : ''}`}
                  onClick={() => setDisplayMode('pdf')}
                  title="PDF 原稿 + 即時翻譯對照"
                >
                  <FileText size={12} />
                  PDF
                </button>
              )}
            </div>

            {/* 字體大小切換：A- / A / A+ */}
            <div className="pill-group font-size-group" role="group" aria-label="字體大小">
              <button
                type="button"
                className={`pill-btn ${fontSize === 'sm' ? 'is-active' : ''}`}
                onClick={() => setFontSize('sm')}
                title="小字體"
              >
                A-
              </button>
              <button
                type="button"
                className={`pill-btn ${fontSize === 'md' ? 'is-active' : ''}`}
                onClick={() => setFontSize('md')}
                title="標準字體"
              >
                A
              </button>
              <button
                type="button"
                className={`pill-btn ${fontSize === 'lg' ? 'is-active' : ''}`}
                onClick={() => setFontSize('lg')}
                title="大字體"
              >
                A+
              </button>
            </div>

            {/* 主題快速切換 */}
            <button
              type="button"
              className="tool-square-btn theme-btn"
              onClick={handleQuickThemeToggle}
              title={isDarkEffective ? '切換至淺色模式' : '切換至深色護眼模式'}
              aria-label="切換深淺色主題"
            >
              {isDarkEffective ? <Sun size={16} /> : <Moon size={16} />}
            </button>

            <div className="header-divider" />

            {/* 即時翻譯 / 停止按鈕 */}
            {isBatchTranslating ? (
              <button type="button" className="btn-danger compact" onClick={stopAllTranslations}>
                <Square size={13} />
                <span>停止</span>
              </button>
            ) : (
              <button
                type="button"
                className="btn-primary compact"
                onClick={() => translateBatch(visibleSegments)}
                title="使用 Gemini 串流翻譯目前頁面全部段落"
              >
                <Play size={13} />
                <span>{showAllPages && displayMode !== 'pdf' ? '翻譯全文' : `翻譯 P.${currentPage}`}</span>
              </button>
            )}

            <button
              type="button"
              className="tool-square-btn"
              onClick={() => setImportOpen(true)}
              title="匯入 PDF / arXiv / 純文字論文"
              aria-label="匯入新論文"
            >
              <FolderPlus size={16} />
            </button>

            <button
              type="button"
              className={`tool-square-btn ${copilotOpen ? 'is-active' : ''}`}
              onClick={() => setCopilotOpen((v) => !v)}
              title="開啟 Gemini 學術導讀助手"
              aria-label="開啟 Gemini 學術導讀助手"
            >
              <PanelRight size={16} />
            </button>

            <button
              type="button"
              className={`tool-square-btn ${!hasApiKey ? 'needs-key' : ''}`}
              onClick={() => setSettingsOpen(true)}
              title={hasApiKey ? `設定 (${effectiveModel})` : '請先設定 Gemini API Key'}
              aria-label="開啟設定"
            >
              <Settings size={16} />
            </button>
          </div>
        </div>

        {/* 細緻翻譯進度條 */}
        {progressPct > 0 && (
          <div
            className="header-progress-track"
            role="progressbar"
            aria-valuenow={progressPct}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div className="header-progress-fill" style={{ width: `${progressPct}%` }} />
          </div>
        )}
      </header>

      {/* 未設定 API Key 提示條 */}
      {!hasApiKey && !bannerDismissed && (
        <div className="api-key-banner">
          <div className="api-key-banner-inner">
            <KeyRound size={15} />
            <span>
              尚未設定 Gemini API Key，設定後即可一鍵即時串流翻譯、AI 萃取術語表與全文導讀。
            </span>
            <button type="button" className="btn-inline" onClick={() => setSettingsOpen(true)}>
              立即設定
            </button>
            <button
              type="button"
              className="banner-close-btn"
              onClick={() => setBannerDismissed(true)}
              aria-label="關閉提示"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {/* 主要雙欄版面：左側章節目錄 + 右側閱讀區 */}
      <div className={`workspace-container ${copilotOpen ? 'has-copilot' : ''}`}>
        {/* 手機版側邊欄遮罩 */}
        {mobileMenuOpen && (
          <div
            className="sidebar-overlay"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
        )}

        {/* 左側章節導覽側邊欄 */}
        <aside className={`toc-sidebar ${mobileMenuOpen ? 'is-open' : ''}`} aria-label="論文導覽目錄">
          <div className="toc-header">
            <span className="toc-label">論文導覽目錄</span>
            <button
              type="button"
              className="toc-close-btn"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="關閉目錄"
            >
              <X size={18} />
            </button>
          </div>

          <nav className="toc-nav">
            {tocEntries.map((entry) => (
              <button
                key={entry.id}
                type="button"
                className={`toc-link ${entry.level === 'subheading' ? 'is-sub' : ''} ${
                  activeTocId === entry.id ? 'is-active' : ''
                }`}
                onClick={() => handleTocClick(entry)}
              >
                <span className="toc-link-text">
                  {entry.label}
                  {entry.zhLabel ? ` ${entry.zhLabel}` : ''}
                </span>
              </button>
            ))}

            <a
              href="#sec-glossary"
              className={`toc-link ${activeTocId === 'sec-glossary' ? 'is-active' : ''}`}
              onClick={() => setMobileMenuOpen(false)}
            >
              Glossary 專業術語表 ({glossary.length})
            </a>
          </nav>

          {/* 閱讀小技巧卡片（對齊參考版面） */}
          <div className="toc-tips-card">
            <p className="toc-tips-title">
              <Lightbulb size={14} />
              閱讀小技巧
            </p>
            <ul>
              <li>滑鼠懸停或點擊任一段落，左右中英文將同步高亮。</li>
              <li>
                點擊虛線標記的
                {tipSampleTerm ? (
                  <span
                    className="term-badge"
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelectedTerm(tipSampleTerm)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedTerm(tipSampleTerm);
                      }
                    }}
                  >
                    專業術語
                  </span>
                ) : (
                  <span className="term-badge">專業術語</span>
                )}
                可立即查看解釋卡片。
              </li>
              <li>反白任意句子或公式，可隨時呼叫 Gemini 深入解析。</li>
            </ul>
          </div>
        </aside>

        {/* 右側主閱讀容器 */}
        <main
          ref={readerMainRef}
          id="reader-content"
          className="reader-main"
          onMouseUp={handleReaderMouseUp}
        >
          {/* 論文標頭卡片（對齊參考版面） */}
          <section className="paper-hero-card">
            <div className="hero-badges-row">
              <div className="hero-badges">
                {paper.venue && <span className="badge-brand">{paper.venue}</span>}
                <span className="badge-neutral">{sourceBadgeLabel}</span>
                <span className="badge-neutral">
                  已譯 {translatedCount} / {paper.segments.length} 段
                </span>
              </div>

              <div className="hero-quick-actions">
                <select
                  className="hero-style-select"
                  aria-label="翻譯風格"
                  value={settings.style}
                  onChange={(e) =>
                    setSettings((s) => ({ ...s, style: e.target.value as TranslationStyle }))
                  }
                >
                  <option value="academic">精準學術</option>
                  <option value="accessible">流暢導讀</option>
                  <option value="summary">要點速讀</option>
                </select>
                <button
                  type="button"
                  className="btn-secondary small"
                  onClick={() => {
                    setCopilotOpen(true);
                    setCopilotTab('digest');
                    if (!digestText && digestStatus === 'idle') {
                      handleGenerateDigest();
                    }
                  }}
                >
                  <Sparkles size={13} />
                  全文導讀
                </button>
                <button
                  type="button"
                  className="btn-secondary small"
                  onClick={handleExportMarkdown}
                  title="匯出雙語 Markdown 筆記"
                >
                  <Download size={13} />
                  匯出 MD
                </button>
                <button
                  type="button"
                  className="btn-secondary small"
                  onClick={() => setImportOpen(true)}
                >
                  <FolderPlus size={13} />
                  匯入論文
                </button>
              </div>
            </div>

            <h2 className="paper-title-en">
              <HighlightText text={paper.title} query={debouncedSearch} />
            </h2>
            {paper.titleZh && (
              <h3 className="paper-title-zh">
                <HighlightText text={paper.titleZh} query={debouncedSearch} />
              </h3>
            )}

            {paper.authors && (
              <p className="paper-authors-line">
                <strong>Authors：</strong>
                <HighlightText text={paper.authors} query={debouncedSearch} />
              </p>
            )}

            <div className="hero-footer-bar">
              {paper.keywords && paper.keywords.length > 0 && (
                <div className="keyword-pills">
                  {paper.keywords.map((kw) => (
                    <span key={kw} className="keyword-pill">
                      <HighlightText text={kw} query={debouncedSearch} />
                    </span>
                  ))}
                </div>
              )}

              {paper.totalPages > 1 && displayMode !== 'pdf' && (
                <div className="page-nav-inline">
                  <label className="all-pages-toggle">
                    <input
                      type="checkbox"
                      checked={showAllPages}
                      onChange={(e) => setShowAllPages(e.target.checked)}
                    />
                    <span>顯示全篇 ({paper.totalPages} 頁)</span>
                  </label>
                  {!showAllPages && (
                    <div className="page-pills">
                      {Array.from({ length: paper.totalPages }, (_, i) => i + 1).map((p) => (
                        <button
                          key={p}
                          type="button"
                          className={currentPage === p ? 'is-active' : ''}
                          onClick={() => setCurrentPage(p)}
                        >
                          P.{p}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* 主體閱讀區：PDF 原稿對照 或 結構化雙語章節卡片 */}
          {displayMode === 'pdf' && paper.pdfBytes ? (
            <section className="pdf-split-layout">
              <div className="pdf-pane">
                <PdfPageCanvas
                  pdfBytes={paper.pdfBytes}
                  pageNumber={currentPage}
                  totalPages={paper.totalPages}
                  onPageChange={setCurrentPage}
                />
              </div>
              <div className="pdf-translations-pane">
                <div className="pdf-pane-head">
                  <strong>第 {currentPage} 頁即時譯文（{visibleSegments.length} 段）</strong>
                  <button
                    type="button"
                    className="btn-primary compact"
                    disabled={isBatchTranslating}
                    onClick={() => translateBatch(visibleSegments)}
                  >
                    <Play size={12} />
                    翻譯本頁
                  </button>
                </div>
                <div className="pdf-segments-stack">
                  {visibleSegments.map((seg) => renderPairCard(seg))}
                </div>
              </div>
            </section>
          ) : (
            <div className="sections-stack">
              {sections.map((sec) => {
                const headingTrans = sec.heading ? translations[sec.heading.id]?.text?.trim() : '';
                return (
                  <section
                    key={sec.id}
                    id={sec.id}
                    data-toc-anchor="true"
                    className="paper-section"
                  >
                    {sec.heading && (
                      <div className="section-heading-row" data-segment-id={sec.heading.id}>
                        <div className="section-accent-bar" aria-hidden="true" />
                        <h2 className="section-heading-title">
                          <HighlightText text={sec.heading.text} query={debouncedSearch} />
                          {headingTrans && (
                            <span className="heading-zh-sep">
                              ｜<HighlightText text={headingTrans} query={debouncedSearch} />
                            </span>
                          )}
                        </h2>
                        <button
                          type="button"
                          className="heading-translate-btn"
                          onClick={() => translateSingleSegment(sec.heading!)}
                          title="翻譯此章節標題"
                        >
                          <RotateCw
                            size={12}
                            className={translations[sec.heading.id]?.status === 'streaming' ? 'spin' : ''}
                          />
                        </button>
                      </div>
                    )}

                    <div className="section-body">
                      {sec.items.map((item) => {
                        if (item.type === 'subheading') {
                          const subTrans = translations[item.id]?.text?.trim();
                          return (
                            <div
                              key={item.id}
                              id={`sub-${item.id}`}
                              data-toc-anchor="true"
                              data-segment-id={item.id}
                              className="subheading-row"
                            >
                              <h3 className="paper-subheading">
                                <HighlightText text={item.text} query={debouncedSearch} />
                                {subTrans && (
                                  <span>
                                    ｜<HighlightText text={subTrans} query={debouncedSearch} />
                                  </span>
                                )}
                              </h3>
                              <button
                                type="button"
                                className="heading-translate-btn"
                                onClick={() => translateSingleSegment(item)}
                                title="翻譯此小標題"
                              >
                                <RotateCw
                                  size={12}
                                  className={translations[item.id]?.status === 'streaming' ? 'spin' : ''}
                                />
                              </button>
                            </div>
                          );
                        }
                        return renderPairCard(item);
                      })}
                    </div>
                  </section>
                );
              })}
            </div>
          )}

          {/* 底部專業術語表區塊（對齊參考版面 Glossary Section） */}
          <section id="sec-glossary" data-toc-anchor="true" className="glossary-section">
            <div className="glossary-section-head">
              <div className="section-heading-row">
                <div className="section-accent-bar" aria-hidden="true" />
                <h2 className="section-heading-title">Glossary｜專業術語表</h2>
              </div>

              <div className="glossary-section-actions">
                <button
                  type="button"
                  className="btn-secondary small"
                  disabled={extractingGlossary}
                  onClick={handleExtractGlossary}
                >
                  {extractingGlossary ? (
                    <>
                      <Loader2 size={13} className="spin" />
                      AI 萃取中…
                    </>
                  ) : (
                    <>
                      <Wand2 size={13} />
                      AI 自動萃取術語
                    </>
                  )}
                </button>
                <button
                  type="button"
                  className="btn-secondary small"
                  onClick={() => {
                    setCopilotOpen(true);
                    setCopilotTab('glossary');
                  }}
                >
                  管理術語表
                </button>
              </div>
            </div>

            {glossaryError && <div className="error-banner">{glossaryError}</div>}

            {glossary.length === 0 ? (
              <div className="glossary-empty-card">
                <p>
                  尚未建立本篇論文的專業術語表。點擊上方「AI 自動萃取術語」，Gemini 將自動整理核心名詞並於內文自動加上虛線提示標籤。
                </p>
              </div>
            ) : (
              <div className="glossary-cards-grid">
                {glossary.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="glossary-card"
                    onClick={() => setSelectedTerm(item)}
                  >
                    <div className="glossary-card-top">
                      <span className="term-pill-abbr">
                        <HighlightText text={item.term} query={debouncedSearch} />
                      </span>
                      <span className="glossary-card-zh">
                        <HighlightText text={item.translation} query={debouncedSearch} />
                      </span>
                    </div>
                    {item.fullEn && (
                      <p className="glossary-card-en">
                        <HighlightText text={item.fullEn} query={debouncedSearch} />
                      </p>
                    )}
                    {item.note && (
                      <p className="glossary-card-desc">
                        <HighlightText text={item.note} query={debouncedSearch} />
                      </p>
                    )}
                  </button>
                ))}
              </div>
            )}
          </section>
        </main>

        {/* 右側 Gemini 學術導讀助手抽屜 */}
        <CopilotDrawer
          open={copilotOpen}
          activeTab={copilotTab}
          onTabChange={setCopilotTab}
          onClose={() => setCopilotOpen(false)}
          messages={explainMessages}
          pendingSelection={pendingSelection}
          onClearSelection={() => setPendingSelection('')}
          onAskQuestion={(sel, q) => handleAskExplain(sel, q)}
          digestText={digestText}
          digestStatus={digestStatus}
          digestError={digestError}
          onGenerateDigest={handleGenerateDigest}
          glossary={glossary}
          extractingGlossary={extractingGlossary}
          glossaryError={glossaryError}
          onExtractGlossary={handleExtractGlossary}
          onAddGlossaryItem={(term, translation) =>
            setGlossary((prev) => [
              ...prev,
              {
                id: `gloss-manual-${Date.now()}`,
                term,
                fullEn: term,
                translation,
                note: '使用者自訂術語，翻譯時將優先採用此譯名。',
              },
            ])
          }
          onRemoveGlossaryItem={(id) => setGlossary((prev) => prev.filter((g) => g.id !== id))}
        />
      </div>

      {/* 反白選取浮動工具列 */}
      {selectionPopup && (
        <div
          className="selection-fab"
          style={{ left: `${selectionPopup.x}px`, top: `${selectionPopup.y}px` }}
          onMouseDown={(e) => e.preventDefault()}
        >
          <button
            type="button"
            onClick={() => handleAskExplain(selectionPopup.text, '', selectionPopup.context)}
          >
            <Sparkles size={13} />
            AI 深入解析
          </button>
          <button
            type="button"
            onClick={() => {
              setPendingSelection(selectionPopup.text);
              setPendingContext(selectionPopup.context);
              setCopilotOpen(true);
              setCopilotTab('explain');
              setSelectionPopup(null);
            }}
          >
            <MessageSquarePlus size={13} />
            引用提問
          </button>
        </div>
      )}

      {/* 專業術語解釋彈窗（對齊參考版面 #term-modal） */}
      <TermModal
        term={selectedTerm}
        onClose={() => setSelectedTerm(null)}
        onAskGemini={(item) =>
          handleAskExplain(
            `${item.term} (${item.fullEn || item.term})`,
            `請結合本篇論文《${paper.title}》的脈絡，詳細解釋「${item.term}（${item.translation}）」的角色與技術意義。`
          )
        }
      />

      {/* 匯入論文與設定彈窗 */}
      <ImportDialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onLoaded={handleLoadPaper}
      />

      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        onChange={setSettings}
        health={health}
        colorScheme={colorScheme}
        onColorSchemeChange={handleColorSchemeChange}
      />
    </div>
  );
}
