import { AlertTriangle, Archive, CheckCircle2, Loader2, Trash2, X } from 'lucide-react';
import { t } from '../lib/i18n';
import type { UiLang } from '../types';

interface Props {
  lang: UiLang;
  title: string;
  message: string;
  confirmLabel: string;
  variant?: 'danger' | 'archive' | 'primary';
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ConfirmModal({
  lang,
  title,
  message,
  confirmLabel,
  variant = 'danger',
  busy = false,
  onCancel,
  onConfirm,
}: Props) {
  const isArchive = variant === 'archive';
  const isPrimary = variant === 'primary';

  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4">
      <div className="w-full max-w-sm ri-modal p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div
              className={`h-9 w-9 rounded-xl flex items-center justify-center shrink-0 ${
                isPrimary
                  ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                  : isArchive
                    ? 'bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300'
                    : 'bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300'
              }`}
            >
              {isPrimary ? (
                <CheckCircle2 className="h-4 w-4" />
              ) : isArchive ? (
                <Archive className="h-4 w-4" />
              ) : (
                <AlertTriangle className="h-4 w-4" />
              )}
            </div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">{title}</h3>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">{message}</p>

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {t(lang, 'cancel')}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50 ${
              isPrimary
                ? 'bg-emerald-600 hover:bg-emerald-700'
                : isArchive
                  ? 'bg-amber-600 hover:bg-amber-700'
                  : 'bg-red-600 hover:bg-red-700'
            }`}
          >
            {busy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : isPrimary ? (
              <CheckCircle2 className="h-3.5 w-3.5" />
            ) : isArchive ? (
              <Archive className="h-3.5 w-3.5" />
            ) : (
              <Trash2 className="h-3.5 w-3.5" />
            )}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
