import React, { useEffect, useMemo, useState } from 'react';
import {
  Copy,
  Download,
  FileCheck2,
  FilePlus2,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  ClientRecord,
  QuoteLineItem,
  QuoteOptionalItem,
  QuoteRecord,
  QuoteStatus,
  StudioSettings,
} from '../types';
import {
  createId,
  formatCurrency,
  formatDateSlash,
  formatDateSpanish,
  formatDocumentNumber,
  todayISO,
} from '../lib/format';
import { generateQuoteIntro } from '../lib/ai';
import { generateQuotePDF } from '../lib/pdf';
import {
  clearDraft,
  loadDraft,
  normalizeOptionalItem,
  normalizeQuoteLineItem,
  saveDraft,
} from '../storage';
import { ConfirmModal } from './ConfirmModal';

interface QuoteTabProps {
  settings: StudioSettings;
  clients: ClientRecord[];
  quotes: QuoteRecord[];
  onSaveAndDownloadQuote: (quote: QuoteRecord, isUpdate?: boolean) => void;
  onUpdateQuoteStatus: (id: string, status: QuoteStatus) => void;
  onRenameQuoteNumber: (id: string, newNumber: string) => void;
  onBatchUpdateQuoteStatus: (ids: string[], status: QuoteStatus) => void;
  onDeleteQuote: (id: string) => void;
  onConvertToReceipt: (quote: QuoteRecord) => void;
  onShowToast: (message: string, variant?: 'success' | 'error' | 'info') => void;
}

const QUOTE_STATUSES: QuoteStatus[] = [
  'Borrador',
  'Enviada',
  'Aceptada',
  'Rechazada',
];

function getQuoteStatusClasses(status: QuoteStatus): string {
  if (status === 'Aceptada') {
    return 'border-[#007491]/40 bg-[#007491]/10 text-[#007491]';
  }
  if (status === 'Enviada') {
    return 'border-[#d87043]/50 bg-[#d87043]/10 text-[#c25a2d]';
  }
  if (status === 'Rechazada') {
    return 'border-[#3b404c]/30 bg-[#eae5e0] text-[#3b404c]';
  }
  return 'border-[#b2b1b6] bg-white text-[#7a7f8a]';
}

interface QuoteDraft {
  savedId: string | null;
  savedNumber: string | null;
  savedCreatedAt: string | null;
  validUntil: string;
  customVariantNumber: string | null;
  isVariant: boolean;
  status: QuoteStatus;
  isDirty: boolean;
  clientName: string;
  company: string;
  clientEmail: string;
  projectName: string;
  items: QuoteLineItem[];
  optionalItems: QuoteOptionalItem[];
  introParagraph: string;
  notes: string;
  includesList: string;
  clientProvidesList: string;
  paymentTerms: string;
}

function createEmptyLine(): QuoteLineItem {
  return {
    id: createId('qitem'),
    serviceName: '',
    description: '',
    quantity: 1,
    unitPrice: null,
    subtotal: 0,
    isAdManagement: false,
    isPercentageMode: false,
    baseAmount: null,
    commissionRate: null,
  };
}

function createFreshDraft(defaultPaymentTerms: string): QuoteDraft {
  return {
    savedId: null,
    savedNumber: null,
    savedCreatedAt: null,
    validUntil: '',
    customVariantNumber: null,
    isVariant: false,
    status: 'Borrador',
    isDirty: false,
    clientName: '',
    company: '',
    clientEmail: '',
    projectName: '',
    items: [createEmptyLine()],
    optionalItems: [],
    introParagraph: '',
    notes: '',
    includesList: '',
    clientProvidesList: '',
    paymentTerms: defaultPaymentTerms,
  };
}

function loadNormalizedQuoteDraft(defaultPaymentTerms: string): QuoteDraft {
  const loaded = loadDraft<QuoteDraft & { savedValidUntil?: string | null }>(
    'quote',
    createFreshDraft(defaultPaymentTerms)
  );
  return {
    ...createFreshDraft(defaultPaymentTerms),
    ...loaded,
    validUntil: loaded.validUntil ?? loaded.savedValidUntil ?? '',
    items:
      Array.isArray(loaded.items) && loaded.items.length > 0
        ? loaded.items.map((i) => normalizeQuoteLineItem(i))
        : [createEmptyLine()],
    optionalItems: Array.isArray(loaded.optionalItems)
      ? loaded.optionalItems.map((o) => normalizeOptionalItem(o))
      : [],
  };
}

function isQuoteDraftEmpty(
  draft: QuoteDraft,
  defaultPaymentTerms: string
): boolean {
  return (
    !draft.savedId &&
    !draft.customVariantNumber &&
    !draft.validUntil &&
    !draft.clientName &&
    !draft.company &&
    !draft.clientEmail &&
    !draft.projectName &&
    !draft.introParagraph &&
    !draft.notes &&
    !draft.includesList &&
    !draft.clientProvidesList &&
    draft.paymentTerms === defaultPaymentTerms &&
    draft.optionalItems.length === 0 &&
    draft.items.length === 1 &&
    !draft.items[0].serviceName &&
    !draft.items[0].description &&
    draft.items[0].unitPrice === null &&
    !draft.items[0].isAdManagement
  );
}

function computeLineSubtotal(updated: QuoteLineItem): QuoteLineItem {
  if (updated.isAdManagement) {
    if (updated.useFixedAmount) {
      const fixed =
        updated.fixedAmount !== null && updated.fixedAmount !== undefined
          ? Math.max(0, Number(updated.fixedAmount) || 0)
          : 0;
      return {
        ...updated,
        quantity: 1,
        unitPrice: updated.fixedAmount ?? null,
        subtotal: Math.round(fixed * 100) / 100,
      };
    }
    const budget =
      updated.adBudget !== null && updated.adBudget !== undefined
        ? Math.max(0, Number(updated.adBudget) || 0)
        : 0;
    const rate =
      updated.commissionRate !== null && updated.commissionRate !== undefined
        ? Math.max(0, Number(updated.commissionRate) || 0)
        : 0;
    const comm = Math.round(budget * (rate / 100) * 100) / 100;
    return {
      ...updated,
      quantity: 1,
      unitPrice: comm > 0 ? comm : null,
      subtotal: comm,
    };
  }

  if (updated.isPercentageMode) {
    const base =
      updated.baseAmount !== null && updated.baseAmount !== undefined
        ? Math.max(0, Number(updated.baseAmount) || 0)
        : 0;
    const rate =
      updated.commissionRate !== null && updated.commissionRate !== undefined
        ? Math.max(0, Number(updated.commissionRate) || 0)
        : 0;
    const sub = Math.round(base * (rate / 100) * 100) / 100;
    return {
      ...updated,
      quantity: 1,
      unitPrice: sub > 0 ? sub : null,
      subtotal: sub,
    };
  }

  const qty = Math.max(0, Number(updated.quantity) || 0);
  const price =
    updated.unitPrice !== null && updated.unitPrice !== undefined
      ? Math.max(0, Number(updated.unitPrice) || 0)
      : 0;
  return {
    ...updated,
    subtotal: Math.round(qty * price * 100) / 100,
  };
}

function isLinePriceValid(item: QuoteLineItem): boolean {
  if (item.isAdManagement) {
    if (item.useFixedAmount) {
      return (
        item.fixedAmount !== null &&
        item.fixedAmount !== undefined &&
        Number(item.fixedAmount) > 0 &&
        item.subtotal > 0
      );
    }
    return (
      item.adBudget !== null &&
      item.adBudget !== undefined &&
      Number(item.adBudget) > 0 &&
      item.commissionRate !== null &&
      item.commissionRate !== undefined &&
      Number(item.commissionRate) > 0 &&
      item.subtotal > 0
    );
  }
  if (item.isPercentageMode) {
    return (
      item.baseAmount !== null &&
      item.baseAmount !== undefined &&
      Number(item.baseAmount) > 0 &&
      item.commissionRate !== null &&
      item.commissionRate !== undefined &&
      Number(item.commissionRate) > 0 &&
      item.subtotal > 0
    );
  }
  return (
    item.unitPrice !== null &&
    item.unitPrice !== undefined &&
    Number(item.unitPrice) > 0 &&
    item.subtotal > 0
  );
}

