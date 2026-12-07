import React, { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { ZoomIn, ZoomOut, ChevronLeft, ChevronRight, FileWarning } from 'lucide-react';

interface PdfPageCanvasProps {
  pdfBytes?: ArrayBuffer;
  pageNumber: number;
  totalPages: number;
  onPageChange: (page: number) => void;
}

export const PdfPageCanvas: React.FC<PdfPageCanvasProps> = ({
  pdfBytes,
  pageNumber,
  totalPages,
  onPageChange,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [scale, setScale] = useState(1.25);
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!pdfBytes) {
      setPdfDoc(null);
      return;
    }
    let active = true;
    const copy = pdfBytes.slice(0);
    const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(copy) });

    loadingTask.promise
      .then((doc) => {
        if (active) {
          setPdfDoc(doc);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'PDF 載入失敗');
        }
      });

    return () => {
      active = false;
      loadingTask.destroy().catch(() => {});
    };
  }, [pdfBytes]);

  useEffect(() => {
    if (!pdfDoc || !canvasRef.current) return;
    let cancelled = false;
    let renderTask: RenderTask | null = null;

    setRendering(true);
    const safePage = Math.min(Math.max(1, pageNumber), pdfDoc.numPages);

    pdfDoc
      .getPage(safePage)
      .then((page) => {
        if (cancelled || !canvasRef.current) return;
        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({ scale });
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        renderTask = page.render({ canvasContext: ctx, canvas, viewport });
        return renderTask.promise;
      })
      .then(() => {
        if (!cancelled) setRendering(false);
      })
      .catch((err) => {
        if (!cancelled && err?.name !== 'RenderingCancelledException') {
          setRendering(false);
        }
      });

    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [pdfDoc, pageNumber, scale]);

  if (!pdfBytes) {
    return (
      <div className="pdf-empty-state">
        <FileWarning size={36} />
        <p>目前載入的是文字／範例論文，不含原始 PDF 頁面。</p>
        <p className="muted-hint">上傳本機 PDF 或從 arXiv 載入論文即可啟用「PDF 原稿＋譯文對照」檢視。</p>
      </div>
    );
  }

  return (
    <div className="pdf-viewer-shell">
      <div className="pdf-viewer-bar">
        <div className="pdf-nav-group">
          <button
            type="button"
            className="icon-btn"
            disabled={pageNumber <= 1}
            onClick={() => onPageChange(pageNumber - 1)}
            aria-label="上一頁"
          >
            <ChevronLeft size={16} />
          </button>
          <span className="pdf-page-indicator">
            第 <strong>{pageNumber}</strong> / {totalPages} 頁
          </span>
          <button
            type="button"
            className="icon-btn"
            disabled={pageNumber >= totalPages}
            onClick={() => onPageChange(pageNumber + 1)}
            aria-label="下一頁"
          >
            <ChevronRight size={16} />
          </button>
        </div>

        <div className="pdf-zoom-group">
          <button
            type="button"
            className="icon-btn"
            onClick={() => setScale((s) => Math.max(0.7, +(s - 0.15).toFixed(2)))}
            aria-label="縮小"
          >
            <ZoomOut size={15} />
          </button>
          <span className="zoom-label">{Math.round(scale * 100)}%</span>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setScale((s) => Math.min(2.2, +(s + 0.15).toFixed(2)))}
            aria-label="放大"
          >
            <ZoomIn size={15} />
          </button>
        </div>
      </div>

      <div className="pdf-canvas-scroll">
        {error ? (
          <div className="error-banner">{error}</div>
        ) : (
          <div className={`pdf-canvas-frame ${rendering ? 'is-rendering' : ''}`}>
            <canvas ref={canvasRef} />
          </div>
        )}
      </div>
    </div>
  );
};
