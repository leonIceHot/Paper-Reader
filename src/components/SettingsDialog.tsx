import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  KeyRound,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Sparkles,
  Monitor,
  Sun,
  Moon,
  Wifi,
} from 'lucide-react';
import {
  AppSettings,
  ColorSchemePreference,
  HealthStatus,
  ThinkingLevelOption,
  TranslationStyle,
} from '../types';
import { getSystemColorScheme } from '../utils/theme';
import { testGeminiConnection } from '../utils/geminiClient';

interface SettingsDialogProps {
  open: boolean;
  onClose: () => void;
  settings: AppSettings;
  onChange: (next: AppSettings) => void;
  health: HealthStatus | null;
  colorScheme: ColorSchemePreference;
  onColorSchemeChange: (pref: ColorSchemePreference) => void;
}

const PRESET_MODELS = [
  { id: 'gemini-4-neon', label: 'Gemini 4 Neon（推薦：極速串流翻譯與知識工作流）' },
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen（快速穩定、日常論文精讀）' },
  { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon（旗艦深度推理、複雜數學與科研解析）' },
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash（舊版相容／備援）' },
  { id: 'custom', label: '自訂模型 ID…' },
];

const THINKING_LEVELS: Array<{ id: ThinkingLevelOption; label: string; desc: string }> = [
  { id: 'minimal', label: 'Minimal', desc: '極速直譯' },
  { id: 'low', label: 'Low', desc: '快速（推薦）' },
  { id: 'medium', label: 'Medium', desc: '深度均衡' },
  { id: 'high', label: 'High', desc: '最強推理' },
];

const LANGUAGES = [
  '繁體中文（台灣學術用語）',
  '简体中文（学术表达）',
  '日本語（学術論文スタイル）',
  'English (Academic)',
];

const STYLES: Array<{ id: TranslationStyle; label: string; desc: string }> = [
  { id: 'academic', label: '精準學術', desc: '忠實翻譯、專有名詞括號標註原文、完整保留公式' },
  { id: 'accessible', label: '流暢導讀', desc: '拆解英文長難句，閱讀更流暢自然' },
  { id: 'summary', label: '要點速讀', desc: '每段提煉 2–4 點核心條列重點' },
];

export const SettingsDialog: React.FC<SettingsDialogProps> = ({
  open,
  onClose,
  settings,
  onChange,
  health,
  colorScheme,
  onColorSchemeChange,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const systemScheme = getSystemColorScheme();

  const effectiveModel =
    settings.model === 'custom'
      ? settings.customModel.trim() || 'gemini-4-neon'
      : settings.model;

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    const res = await testGeminiConnection({
      apiKey: settings.apiKey,
      model: effectiveModel,
      thinkingLevel: settings.thinkingLevel,
    });
    setTesting(false);
    if (res.ok) {
      setTestResult({
        ok: true,
        message: `連線成功！模型 ${res.model} 回應正常。`,
      });
    } else {
      setTestResult({
        ok: false,
        message: res.error || '連線測試失敗。',
      });
    }
  };

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Safari fallback for <dialog closedby="any"> per Modern Web Guidance
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;

    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };

    let pressedOutside = false;
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, []);

  const handleClose = () => {
    const dialog = dialogRef.current;
    if (dialog) {
      dialog.returnValue = '';
    }
    onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      className="native-modal settings-modal"
      aria-labelledby="settings-dialog-title"
      onClose={handleClose}
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div className="modal-header">
        <div className="modal-title-wrap">
          <Sparkles size={18} className="accent-icon" />
          <h1 id="settings-dialog-title">Gemini 連線與閱讀設定</h1>
        </div>
        <button
          type="button"
          className="icon-btn"
          onClick={() => dialogRef.current?.close()}
          aria-label="關閉設定"
        >
          <X size={18} />
        </button>
      </div>

      <div className="modal-body">
        <section className="setting-section">
          <label className="setting-label" htmlFor="gemini-api-key">
            <KeyRound size={14} />
            Gemini API Key
          </label>
          {health?.hasServerApiKey && !settings.apiKey && (
            <div className="status-pill success">
              <CheckCircle2 size={14} />
              已偵測到伺服器 `.env` 中的 GEMINI_API_KEY，可直接開始翻譯
            </div>
          )}
          <div className="input-with-action">
            <input
              id="gemini-api-key"
              type={showKey ? 'text' : 'password'}
              value={settings.apiKey}
              onChange={(e) => onChange({ ...settings, apiKey: e.target.value })}
              placeholder={
                health?.hasServerApiKey
                  ? '留空將使用 .env 設定，或輸入新 Key 覆寫'
                  : 'AIzaSy...'
              }
              autoComplete="off"
              spellCheck={false}
              autoFocus
            />
            <button
              type="button"
              className="icon-btn"
              onClick={() => setShowKey((v) => !v)}
              aria-label={showKey ? '隱藏 API Key' : '顯示 API Key'}
            >
              {showKey ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          <p className="field-hint">
            可於{' '}
            <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">
              Google AI Studio
            </a>{' '}
            免費取得 Key。此金鑰僅儲存在您的本機瀏覽器 `localStorage` 並直接傳送至本機後端呼叫 Gemini API。
          </p>
        </section>

        <section className="setting-section">
          <div className="setting-label-row">
            <label className="setting-label" htmlFor="gemini-model-select">
              Gemini 模型
            </label>
            <button
              type="button"
              className="btn-secondary small"
              disabled={testing}
              onClick={handleTestConnection}
            >
              {testing ? (
                <>
                  <Loader2 size={13} className="spin" />
                  測試中…
                </>
              ) : (
                <>
                  <Wifi size={13} />
                  測試連線
                </>
              )}
            </button>
          </div>
          <select
            id="gemini-model-select"
            value={settings.model}
            onChange={(e) => {
              setTestResult(null);
              onChange({ ...settings, model: e.target.value });
            }}
          >
            {PRESET_MODELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>

          {settings.model === 'custom' && (
            <input
              type="text"
              className="mt-8"
              value={settings.customModel}
              onChange={(e) => {
                setTestResult(null);
                onChange({ ...settings, customModel: e.target.value });
              }}
              placeholder="輸入模型名稱，例如 gemini-4-neon 或 gemini-4-carbon"
            />
          )}

          {testResult && (
            <div className={`status-pill mt-8 ${testResult.ok ? 'success' : 'error'}`}>
              {testResult.ok ? <CheckCircle2 size={14} /> : <AlertCircle size={14} />}
              <span>{testResult.message}</span>
            </div>
          )}
        </section>

        {(settings.model.startsWith('gemini-4') || settings.model === 'custom') && (
          <section className="setting-section">
            <span className="setting-label">Gemini 4 思考深度（Thinking Level）</span>
            <div className="thinking-level-grid" role="radiogroup" aria-label="思考深度">
              {THINKING_LEVELS.map((lvl) => (
                <button
                  key={lvl.id}
                  type="button"
                  role="radio"
                  aria-checked={settings.thinkingLevel === lvl.id}
                  className={`thinking-btn ${settings.thinkingLevel === lvl.id ? 'active' : ''}`}
                  onClick={() => onChange({ ...settings, thinkingLevel: lvl.id })}
                >
                  <strong>{lvl.label}</strong>
                  <span>{lvl.desc}</span>
                </button>
              ))}
            </div>
            <p className="field-hint">
              Gemini 4 以 <code>thinkingLevel</code> 取代傳統 temperature；一般段落翻譯建議選 Low 兼顧速度與精準度，深入推導可切換至 Medium / High。
            </p>
          </section>
        )}

        <div className="setting-grid-2">
          <section className="setting-section">
            <label className="setting-label" htmlFor="target-lang-select">
              目標翻譯語言
            </label>
            <select
              id="target-lang-select"
              value={settings.targetLanguage}
              onChange={(e) => onChange({ ...settings, targetLanguage: e.target.value })}
            >
              {LANGUAGES.map((lang) => (
                <option key={lang} value={lang}>
                  {lang}
                </option>
              ))}
            </select>
          </section>

          <section className="setting-section">
            <label className="setting-label" htmlFor="concurrency-range">
              平行串流數：{settings.concurrency} 段同時翻譯
            </label>
            <input
              id="concurrency-range"
              type="range"
              min={1}
              max={4}
              value={settings.concurrency}
              onChange={(e) =>
                onChange({ ...settings, concurrency: Number(e.target.value) })
              }
            />
            <span className="field-hint">數字越高全文翻譯越快（免費層建議 2）</span>
          </section>
        </div>

        <section className="setting-section">
          <span className="setting-label">翻譯風格</span>
          <div className="style-cards">
            {STYLES.map((s) => (
              <button
                key={s.id}
                type="button"
                className={`style-card ${settings.style === s.id ? 'active' : ''}`}
                onClick={() => onChange({ ...settings, style: s.id })}
              >
                <strong>{s.label}</strong>
                <span>{s.desc}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="setting-section">
          <span className="setting-label">外觀主題（Color Scheme）</span>
          <div className="segmented-control" role="radiogroup" aria-label="外觀主題">
            <button
              type="button"
              role="radio"
              aria-checked={colorScheme === 'system'}
              className={colorScheme === 'system' ? 'active' : ''}
              onClick={() => onColorSchemeChange('system')}
            >
              <Monitor size={14} />
              系統（目前{systemScheme === 'dark' ? '深色' : '淺色'}）
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={colorScheme === 'light'}
              className={colorScheme === 'light' ? 'active' : ''}
              onClick={() => onColorSchemeChange('light')}
            >
              <Sun size={14} />
              淺色
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={colorScheme === 'dark'}
              className={colorScheme === 'dark' ? 'active' : ''}
              onClick={() => onColorSchemeChange('dark')}
            >
              <Moon size={14} />
              深色
            </button>
          </div>
        </section>
      </div>

      <form method="dialog" className="modal-footer">
        <button type="submit" className="btn-primary">
          完成並套用
        </button>
      </form>
    </dialog>
  );
};
