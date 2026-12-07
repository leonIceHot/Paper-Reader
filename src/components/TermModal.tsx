import React, { useEffect, useRef } from 'react';
import { X, Sparkles } from 'lucide-react';
import { GlossaryItem } from '../types';

interface TermModalProps {
  term: GlossaryItem | null;
  onClose: () => void;
  onAskGemini?: (term: GlossaryItem) => void;
}

export const TermModal: React.FC<TermModalProps> = ({ term, onClose, onAskGemini }) => {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (term && !dialog.open) {
      dialog.showModal();
    } else if (!term && dialog.open) {
      dialog.close();
    }
  }, [term]);

  // Safari fallback for <dialog closedby="any">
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
      if (pressedOutside && isOutside(e)) dialog.close();
      pressedOutside = false;
    };

    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className="native-modal term-modal"
      aria-labelledby="term-modal-title"
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = '';
        onClose();
      }}
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      {term && (
        <div className="term-modal-inner">
          <div className="term-modal-head">
            <div className="term-modal-titles">
              <span className="term-pill-abbr">{term.term}</span>
              <h2 id="term-modal-title" className="term-modal-en">
                {term.fullEn || term.term}
              </h2>
              <p className="term-modal-zh">{term.translation}</p>
            </div>
            <button
              type="button"
              className="icon-btn"
              onClick={() => dialogRef.current?.close()}
              aria-label="關閉術語解釋"
            >
              <X size={18} />
            </button>
          </div>

          <p className="term-modal-desc">
            {term.note || '此術語已收錄於本篇論文術語表，翻譯時將維持全篇譯名一致。'}
          </p>

          {onAskGemini && (
            <div className="term-modal-actions">
              <button
                type="button"
                className="btn-secondary small"
                onClick={() => {
                  const current = term;
                  dialogRef.current?.close();
                  onAskGemini(current);
                }}
              >
                <Sparkles size={14} />
                請 Gemini 深入解析此術語
              </button>
            </div>
          )}
        </div>
      )}
    </dialog>
  );
};
