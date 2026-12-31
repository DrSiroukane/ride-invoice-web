import { t } from '../../lib/i18n';
import type { RideDocument, UiLang } from '../../types';

export function getDocTypeLabel(lang: UiLang, type: RideDocument['type']): string {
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

export function getStatusBadge(lang: UiLang, status: RideDocument['status']) {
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

export function buildDocumentShareCopy(
  lang: UiLang,
  doc: RideDocument,
): {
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
