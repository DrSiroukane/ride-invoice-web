import { useRef, useState } from 'react';
import { Download, Loader2, Pencil, Printer, Share2, X } from 'lucide-react';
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

/**
 * Mobile-first & desktop-ready document preview modal.
 *
 * Uses the server's exact A4 HTML template rendered via `<iframe srcDoc>` so
 * Android Chrome and iOS Safari display crisp, scrollable, vector text instead
 * of the broken dark-box `<iframe src="blob:...pdf">` plugin fallback, while
 * the top toolbar downloads or shares the real DomPDF `.pdf` file.
 */
export function PdfPreviewModal({ lang, html, title, onFetchPdf, onEditDraft, onClose }: Props) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [busyAction, setBusyAction] = useState<'download' | 'share' | null>(null);
  const [error, setError] = useState<string | null>(null);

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

  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex flex-col bg-slate-900/95">
      <div className="flex items-center justify-between gap-2 bg-slate-900 px-3 sm:px-4 py-3 text-white border-b border-slate-800">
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
        <div className="bg-red-900/90 text-red-100 text-xs px-4 py-2 text-center">
          {error}
        </div>
      )}

      <div className="flex-1 bg-slate-800 p-2 sm:p-4 overflow-hidden">
        <iframe
          ref={iframeRef}
          srcDoc={html}
          title={title}
          sandbox="allow-same-origin allow-modals"
          className="h-full w-full rounded-xl bg-white shadow-lg border-0"
        />
      </div>
    </div>
  );
}
