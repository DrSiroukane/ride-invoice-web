import { useEffect, useState } from 'react';
import {
  Archive,
  BellRing,
  CheckCircle2,
  Copy,
  Eye,
  FileDown,
  Link2Off,
  Loader2,
  Lock,
  Mail,
  MessageCircle,
  Navigation,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Share2,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { t } from '../lib/i18n';
import { buildOfflineBonHtml } from '../lib/offlineSync';
import { calculateDrivingRoute, type GeoPlace } from '../lib/routing';
import type {
  CompanyProfile,
  DocLang,
  DocumentDraftPrefill,
  InvoiceClient,
  RideDocument,
  RideDriver,
  UiLang,
} from '../types';
import { AddressAutocompleteInput } from './AddressAutocompleteInput';
import { ConfirmModal } from './ConfirmModal';
import { PdfPreviewModal } from './PdfPreviewModal';

interface Props {
  lang: UiLang;
  search?: string;
  prefill?: DocumentDraftPrefill | null;
  onConsumePrefill?: () => void;
  onClearQuery?: () => void;
}

type ConfirmAction =
  | { kind: 'issue'; doc: RideDocument }
  | { kind: 'delete'; doc: RideDocument }
  | { kind: 'archive'; doc: RideDocument }
  | { kind: 'mark_paid'; doc: RideDocument }
  | { kind: 'duplicate'; doc: RideDocument }
  | { kind: 'convert'; doc: RideDocument; targetType: 'order_form' | 'invoice' | 'credit_note' };

function getDocTypeLabel(lang: UiLang, type: RideDocument['type']): string {
  switch (type) {
    case 'order_form':
      return t(lang, 'docTypeOrderForm');
    case 'quote':
      return t(lang, 'docTypeQuote');
    case 'invoice':
      return t(lang, 'docTypeInvoice');
    case 'credit_note':
      return t(lang, 'docTypeCreditNote');
  }
}

function getStatusBadge(lang: UiLang, status: RideDocument['status']) {
  switch (status) {
    case 'draft':
      return {
        label: t(lang, 'statusDraft'),
        cls: 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-dashed border-amber-300 dark:border-amber-700',
        locked: false,
      };
    case 'issued':
      return {
        label: t(lang, 'statusIssued'),
        cls: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800',
        locked: true,
      };
    case 'paid':
      return {
        label: t(lang, 'statusPaid'),
        cls: 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800',
        locked: true,
      };
    case 'cancelled':
      return {
        label: t(lang, 'statusCancelled'),
        cls: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700',
        locked: true,
      };
  }
}

export function DocumentsTab({ lang, search = '', prefill = null, onConsumePrefill, onClearQuery }: Props) {
  const [filter, setFilter] = useState<string>('');
  const [docView, setDocView] = useState<'active' | 'archived'>('active');
  const [archivedCount, setArchivedCount] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [documents, setDocuments] = useState<RideDocument[]>([]);
  const [clients, setClients] = useState<InvoiceClient[]>([]);
  const [companies, setCompanies] = useState<CompanyProfile[]>([]);
  const [drivers, setDrivers] = useState<RideDriver[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyPdfId, setBusyPdfId] = useState<number | null>(null);
  const [editorState, setEditorState] = useState<
    | { mode: 'create'; initialType: 'order_form' | 'quote' | 'invoice'; prefill?: DocumentDraftPrefill }
    | { mode: 'edit'; doc: RideDocument }
    | null
  >(null);
  const [pendingConfirm, setPendingConfirm] = useState<ConfirmAction | null>(null);
  const [busyConfirm, setBusyConfirm] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{
    doc: RideDocument;
    html: string;
    title: string;
    isOffline: boolean;
  } | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(search);
    const req = params.get('new');
    if (req === 'order_form' || req === 'quote' || req === 'invoice') {
      setEditorState({ mode: 'create', initialType: req });
      onClearQuery?.();
    }
  }, [search, onClearQuery]);

  useEffect(() => {
    if (prefill) {
      setEditorState({ mode: 'create', initialType: prefill.type, prefill });
      onConsumePrefill?.();
    }
  }, [prefill, onConsumePrefill]);

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3500);
  }

  async function load(type = filter, view = docView) {
    setLoading(true);
    setError(null);
    try {
      const [docsMeta, cl, comps, drvs] = await Promise.all([
        api.getDocumentsWithMeta(type || undefined, view === 'archived' ? '1' : '0'),
        api.getClients(),
        api.getCompanies(),
        api.getDrivers(),
      ]);
      setDocuments(docsMeta.documents);
      setArchivedCount(docsMeta.archivedCount);
      setClients(cl);
      setCompanies(comps);
      setDrivers(drvs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load documents');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load(filter, docView);
  }, [filter, docView]);

  async function openPreview(doc: RideDocument) {
    const title = doc.document_number || `${getDocTypeLabel(lang, doc.type)} #${doc.id}`;
    if (doc._offline_pending || doc.id < 0) {
      const comp =
        companies.find((c) => c.id === doc.company_profile_id) ||
        companies.find((c) => c.is_default) ||
        companies[0];
      setPreview({ doc, html: buildOfflineBonHtml(doc, comp), title, isOffline: true });
      return;
    }

    setBusyPdfId(doc.id);
    setError(null);
    try {
      const html = await api.fetchDocumentHtml(doc.id);
      setPreview({ doc, html, title, isOffline: false });
    } catch (err) {
      // Offline fallback: render clean local HTML preview if the document HTML wasn't cached yet
      const comp =
        companies.find((c) => c.id === doc.company_profile_id) ||
        companies.find((c) => c.is_default) ||
        companies[0];
      if (!navigator.onLine) {
        setPreview({ doc, html: buildOfflineBonHtml(doc, comp), title, isOffline: true });
      } else {
        setError(err instanceof Error ? err.message : 'Document preview failed');
      }
    } finally {
      setBusyPdfId(null);
    }
  }

  function triggerBlobDownload(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  function buildShareCopy(doc: RideDocument): {
    title: string;
    message: string;
    subject: string;
    clientName: string;
    rawPhone: string;
    email: string;
  } {
    const clientName =
      doc.client?.name || doc.client_snapshot?.name || doc.client?.company_name || doc.client_snapshot?.company_name || '';
    const rawPhone = (doc.client?.phone || doc.client_snapshot?.phone || '').replace(/[^0-9]/g, '');
    const email = doc.client?.email || doc.client_snapshot?.email || '';
    const docLabel = getDocTypeLabel(lang, doc.type);
    const docRef = doc.document_number || `#${doc.id}`;
    const route = doc.pickup_address && doc.dropoff_address ? ` (${doc.pickup_address} -> ${doc.dropoff_address})` : '';
    const title = `${docLabel} ${docRef}`;
    const message =
      lang === 'en'
        ? `Hello${clientName ? ` ${clientName}` : ''}, please find attached your ${docLabel} ${docRef}${route}.`
        : `Bonjour${clientName ? ` ${clientName}` : ''}, veuillez trouver ci-joint votre ${docLabel} ${docRef}${route}.`;
    return { title, message, subject: title, clientName, rawPhone, email };
  }

  async function sharePdf(doc: RideDocument) {
    if (doc._offline_pending || doc.id < 0) {
      await openPreview(doc);
      return;
    }
    setBusyPdfId(doc.id);
    setError(null);
    try {
      const base = doc.document_number || `${doc.type}_${doc.id}`;
      const { blob, filename } = await api.fetchDocumentPdf(doc.id, base);
      const file = new File([blob], filename, { type: 'application/pdf' });
      const { title, message } = buildShareCopy(doc);
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ title, text: message, files: [file] });
      } else {
        triggerBlobDownload(blob, filename);
      }
    } catch (err) {
      if (err instanceof Error && err.name !== 'AbortError') {
        setError(err.message);
      }
    } finally {
      setBusyPdfId(null);
    }
  }

  async function downloadPdf(doc: RideDocument) {
    if (doc._offline_pending || doc.id < 0) {
      await openPreview(doc);
      return;
    }
    setBusyPdfId(doc.id);
    setError(null);
    try {
      const base = doc.document_number || `${doc.type}_${doc.id}`;
      const { blob, filename } = await api.fetchDocumentPdf(doc.id, base);
      triggerBlobDownload(blob, filename);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PDF download failed');
    } finally {
      setBusyPdfId(null);
    }
  }

  async function revokeLink(doc: RideDocument) {
    try {
      await api.revokeShare(doc.id);
      showToast(t(lang, 'linkRevoked'));
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke link');
    }
  }

  async function sendViaWhatsApp(doc: RideDocument) {
    setBusyPdfId(doc.id);
    setError(null);
    try {
      const base = doc.document_number || `${doc.type}_${doc.id}`;
      const { blob, filename } = await api.fetchDocumentPdf(doc.id, base);
      const file = new File([blob], filename, { type: 'application/pdf' });
      const { title, message, rawPhone } = buildShareCopy(doc);

      // Mobile: share the actual PDF file directly via native share sheet (WhatsApp, etc.)
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ title, text: message, files: [file] });
        return;
      }

      // Desktop fallback: download the PDF and open WhatsApp with the message (no domain link)
      triggerBlobDownload(blob, filename);
      showToast(t(lang, 'pdfDownloadedAttachToast'));
      const url = rawPhone
        ? `https://wa.me/${rawPhone}?text=${encodeURIComponent(message)}`
        : `https://wa.me/?text=${encodeURIComponent(message)}`;
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      if (err instanceof Error && err.name !== 'AbortError') {
        setError(err.message);
      }
    } finally {
      setBusyPdfId(null);
    }
  }

  async function sendViaEmail(doc: RideDocument) {
    setBusyPdfId(doc.id);
    setError(null);
    try {
      const base = doc.document_number || `${doc.type}_${doc.id}`;
      const { blob, filename } = await api.fetchDocumentPdf(doc.id, base);
      const file = new File([blob], filename, { type: 'application/pdf' });
      const { title, message, subject, email } = buildShareCopy(doc);

      // Mobile: attach the actual PDF directly in Mail / Gmail via native share sheet
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ title, text: message, files: [file] });
        return;
      }

      // Desktop fallback: download the PDF and open mail client with pre-filled subject/body
      triggerBlobDownload(blob, filename);
      showToast(t(lang, 'pdfDownloadedAttachToast'));
      const body = `${message}\n\n${lang === 'en' ? 'Best regards.' : 'Cordialement.'}`;
      window.location.href = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    } catch (err) {
      if (err instanceof Error && err.name !== 'AbortError') {
        setError(err.message);
      }
    } finally {
      setBusyPdfId(null);
    }
  }

  async function sendPaymentReminder(doc: RideDocument) {
    setBusyPdfId(doc.id);
    setError(null);
    try {
      const base = doc.document_number || `${doc.type}_${doc.id}`;
      const { blob, filename } = await api.fetchDocumentPdf(doc.id, base);
      const file = new File([blob], filename, { type: 'application/pdf' });
      const { clientName, rawPhone, email } = buildShareCopy(doc);
      const amount = `${doc.total_ttc.toFixed(2)} ${doc.currency}`;
      const docRef = doc.document_number || `#${doc.id}`;

      const body =
        lang === 'en'
          ? `Hello${clientName ? ` ${clientName}` : ''}, friendly reminder regarding unpaid invoice ${docRef} (${amount} TTC), attached as PDF. Thank you!`
          : `Bonjour${clientName ? ` ${clientName}` : ''}, petit rappel concernant la facture ${docRef} d'un montant de ${amount} TTC en attente de règlement (PDF ci-joint). Merci par avance !`;

      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ title: `Facture ${docRef}`, text: body, files: [file] });
        return;
      }

      triggerBlobDownload(blob, filename);
      showToast(t(lang, 'pdfDownloadedAttachToast'));
      if (rawPhone) {
        window.open(`https://wa.me/${rawPhone}?text=${encodeURIComponent(body)}`, '_blank', 'noopener,noreferrer');
      } else if (email) {
        const subject = lang === 'en' ? `Payment reminder — Invoice ${docRef}` : `Relance facture ${docRef}`;
        window.location.href = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
      } else {
        window.open(`https://wa.me/?text=${encodeURIComponent(body)}`, '_blank', 'noopener,noreferrer');
      }
    } catch (err) {
      if (err instanceof Error && err.name !== 'AbortError') {
        setError(err.message);
      }
    } finally {
      setBusyPdfId(null);
    }
  }

  async function executeConfirmedAction() {
    if (!pendingConfirm) return;
    setBusyConfirm(true);
    setError(null);
    try {
      switch (pendingConfirm.kind) {
        case 'issue':
          await api.issueDocument(pendingConfirm.doc.id);
          showToast(t(lang, 'docIssuedToast'));
          break;
        case 'delete':
          await api.deleteDocument(pendingConfirm.doc.id);
          showToast(t(lang, 'docDeletedToast'));
          break;
        case 'archive':
          await api.cancelDocument(pendingConfirm.doc.id);
          showToast(t(lang, 'docArchivedToast'));
          break;
        case 'mark_paid':
          await api.markDocumentPaid(pendingConfirm.doc.id);
          showToast(t(lang, 'docPaidToast'));
          break;
        case 'duplicate': {
          const copy = await api.duplicateDocument(pendingConfirm.doc.id);
          showToast(t(lang, 'docDuplicatedToast'));
          setDocView('active');
          setPendingConfirm(null);
          await load(filter, 'active');
          // Immediately open the duplicated draft in the editor so user can adjust date/client!
          setEditorState({ mode: 'edit', doc: copy });
          return;
        }
        case 'convert': {
          const converted = await api.convertDocument(pendingConfirm.doc.id, pendingConfirm.targetType);
          showToast(t(lang, 'docConvertedToast'));
          setPendingConfirm(null);
          await load('', 'active');
          setFilter('');
          setDocView('active');
          if (converted.type !== 'credit_note') {
            setEditorState({ mode: 'edit', doc: converted });
          }
          return;
        }
      }
      setPendingConfirm(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setBusyConfirm(false);
    }
  }

  function getConfirmDialogProps(action: ConfirmAction): {
    title: string;
    message: string;
    confirmLabel: string;
    variant: 'danger' | 'archive' | 'primary';
  } {
    switch (action.kind) {
      case 'issue':
        return {
          title: t(lang, 'confirmIssueTitle'),
          message: t(lang, 'confirmIssueBody'),
          confirmLabel: t(lang, 'validateAndIssue'),
          variant: 'primary',
        };
      case 'delete':
        return {
          title: t(lang, 'confirmDeleteDraftTitle'),
          message: t(lang, 'confirmDeleteDraftBody'),
          confirmLabel: t(lang, 'deleteDraft'),
          variant: 'danger',
        };
      case 'archive':
        return {
          title: t(lang, 'confirmArchiveDocTitle'),
          message: t(lang, 'confirmArchiveDocBody'),
          confirmLabel: t(lang, 'archiveDoc'),
          variant: 'archive',
        };
      case 'mark_paid':
        return {
          title: t(lang, 'confirmMarkPaidTitle'),
          message: t(lang, 'confirmMarkPaidBody'),
          confirmLabel: t(lang, 'markPaid'),
          variant: 'primary',
        };
      case 'duplicate':
        return {
          title: t(lang, 'confirmDuplicateTitle'),
          message: t(lang, 'confirmDuplicateBody'),
          confirmLabel: t(lang, 'duplicateDoc'),
          variant: 'primary',
        };
      case 'convert':
        if (action.targetType === 'order_form') {
          return {
            title: t(lang, 'confirmConvertOrderTitle'),
            message: t(lang, 'confirmConvertOrderBody'),
            confirmLabel: t(lang, 'toOrderForm'),
            variant: 'primary',
          };
        }
        if (action.targetType === 'credit_note') {
          return {
            title: t(lang, 'confirmConvertCreditNoteTitle'),
            message: t(lang, 'confirmConvertCreditNoteBody'),
            confirmLabel: t(lang, 'toCreditNote'),
            variant: 'archive',
          };
        }
        return {
          title: t(lang, 'confirmConvertInvoiceTitle'),
          message: t(lang, 'confirmConvertInvoiceBody'),
          confirmLabel: t(lang, 'toInvoice'),
          variant: 'primary',
        };
    }
  }

  return (
    <div className="space-y-4">
      {preview && (
        <PdfPreviewModal
          lang={lang}
          html={preview.html}
          title={preview.title}
          onFetchPdf={
            preview.isOffline
              ? undefined
              : () =>
                  api.fetchDocumentPdf(
                    preview.doc.id,
                    preview.doc.document_number || `${preview.doc.type}_${preview.doc.id}`,
                  )
          }
          onEditDraft={
            preview.doc.status === 'draft' && !preview.isOffline
              ? () => setEditorState({ mode: 'edit', doc: preview.doc })
              : undefined
          }
          onClose={() => setPreview(null)}
        />
      )}

      {pendingConfirm && (
        <ConfirmModal
          lang={lang}
          {...getConfirmDialogProps(pendingConfirm)}
          busy={busyConfirm}
          onCancel={() => setPendingConfirm(null)}
          onConfirm={() => void executeConfirmedAction()}
        />
      )}

      {editorState && (
        <DocumentEditorModal
          lang={lang}
          mode={editorState.mode}
          initialType={editorState.mode === 'create' ? editorState.initialType : editorState.doc.type === 'credit_note' ? 'invoice' : editorState.doc.type}
          prefill={editorState.mode === 'create' ? editorState.prefill : undefined}
          editingDoc={editorState.mode === 'edit' ? editorState.doc : undefined}
          clients={clients}
          companies={companies}
          drivers={drivers}
          onClose={() => setEditorState(null)}
          onSaved={async () => {
            setEditorState(null);
            showToast(t(lang, 'saved'));
            await load();
          }}
        />
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="ri-heading">{t(lang, 'navDocuments')}</h2>
        <div className="flex items-center gap-2">
          <div className="flex gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setDocView('active')}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition ${
                docView === 'active'
                  ? 'bg-white dark:bg-slate-700 text-emerald-700 dark:text-emerald-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {t(lang, 'activeDocs')}
            </button>
            <button
              type="button"
              onClick={() => setDocView('archived')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold transition ${
                docView === 'archived'
                  ? 'bg-white dark:bg-slate-700 text-amber-700 dark:text-amber-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Archive className="h-3.5 w-3.5" />
              {t(lang, 'archivedDocs')} ({archivedCount})
            </button>
          </div>
          <button
            type="button"
            onClick={() => setEditorState({ mode: 'create', initialType: 'order_form' })}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2 text-xs font-semibold shadow-xs"
          >
            <Plus className="h-4 w-4" />
            {t(lang, 'newDocument')}
          </button>
          <button type="button" onClick={() => void load()} className="ri-btn-outline p-2">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t(lang, 'searchDocumentsPlaceholder')}
            className="ri-input ps-9 py-2 text-xs"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute end-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              aria-label="Clear search"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: '', label: t(lang, 'filterAll') },
            { id: 'order_form', label: t(lang, 'filterOrders') },
            { id: 'quote', label: t(lang, 'filterQuotes') },
            { id: 'invoice', label: t(lang, 'filterInvoices') },
            { id: 'credit_note', label: t(lang, 'filterCreditNotes') },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                filter === item.id
                  ? 'bg-emerald-600 text-white'
                  : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {toast && (
        <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-3.5 py-2 text-xs font-medium text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4" />
          {toast}
        </div>
      )}
      {error && (
        <div className="rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 px-3.5 py-2 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {(() => {
        const q = searchQuery.trim().toLowerCase();
        const visibleDocs = q
          ? documents.filter((doc) => {
              const haystack = [
                doc.document_number,
                doc.client?.name,
                doc.client?.company_name,
                doc.client_snapshot?.name,
                doc.client_snapshot?.company_name,
                doc.pickup_address,
                doc.dropoff_address,
                doc.driver_name,
                doc.flight_number,
                doc.seller_snapshot?.company_name,
              ]
                .filter(Boolean)
                .join(' ')
                .toLowerCase();
              return haystack.includes(q);
            })
          : documents;

        if (loading && documents.length === 0) {
          return (
            <div className="flex justify-center py-12">
              <Loader2 className="h-6 w-6 animate-spin text-emerald-600" />
            </div>
          );
        }
        if (visibleDocs.length === 0) {
          return (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              {docView === 'archived' ? t(lang, 'noArchivedDocs') : t(lang, 'noDocuments')}
            </div>
          );
        }

        return (
          <div className="space-y-3">
            {visibleDocs.map((doc) => {
              const clientName =
                doc.client?.company_name || doc.client?.name || doc.client_snapshot?.company_name || doc.client_snapshot?.name;
              const clientPhone = doc.client?.phone || doc.client_snapshot?.phone;
              const isBusy = busyPdfId === doc.id;
              const isOfflineDoc = Boolean(doc._offline_pending || doc.id < 0);
              const badge = getStatusBadge(lang, doc.status);
              const typeLabel = getDocTypeLabel(lang, doc.type);

              return (
                <div
                  key={doc.id}
                  className="ri-card p-4 hover:border-emerald-400 dark:hover:border-emerald-700 transition"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <button type="button" onClick={() => void openPreview(doc)} className="text-start group min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-slate-900 dark:text-white group-hover:text-emerald-700 dark:group-hover:text-emerald-400">
                          {doc.document_number || `${t(lang, 'statusDraft')} #${doc.id}`}
                        </span>
                        <span className="whitespace-nowrap rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-bold text-slate-700 dark:text-slate-300">
                          {typeLabel}
                          {doc.document_language ? ` · ${doc.document_language.toUpperCase()}` : ''}
                        </span>
                        <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold ${badge.cls}`}>
                          {badge.locked && <Lock className="h-2.5 w-2.5" />}
                          {badge.label}
                        </span>
                        {isOfflineDoc && (
                          <span className="whitespace-nowrap rounded-full bg-amber-100 dark:bg-amber-950 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                            {t(lang, 'offlinePendingBadge')}
                          </span>
                        )}
                      </div>

                      {clientName ? (
                        <div className="text-sm font-medium text-slate-700 dark:text-slate-200 mt-1">
                          {clientName} {clientPhone ? <span className="text-slate-400">· {clientPhone}</span> : null}
                        </div>
                      ) : (
                        doc.status === 'draft' && !isOfflineDoc && (
                          <div className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400 mt-1">
                            <UserPlus className="h-3.5 w-3.5" />
                            {t(lang, 'noClientAssigned')}
                          </div>
                        )
                      )}

                      {(doc.pickup_address || doc.dropoff_address) && (
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {doc.pickup_address || '—'} → {doc.dropoff_address || '—'}
                        </div>
                      )}
                      {(doc.flight_number || doc.passengers > 1) && (
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          {doc.passengers} pax {doc.flight_number ? `· ✈ ${doc.flight_number}` : ''}
                        </div>
                      )}
                      {(doc.seller_snapshot?.company_name || doc.company_profile?.company_name || doc.driver_name) && (
                        <div className="text-[11px] text-emerald-700 dark:text-emerald-400 mt-0.5 font-medium">
                          {[
                            doc.seller_snapshot?.company_name || doc.company_profile?.company_name,
                            doc.driver_name,
                            doc.vehicle_plate,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      )}
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void openPreview(doc)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 dark:bg-emerald-950 hover:bg-emerald-100 dark:hover:bg-emerald-900 text-emerald-700 dark:text-emerald-300 px-2.5 py-1.5 text-xs font-semibold"
                        title={t(lang, 'previewPdf')}
                      >
                        {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eye className="h-3.5 w-3.5" />}
                        <span className="hidden sm:inline">{t(lang, 'previewPdf')}</span>
                      </button>
                      {!isOfflineDoc && (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void sharePdf(doc)}
                            className="ri-btn-outline p-1.5 text-emerald-700 dark:text-emerald-400"
                            title={t(lang, 'sharePdf')}
                          >
                            <Share2 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void downloadPdf(doc)}
                            className="ri-btn-outline p-1.5"
                            title={t(lang, 'downloadPdf')}
                          >
                            <FileDown className="h-4 w-4" />
                          </button>
                        </>
                      )}
                      {doc.status !== 'cancelled' && !isOfflineDoc && (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void sendViaWhatsApp(doc)}
                            className="rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 p-1.5 text-emerald-600 dark:text-emerald-400"
                            title={t(lang, 'sendWhatsApp')}
                          >
                            <MessageCircle className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void sendViaEmail(doc)}
                            className="ri-btn-outline p-1.5"
                            title={t(lang, 'sendEmail')}
                          >
                            <Mail className="h-4 w-4" />
                          </button>
                        </>
                      )}
                      {doc.public_token && !isOfflineDoc && (
                        <button
                          type="button"
                          onClick={() => void revokeLink(doc)}
                          className="rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-amber-50 dark:hover:bg-amber-950/50 p-1.5 text-amber-600 dark:text-amber-400"
                          title={t(lang, 'revokeLink')}
                        >
                          <Link2Off className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                    <div className="text-sm font-bold text-emerald-700 dark:text-emerald-400">
                      {doc.type === 'order_form' && doc.total_ttc <= 0
                        ? doc.ride_date
                          ? doc.ride_date.slice(0, 16).replace('T', ' ')
                          : t(lang, 'docTypeOrderForm')
                        : `${doc.total_ttc.toFixed(2)} ${doc.currency} TTC`}
                    </div>

                    {!isOfflineDoc && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {/* DRAFT actions: Edit, Validate & Issue, Delete */}
                        {doc.status === 'draft' && (
                          <>
                            <button
                              type="button"
                              onClick={() => setEditorState({ mode: 'edit', doc })}
                              className="inline-flex items-center gap-1 ri-btn-outline px-2.5 py-1 text-xs font-semibold"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              {t(lang, 'editDraft')}
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingConfirm({ kind: 'issue', doc })}
                              className="rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1 text-xs font-semibold"
                            >
                              {t(lang, 'validateAndIssue')}
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingConfirm({ kind: 'delete', doc })}
                              className="rounded-lg border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60 px-2.5 py-1 text-xs font-semibold inline-flex items-center gap-1"
                              title={t(lang, 'deleteDraft')}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}

                        {/* ISSUED / PAID actions (Immutable — Duplicate, Convert with confirmation, Archive/Credit Note) */}
                        {(doc.status === 'issued' || doc.status === 'paid') && (
                          <>
                            <button
                              type="button"
                              onClick={() => setPendingConfirm({ kind: 'duplicate', doc })}
                              className="inline-flex items-center gap-1 ri-btn-outline px-2.5 py-1 text-xs font-semibold"
                            >
                              <Copy className="h-3.5 w-3.5" />
                              {t(lang, 'duplicateDoc')}
                            </button>

                            {doc.type === 'quote' && (
                              <button
                                type="button"
                                onClick={() => setPendingConfirm({ kind: 'convert', doc, targetType: 'order_form' })}
                                className="ri-btn-outline px-2.5 py-1 text-xs font-semibold"
                              >
                                {t(lang, 'toOrderForm')}
                              </button>
                            )}
                            {(doc.type === 'quote' || doc.type === 'order_form') && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setPendingConfirm({ kind: 'convert', doc, targetType: 'invoice' })}
                                  className="ri-btn-outline px-2.5 py-1 text-xs font-semibold"
                                >
                                  {t(lang, 'toInvoice')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setPendingConfirm({ kind: 'archive', doc })}
                                  className="inline-flex items-center gap-1 rounded-lg border border-amber-200 dark:border-amber-900 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/60 px-2.5 py-1 text-xs font-semibold"
                                >
                                  <Archive className="h-3.5 w-3.5" />
                                  {t(lang, 'archiveDoc')}
                                </button>
                              </>
                            )}
                            {doc.type === 'invoice' && (
                              <button
                                type="button"
                                onClick={() => setPendingConfirm({ kind: 'convert', doc, targetType: 'credit_note' })}
                                className="ri-btn-outline px-2.5 py-1 text-xs font-semibold"
                              >
                                {t(lang, 'toCreditNote')}
                              </button>
                            )}
                            {doc.status === 'issued' && doc.type === 'invoice' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void sendPaymentReminder(doc)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800 hover:bg-amber-100 dark:hover:bg-amber-900 text-amber-800 dark:text-amber-200 px-2.5 py-1 text-xs font-semibold"
                                >
                                  <BellRing className="h-3.5 w-3.5" />
                                  {t(lang, 'sendReminder')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setPendingConfirm({ kind: 'mark_paid', doc })}
                                  className="rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white px-3 py-1 text-xs font-semibold"
                                >
                                  {t(lang, 'markPaid')}
                                </button>
                              </>
                            )}
                          </>
                        )}

                        {/* ARCHIVED / CANCELLED actions: Duplicate as a fresh draft */}
                        {doc.status === 'cancelled' && (
                          <button
                            type="button"
                            onClick={() => setPendingConfirm({ kind: 'duplicate', doc })}
                            className="inline-flex items-center gap-1 ri-btn-outline px-2.5 py-1 text-xs font-semibold"
                          >
                            <Copy className="h-3.5 w-3.5" />
                            {t(lang, 'duplicateDoc')}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        );
      })()}
    </div>
  );
}

function DocumentEditorModal({
  lang,
  mode,
  initialType,
  prefill,
  editingDoc,
  clients,
  companies,
  drivers,
  onClose,
  onSaved,
}: {
  lang: UiLang;
  mode: 'create' | 'edit';
  initialType: 'order_form' | 'quote' | 'invoice';
  prefill?: DocumentDraftPrefill;
  editingDoc?: RideDocument;
  clients: InvoiceClient[];
  companies: CompanyProfile[];
  drivers: RideDriver[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const localNow = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString();
  const defaultCompany = companies.find((c) => c.is_default) || companies[0];
  const defaultDriver = drivers.find((d) => d.is_default) || drivers[0];

  const isEdit = mode === 'edit' && Boolean(editingDoc);

  const initialRideDate = editingDoc?.ride_date
    ? editingDoc.ride_date.replace(' ', 'T')
    : localNow;

  const [type, setType] = useState<'order_form' | 'quote' | 'invoice'>(initialType);
  const [pricingMode, setPricingMode] = useState<'transfer' | 'hourly'>(
    editingDoc?.pricing_mode ?? prefill?.pricing_mode ?? 'transfer',
  );
  const [companyId, setCompanyId] = useState<string>(
    String(editingDoc?.company_profile_id ?? prefill?.company_profile_id ?? defaultCompany?.id ?? ''),
  );
  const [driverId, setDriverId] = useState<string>(() => {
    if (editingDoc) {
      if (editingDoc.driver_id) return String(editingDoc.driver_id);
      if (editingDoc.driver_name) return 'custom';
    }
    return defaultDriver?.id ? String(defaultDriver.id) : 'custom';
  });
  const [customDriverName, setCustomDriverName] = useState(editingDoc?.driver_name ?? '');
  const [customDriverPhone, setCustomDriverPhone] = useState(editingDoc?.driver_phone ?? '');
  const [customVehicleLabel, setCustomVehicleLabel] = useState(editingDoc?.vehicle_label ?? '');
  const [customVehiclePlate, setCustomVehiclePlate] = useState(editingDoc?.vehicle_plate ?? '');
  const [clientId, setClientId] = useState<string>(editingDoc?.client?.id ? String(editingDoc.client.id) : '');
  const [clientName, setClientName] = useState(
    !editingDoc?.client?.id ? editingDoc?.client_snapshot?.name ?? '' : '',
  );
  const [clientPhone, setClientPhone] = useState(
    !editingDoc?.client?.id ? editingDoc?.client_snapshot?.phone ?? '' : '',
  );
  const [rideDatePart, setRideDatePart] = useState(initialRideDate.slice(0, 10));
  const [rideTimePart, setRideTimePart] = useState(initialRideDate.slice(11, 16) || '09:00');
  const [pickup, setPickup] = useState(editingDoc?.pickup_address ?? prefill?.pickup_address ?? '');
  const [dropoff, setDropoff] = useState(editingDoc?.dropoff_address ?? prefill?.dropoff_address ?? '');
  const [pickupPlace, setPickupPlace] = useState<GeoPlace | null>(null);
  const [dropoffPlace, setDropoffPlace] = useState<GeoPlace | null>(null);
  const [distanceKm, setDistanceKm] = useState<number | null>(editingDoc?.distance_km ?? prefill?.distance_km ?? null);
  const [durationMin, setDurationMin] = useState<number | null>(
    editingDoc?.duration_minutes ?? prefill?.duration_minutes ?? null,
  );
  const [passengers, setPassengers] = useState(String(editingDoc?.passengers ?? 1));
  const [flightNumber, setFlightNumber] = useState(editingDoc?.flight_number ?? '');
  const [notes, setNotes] = useState(editingDoc?.notes ?? '');
  const [docLang, setDocLang] = useState<'' | DocLang>(editingDoc?.document_language ?? '');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [depositNote, setDepositNote] = useState('');

  const defaultVatForMode = (selectedCompId: string, pm: 'transfer' | 'hourly') => {
    const comp = companies.find((c) => String(c.id) === selectedCompId);
    if (comp?.vat_exempt) return '0';
    return pm === 'hourly' ? '20' : '10';
  };

  const [lines, setLines] = useState<Array<{ description: string; quantity: string; unit_price_ht: string; vat_rate: string }>>(() => {
    const sourceItems = editingDoc?.items?.length ? editingDoc.items : prefill?.items?.length ? prefill.items : null;
    if (sourceItems) {
      return sourceItems.map((it) => ({
        description: it.description,
        quantity: String(it.quantity ?? 1),
        unit_price_ht: String(it.unit_price_ht ?? ''),
        vat_rate: String(it.vat_rate ?? 10),
      }));
    }
    return [
      {
        description: '',
        quantity: '1',
        unit_price_ht: '',
        vat_rate: defaultVatForMode(defaultCompany?.id ? String(defaultCompany.id) : '', 'transfer'),
      },
    ];
  });

  const [busyMode, setBusyMode] = useState<'draft' | 'issue' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const previewTotals = lines.reduce(
    (acc, line) => {
      const qty = Math.max(0, Number(line.quantity) || 0);
      const pu = Number(line.unit_price_ht) || 0;
      const vat = Math.max(0, Number(line.vat_rate) || 0);
      const ht = qty * pu;
      const tva = ht * (vat / 100);
      return { ht: acc.ht + ht, tva: acc.tva + tva, ttc: acc.ttc + ht + tva };
    },
    { ht: 0, tva: 0, ttc: 0 },
  );

  useEffect(() => {
    if (!pickupPlace || !dropoffPlace) return;
    const ctrl = new AbortController();
    calculateDrivingRoute(pickupPlace, dropoffPlace, ctrl.signal)
      .then((metrics) => {
        if (metrics) {
          setDistanceKm(metrics.distanceKm);
          setDurationMin(metrics.durationMinutes);
        }
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [pickupPlace, dropoffPlace]);

  const isOrderForm = type === 'order_form';
  const isCustomDriver = driverId === 'custom';

  async function saveDocument(issueImmediately: boolean) {
    setBusyMode(issueImmediately ? 'issue' : 'draft');
    setError(null);
    try {
      const populatedLines = lines.filter((l) => l.unit_price_ht !== '' || l.description.trim() !== '');
      const items = isOrderForm
        ? populatedLines
            .filter((l) => l.unit_price_ht !== '')
            .map((line) => ({
              description: line.description.trim() || `${pickup} -> ${dropoff}`.trim() || 'VTC Transfer',
              quantity: Math.max(0.01, Number(line.quantity) || 1),
              unit_price_ht: Number(line.unit_price_ht),
              vat_rate: Number(line.vat_rate || 0),
            }))
        : lines.map((line) => ({
            description: line.description.trim() || `${pickup} -> ${dropoff}`.trim() || 'VTC Transfer',
            quantity: Math.max(0.01, Number(line.quantity) || 1),
            unit_price_ht: Number(line.unit_price_ht),
            vat_rate: Number(line.vat_rate || 0),
          }));

      const extraNotes: string[] = [];
      if (notes.trim()) extraNotes.push(notes.trim());
      if (!isOrderForm && paymentMethod) {
        extraNotes.push(`${t(lang, 'paymentMethod')}: ${paymentMethod}`);
      }
      if (!isOrderForm && depositNote.trim()) {
        extraNotes.push(`Acompte: ${depositNote.trim()}`);
      }

      const payload = {
        company_profile_id: companyId ? Number(companyId) : null,
        driver_id: !isCustomDriver && driverId ? Number(driverId) : null,
        driver_name: isCustomDriver ? customDriverName.trim() || null : null,
        driver_phone: isCustomDriver ? customDriverPhone.trim() || null : null,
        vehicle_label: isCustomDriver ? customVehicleLabel.trim() || null : null,
        vehicle_plate: isCustomDriver ? customVehiclePlate.trim() || null : null,
        client_id: clientId ? Number(clientId) : null,
        client_name: !clientId ? clientName.trim() || null : null,
        client_phone: !clientId ? clientPhone.trim() || null : null,
        pricing_mode: pricingMode,
        ride_date: rideDatePart ? `${rideDatePart} ${rideTimePart || '00:00'}` : null,
        pickup_address: pickup.trim() || null,
        dropoff_address: dropoff.trim() || null,
        distance_km: distanceKm,
        duration_minutes: durationMin,
        passengers: Math.max(1, Number(passengers) || 1),
        flight_number: flightNumber.trim() || null,
        document_language: docLang || null,
        notes: extraNotes.length > 0 ? extraNotes.join('\n') : null,
        items,
      };

      if (isEdit && editingDoc) {
        await api.updateDocument(editingDoc.id, payload);
      } else {
        const created = await api.createDocument({
          type,
          ...payload,
          auto_issue: issueImmediately,
        });
        if (issueImmediately && created.status === 'draft' && created.id > 0) {
          await api.issueDocument(created.id);
        }
      }

      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save document');
    } finally {
      setBusyMode(null);
    }
  }

  function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    // Default submit: edit saves draft; creating a fresh Bon issues if clicked via primary button,
    // otherwise saves as draft.
    void saveDocument(!isEdit && isOrderForm && !prefill);
  }

  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-3">
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto ri-modal p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            {isEdit ? t(lang, 'editDocumentTitle') : t(lang, 'newDocument')}
          </h3>
          <button type="button" onClick={onClose} className="rounded-lg p-1 hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="h-5 w-5 text-slate-500 dark:text-slate-400" />
          </button>
        </div>

        <form onSubmit={handleFormSubmit} className="space-y-3">
          {!isEdit && (
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ['order_form', 'BON'],
                  ['quote', 'DEVIS'],
                  ['invoice', 'FACTURE'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setType(val)}
                  className={`rounded-xl py-2 text-xs font-bold border transition ${
                    type === val
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ['transfer', t(lang, 'transfer')],
                ['hourly', t(lang, 'hourly')],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setPricingMode(val)}
                className={`rounded-lg py-1.5 text-xs font-semibold border transition ${
                  pricingMode === val
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 border-emerald-500'
                    : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {companies.length > 0 && (
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">{t(lang, 'selectCompany')}</label>
              <select value={companyId} onChange={(e) => setCompanyId(e.target.value)} className="ri-input">
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.company_name} {c.is_default ? `(${t(lang, 'defaultBadge')})` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">{t(lang, 'selectDriver')}</label>
            <select value={driverId} onChange={(e) => setDriverId(e.target.value)} className="ri-input">
              {drivers.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} {d.vehicle_plate ? `(${d.vehicle_plate})` : ''} {d.is_default ? `· ${t(lang, 'defaultBadge')}` : ''}
                </option>
              ))}
              <option value="custom">{t(lang, 'customDriver')}</option>
            </select>
          </div>

          {isCustomDriver && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-2.5">
              <input type="text" placeholder={t(lang, 'driverName')} value={customDriverName} onChange={(e) => setCustomDriverName(e.target.value)} className="ri-input text-xs py-1.5" />
              <input type="tel" placeholder={t(lang, 'driverPhone')} value={customDriverPhone} onChange={(e) => setCustomDriverPhone(e.target.value)} className="ri-input text-xs py-1.5" />
              <input type="text" placeholder={t(lang, 'vehicleType')} value={customVehicleLabel} onChange={(e) => setCustomVehicleLabel(e.target.value)} className="ri-input text-xs py-1.5" />
              <input type="text" placeholder={t(lang, 'vehiclePlate')} value={customVehiclePlate} onChange={(e) => setCustomVehiclePlate(e.target.value)} className="ri-input text-xs py-1.5 uppercase" />
            </div>
          )}

          <div>
            <select value={clientId} onChange={(e) => setClientId(e.target.value)} className="ri-input">
              <option value="">{t(lang, 'walkIn')}</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.company_name || c.name} {c.phone ? `(${c.phone})` : ''}
                </option>
              ))}
            </select>
          </div>

          {!clientId && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                name="walkin_client_label"
                autoComplete="off"
                data-lpignore="true"
                placeholder={t(lang, 'clientName')}
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                className="ri-input"
              />
              <input
                type="tel"
                name="walkin_client_phone"
                autoComplete="off"
                data-lpignore="true"
                placeholder={t(lang, 'clientPhone')}
                value={clientPhone}
                onChange={(e) => setClientPhone(e.target.value)}
                className="ri-input"
              />
            </div>
          )}

          <div>
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
              {t(lang, 'pickupDateTime')}
            </label>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <span className="sr-only">{t(lang, 'pickupDate')}</span>
                <input
                  type="date"
                  aria-label={t(lang, 'pickupDate')}
                  value={rideDatePart}
                  onChange={(e) => setRideDatePart(e.target.value)}
                  onClick={(e) => {
                    try {
                      (e.currentTarget as HTMLInputElement).showPicker?.();
                    } catch {
                      // Browser doesn't support showPicker
                    }
                  }}
                  className="ri-input cursor-pointer"
                />
              </div>
              <div>
                <span className="sr-only">{t(lang, 'pickupTime')}</span>
                <input
                  type="time"
                  aria-label={t(lang, 'pickupTime')}
                  value={rideTimePart}
                  onChange={(e) => setRideTimePart(e.target.value)}
                  onClick={(e) => {
                    try {
                      (e.currentTarget as HTMLInputElement).showPicker?.();
                    } catch {
                      // Ignore unsupported showPicker
                    }
                  }}
                  className="ri-input cursor-pointer"
                />
              </div>
            </div>
          </div>

          <AddressAutocompleteInput
            placeholder={t(lang, 'pickup')}
            value={pickup}
            onChangeText={(val) => {
              setPickup(val);
              setPickupPlace(null);
            }}
            onSelect={(place) => {
              setPickup(place.label);
              setPickupPlace(place);
            }}
          />
          <AddressAutocompleteInput
            placeholder={t(lang, 'dropoff')}
            value={dropoff}
            onChangeText={(val) => {
              setDropoff(val);
              setDropoffPlace(null);
            }}
            onSelect={(place) => {
              setDropoff(place.label);
              setDropoffPlace(place);
            }}
          />
          {distanceKm !== null && durationMin !== null && (
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
              <Navigation className="h-3.5 w-3.5" />
              {distanceKm} km · {durationMin} min
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">{t(lang, 'passengers')}</label>
              <input type="number" min={1} placeholder={t(lang, 'passengers')} value={passengers} onChange={(e) => setPassengers(e.target.value)} className="ri-input" />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">{t(lang, 'flightNumber')}</label>
              <input type="text" autoComplete="off" placeholder="AF7640…" value={flightNumber} onChange={(e) => setFlightNumber(e.target.value)} className="ri-input" />
            </div>
          </div>

          {(!isOrderForm || Boolean(prefill?.items?.length) || Boolean(editingDoc?.items?.length)) && (
            <div className="space-y-2.5 rounded-xl border border-slate-200 dark:border-slate-700 p-3">
              <div className="space-y-2">
                {lines.map((line, idx) => (
                  <div key={idx} className="space-y-1.5 pb-2 border-b last:border-b-0 border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        placeholder={t(lang, 'description')}
                        value={line.description}
                        onChange={(e) =>
                          setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, description: e.target.value } : l)))
                        }
                        className="ri-input text-xs py-1.5 flex-1"
                      />
                      {lines.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-1.5 text-slate-400 hover:text-red-500"
                          aria-label="Remove line"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      <input
                        type="number"
                        step="any"
                        min="0.01"
                        placeholder={t(lang, 'qtyShort')}
                        value={line.quantity}
                        onChange={(e) =>
                          setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, quantity: e.target.value } : l)))
                        }
                        className="ri-input text-xs py-1.5"
                      />
                      <input
                        type="number"
                        step="any"
                        required={!isOrderForm}
                        placeholder={t(lang, 'priceHt')}
                        value={line.unit_price_ht}
                        onChange={(e) =>
                          setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, unit_price_ht: e.target.value } : l)))
                        }
                        className="ri-input text-xs py-1.5"
                      />
                      <input
                        type="number"
                        step="any"
                        placeholder={t(lang, 'vatPct')}
                        value={line.vat_rate}
                        onChange={(e) =>
                          setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, vat_rate: e.target.value } : l)))
                        }
                        className="ri-input text-xs py-1.5"
                      />
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    setLines((prev) => [
                      ...prev,
                      { description: '', quantity: '1', unit_price_ht: '', vat_rate: defaultVatForMode(companyId, pricingMode) },
                    ])
                  }
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {t(lang, 'addLineItem')}
                </button>
                <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                  HT: {previewTotals.ht.toFixed(2)} € · TTC:{' '}
                  <span className="text-emerald-700 dark:text-emerald-400">{previewTotals.ttc.toFixed(2)} €</span>
                </div>
              </div>

              {!isOrderForm && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} className="ri-input text-xs py-1.5">
                    <option value="">{t(lang, 'paymentMethod')}: {t(lang, 'paymentUnspecified')}</option>
                    <option value={t(lang, 'paymentCard')}>{t(lang, 'paymentCard')}</option>
                    <option value={t(lang, 'paymentTransfer')}>{t(lang, 'paymentTransfer')}</option>
                    <option value={t(lang, 'paymentCash')}>{t(lang, 'paymentCash')}</option>
                    <option value={t(lang, 'paymentCheck')}>{t(lang, 'paymentCheck')}</option>
                  </select>
                  <input
                    type="text"
                    placeholder={t(lang, 'depositNote')}
                    value={depositNote}
                    onChange={(e) => setDepositNote(e.target.value)}
                    className="ri-input text-xs py-1.5"
                  />
                </div>
              )}
            </div>
          )}

          <textarea rows={2} placeholder={t(lang, 'remarks')} value={notes} onChange={(e) => setNotes(e.target.value)} className="ri-input" />

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">{t(lang, 'docLanguage')}</span>
            <div className="flex gap-1.5">
              {(
                [
                  ['', t(lang, 'defaultLang')],
                  ['fr', 'FR'],
                  ['en', 'EN'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setDocLang(val)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                    docLang === val
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {error && (
            <div className="rounded-lg bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 px-3 py-2 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {t(lang, 'cancel')}
            </button>
            {isEdit ? (
              <button
                type="submit"
                disabled={busyMode !== null}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white px-4 py-2 text-xs font-semibold"
              >
                {busyMode === 'draft' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {t(lang, 'save')}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={busyMode !== null}
                  onClick={() => void saveDocument(false)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 text-slate-800 dark:text-slate-100 px-3.5 py-2 text-xs font-semibold"
                >
                  {busyMode === 'draft' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {t(lang, 'saveDraft')}
                </button>
                <button
                  type="button"
                  disabled={busyMode !== null}
                  onClick={() => void saveDocument(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white px-4 py-2 text-xs font-semibold"
                >
                  {busyMode === 'issue' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {isOrderForm ? t(lang, 'generateBon') : t(lang, 'validateAndIssue')}
                </button>
              </>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
