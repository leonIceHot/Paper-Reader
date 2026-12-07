import React, { useEffect, useRef } from 'react';
import { X, FolderOpen } from 'lucide-react';
import { PaperDocument } from '../types';
import { ImportPaperPanel } from './ImportPaperPanel';

interface ImportDialogProps {
  open: boolean;
  onClose: () => void;
  onLoaded: (doc: PaperDocument) => void;
}

export const ImportDialog: React.FC<ImportDialogProps> = ({ open, onClose, onLoaded }) => {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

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
      className="native-modal import-modal"
      aria-labelledby="import-dialog-title"
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = '';
        onClose();
      }}
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div className="modal-header">
        <div className="modal-title-wrap">
          <FolderOpen size={18} className="accent-icon" />
          <h1 id="import-dialog-title">匯入新論文</h1>
        </div>
        <button
          type="button"
          className="icon-btn"
          onClick={() => dialogRef.current?.close()}
          aria-label="關閉匯入視窗"
        >
          <X size={18} />
        </button>
      </div>
      <div className="modal-body">
        <ImportPaperPanel
          compact
          onLoaded={(doc) => {
            onLoaded(doc);
            dialogRef.current?.close();
          }}
        />
      </div>
    </dialog>
  );
};