export const QuoteTab: React.FC<QuoteTabProps> = ({
  settings,
  clients,
  quotes,
  onSaveAndDownloadQuote,
  onUpdateQuoteStatus,
  onRenameQuoteNumber,
  onBatchUpdateQuoteStatus,
  onDeleteQuote,
  onConvertToReceipt,
  onShowToast,
}) => {
  const [draft, setDraft] = useState<QuoteDraft>(() =>
    loadNormalizedQuoteDraft(settings.defaultPaymentTerms)
  );

  const [aiLoading, setAiLoading] = useState(false);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [submittedValidation, setSubmittedValidation] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{
    clientName?: string;
    validUntil?: string;
    aiError?: string;
    itemsGeneral?: string;
    linePrices: Record<string, string>;
    lineNames: Record<string, string>;
    optionalNames: Record<string, string>;
    optionalPrices: Record<string, string>;
  }>({
    linePrices: {},
    lineNames: {},
    optionalNames: {},
    optionalPrices: {},
  });

  const [searchQuery, setSearchQuery] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<QuoteRecord | null>(null);

  // Modal para elegir número/variante al duplicar
  const [duplicateModal, setDuplicateModal] = useState<{
    source: QuoteRecord;
    mode: 'variant' | 'next';
    variantLetter: string;
  } | null>(null);

  // Modal para marcar otras variantes como Rechazadas al aceptar/convertir
  const [rejectSiblingsModal, setRejectSiblingsModal] = useState<{
    acceptedQuote: QuoteRecord;
    siblings: QuoteRecord[];
    thenConvert: boolean;
  } | null>(null);

  useEffect(() => {
    if (isQuoteDraftEmpty(draft, settings.defaultPaymentTerms)) {
      clearDraft('quote');
    } else {
      saveDraft('quote', draft);
    }
  }, [draft, settings.defaultPaymentTerms]);

  const isSavedMode = Boolean(draft.savedId && draft.savedNumber);
  const nextQuoteNumber = formatDocumentNumber(settings.quoteNextNumber);
  const displayNumber =
    draft.savedNumber ?? draft.customVariantNumber ?? nextQuoteNumber;
  const displayCreatedAt = draft.savedCreatedAt ?? todayISO();
  const displayValidUntil = draft.validUntil;

  const updateDraft = (patch: Partial<QuoteDraft>) => {
    setDraft((prev) => ({
      ...prev,
      ...patch,
      isDirty: prev.savedId ? true : prev.isDirty,
    }));
  };

  const total = useMemo(
    () =>
      Math.round(
        draft.items.reduce(
          (acc, item) => acc + (Number(item.subtotal) || 0),
          0
        ) * 100
      ) / 100,
    [draft.items]
  );

  const validServiceLinesCount = useMemo(
    () => draft.items.filter((i) => i.serviceName.trim().length > 0).length,
    [draft.items]
  );

  const validOptionalLinesCount = useMemo(
    () =>
      draft.optionalItems.filter(
        (o) => o.name.trim().length > 0 && (Number(o.price) || 0) > 0
      ).length,
    [draft.optionalItems]
  );

  const filteredQuotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return quotes;
    return quotes.filter(
      (item) =>
        item.clientName.toLowerCase().includes(q) ||
        item.company.toLowerCase().includes(q) ||
        item.number.toLowerCase().includes(q) ||
        (item.projectName ?? '').toLowerCase().includes(q)
    );
  }, [quotes, searchQuery]);

  const handleSelectExistingClient = (nameValue: string) => {
    const match = clients.find(
      (c) => c.name.trim().toLowerCase() === nameValue.trim().toLowerCase()
    );
    setDraft((prev) => ({
      ...prev,
      clientName: nameValue,
      company: !prev.company && match?.company ? match.company : prev.company,
      clientEmail:
        !prev.clientEmail && match?.email ? match.email : prev.clientEmail,
      isDirty: prev.savedId ? true : prev.isDirty,
    }));
    if (fieldErrors.clientName && nameValue.trim()) {
      setFieldErrors((prev) => ({ ...prev, clientName: undefined }));
    }
  };

  const handleCatalogPick = (itemId: string, catalogId: string) => {
    setDraft((prev) => ({
      ...prev,
      isDirty: prev.savedId ? true : prev.isDirty,
      items: prev.items.map((row) => {
        if (row.id !== itemId) return row;
        if (catalogId === '__custom__') {
          return computeLineSubtotal({
            ...row,
            serviceName: '',
            description: '',
            unitPrice: null,
          });
        }
        const cat = settings.catalog.find((c) => c.id === catalogId);
        if (!cat) return row;
        return computeLineSubtotal({
          ...row,
          serviceName: cat.name,
          description: cat.description,
          unitPrice: null,
          baseAmount: null,
          commissionRate: null,
        });
      }),
    }));
    setFieldErrors((prev) => {
      const nextNames = { ...prev.lineNames };
      delete nextNames[itemId];
      return { ...prev, lineNames: nextNames, itemsGeneral: undefined };
    });
  };

  const updateItemField = (
    itemId: string,
    patch: Partial<QuoteLineItem>
  ) => {
    setDraft((prev) => ({
      ...prev,
      isDirty: prev.savedId ? true : prev.isDirty,
      items: prev.items.map((row) => {
        if (row.id !== itemId) return row;
        return computeLineSubtotal({ ...row, ...patch });
      }),
    }));

    setFieldErrors((prev) => {
      const nextPrices = { ...prev.linePrices };
      const nextNames = { ...prev.lineNames };
      delete nextPrices[itemId];
      if (patch.serviceName !== undefined && patch.serviceName.trim()) {
        delete nextNames[itemId];
      }
      return {
        ...prev,
        linePrices: nextPrices,
        lineNames: nextNames,
        itemsGeneral: undefined,
      };
    });
  };

  const handleAddServiceRow = () => {
    setDraft((prev) => ({
      ...prev,
      isDirty: prev.savedId ? true : prev.isDirty,
      items: [...prev.items, createEmptyLine()],
    }));
  };

  const handleAddAdManagementRow = () => {
    setDraft((prev) => ({
      ...prev,
      isDirty: prev.savedId ? true : prev.isDirty,
      items: [
        ...prev.items,
        {
          id: createId('qad'),
          serviceName: 'Gestión de pauta digital',
          description:
            'Planificación, configuración, monitoreo y optimización de campañas pagadas.',
          quantity: 1,
          unitPrice: null,
          subtotal: 0,
          isAdManagement: true,
          adBudget: null,
          commissionRate: null,
          useFixedAmount: false,
          fixedAmount: null,
        },
      ],
    }));
  };

  const handleRemoveRow = (itemId: string) => {
    setDraft((prev) => ({
      ...prev,
      isDirty: prev.savedId ? true : prev.isDirty,
      items:
        prev.items.length > 1
          ? prev.items.filter((r) => r.id !== itemId)
          : prev.items,
    }));
  };

  const handleAddOptionalRow = () => {
    setDraft((prev) => ({
      ...prev,
      isDirty: prev.savedId ? true : prev.isDirty,
      optionalItems: [
        ...prev.optionalItems,
        { id: createId('qopt'), name: '', price: null },
      ],
    }));
  };

  const updateOptionalItemField = (
    optId: string,
    patch: Partial<QuoteOptionalItem>
  ) => {
    setDraft((prev) => ({
      ...prev,
      isDirty: prev.savedId ? true : prev.isDirty,
      optionalItems: prev.optionalItems.map((o) =>
        o.id === optId ? { ...o, ...patch } : o
      ),
    }));
    setFieldErrors((prev) => {
      const nextNames = { ...prev.optionalNames };
      const nextPrices = { ...prev.optionalPrices };
      delete nextNames[optId];
      delete nextPrices[optId];
      return { ...prev, optionalNames: nextNames, optionalPrices: nextPrices };
    });
  };

  const handleRemoveOptionalRow = (optId: string) => {
    setDraft((prev) => ({
      ...prev,
      isDirty: prev.savedId ? true : prev.isDirty,
      optionalItems: prev.optionalItems.filter((o) => o.id !== optId),
    }));
  };

  const handleResetForm = () => {
    clearDraft('quote');
    setDraft(createFreshDraft(settings.defaultPaymentTerms));
    setSubmittedValidation(false);
    setFieldErrors({
      linePrices: {},
      lineNames: {},
      optionalNames: {},
      optionalPrices: {},
    });
  };

  const handleGenerateIntroAI = async () => {
    setFieldErrors((prev) => ({ ...prev, aiError: undefined }));

    const validItems = draft.items.filter(
      (i) => i.serviceName.trim().length > 0
    );
    if (!draft.clientName.trim()) {
      setFieldErrors((prev) => ({
        ...prev,
        clientName: 'Escribe el nombre del cliente antes de redactar con IA.',
      }));
      return;
    }
    if (validItems.length === 0) {
      setFieldErrors((prev) => ({
        ...prev,
        itemsGeneral:
          'Agrega al menos un servicio con nombre para redactar la introducción.',
      }));
      return;
    }

    setAiLoading(true);
    try {
      const text = await generateQuoteIntro({
        clientName: draft.clientName.trim(),
        company: draft.company.trim(),
        items: validItems.map((i) => ({
          serviceName: i.serviceName,
          description: i.description,
          quantity: i.quantity,
          subtotal: i.subtotal,
          isAdManagement: i.isAdManagement,
          adBudget: i.adBudget,
        })),
        currency: settings.currency,
        notes: draft.notes.trim(),
        senderName: settings.name,
        senderBrand: settings.brand,
        voicePerson: settings.aiVoicePerson,
        clientAddress: settings.aiClientAddress,
      });
      updateDraft({ introParagraph: text });
      onShowToast('Introducción redactada con IA', 'success');
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'No se pudo generar la introducción con IA.';
      setFieldErrors((prev) => ({
        ...prev,
        aiError: msg,
      }));
      onShowToast(msg, 'error');
    } finally {
      setAiLoading(false);
    }
  };

  const handlePrimaryPDFAction = async () => {
    setSubmittedValidation(true);
    const nextErrors: {
      clientName?: string;
      validUntil?: string;
      itemsGeneral?: string;
      linePrices: Record<string, string>;
      lineNames: Record<string, string>;
      optionalNames: Record<string, string>;
      optionalPrices: Record<string, string>;
    } = {
      linePrices: {},
      lineNames: {},
      optionalNames: {},
      optionalPrices: {},
    };

    if (!draft.clientName.trim()) {
      nextErrors.clientName = 'Escribe el nombre del cliente.';
    }

    if (!draft.validUntil.trim()) {
      nextErrors.validUntil = 'Escribe hasta cuándo es válida';
    } else if (draft.validUntil < displayCreatedAt) {
      nextErrors.validUntil =
        'La fecha de vigencia no puede ser anterior a la fecha de emisión';
    }

    const activeItems = draft.items.filter(
      (i) =>
        i.serviceName.trim().length > 0 ||
        i.description.trim().length > 0 ||
        i.isAdManagement ||
        i.unitPrice !== null ||
        (i.adBudget !== null && i.adBudget !== undefined)
    );

    if (activeItems.length === 0) {
      nextErrors.itemsGeneral =
        'Agrega al menos un servicio con nombre y precio antes de descargar el PDF.';
    } else {
      for (const item of activeItems) {
        if (!item.serviceName.trim()) {
          nextErrors.lineNames[item.id] = 'Escribe el nombre del servicio.';
        }
        if (!isLinePriceValid(item)) {
          nextErrors.linePrices[item.id] = 'Escribe el precio';
        }
      }
    }

    const activeOptionals = draft.optionalItems.filter(
      (opt) =>
        opt.name.trim().length > 0 ||
        (opt.price !== null && opt.price !== undefined)
    );
    for (const opt of activeOptionals) {
      if (!opt.name.trim()) {
        nextErrors.optionalNames[opt.id] = 'Escribe el nombre del adicional.';
      }
      if (opt.price === null || opt.price === undefined || Number(opt.price) <= 0) {
        nextErrors.optionalPrices[opt.id] = 'Escribe el precio';
      }
    }

    const hasErrors =
      Boolean(nextErrors.clientName) ||
      Boolean(nextErrors.validUntil) ||
      Boolean(nextErrors.itemsGeneral) ||
      Object.keys(nextErrors.lineNames).length > 0 ||
      Object.keys(nextErrors.linePrices).length > 0 ||
      Object.keys(nextErrors.optionalNames).length > 0 ||
      Object.keys(nextErrors.optionalPrices).length > 0;

    if (hasErrors) {
      setFieldErrors(nextErrors);
      onShowToast('Revisa los campos marcados en naranja', 'error');
      return;
    }

    setFieldErrors({
      linePrices: {},
      lineNames: {},
      optionalNames: {},
      optionalPrices: {},
    });

    const isUpdate = Boolean(draft.savedId && draft.savedNumber);
    const quoteNumber =
      draft.savedNumber ?? draft.customVariantNumber ?? nextQuoteNumber;
    const quote: QuoteRecord = {
      id: draft.savedId ?? createId('quote'),
      number: quoteNumber,
      createdAt: displayCreatedAt,
      validUntil: draft.validUntil,
      clientName: draft.clientName.trim(),
      company: draft.company.trim(),
      clientEmail: draft.clientEmail.trim(),
      projectName: draft.projectName.trim(),
      currency: settings.currency,
      items: activeItems,
      optionalItems: activeOptionals,
      introParagraph: draft.introParagraph.trim(),
      notes: draft.notes.trim(),
      includesList: draft.includesList.trim(),
      clientProvidesList: draft.clientProvidesList.trim(),
      paymentTerms: draft.paymentTerms.trim() || settings.defaultPaymentTerms,
      total,
      status: draft.status ?? 'Borrador',
      isVariant: draft.isVariant,
    };

    setPdfLoading(true);
    try {
      await generateQuotePDF(quote, settings);

      if (!isUpdate) {
        onSaveAndDownloadQuote(quote, false);
        setDraft((prev) => ({
          ...prev,
          savedId: quote.id,
          savedNumber: quote.number,
          savedCreatedAt: quote.createdAt,
          validUntil: quote.validUntil,
          customVariantNumber: null,
          isDirty: false,
          items: activeItems,
          optionalItems: activeOptionals,
        }));
        onShowToast(`Cotización ${quote.number} guardada`, 'success');
      } else if (draft.isDirty) {
        onSaveAndDownloadQuote(quote, true);
        setDraft((prev) => ({
          ...prev,
          isDirty: false,
          items: activeItems,
          optionalItems: activeOptionals,
        }));
        onShowToast(
          `Cambios guardados en ${quote.number}`,
          'success'
        );
      } else {
        onShowToast(`PDF ${quote.number} descargado`, 'success');
      }
    } catch {
      onShowToast('No se pudo generar el archivo PDF.', 'error');
    } finally {
      setPdfLoading(false);
    }
  };

  const handleEditFromHistory = (quote: QuoteRecord) => {
    setDraft({
      savedId: quote.id,
      savedNumber: quote.number,
      savedCreatedAt: quote.createdAt,
      validUntil: quote.validUntil || '',
      customVariantNumber: null,
      isVariant: Boolean(quote.isVariant || quote.number.includes('-')),
      status: quote.status ?? 'Borrador',
      isDirty: false,
      clientName: quote.clientName,
      company: quote.company,
      clientEmail: quote.clientEmail,
      projectName: quote.projectName ?? '',
      items: quote.items.map((item) => normalizeQuoteLineItem(item)),
      optionalItems: (quote.optionalItems ?? []).map((o) =>
        normalizeOptionalItem(o)
      ),
      introParagraph: quote.introParagraph,
      notes: quote.notes,
      includesList: quote.includesList ?? '',
      clientProvidesList: quote.clientProvidesList ?? '',
      paymentTerms: quote.paymentTerms,
    });
    setSubmittedValidation(false);
    setFieldErrors({
      linePrices: {},
      lineNames: {},
      optionalNames: {},
      optionalPrices: {},
    });
    onShowToast(`Editando cotización ${quote.number}`, 'info');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const findNonRejectedSiblings = (quote: QuoteRecord): QuoteRecord[] => {
    const baseNum = quote.number.split('-')[0];
    const hasVariantMarker = quote.number.includes('-') || Boolean(quote.isVariant);
    if (!hasVariantMarker) return [];
    return quotes.filter(
      (q) =>
        q.id !== quote.id &&
        q.number.split('-')[0] === baseNum &&
        (q.number.includes('-') || Boolean(q.isVariant)) &&
        (q.status ?? 'Borrador') !== 'Rechazada'
    );
  };

  const openDuplicateDialog = (quote: QuoteRecord) => {
    const baseNum = quote.number.split('-')[0];
    const usedLetters = new Set(
      quotes
        .filter((q) => q.number.startsWith(`${baseNum}-`))
        .map((q) => q.number.split('-')[1]?.toUpperCase() || '')
    );
    if (!quote.number.includes('-')) {
      usedLetters.add('A');
    }
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    let suggested = 'A';
    for (const ch of alphabet) {
      if (!usedLetters.has(ch)) {
        suggested = ch;
        break;
      }
    }
    setDuplicateModal({
      source: quote,
      mode: 'variant',
      variantLetter: suggested,
    });
  };

  const confirmDuplicate = () => {
    if (!duplicateModal) return;
    const { source, mode, variantLetter } = duplicateModal;
    const baseNum = source.number.split('-')[0];
    const cleanLetter = variantLetter
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');

    const useVariant = mode === 'variant' && cleanLetter.length > 0;
    const variantNum = useVariant ? `${baseNum}-${cleanLetter}` : null;

    if (useVariant && !source.number.includes('-')) {
      const originalTargetNum = `${baseNum}-A`;
      const originalAExists = quotes.some(
        (q) => q.id !== source.id && q.number === originalTargetNum
      );
      if (variantNum !== originalTargetNum && !originalAExists) {
        onRenameQuoteNumber(source.id, originalTargetNum);
      }
    }

    setDraft({
      savedId: null,
      savedNumber: null,
      savedCreatedAt: null,
      validUntil: '',
      customVariantNumber: variantNum,
      isVariant: useVariant,
      status: 'Borrador',
      isDirty: false,
      clientName: source.clientName,
      company: source.company,
      clientEmail: source.clientEmail,
      projectName: source.projectName ?? '',
      items: source.items.map((item) => ({
        ...normalizeQuoteLineItem(item),
        id: createId('qitem'),
      })),
      optionalItems: (source.optionalItems ?? []).map((o) => ({
        ...normalizeOptionalItem(o),
        id: createId('qopt'),
      })),
      introParagraph: source.introParagraph,
      notes: source.notes,
      includesList: source.includesList ?? '',
      clientProvidesList: source.clientProvidesList ?? '',
      paymentTerms: source.paymentTerms,
    });
    setSubmittedValidation(false);
    setFieldErrors({
      linePrices: {},
      lineNames: {},
      optionalNames: {},
      optionalPrices: {},
    });
    setDuplicateModal(null);
    onShowToast(
      useVariant
        ? `Variante ${variantNum} lista para editar`
        : `Copia lista como ${nextQuoteNumber}`,
      'info'
    );
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleQuoteStatusChange = (id: string, nextStatus: QuoteStatus) => {
    const targetQuote = quotes.find((q) => q.id === id);
    onUpdateQuoteStatus(id, nextStatus);
    if (draft.savedId === id) {
      setDraft((prev) => ({ ...prev, status: nextStatus }));
    }
    onShowToast(`Estado actualizado a ${nextStatus}`, 'success');
    if (nextStatus === 'Aceptada' && targetQuote) {
      const siblings = findNonRejectedSiblings(targetQuote);
      if (siblings.length > 0) {
        setRejectSiblingsModal({
          acceptedQuote: targetQuote,
          siblings,
          thenConvert: false,
        });
      }
    }
  };

  const handleConvertWithVariantCheck = (quote: QuoteRecord) => {
    if (draft.savedId === quote.id) {
      setDraft((prev) => ({ ...prev, status: 'Aceptada' }));
    }
    const siblings = findNonRejectedSiblings(quote);
    if (siblings.length > 0) {
      onUpdateQuoteStatus(quote.id, 'Aceptada');
      setRejectSiblingsModal({
        acceptedQuote: quote,
        siblings,
        thenConvert: true,
      });
      return;
    }
    onConvertToReceipt(quote);
  };

  const handleReDownloadHistoryPDF = async (quote: QuoteRecord) => {
    try {
      await generateQuotePDF(quote, settings);
      onShowToast(`PDF ${quote.number} descargado`, 'success');
    } catch {
      onShowToast('No se pudo descargar el PDF.', 'error');
    }
  };

  const primaryButtonLabel = pdfLoading
    ? 'Generando PDF...'
    : !isSavedMode
    ? 'Descargar PDF'
    : draft.isDirty
    ? 'Guardar cambios y descargar'
    : 'Descargar de nuevo';

  return (
    <div className="space-y-12 pb-20 lg:pb-0">
      {/* Grid principal: 3 pasos a la izquierda + resumen fijo a la derecha */}
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-8">
          {/* PASO 1 · CLIENTE */}
          <section className="rounded-xl border border-[#b2b1b6] bg-[#eae5e0]/50 p-5 sm:p-7">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#b2b1b6] pb-4">
              <div className="flex items-center gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#000a29] text-xs font-bold text-white">
                  1
                </span>
                <h2 className="text-base font-bold text-[#000a29] sm:text-lg">
                  Cliente y proyecto
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#7a7f8a]">
                <span className="font-bold text-[#000a29]">
                  N.º {displayNumber}
                </span>
                {isSavedMode && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-[#007491]">
                      Guardado como {draft.savedNumber}
                    </span>
                  </>
                )}
                {!isSavedMode && draft.customVariantNumber && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-[#d87043]">
                      Variante
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[#3b404c]">
                  <span
                    className="inline-block h-2 w-2 rounded-full bg-[#d87043]"
                    aria-hidden="true"
                  />
                  Nombre del cliente
                </label>
                <input
                  type="text"
                  list="saved-clients-quote"
                  value={draft.clientName}
                  onChange={(e) => handleSelectExistingClient(e.target.value)}
                  placeholder="Ej. María José Alvarado"
                  className={`w-full rounded-lg border bg-white px-3.5 py-2.5 text-sm text-[#3b404c] placeholder:text-[#7a7f8a]/70 focus:outline-none ${
                    fieldErrors.clientName
                      ? 'border-[#d87043] bg-[#d87043]/5'
                      : 'border-[#b2b1b6] focus:border-[#007491]'
                  }`}
                />
                <datalist id="saved-clients-quote">
                  {clients.map((c) => (
                    <option key={c.id} value={c.name} />
                  ))}
                </datalist>
                {fieldErrors.clientName && (
                  <p className="mt-1 text-xs font-semibold text-[#d87043]">
                    {fieldErrors.clientName}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#3b404c]">
                  Empresa o marca (opcional)
                </label>
                <input
                  type="text"
                  value={draft.company}
                  onChange={(e) => updateDraft({ company: e.target.value })}
                  placeholder="Ej. Café del Volcán"
                  className="w-full rounded-lg border border-[#b2b1b6] bg-white px-3.5 py-2.5 text-sm text-[#3b404c] placeholder:text-[#7a7f8a]/70 focus:border-[#007491] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#3b404c]">
                  Nombre del proyecto (subtítulo del PDF, opcional)
                </label>
                <input
                  type="text"
                  value={draft.projectName}
                  onChange={(e) => updateDraft({ projectName: e.target.value })}
                  placeholder="Ej. Campaña de lanzamiento y contenido mensual"
                  className="w-full rounded-lg border border-[#b2b1b6] bg-white px-3.5 py-2.5 text-sm text-[#3b404c] placeholder:text-[#7a7f8a]/70 focus:border-[#007491] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#3b404c]">
                  Correo electrónico (opcional)
                </label>
                <input
                  type="email"
                  value={draft.clientEmail}
                  onChange={(e) => updateDraft({ clientEmail: e.target.value })}
                  placeholder="cliente@empresa.com"
                  className="w-full rounded-lg border border-[#b2b1b6] bg-white px-3.5 py-2.5 text-sm text-[#3b404c] placeholder:text-[#7a7f8a]/70 focus:border-[#007491] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[#3b404c]">
                  <span
                    className="inline-block h-2 w-2 rounded-full bg-[#d87043]"
                    aria-hidden="true"
                  />
                  Válida hasta
                </label>
                <input
                  type="date"
                  min={displayCreatedAt}
                  value={draft.validUntil}
                  onChange={(e) => {
                    const val = e.target.value;
                    updateDraft({ validUntil: val });
                    if (val && val < displayCreatedAt) {
                      setFieldErrors((prev) => ({
                        ...prev,
                        validUntil:
                          'La fecha de vigencia no puede ser anterior a la fecha de emisión',
                      }));
                    } else if (val) {
                      setFieldErrors((prev) => ({
                        ...prev,
                        validUntil: undefined,
                      }));
                    }
                  }}
                  className={`w-full rounded-lg border bg-white px-3.5 py-2.5 text-sm text-[#3b404c] tabular-nums focus:outline-none ${
                    fieldErrors.validUntil
                      ? 'border-[#d87043] bg-[#d87043]/5'
                      : 'border-[#b2b1b6] focus:border-[#007491]'
                  }`}
                />
                {fieldErrors.validUntil && (
                  <p className="mt-1 text-xs font-semibold text-[#d87043]">
                    {fieldErrors.validUntil}
                  </p>
                )}
              </div>
            </div>
          </section>

          {/* PASO 2 · SERVICIOS */}
          <section className="rounded-xl border border-[#b2b1b6] bg-[#eae5e0]/50 p-5 sm:p-7">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#b2b1b6] pb-4">
              <div className="flex items-center gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#000a29] text-xs font-bold text-white">
                  2
                </span>
                <div>
                  <h2 className="text-base font-bold text-[#000a29] sm:text-lg">
                    Servicios y precios manuales
                  </h2>
                </div>
              </div>

              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={handleAddAdManagementRow}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#007491] bg-white px-4 py-2 text-xs font-semibold text-[#007491] transition-colors hover:bg-[#007491] hover:text-white whitespace-nowrap shrink-0"
                >
                  <Plus className="h-4 w-4" />
                  Gestión de pauta
                </button>
                <button
                  type="button"
                  onClick={handleAddServiceRow}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#000a29] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#007491] whitespace-nowrap shrink-0"
                >
                  <Plus className="h-4 w-4" />
                  Agregar servicio
                </button>
              </div>
            </div>

            {fieldErrors.itemsGeneral && (
              <p className="mt-4 text-xs font-semibold text-[#d87043]">
                {fieldErrors.itemsGeneral}
              </p>
            )}

            <div className="mt-5 space-y-4">
              {draft.items.map((item, idx) => {
                const priceErr = fieldErrors.linePrices[item.id];
                const nameErr = fieldErrors.lineNames[item.id];
                const hasRowError = Boolean(
                  priceErr ||
                    nameErr ||
                    (submittedValidation && !isLinePriceValid(item))
                );

                if (item.isAdManagement) {
                  return (
                    <div
                      key={item.id}
                      className={`rounded-xl border bg-white p-4 sm:p-5 transition-colors ${
                        hasRowError
                          ? 'border-[#d87043] ring-1 ring-[#d87043]/30'
                          : 'border-[#b2b1b6]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#eae5e0] pb-3">
                        <span className="text-xs font-bold uppercase tracking-wide text-[#007491]">
                          Línea {idx + 1} · Gestión de pauta
                        </span>
                        <div className="flex items-center gap-4">
                          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#3b404c]">
                            <input
                              type="checkbox"
                              checked={Boolean(item.useFixedAmount)}
                              onChange={(e) =>
                                updateItemField(item.id, {
                                  useFixedAmount: e.target.checked,
                                })
                              }
                              className="h-4 w-4 accent-[#007491]"
                            />
                            Usar monto fijo
                          </label>
                          <button
                            type="button"
                            onClick={() => handleRemoveRow(item.id)}
                            disabled={draft.items.length === 1}
                            title="Quitar línea"
                            className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-[#7a7f8a] transition-colors hover:bg-[#eae5e0] hover:text-[#d87043] disabled:opacity-30"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>

                      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-[#3b404c]">
                            <span
                              className="inline-block h-2 w-2 rounded-full bg-[#d87043]"
                              aria-hidden="true"
                            />
                            Nombre del servicio
                          </label>
                          <input
                            type="text"
                            value={item.serviceName}
                            onChange={(e) =>
                              updateItemField(item.id, {
                                serviceName: e.target.value,
                              })
                            }
                            className="w-full rounded-lg border border-[#b2b1b6] bg-white px-3 py-2 text-sm font-semibold text-[#000a29] focus:border-[#007491] focus:outline-none"
                          />
                          {nameErr && (
                            <p className="mt-1 text-xs font-semibold text-[#d87043]">
                              {nameErr}
                            </p>
                          )}
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#3b404c]">
                            Descripción o entregables
                          </label>
                          <input
                            type="text"
                            value={item.description}
                            onChange={(e) =>
                              updateItemField(item.id, {
                                description: e.target.value,
                              })
                            }
                            className="w-full rounded-lg border border-[#b2b1b6] bg-white px-3 py-2 text-sm text-[#3b404c] focus:border-[#007491] focus:outline-none"
                          />
                        </div>
                      </div>

                      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <div>
                          <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-[#3b404c]">
                            {!item.useFixedAmount && (
                              <span
                                className="inline-block h-2 w-2 rounded-full bg-[#d87043]"
                                aria-hidden="true"
                              />
                            )}
                            Presupuesto de pauta del cliente ({settings.currency})
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={
                              item.adBudget === null ||
                              item.adBudget === undefined
                                ? ''
                                : item.adBudget
                            }
                            placeholder="Ej. 300"
                            onChange={(e) =>
                              updateItemField(item.id, {
                                adBudget:
                                  e.target.value === ''
                                    ? null
                                    : Number(e.target.value),
                              })
                            }
                            className="w-full rounded-lg border border-[#b2b1b6] bg-white px-3 py-2 text-sm text-[#3b404c] tabular-nums placeholder:text-[#7a7f8a]/60 focus:border-[#007491] focus:outline-none"
                          />
                        </div>

                        {!item.useFixedAmount ? (
                          <div>
                            <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-[#3b404c]">
                              <span
                                className="inline-block h-2 w-2 rounded-full bg-[#d87043]"
                                aria-hidden="true"
                              />
                              Comisión (%)
                            </label>
                            <input
                              type="number"
                              min="0"
                              step="0.1"
                              value={
                                item.commissionRate === null ||
                                item.commissionRate === undefined
                                  ? ''
                                  : item.commissionRate
                              }
                              placeholder="Ej. 20"
                              onChange={(e) =>
                                updateItemField(item.id, {
                                  commissionRate:
                                    e.target.value === ''
                                      ? null
                                      : Number(e.target.value),
                                })
                              }
                              className="w-full rounded-lg border border-[#b2b1b6] bg-white px-3 py-2 text-sm text-[#3b404c] tabular-nums placeholder:text-[#7a7f8a]/60 focus:border-[#007491] focus:outline-none"
                            />
                          </div>
                        ) : (
                          <div>
                            <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-[#3b404c]">
                              <span
                                className="inline-block h-2 w-2 rounded-full bg-[#d87043]"
                                aria-hidden="true"
                              />
                              Monto de la comisión ({settings.currency})
                            </label>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={
                                item.fixedAmount === null ||
                                item.fixedAmount === undefined
                                  ? ''
                                  : item.fixedAmount
                              }
                              placeholder="0.00"
                              onChange={(e) =>
                                updateItemField(item.id, {
                                  fixedAmount:
                                    e.target.value === ''
                                      ? null
                                      : Number(e.target.value),
                                })
                              }
                              className="w-full rounded-lg border border-[#b2b1b6] bg-white px-3 py-2 text-sm text-[#3b404c] tabular-nums placeholder:text-[#7a7f8a]/60 focus:border-[#007491] focus:outline-none"
                            />
                          </div>
                        )}

                        <div className="flex flex-col justify-end rounded-lg bg-[#eae5e0]/70 px-3.5 py-2">
                          <span className="text-[11px] font-semibold text-[#7a7f8a]">
                            Monto de la comisión
                          </span>
                          <span className="text-base font-bold text-[#000a29] tabular-nums">
                            {formatCurrency(item.subtotal, settings.currency)}
                          </span>
                        </div>
                      </div>

                      {priceErr && (
                        <p className="mt-2.5 text-xs font-semibold text-[#d87043]">
                          {priceErr}
                        </p>
                      )}
                    </div>
                  );
                }

                return (
                  <div
                    key={item.id}
                    className={`rounded-xl border bg-white p-4 sm:p-5 transition-colors ${
                      hasRowError
                        ? 'border-[#d87043] ring-1 ring-[#d87043]/30'
                        : 'border-[#b2b1b6]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#eae5e0] pb-3">
                      <span className="text-xs font-bold uppercase tracking-wide text-[#000a29]">
                        Servicio {idx + 1}
                      </span>
                      <div className="flex items-center gap-4">
                        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#3b404c]">
                          <input
                            type="checkbox"
                            checked={Boolean(item.isPercentageMode)}
                            onChange={(e) =>
                              updateItemField(item.id, {
                                isPercentageMode: e.target.checked,
                              })
                            }
                            className="h-4 w-4 accent-[#007491]"
                          />
                          Cobrar como % de un monto
                        </label>
                        <button
                          type="button"
                          onClick={() => handleRemoveRow(item.id)}
                          disabled={draft.items.length === 1}
                          title="Quitar línea"
                          className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-[#7a7f8a] transition-colors hover:bg-[#eae5e0] hover:text-[#d87043] disabled:opacity-30"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-12">
                      <div className="sm:col-span-5">
                        <label className="mb-1 block text-xs font-semibold text-[#7a7f8a]">
                          Elegir del catálogo rápido
                        </label>
                        <select
                          value={
                            settings.catalog.find(
                              (c) => c.name === item.serviceName
                            )?.id ?? '__custom__'
                          }
                          onChange={(e) =>
                            handleCatalogPick(item.id, e.target.value)
                          }
                          className="w-full rounded-lg border border-[#b2b1b6] bg-[#eae5e0]/40 px-3 py-2 text-sm text-[#3b404c] focus:border-[#007491] focus:outline-none"
                        >
                          <option value="__custom__">
                            Servicio libre / personalizado
                          </option>
                          {settings.catalog.map((cat) => (
                            <option key={cat.id} value={cat.id}>
                              {cat.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="sm:col-span-7">
                        <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-[#3b404c]">
                          <span
                            className="inline-block h-2 w-2 rounded-full bg-[#d87043]"
                            aria-hidden="true"
                          />
                          Nombre del servicio
                        </label>
                        <input
                          type="text"
                          value={item.serviceName}
                          onChange={(e) =>
                            updateItemField(item.id, {
                              serviceName: e.target.value,
                            })
                          }
                          placeholder="Ej. Producción de Reels mensuales"
                          className={`w-full rounded-lg border bg-white px-3 py-2 text-sm font-semibold text-[#000a29] placeholder:text-[#7a7f8a]/70 focus:outline-none ${
                            nameErr
                              ? 'border-[#d87043] bg-[#d87043]/5'
                              : 'border-[#b2b1b6] focus:border-[#007491]'
                          }`}
                        />
                        {nameErr && (
                          <p className="mt-1 text-xs font-semibold text-[#d87043]">
                            {nameErr}
                          </p>
                        )}
                      </div>

                      <div className="sm:col-span-12">
                        <label className="mb-1 block text-xs font-semibold text-[#3b404c]">
                          Descripción o entregables (editable)
                        </label>
                        <textarea
                          rows={2}
                          value={item.description}
                          onChange={(e) =>
                            updateItemField(item.id, {
                              description: e.target.value,
                            })
                          }
                          placeholder="Detalla qué incluye el servicio para la tabla del PDF..."
                          className="w-full rounded-lg border border-[#b2b1b6] bg-white px-3 py-2 text-sm text-[#3b404c] placeholder:text-[#7a7f8a]/70 focus:border-[#007491] focus:outline-none"
                        />
                      </div>
                    </div>

                    {item.isPercentageMode ? (
                      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <div>
                          <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-[#3b404c]">
                            <span
                              className="inline-block h-2 w-2 rounded-full bg-[#d87043]"
                              aria-hidden="true"
                            />
                            Monto base ({settings.currency})
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={
                              item.baseAmount === null ||
                              item.baseAmount === undefined
                                ? ''
                                : item.baseAmount
                            }
                            placeholder="0.00"
                            onChange={(e) =>
                              updateItemField(item.id, {
                                baseAmount:
                                  e.target.value === ''
                                    ? null
                                    : Number(e.target.value),
                              })
                            }
                            className="w-full rounded-lg border border-[#b2b1b6] bg-white px-3 py-2 text-sm text-[#3b404c] tabular-nums placeholder:text-[#7a7f8a]/60 focus:border-[#007491] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-[#3b404c]">
                            <span
                              className="inline-block h-2 w-2 rounded-full bg-[#d87043]"
                              aria-hidden="true"
                            />
                            Porcentaje (%)
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="0.1"
                            value={
                              item.commissionRate === null ||
                              item.commissionRate === undefined
                                ? ''
                                : item.commissionRate
                            }
                            placeholder="Ej. 15"
                            onChange={(e) =>
                              updateItemField(item.id, {
                                commissionRate:
                                  e.target.value === ''
                                    ? null
                                    : Number(e.target.value),
                              })
                            }
                            className="w-full rounded-lg border border-[#b2b1b6] bg-white px-3 py-2 text-sm text-[#3b404c] tabular-nums placeholder:text-[#7a7f8a]/60 focus:border-[#007491] focus:outline-none"
                          />
                        </div>
                        <div className="flex flex-col justify-end rounded-lg bg-[#eae5e0]/70 px-3.5 py-2">
                          <span className="text-[11px] font-semibold text-[#7a7f8a]">
                            Subtotal calculado
                          </span>
                          <span className="text-base font-bold text-[#000a29] tabular-nums">
                            {formatCurrency(item.subtotal, settings.currency)}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#3b404c]">
                            Cantidad
                          </label>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={item.quantity}
                            onChange={(e) =>
                              updateItemField(item.id, {
                                quantity: Number(e.target.value),
                              })
                            }
                            className="w-full rounded-lg border border-[#b2b1b6] bg-white px-3 py-2 text-sm text-[#3b404c] tabular-nums focus:border-[#007491] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-[#3b404c]">
                            <span
                              className="inline-block h-2 w-2 rounded-full bg-[#d87043]"
                              aria-hidden="true"
                            />
                            Precio ({settings.currency})
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={
                              item.unitPrice === null ||
                              item.unitPrice === undefined
                                ? ''
                                : item.unitPrice
                            }
                            placeholder="Escribe el precio"
                            onChange={(e) =>
                              updateItemField(item.id, {
                                unitPrice:
                                  e.target.value === ''
                                    ? null
                                    : Number(e.target.value),
                              })
                            }
                            className={`w-full rounded-lg border bg-white px-3 py-2 text-sm text-[#3b404c] tabular-nums placeholder:text-[#7a7f8a]/60 focus:outline-none ${
                              priceErr
                                ? 'border-[#d87043] bg-[#d87043]/5'
                                : 'border-[#b2b1b6] focus:border-[#007491]'
                            }`}
                          />
                        </div>
                        <div className="flex flex-col justify-end rounded-lg bg-[#eae5e0]/70 px-3.5 py-2">
                          <span className="text-[11px] font-semibold text-[#7a7f8a]">
                            Subtotal
                          </span>
                          <span className="text-base font-bold text-[#000a29] tabular-nums">
                            {formatCurrency(item.subtotal, settings.currency)}
                          </span>
                        </div>
                      </div>
                    )}

                    {priceErr && (
                      <p className="mt-2.5 text-xs font-semibold text-[#d87043]">
                        {priceErr}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Adicionales opcionales (no se suman al total) */}
            <div className="mt-7 border-t border-[#b2b1b6] pt-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-[#000a29]">
                    Adicionales opcionales
                  </h3>
                  <p className="text-xs text-[#7a7f8a]">
                    Líneas informativas que no se suman al total del proyecto. Si no agregas ninguno, no aparecen en el PDF.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleAddOptionalRow}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#007491] bg-white px-3.5 py-2 text-xs font-semibold text-[#007491] transition-colors hover:bg-[#007491] hover:text-white whitespace-nowrap shrink-0"
                >
                  <Plus className="h-4 w-4" />
                  Agregar adicional
                </button>
              </div>

              {draft.optionalItems.length > 0 && (
                <div className="mt-4 space-y-3">
                  {draft.optionalItems.map((opt, idx) => {
                    const oNameErr = fieldErrors.optionalNames[opt.id];
                    const oPriceErr = fieldErrors.optionalPrices[opt.id];
                    const hasOptErr = Boolean(oNameErr || oPriceErr);
                    return (
                      <div
                        key={opt.id}
                        className={`rounded-xl border bg-white p-4 transition-colors ${
                          hasOptErr
                            ? 'border-[#d87043] ring-1 ring-[#d87043]/30'
                            : 'border-[#b2b1b6]'
                        }`}
                      >
                        <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-12">
                          <div className="sm:col-span-7">
                            <label className="mb-1 block text-xs font-semibold text-[#3b404c]">
                              Adicional {idx + 1}
                            </label>
                            <input
                              type="text"
                              value={opt.name}
                              onChange={(e) =>
                                updateOptionalItemField(opt.id, {
                                  name: e.target.value,
                                })
                              }
                              placeholder="Ej. Toma aérea extra con drone"
                              className={`w-full rounded-lg border bg-white px-3 py-2 text-sm font-medium text-[#000a29] placeholder:text-[#7a7f8a]/70 focus:outline-none ${
                                oNameErr
                                  ? 'border-[#d87043]'
                                  : 'border-[#b2b1b6] focus:border-[#007491]'
                              }`}
                            />
                            {oNameErr && (
                              <p className="mt-1 text-xs font-semibold text-[#d87043]">
                                {oNameErr}
                              </p>
                            )}
                          </div>
                          <div className="sm:col-span-4">
                            <label className="mb-1 block text-xs font-semibold text-[#3b404c]">
                              Precio ({settings.currency})
                            </label>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={
                                opt.price === null || opt.price === undefined
                                  ? ''
                                  : opt.price
                              }
                              placeholder="Escribe el precio"
                              onChange={(e) =>
                                updateOptionalItemField(opt.id, {
                                  price:
                                    e.target.value === ''
                                      ? null
                                      : Number(e.target.value),
                                })
                              }
                              className={`w-full rounded-lg border bg-white px-3 py-2 text-sm text-[#3b404c] tabular-nums placeholder:text-[#7a7f8a]/60 focus:outline-none ${
                                oPriceErr
                                  ? 'border-[#d87043]'
                                  : 'border-[#b2b1b6] focus:border-[#007491]'
                              }`}
                            />
                            {oPriceErr && (
                              <p className="mt-1 text-xs font-semibold text-[#d87043]">
                                {oPriceErr}
                              </p>
                            )}
                          </div>
                          <div className="flex justify-end pt-5 sm:col-span-1">
                            <button
                              type="button"
                              onClick={() => handleRemoveOptionalRow(opt.id)}
                              title="Quitar adicional"
                              className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg text-[#7a7f8a] transition-colors hover:bg-[#eae5e0] hover:text-[#d87043]"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* PASO 3 · CONDICIONES Y PDF */}
          <section className="rounded-xl border border-[#b2b1b6] bg-[#eae5e0]/50 p-5 sm:p-7">
            <div className="flex items-center gap-3 border-b border-[#b2b1b6] pb-4">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#000a29] text-xs font-bold text-white">
                3
              </span>
              <h2 className="text-base font-bold text-[#000a29] sm:text-lg">
                Condiciones y PDF
              </h2>
            </div>

            <div className="mt-5 space-y-5">
              {/* Intro IA */}
              <div>
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-[#3b404c]">
                    Párrafo de introducción (opcional)
                  </label>
                  <button
                    type="button"
                    onClick={handleGenerateIntroAI}
                    disabled={aiLoading}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#007491] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#000a29] disabled:opacity-60 whitespace-nowrap shrink-0"
                  >
                    <Sparkles className="h-4 w-4" />
                    {aiLoading ? 'Pensando…' : 'Redactar con IA'}
                  </button>
                </div>
                <textarea
                  rows={3}
                  value={draft.introParagraph}
                  onChange={(e) => {
                    updateDraft({ introParagraph: e.target.value });
                    if (fieldErrors.aiError) {
                      setFieldErrors((prev) => ({ ...prev, aiError: undefined }));
                    }
                  }}
                  placeholder="Haz clic en Redactar con IA o escribe una breve introducción para el cliente..."
                  className="w-full rounded-lg border border-[#b2b1b6] bg-white px-3.5 py-2.5 text-sm leading-relaxed text-[#3b404c] placeholder:text-[#7a7f8a]/70 focus:border-[#007491] focus:outline-none"
                />
                {fieldErrors.aiError && (
                  <p className="mt-2 rounded-lg border border-[#d87043] border-l-4 bg-[#d87043]/10 px-3.5 py-2.5 text-xs font-semibold text-[#c25a2d]">
                    {fieldErrors.aiError}
                  </p>
                )}
              </div>

              {/* Notas / Avisos */}
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#3b404c]">
                  Notas o avisos destacados (aparecen en caja crema en el PDF)
                </label>
                <textarea
                  rows={2}
                  value={draft.notes}
                  onChange={(e) => updateDraft({ notes: e.target.value })}
                  placeholder="Ej. Incluye dos rondas de cambios por pieza audiovisual."
                  className="w-full rounded-lg border border-[#b2b1b6] bg-white px-3.5 py-2.5 text-sm text-[#3b404c] placeholder:text-[#7a7f8a]/70 focus:border-[#007491] focus:outline-none"
                />
              </div>

              {/* Dos columnas opcionales: Incluye / A cargo del cliente */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#3b404c]">
                    Incluye (opcional, un punto por línea)
                  </label>
                  <textarea
                    rows={3}
                    value={draft.includesList}
                    onChange={(e) =>
                      updateDraft({ includesList: e.target.value })
                    }
                    placeholder={'Guion y propuesta creativa\nEdición y corrección de color\nEntrega en formato 9:16'}
                    className="w-full rounded-lg border border-[#b2b1b6] bg-white px-3.5 py-2.5 text-xs leading-relaxed text-[#3b404c] placeholder:text-[#7a7f8a]/70 focus:border-[#007491] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#3b404c]">
                    A cargo del cliente (opcional, un punto por línea)
                  </label>
                  <textarea
                    rows={3}
                    value={draft.clientProvidesList}
                    onChange={(e) =>
                      updateDraft({ clientProvidesList: e.target.value })
                    }
                    placeholder={'Logotipo en curvas y manual de marca\nAcceso a cuentas y administrador comercial\nAprobación en un máximo de 48 h'}
                    className="w-full rounded-lg border border-[#b2b1b6] bg-white px-3.5 py-2.5 text-xs leading-relaxed text-[#3b404c] placeholder:text-[#7a7f8a]/70 focus:border-[#007491] focus:outline-none"
                  />
                </div>
              </div>

              {/* Términos */}
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#3b404c]">
                  Términos y condiciones comerciales (una cláusula por línea)
                </label>
                <textarea
                  rows={3}
                  value={draft.paymentTerms}
                  onChange={(e) =>
                    updateDraft({ paymentTerms: e.target.value })
                  }
                  className="w-full rounded-lg border border-[#b2b1b6] bg-white px-3.5 py-2.5 text-sm text-[#3b404c] focus:border-[#007491] focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[#b2b1b6] pt-5">
                {isSavedMode ? (
                  <button
                    type="button"
                    onClick={handleResetForm}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#b2b1b6] bg-white px-4 py-2 text-sm font-semibold text-[#3b404c] transition-colors hover:bg-[#eae5e0] whitespace-nowrap shrink-0"
                  >
                    <FilePlus2 className="h-4 w-4" />
                    Nuevo
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleResetForm}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#b2b1b6] bg-white px-4 py-2 text-sm font-medium text-[#7a7f8a] transition-colors hover:bg-[#eae5e0] hover:text-[#3b404c] whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="h-4 w-4" />
                    Limpiar formulario
                  </button>
                )}

                <button
                  type="button"
                  onClick={handlePrimaryPDFAction}
                  disabled={pdfLoading}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#000a29] px-6 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#007491] disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  <Download className="h-4 w-4" />
                  {primaryButtonLabel}
                </button>
              </div>
            </div>
          </section>
        </div>

        {/* Panel lateral fijo con resumen en vivo (desktop) */}
        <aside className="hidden lg:block lg:col-span-4 lg:sticky lg:top-6">
          <div className="rounded-xl border border-[#b2b1b6] bg-[#eae5e0] p-6">
            <p className="text-xs font-bold uppercase tracking-wide text-[#007491]">
              Resumen en vivo
            </p>
            <h3 className="mt-1 text-2xl font-bold text-[#000a29] tabular-nums">
              Cotización {displayNumber}
            </h3>

            <dl className="mt-5 space-y-3 border-t border-[#b2b1b6] pt-4 text-sm">
              <div className="flex items-start justify-between gap-3">
                <dt className="text-xs font-semibold text-[#7a7f8a]">Cliente</dt>
                <dd className="text-right font-semibold text-[#000a29]">
                  {draft.clientName.trim() || 'Sin definir'}
                </dd>
              </div>
              {draft.projectName.trim() && (
                <div className="flex items-start justify-between gap-3">
                  <dt className="text-xs font-semibold text-[#7a7f8a]">
                    Proyecto
                  </dt>
                  <dd className="text-right text-xs font-medium text-[#3b404c]">
                    {draft.projectName.trim()}
                  </dd>
                </div>
              )}
              <div className="flex items-center justify-between gap-3">
                <dt className="text-xs font-semibold text-[#7a7f8a]">Fecha</dt>
                <dd className="text-xs font-medium text-[#3b404c] tabular-nums">
                  {formatDateSlash(displayCreatedAt)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-xs font-semibold text-[#7a7f8a]">
                  Válida hasta
                </dt>
                <dd
                  className={`text-xs font-semibold tabular-nums ${
                    displayValidUntil ? 'text-[#000a29]' : 'text-[#7a7f8a]'
                  }`}
                >
                  {displayValidUntil
                    ? formatDateSlash(displayValidUntil)
                    : 'Sin definir'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-xs font-semibold text-[#7a7f8a]">
                  Líneas de servicio
                </dt>
                <dd className="font-bold text-[#000a29] tabular-nums">
                  {validServiceLinesCount}
                </dd>
              </div>
              {validOptionalLinesCount > 0 && (
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-xs font-semibold text-[#7a7f8a]">
                    Adicionales opcionales
                  </dt>
                  <dd className="text-xs font-semibold text-[#007491] tabular-nums">
                    {validOptionalLinesCount} (no sumados)
                  </dd>
                </div>
              )}
            </dl>

            <div className="mt-5 border-t border-[#b2b1b6] pt-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#7a7f8a]">
                Total estimado
              </p>
              <p className="mt-1 text-3xl font-bold text-[#000a29] tabular-nums">
                {formatCurrency(total, settings.currency)}{' '}
                <span className="text-sm font-semibold text-[#7a7f8a]">
                  {settings.currency}
                </span>
              </p>
            </div>

            <div className="mt-6 space-y-2.5">
              <button
                type="button"
                onClick={handlePrimaryPDFAction}
                disabled={pdfLoading}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#000a29] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#007491] disabled:opacity-60"
              >
                <Download className="h-4 w-4" />
                {primaryButtonLabel}
              </button>
              {isSavedMode && (
                <button
                  type="button"
                  onClick={handleResetForm}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-[#b2b1b6] bg-white px-4 py-2 text-sm font-semibold text-[#3b404c] transition-colors hover:bg-white/80"
                >
                  <FilePlus2 className="h-4 w-4" />
                  Nueva cotización
                </button>
              )}
            </div>
          </div>
        </aside>
      </div>

      {/* Barra fija inferior en celular con total y botón principal */}
      <div className="fixed inset-x-0 bottom-[64px] z-30 border-t border-[#b2b1b6] bg-white px-4 py-2.5 shadow-lg lg:hidden">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-[#7a7f8a]">
              Cotización {displayNumber} · {validServiceLinesCount}{' '}
              {validServiceLinesCount === 1 ? 'línea' : 'líneas'}
            </p>
            <p className="text-lg font-bold text-[#000a29] tabular-nums">
              {formatCurrency(total, settings.currency)} {settings.currency}
            </p>
          </div>
          <button
            type="button"
            onClick={handlePrimaryPDFAction}
            disabled={pdfLoading}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#000a29] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#007491] disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4" />
            {primaryButtonLabel}
          </button>
        </div>
      </div>

      {/* Historial de cotizaciones */}
      <section className="border-t border-[#b2b1b6] pt-8">
        <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h3 className="text-lg font-bold text-[#000a29]">
              Historial de cotizaciones
            </h3>
            <p className="text-xs text-[#7a7f8a]">
              {quotes.length}{' '}
              {quotes.length === 1
                ? 'cotización registrada'
                : 'cotizaciones registradas'}
            </p>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#7a7f8a]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar por cliente o número..."
              className="w-full rounded-lg border border-[#b2b1b6] bg-white py-2.5 pr-3 pl-9 text-sm text-[#3b404c] placeholder:text-[#7a7f8a]/70 focus:border-[#007491] focus:outline-none"
            />
          </div>
        </div>

        {filteredQuotes.length === 0 ? (
          <div className="rounded-xl border border-[#b2b1b6] bg-[#eae5e0]/60 px-6 py-12 text-center">
            <p className="text-sm font-semibold text-[#3b404c]">
              {quotes.length === 0
                ? 'Aún no tienes cotizaciones. Crea la primera ↑'
                : 'No se encontraron cotizaciones que coincidan con tu búsqueda.'}
            </p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-[#b2b1b6] bg-white">
            <div className="divide-y divide-[#b2b1b6]">
              {filteredQuotes.map((quote) => (
                <div
                  key={quote.id}
                  className="flex flex-col justify-between gap-4 p-4 transition-colors hover:bg-[#eae5e0]/35 sm:flex-row sm:items-center sm:px-6"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#7a7f8a]">
                      <span className="font-bold text-[#000a29] tabular-nums">
                        {quote.number}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{formatDateSpanish(quote.createdAt)}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {quote.items.length}{' '}
                        {quote.items.length === 1 ? 'servicio' : 'servicios'}
                      </span>
                    </div>
                    <p className="mt-1 truncate text-base font-bold text-[#000a29]">
                      {quote.clientName}
                      {quote.company ? (
                        <span className="font-normal text-[#7a7f8a]">
                          {' '}
                          · {quote.company}
                        </span>
                      ) : null}
                    </p>
                    {quote.projectName && (
                      <p className="truncate text-xs text-[#7a7f8a]">
                        {quote.projectName}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                    <span className="mr-1 text-base font-bold text-[#000a29] tabular-nums">
                      {formatCurrency(quote.total, quote.currency)}
                    </span>

                    <select
                      aria-label={`Estado de ${quote.number}`}
                      value={quote.status ?? 'Borrador'}
                      onChange={(e) =>
                        handleQuoteStatusChange(
                          quote.id,
                          e.target.value as QuoteStatus
                        )
                      }
                      className={`min-h-[40px] rounded-lg border px-3 py-1.5 text-xs font-semibold focus:outline-none ${getQuoteStatusClasses(
                        quote.status ?? 'Borrador'
                      )}`}
                    >
                      {QUOTE_STATUSES.map((st) => (
                        <option
                          key={st}
                          value={st}
                          className="bg-white text-[#3b404c]"
                        >
                          {st}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      onClick={() => handleEditFromHistory(quote)}
                      title="Editar cotización"
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#b2b1b6] bg-white px-3 py-1.5 text-xs font-semibold text-[#3b404c] transition-colors hover:bg-[#eae5e0] whitespace-nowrap shrink-0"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Editar
                    </button>

                    <button
                      type="button"
                      onClick={() => handleReDownloadHistoryPDF(quote)}
                      title="Descargar PDF"
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#b2b1b6] bg-white px-3 py-1.5 text-xs font-semibold text-[#3b404c] transition-colors hover:bg-[#eae5e0] whitespace-nowrap shrink-0"
                    >
                      <Download className="h-3.5 w-3.5" />
                      PDF
                    </button>

                    <button
                      type="button"
                      onClick={() => openDuplicateDialog(quote)}
                      title="Duplicar cotización"
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#b2b1b6] bg-white px-3 py-1.5 text-xs font-semibold text-[#007491] transition-colors hover:bg-[#eae5e0] whitespace-nowrap shrink-0"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      Duplicar
                    </button>

                    <button
                      type="button"
                      onClick={() => handleConvertWithVariantCheck(quote)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#007491] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#000a29] whitespace-nowrap shrink-0"
                    >
                      <FileCheck2 className="h-3.5 w-3.5" />
                      Convertir en comprobante
                    </button>

                    <button
                      type="button"
                      onClick={() => setDeleteTarget(quote)}
                      title="Eliminar cotización"
                      className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[#7a7f8a] transition-colors hover:bg-[#eae5e0] hover:text-[#d87043]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Modal: Duplicar cotización o crear variante (ej. 0006-A) */}
      {duplicateModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#000a29]/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="duplicate-modal-title"
        >
          <div className="w-full max-w-md rounded-xl border border-[#b2b1b6] bg-white p-6 shadow-xl">
            <h3
              id="duplicate-modal-title"
              className="text-base font-bold text-[#000a29]"
            >
              Duplicar cotización {duplicateModal.source.number}
            </h3>
            <p className="mt-1.5 text-xs text-[#7a7f8a]">
              Elige si deseas crear una variante del mismo número o una cotización nueva con el correlativo siguiente.
            </p>

            <div className="mt-4 space-y-3">
              <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-[#b2b1b6] bg-[#eae5e0]/40 p-3.5">
                <input
                  type="radio"
                  name="dup-mode"
                  checked={duplicateModal.mode === 'variant'}
                  onChange={() =>
                    setDuplicateModal((p) =>
                      p ? { ...p, mode: 'variant' } : null
                    )
                  }
                  className="mt-0.5 h-4 w-4 accent-[#007491]"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-[#000a29]">
                    Crear variante de {duplicateModal.source.number.split('-')[0]}
                  </p>
                  <div className="mt-2 flex items-center gap-2">
                    <span className="text-xs text-[#7a7f8a]">
                      Letra de versión:
                    </span>
                    <input
                      type="text"
                      maxLength={3}
                      value={duplicateModal.variantLetter}
                      onChange={(e) =>
                        setDuplicateModal((p) =>
                          p
                            ? {
                                ...p,
                                mode: 'variant',
                                variantLetter: e.target.value
                                  .toUpperCase()
                                  .replace(/[^A-Z0-9]/g, ''),
                              }
                            : null
                        )
                      }
                      className="w-16 rounded border border-[#b2b1b6] bg-white px-2 py-1 text-center text-xs font-bold text-[#000a29] uppercase focus:border-[#007491] focus:outline-none"
                    />
                    <span className="text-xs font-semibold text-[#007491] tabular-nums">
                      →{' '}
                      {duplicateModal.variantLetter
                        ? `${duplicateModal.source.number.split('-')[0]}-${duplicateModal.variantLetter}`
                        : nextQuoteNumber}
                    </span>
                  </div>
                  {!duplicateModal.source.number.includes('-') && (
                    <p className="mt-1.5 text-[11px] text-[#7a7f8a]">
                      La cotización original {duplicateModal.source.number} pasará a ser{' '}
                      {duplicateModal.source.number}-A.
                    </p>
                  )}
                </div>
              </label>

              <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-[#b2b1b6] p-3.5">
                <input
                  type="radio"
                  name="dup-mode"
                  checked={duplicateModal.mode === 'next'}
                  onChange={() =>
                    setDuplicateModal((p) =>
                      p ? { ...p, mode: 'next' } : null
                    )
                  }
                  className="h-4 w-4 accent-[#007491]"
                />
                <div>
                  <p className="text-sm font-semibold text-[#000a29]">
                    Nueva cotización ({nextQuoteNumber})
                  </p>
                  <p className="text-xs text-[#7a7f8a]">
                    Toma el siguiente número disponible en Configuración.
                  </p>
                </div>
              </label>
            </div>

            <div className="mt-6 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setDuplicateModal(null)}
                className="min-h-[44px] rounded-lg border border-[#b2b1b6] bg-white px-4 py-2 text-xs font-semibold text-[#3b404c] hover:bg-[#eae5e0]"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={confirmDuplicate}
                className="min-h-[44px] rounded-lg bg-[#000a29] px-5 py-2 text-xs font-semibold text-white hover:bg-[#007491]"
              >
                Duplicar ahora
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Marcar otras variantes como Rechazadas */}
      {rejectSiblingsModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#000a29]/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reject-siblings-modal-title"
        >
          <div className="w-full max-w-md rounded-xl border border-[#b2b1b6] bg-white p-6 shadow-xl">
            <h3
              id="reject-siblings-modal-title"
              className="text-base font-bold text-[#000a29]"
            >
              Otras variantes de esta cotización
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-[#3b404c]">
              ¿Marcar las otras variantes (
              {rejectSiblingsModal.siblings.map((s) => s.number).join(', ')})
              como Rechazadas?
            </p>
            <div className="mt-6 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => {
                  const { acceptedQuote, thenConvert } = rejectSiblingsModal;
                  setRejectSiblingsModal(null);
                  if (thenConvert) {
                    onConvertToReceipt(acceptedQuote);
                  }
                }}
                className="min-h-[44px] rounded-lg border border-[#b2b1b6] bg-white px-4 py-2 text-xs font-semibold text-[#3b404c] hover:bg-[#eae5e0]"
              >
                No
              </button>
              <button
                type="button"
                onClick={() => {
                  const { acceptedQuote, siblings, thenConvert } =
                    rejectSiblingsModal;
                  const siblingIds = siblings.map((s) => s.id);
                  onBatchUpdateQuoteStatus(siblingIds, 'Rechazada');
                  if (draft.savedId && siblingIds.includes(draft.savedId)) {
                    setDraft((prev) => ({ ...prev, status: 'Rechazada' }));
                  }
                  onShowToast(
                    `${siblings.length === 1 ? 'Variante marcada' : 'Variantes marcadas'} como Rechazada`,
                    'info'
                  );
                  setRejectSiblingsModal(null);
                  if (thenConvert) {
                    onConvertToReceipt(acceptedQuote);
                  }
                }}
                className="min-h-[44px] rounded-lg bg-[#000a29] px-5 py-2 text-xs font-semibold text-white hover:bg-[#007491]"
              >
                Sí, marcarlas
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Eliminar cotización"
        message={
          deleteTarget
            ? `¿Seguro que deseas eliminar la cotización ${deleteTarget.number} de ${deleteTarget.clientName}? Esta acción no se puede deshacer.`
            : ''
        }
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            if (draft.savedId === deleteTarget.id) {
              clearDraft('quote');
              setDraft(createFreshDraft(settings.defaultPaymentTerms));
            }
            onDeleteQuote(deleteTarget.id);
            setDeleteTarget(null);
            onShowToast('Cotización eliminada', 'info');
          }
        }}
      />
    </div>
  );
};
