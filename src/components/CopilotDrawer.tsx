import React, { useState } from 'react';
import {
  X,
  Sparkles,
  FileSearch,
  BookMarked,
  Send,
  Plus,
  Trash2,
  Loader2,
  Wand2,
} from 'lucide-react';
import { ExplainMessage, GlossaryItem } from '../types';
import { RichAcademicText } from './RichAcademicText';

export type CopilotTab = 'explain' | 'digest' | 'glossary';

interface CopilotDrawerProps {
  open: boolean;
  activeTab: CopilotTab;
  onTabChange: (tab: CopilotTab) => void;
  onClose: () => void;
  // Explain tab
  messages: ExplainMessage[];
  pendingSelection: string;
  onClearSelection: () => void;
  onAskQuestion: (selection: string, question: string) => void;
  // Digest tab
  digestText: string;
  digestStatus: 'idle' | 'streaming' | 'done' | 'error';
  digestError?: string;
  onGenerateDigest: () => void;
  // Glossary tab
  glossary: GlossaryItem[];
  extractingGlossary: boolean;
  glossaryError?: string;
  onExtractGlossary: () => void;
  onAddGlossaryItem: (term: string, translation: string) => void;
  onRemoveGlossaryItem: (id: string) => void;
}

export const CopilotDrawer: React.FC<CopilotDrawerProps> = ({
  open,
  activeTab,
  onTabChange,
  onClose,
  messages,
  pendingSelection,
  onClearSelection,
  onAskQuestion,
  digestText,
  digestStatus,
  digestError,
  onGenerateDigest,
  glossary,
  extractingGlossary,
  glossaryError,
  onExtractGlossary,
  onAddGlossaryItem,
  onRemoveGlossaryItem,
}) => {
  const [questionInput, setQuestionInput] = useState('');
  const [newTerm, setNewTerm] = useState('');
  const [newTrans, setNewTrans] = useState('');

  if (!open) return null;

  const handleSubmitQuestion = (e: React.FormEvent) => {
    e.preventDefault();
    if (!questionInput.trim() && !pendingSelection.trim()) return;
    onAskQuestion(pendingSelection, questionInput.trim());
    setQuestionInput('');
  };

  const handleAddTerm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTerm.trim() || !newTrans.trim()) return;
    onAddGlossaryItem(newTerm.trim(), newTrans.trim());
    setNewTerm('');
    setNewTrans('');
  };

  return (
    <aside className="copilot-drawer" aria-label="Gemini 學術導讀助手">
      <div className="copilot-header">
        <div className="copilot-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'explain'}
            className={activeTab === 'explain' ? 'active' : ''}
            onClick={() => onTabChange('explain')}
          >
            <Sparkles size={14} />
            即時解析
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'digest'}
            className={activeTab === 'digest' ? 'active' : ''}
            onClick={() => onTabChange('digest')}
          >
            <FileSearch size={14} />
            全文導讀
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'glossary'}
            className={activeTab === 'glossary' ? 'active' : ''}
            onClick={() => onTabChange('glossary')}
          >
            <BookMarked size={14} />
            術語表 ({glossary.length})
          </button>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="收合側邊欄">
          <X size={16} />
        </button>
      </div>

      <div className="copilot-body">
        {activeTab === 'explain' && (
          <div className="copilot-explain">
            <div className="explain-history">
              {messages.length === 0 ? (
                <div className="copilot-empty">
                  <Sparkles size={24} />
                  <h3>反白任意句子或公式即時提問</h3>
                  <p>
                    在左側論文原文或右側譯文中反白選取感興趣的片段，或點擊段落卡片上的「AI 解析」，Gemini 將結合論文上下文為您拆解觀念與公式推導。
                  </p>
                </div>
              ) : (
                messages.map((m) => (
                  <article key={m.id} className="explain-card">
                    {m.selection && (
                      <blockquote className="explain-quote">
                        “{m.selection.slice(0, 260)}
                        {m.selection.length > 260 ? '…' : ''}”
                      </blockquote>
                    )}
                    {m.question && <div className="explain-question">{m.question}</div>}
                    {m.status === 'error' ? (
                      <div className="error-banner">{m.error}</div>
                    ) : (
                      <RichAcademicText
                        text={m.answer || '思考中…'}
                        isStreaming={m.status === 'streaming'}
                        className="explain-answer"
                      />
                    )}
                  </article>
                ))
              )}
            </div>

            <form className="explain-composer" onSubmit={handleSubmitQuestion}>
              {pendingSelection && (
                <div className="pending-quote">
                  <span>已引用：{pendingSelection.slice(0, 72)}…</span>
                  <button type="button" onClick={onClearSelection} aria-label="清除引用">
                    <X size={12} />
                  </button>
                </div>
              )}
              <div className="composer-row">
                <input
                  type="text"
                  value={questionInput}
                  onChange={(e) => setQuestionInput(e.target.value)}
                  placeholder={
                    pendingSelection
                      ? '針對這段提問（留空直接深入解析）…'
                      : '輸入任何關於本論文的問題…'
                  }
                />
                <button type="submit" className="btn-primary icon-only" aria-label="送出提問">
                  <Send size={15} />
                </button>
              </div>
            </form>
          </div>
        )}

        {activeTab === 'digest' && (
          <div className="copilot-digest">
            <div className="digest-toolbar">
              <p className="muted-hint">由 Gemini 閱讀全篇並生成結構化研究導讀</p>
              <button
                type="button"
                className="btn-primary"
                disabled={digestStatus === 'streaming'}
                onClick={onGenerateDigest}
              >
                {digestStatus === 'streaming' ? (
                  <>
                    <Loader2 size={14} className="spin" />
                    生成中…
                  </>
                ) : (
                  <>
                    <Wand2 size={14} />
                    {digestText ? '重新生成導讀' : '一鍵生成全文導讀'}
                  </>
                )}
              </button>
            </div>

            {digestError && <div className="error-banner">{digestError}</div>}

            {digestText ? (
              <div className="digest-content">
                <RichAcademicText
                  text={digestText}
                  isStreaming={digestStatus === 'streaming'}
                />
              </div>
            ) : (
              digestStatus !== 'streaming' && (
                <div className="copilot-empty">
                  <FileSearch size={24} />
                  <h3>尚無論文導讀</h3>
                  <p>點擊上方按鈕，讓 Gemini 快速提煉研究動機、核心方法、關鍵數據與限制。</p>
                </div>
              )
            )}
          </div>
        )}

        {activeTab === 'glossary' && (
          <div className="copilot-glossary">
            <div className="digest-toolbar">
              <p className="muted-hint">術語表將自動注入每次翻譯提示，維持全篇譯名一致</p>
              <button
                type="button"
                className="btn-primary"
                disabled={extractingGlossary}
                onClick={onExtractGlossary}
              >
                {extractingGlossary ? (
                  <>
                    <Loader2 size={14} className="spin" />
                    萃取中…
                  </>
                ) : (
                  <>
                    <Wand2 size={14} />
                    AI 自動萃取術語
                  </>
                )}
              </button>
            </div>

            {glossaryError && <div className="error-banner">{glossaryError}</div>}

            <form className="glossary-add-form" onSubmit={handleAddTerm}>
              <input
                type="text"
                value={newTerm}
                onChange={(e) => setNewTerm(e.target.value)}
                placeholder="英文術語（如 Self-Attention）"
              />
              <input
                type="text"
                value={newTrans}
                onChange={(e) => setNewTrans(e.target.value)}
                placeholder="指定譯名（如 自注意力機制）"
              />
              <button type="submit" className="btn-secondary" aria-label="新增術語">
                <Plus size={15} />
                新增
              </button>
            </form>

            <div className="glossary-list">
              {glossary.length === 0 ? (
                <div className="copilot-empty">
                  <BookMarked size={24} />
                  <h3>術語表為空</h3>
                  <p>點擊「AI 自動萃取術語」或手動新增，翻譯時將嚴格統一譯名。</p>
                </div>
              ) : (
                glossary.map((item) => (
                  <div key={item.id} className="glossary-row">
                    <div className="glossary-pair">
                      <strong>{item.term}</strong>
                      <span className="glossary-arrow">→</span>
                      <span className="glossary-trans">{item.translation}</span>
                      {item.fullEn && item.fullEn !== item.term && (
                        <small className="glossary-full-en">{item.fullEn}</small>
                      )}
                      {item.note && <small className="glossary-note">{item.note}</small>}
                    </div>
                    <button
                      type="button"
                      className="icon-btn danger"
                      onClick={() => onRemoveGlossaryItem(item.id)}
                      aria-label={`刪除術語 ${item.term}`}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
