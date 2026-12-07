import React, { useRef, useState } from 'react';
import {
  FileUp,
  Globe,
  FileText,
  Sparkles,
  Loader2,
  BookOpen,
  ArrowRight,
  AlertCircle,
} from 'lucide-react';
import { PaperDocument } from '../types';
import { parsePdfToDocument } from '../utils/pdfParser';
import { parseTextToDocument } from '../utils/textParser';
import { fetchArxivPdf } from '../utils/geminiClient';
import { SAMPLE_PAPER } from '../data/samplePaper';

interface ImportPaperPanelProps {
  onLoaded: (doc: PaperDocument) => void;
  compact?: boolean;
}

const QUICK_ARXIV = [
  { id: '1706.03762', label: 'Attention Is All You Need' },
  { id: '2005.11401', label: 'RAG (Lewis et al.)' },
  { id: '2201.11903', label: 'Chain-of-Thought Prompting' },
];

export const ImportPaperPanel: React.FC<ImportPaperPanelProps> = ({
  onLoaded,
  compact = false,
}) => {
  const [tab, setTab] = useState<'pdf' | 'arxiv' | 'text'>('pdf');
  const [dragOver, setDragOver] = useState(false);
  const [arxivInput, setArxivInput] = useState('');
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteText, setPasteText] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingText, setLoadingText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFile = async (file: File) => {
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      setError('請選擇 PDF 格式的論文檔案（.pdf）。');
      return;
    }
    setError(null);
    setLoading(true);
    setLoadingText(`正在解析「${file.name}」的雙欄排版與段落…`);
    try {
      const buffer = await file.arrayBuffer();
      const doc = await parsePdfToDocument(buffer, {
        title: file.name.replace(/\.pdf$/i, ''),
        source: 'pdf',
      });
      if (doc.segments.length === 0) {
        throw new Error('無法從此 PDF 擷取可選取的文字（可能是純掃描圖片檔）。');
      }
      onLoaded(doc);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PDF 解析失敗');
    } finally {
      setLoading(false);
      setLoadingText('');
    }
  };

  const handleArxivFetch = async (queryOverride?: string) => {
    const target = (queryOverride ?? arxivInput).trim();
    if (!target) {
      setError('請輸入 arXiv 論文網址或編號（例如 1706.03762）。');
      return;
    }
    setError(null);
    setLoading(true);
    setLoadingText(`正在從 arXiv 下載並解析 ${target}…`);
    try {
      const { buffer, title, authors, arxivId } = await fetchArxivPdf(target);
      const doc = await parsePdfToDocument(buffer, {
        title,
        authors,
        source: 'arxiv',
        arxivId,
      });
      onLoaded(doc);
    } catch (err) {
      setError(err instanceof Error ? err.message : '載入 arXiv 論文失敗');
    } finally {
      setLoading(false);
      setLoadingText('');
    }
  };

  const handleTextSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pasteText.trim()) {
      setError('請貼上論文段落或 Markdown / LaTeX 內容。');
      return;
    }
    setError(null);
    const doc = parseTextToDocument(pasteText, pasteTitle);
    onLoaded(doc);
  };

  return (
    <div className={`import-panel ${compact ? 'is-compact' : ''}`}>
      {!compact && (
        <div className="hero-header">
          <div className="hero-badge">
            <Sparkles size={14} />
            Powered by Google Gemini Streaming
          </div>
          <h1>即時論文雙語翻譯閱讀器</h1>
          <p>
            拖放 PDF、貼上 arXiv 連結或 LaTeX 段落，即時串流雙語對照翻譯、完整渲染數學公式，並隨時反白呼叫 Gemini 深入解析。
          </p>
        </div>
      )}

      <div className="import-card">
        <div className="import-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'pdf'}
            className={tab === 'pdf' ? 'active' : ''}
            onClick={() => {
              setTab('pdf');
              setError(null);
            }}
          >
            <FileUp size={15} />
            上傳 PDF 論文
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'arxiv'}
            className={tab === 'arxiv' ? 'active' : ''}
            onClick={() => {
              setTab('arxiv');
              setError(null);
            }}
          >
            <Globe size={15} />
            arXiv 連結 / 編號
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'text'}
            className={tab === 'text' ? 'active' : ''}
            onClick={() => {
              setTab('text');
              setError(null);
            }}
          >
            <FileText size={15} />
            貼上純文字 / LaTeX
          </button>
        </div>

        <div className="import-tab-body">
          {loading ? (
            <div className="import-loading">
              <Loader2 size={28} className="spin" />
              <p>{loadingText}</p>
            </div>
          ) : tab === 'pdf' ? (
            <div
              className={`dropzone ${dragOver ? 'is-dragover' : ''}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                const file = e.dataTransfer.files?.[0];
                if (file) handleFile(file);
              }}
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,application/pdf"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleFile(file);
                  e.target.value = '';
                }}
              />
              <div className="dropzone-icon">
                <FileUp size={28} />
              </div>
              <strong>將學術論文 PDF 拖放到這裡，或點擊選擇檔案</strong>
              <span>自動辨識單欄 / 雙欄排版，保留原始 PDF 檢視與逐段即時對照</span>
            </div>
          ) : tab === 'arxiv' ? (
            <div className="arxiv-box">
              <div className="arxiv-input-row">
                <input
                  type="text"
                  value={arxivInput}
                  onChange={(e) => setArxivInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleArxivFetch();
                  }}
                  placeholder="輸入 arXiv ID 或網址，例如 1706.03762 或 https://arxiv.org/abs/2303.08774"
                />
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => handleArxivFetch()}
                >
                  載入論文
                  <ArrowRight size={15} />
                </button>
              </div>
              <div className="quick-chips">
                <span className="chips-label">經典論文一鍵匯入：</span>
                {QUICK_ARXIV.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="chip-btn"
                    onClick={() => {
                      setArxivInput(item.id);
                      handleArxivFetch(item.id);
                    }}
                  >
                    {item.id} · {item.label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <form className="paste-form" onSubmit={handleTextSubmit}>
              <input
                type="text"
                value={pasteTitle}
                onChange={(e) => setPasteTitle(e.target.value)}
                placeholder="論文標題（選填）"
              />
              <textarea
                rows={7}
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                placeholder="在此貼上英文論文段落、Abstract、Markdown 或包含 $...$ / $$...$$ 數學公式的 LaTeX 內容（段落間請空一行）…"
              />
              <div className="paste-actions">
                <button type="submit" className="btn-primary">
                  進入雙語閱讀器
                  <ArrowRight size={15} />
                </button>
              </div>
            </form>
          )}

          {error && (
            <div className="error-banner mt-12">
              <AlertCircle size={16} />
              <span>{error}</span>
            </div>
          )}
        </div>

        <div className="sample-strip">
          <div className="sample-strip-info">
            <BookOpen size={16} />
            <span>想立刻體驗即時串流翻譯與數學公式渲染？</span>
          </div>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => onLoaded(SAMPLE_PAPER)}
          >
            載入內建範例（Attention Is All You Need）
          </button>
        </div>
      </div>
    </div>
  );
};
