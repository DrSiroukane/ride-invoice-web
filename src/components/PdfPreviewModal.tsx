import { useEffect, useState } from 'react';
import { Download, ExternalLink, Share2, X } from 'lucide-react';
import { t } from '../lib/i18n';
import type { UiLang } from '../types';

interface Props {
  lang: UiLang;
  blob: Blob;
  filename: string;
  title: string;
  onClose: () => void;
}

export function PdfPreviewModal({ lang, blob, filename, title, onClose }: Props) {
  const [url, setUrl] = useState<string>('');

  useEffect(() => {
    const objectUrl = URL.createObjectURL(blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [blob]);

  function downloadFile() {
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
  }

  async function sharePdfFile() {
    const file = new File([blob], filename, { type: 'application/pdf' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ title, files: [file] });
        return;
      } catch {
        // User cancelled or share unavailable — fall through to download
      }
    }
    downloadFile();
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-900/95">
      <div className="flex items-center justify-between gap-2 bg-slate-900 px-4 py-3 text-white border-b border-slate-800">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 hover:bg-slate-800"
            aria-label={t(lang, 'cancel')}
          >
            <X className="h-5 w-5" />
          </button>
          <span className="font-semibold text-sm truncate">{title}</span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={sharePdfFile}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-xs font-semibold"
          >
            <Share2 className="h-4 w-4" />
            <span className="hidden sm:inline">{t(lang, 'sharePdf')}</span>
          </button>
          <button
            type="button"
            onClick={downloadFile}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-xs font-semibold"
          >
            <Download className="h-4 w-4" />
            <span className="hidden sm:inline">PDF</span>
          </button>
          {url && (
            <a
              href={url}
              target="_blank"
              rel="noreferrer"
              className="rounded-lg bg-slate-800 hover:bg-slate-700 p-1.5"
              title="Open in new tab"
            >
              <ExternalLink className="h-4 w-4" />
            </a>
          )}
        </div>
      </div>

      <div className="flex-1 bg-slate-800 p-2 sm:p-4 overflow-hidden">
        {url && (
          <iframe
            src={url}
            title={title}
            className="h-full w-full rounded-xl bg-white shadow-lg"
          />
        )}
      </div>
    </div>
  );
}
