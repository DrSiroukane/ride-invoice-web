import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Loader2, Maximize2, Pencil, Printer, Share2, X, ZoomIn, ZoomOut } from 'lucide-react';
import { t } from '../lib/i18n';
import type { UiLang } from '../types';

interface Props {
  lang: UiLang;
  html: string;
  title: string;
  onFetchPdf?: () => Promise<{ blob: Blob; filename: string }>;
  onEditDraft?: () => void;
  onClose: () => void;
}

// Standard A4 dimensions at 96 DPI (210mm x 297mm)
const A4_WIDTH = 794;
const A4_MIN_HEIGHT = 1123;
const MIN_SCALE = 0.35;
const MAX_SCALE = 2.2;

/**
 * Full-A4 mobile & desktop document preview modal.
 *
 * Renders the server's exact A4 HTML template at true 794px A4 width and
 * automatically scales it to fit the user's screen on open (so all columns of
 * invoices/Bons are visible edge-to-edge on mobile), with +/- zoom buttons,
 * Fit-to-width reset, and native two-finger pinch-to-zoom.
 */
export function PdfPreviewModal({ lang, html, title, onFetchPdf, onEditDraft, onClose }: Props) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const pinchRef = useRef<{ startDist: number; startScale: number } | null>(null);

  const [fitScale, setFitScale] = useState(1);
  const [scale, setScale] = useState(1);
  const [userZoomed, setUserZoomed] = useState(false);
  const [docHeight, setDocHeight] = useState(A4_MIN_HEIGHT);
  const [busyAction, setBusyAction] = useState<'download' | 'share' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const clampScale = (v: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.round(v * 100) / 100));

  const recomputeFit = useCallback(() => {
    const el = viewportRef.current;
    if (!el) return;
    const available = Math.max(260, el.clientWidth - 24);
    const nextFit = clampScale(Math.min(1, available / A4_WIDTH));
    setFitScale(nextFit);
    if (!userZoomed) {
      setScale(nextFit);
    }
  }, [userZoomed]);

  useEffect(() => {
    recomputeFit();
    const el = viewportRef.current;
    if (!el || typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', recomputeFit);
      return () => window.removeEventListener('resize', recomputeFit);
    }
    const ro = new ResizeObserver(() => recomputeFit());
    ro.observe(el);
    return () => ro.disconnect();
  }, [recomputeFit]);

  function measureIframeHeight() {
    try {
      const doc = iframeRef.current?.contentDocument;
      if (!doc) return;
      const bodyH = doc.body?.scrollHeight ?? 0;
      const htmlH = doc.documentElement?.scrollHeight ?? 0;
      const measured = Math.max(A4_MIN_HEIGHT, bodyH, htmlH);
      setDocHeight(measured + 24);
    } catch {
      setDocHeight(A4_MIN_HEIGHT);
    }
  }

  function zoomIn() {
    setUserZoomed(true);
    setScale((prev) => clampScale(prev + 0.15));
  }

  function zoomOut() {
    setUserZoomed(true);
    setScale((prev) => clampScale(prev - 0.15));
  }

  function resetFit() {
    setUserZoomed(false);
    setScale(fitScale);
  }

  function handleTouchStart(e: React.TouchEvent<HTMLDivElement>) {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchRef.current = { startDist: Math.hypot(dx, dy), startScale: scale };
    }
  }

  function handleTouchMove(e: React.TouchEvent<HTMLDivElement>) {
    if (e.touches.length === 2 && pinchRef.current && pinchRef.current.startDist > 0) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const ratio = Math.hypot(dx, dy) / pinchRef.current.startDist;
      setUserZoomed(true);
      setScale(clampScale(pinchRef.current.startScale * ratio));
    }
  }

  function handleTouchEnd() {
    pinchRef.current = null;
  }

  function triggerBlobDownload(blob: Blob, filename: string) {
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
  }

  async function handleDownloadPdf() {
    if (!onFetchPdf) {
      iframeRef.current?.contentWindow?.print();
      return;
    }
    setBusyAction('download');
    setError(null);
    try {
      const { blob, filename } = await onFetchPdf();
      triggerBlobDownload(blob, filename);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PDF download failed');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSharePdf() {
    if (!onFetchPdf) {
      iframeRef.current?.contentWindow?.print();
      return;
    }
    setBusyAction('share');
    setError(null);
    try {
      const { blob, filename } = await onFetchPdf();
      const file = new File([blob], filename, { type: 'application/pdf' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ title, files: [file] });
          return;
        } catch (shareErr) {
          if (shareErr instanceof Error && shareErr.name === 'AbortError') return;
        }
      }
      triggerBlobDownload(blob, filename);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PDF share failed');
    } finally {
      setBusyAction(null);
    }
  }

  const scaledWidth = Math.round(A4_WIDTH * scale);
  const scaledHeight = Math.round(docHeight * scale);
  const zoomPercent = Math.round(scale * 100);

  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 h-dvh z-50 flex flex-col bg-slate-900/95">
      {/* Top Action Bar */}
      <div className="flex items-center justify-between gap-2 bg-slate-900 px-3 sm:px-4 py-3 text-white border-b border-slate-800 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 hover:bg-slate-800 shrink-0"
            aria-label={t(lang, 'cancel')}
          >
            <X className="h-5 w-5" />
          </button>
          <span className="font-semibold text-sm truncate">{title}</span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {onEditDraft && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onEditDraft();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 px-2.5 sm:px-3 py-1.5 text-xs font-semibold"
              title={t(lang, 'editDraft')}
            >
              <Pencil className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t(lang, 'editDraft')}</span>
            </button>
          )}
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleSharePdf()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 px-2.5 sm:px-3 py-1.5 text-xs font-semibold"
            title={t(lang, 'sharePdf')}
          >
            {busyAction === 'share' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Share2 className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{t(lang, 'sharePdf')}</span>
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleDownloadPdf()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 px-2.5 sm:px-3 py-1.5 text-xs font-semibold"
            title={t(lang, 'downloadPdf')}
          >
            {busyAction === 'download' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{t(lang, 'downloadPdf')}</span>
          </button>
          <button
            type="button"
            onClick={() => iframeRef.current?.contentWindow?.print()}
            className="rounded-lg bg-slate-800 hover:bg-slate-700 p-1.5 hidden sm:inline-flex"
            title={t(lang, 'printDoc')}
          >
            <Printer className="h-4 w-4" />
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-red-900/90 text-red-100 text-xs px-4 py-2 text-center shrink-0">
          {error}
        </div>
      )}

      {/* Scrollable & Pinch-Zoomable Full-A4 Sheet Canvas */}
      <div
        ref={viewportRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        className="flex-1 overflow-auto bg-slate-800 p-3 sm:p-5"
      >
        <div
          className="mx-auto relative rounded-lg bg-white shadow-2xl overflow-hidden"
          style={{ width: `${scaledWidth}px`, height: `${scaledHeight}px` }}
        >
          <iframe
            ref={iframeRef}
            srcDoc={html}
            title={title}
            sandbox="allow-same-origin allow-modals"
            onLoad={measureIframeHeight}
            className="block border-0 bg-white pointer-events-none"
            style={{
              width: `${A4_WIDTH}px`,
              height: `${docHeight}px`,
              transform: `scale(${scale})`,
              transformOrigin: 'top left',
            }}
          />
        </div>
      </div>

      {/* Bottom Zoom Controls Bar */}
      <div className="flex items-center justify-center gap-2 bg-slate-900 px-3 py-2 text-white border-t border-slate-800 shrink-0">
        <button
          type="button"
          onClick={zoomOut}
          disabled={scale <= MIN_SCALE}
          className="rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 p-2"
          aria-label="Zoom out"
          title="Zoom −"
        >
          <ZoomOut className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={resetFit}
          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-xs font-semibold tabular-nums min-w-[84px] justify-center"
          title="Fit A4"
        >
          <Maximize2 className="h-3.5 w-3.5" />
          <span>{zoomPercent}%</span>
        </button>
        <button
          type="button"
          onClick={zoomIn}
          disabled={scale >= MAX_SCALE}
          className="rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 p-2"
          aria-label="Zoom in"
          title="Zoom +"
        >
          <ZoomIn className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
