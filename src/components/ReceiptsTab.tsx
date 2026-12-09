import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Download,
  ExternalLink,
  FilePlus2,
  Pencil,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import {
  ClientRecord,
  DeliverableItem,
  PaymentInstallment,
  PaymentMethod,
  PaymentStatus,
  QuoteRecord,
  ReceiptRecord,
  StudioSettings,
} from '../types';
import {
  createId,
  formatCurrency,
  formatDateShortNoDot,
  formatDateSlash,
  formatDateSpanish,
  formatDocumentNumber,
  formatMonthYearSpanish,
  todayISO,
} from '../lib/format';
import {
  generateReceiptSummaryWithAI,
  parseDeliverablesWithAI,
} from '../lib/ai';
import { generateReceiptPDF } from '../lib/pdf';
import {
  clearDraft,
  loadDraft,
  normalizeDeliverableItem,
  normalizePaymentInstallments,
  saveDraft,
} from '../storage';
import { ConfirmModal } from './ConfirmModal';

interface ReceiptsTabProps {
  settings: StudioSettings;
  clients: ClientRecord[];
  quotes: QuoteRecord[];
  receipts: ReceiptRecord[];
  prefillQuote: QuoteRecord | null;
  onConsumePrefill: () => void;
  onSaveAndDownloadReceipt: (receipt: ReceiptRecord, isUpdate?: boolean) => void;
  onUpdateReceiptStatus: (
    id: string,
    status: PaymentStatus,
    advancePaid: number,
    lastPaymentDate?: string,
    payments?: PaymentInstallment[]
  ) => void;
  onDeleteReceipt: (id: string) => void;
  onShowToast: (message: string, variant?: 'success' | 'error' | 'info') => void;
}

interface ReceiptDraft {
  savedId: string | null;
  savedNumber: string | null;
  isDirty: boolean;
  issuedAt: string;
  clientName: string;
  company: string;
  projectPeriod: string;
  relatedQuoteNumber: string;
  items: DeliverableItem[];
  rawMessyText: string;
  payments: PaymentInstallment[];
  observations: string;
  summaryParagraph: string;
}

interface ReceiptFieldErrors {
  clientName?: string;
  projectPeriod?: string;
  itemsGeneral?: string;
  lineServiceNames: Record<string, string>;
  linePrices: Record<string, string>;
  advancePaid?: string;
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function createEmptyDeliverable(): DeliverableItem {
  return {
    id: createId('deliv'),
    serviceName: '',
    description: '',
    quantity: 1,
    unitPrice: null,
    subtotal: 0,
    deliveryDate: todayISO(),
    platformFormat: '',
    deliveryLink: '',
  };
}

function createEmptyPayment(amount = 0): PaymentInstallment {
  return {
    id: createId('pay'),
    date: todayISO(),
    amount,
    method: 'Transferencia',
  };
}

function createFreshReceiptDraft(): ReceiptDraft {
  return {
    savedId: null,
    savedNumber: null,
    isDirty: false,
    issuedAt: todayISO(),
    clientName: '',
    company: '',
    projectPeriod: '',
    relatedQuoteNumber: '',
    items: [createEmptyDeliverable()],
    rawMessyText: '',
    payments: [],
    observations: '',
    summaryParagraph: '',
  };
}

function loadNormalizedReceiptDraft(): ReceiptDraft {
  const loaded = loadDraft<
    Partial<ReceiptDraft> & {
      advancePaid?: number;
      lastPaymentDate?: string;
      paymentMethod?: PaymentMethod;
    }
  >('receipt', createFreshReceiptDraft());

  const payments = Array.isArray(loaded.payments)
    ? normalizePaymentInstallments(loaded.payments)
    : (loaded.advancePaid ?? 0) > 0
    ? normalizePaymentInstallments(
        undefined,
        loaded.advancePaid,
        loaded.lastPaymentDate || loaded.issuedAt || todayISO(),
        loaded.paymentMethod || 'Transferencia'
      )
    : [];

  return {
    ...createFreshReceiptDraft(),
    ...loaded,
    items:
      Array.isArray(loaded.items) && loaded.items.length > 0
        ? loaded.items.map((item) => normalizeDeliverableItem(item))
        : [createEmptyDeliverable()],
    payments,
  };
}

function isReceiptDraftEmpty(draft: ReceiptDraft): boolean {
  return (
    !draft.savedId &&
    !draft.clientName &&
    !draft.company &&
    !draft.projectPeriod &&
    !draft.relatedQuoteNumber &&
    !draft.rawMessyText &&
    !draft.observations &&
    !draft.summaryParagraph &&
    draft.payments.length === 0 &&
    draft.items.length === 1 &&
    !draft.items[0].serviceName &&
    !draft.items[0].description &&
    draft.items[0].unitPrice === null &&
    draft.items[0].subtotal === 0
  );
}

function computeTotalFromItems(items: DeliverableItem[]): number {
  return round2(items.reduce((sum, item) => sum + (Number(item.subtotal) || 0), 0));
}

function computePaidFromPayments(payments: PaymentInstallment[]): number {
  return round2(payments.reduce((sum, p) => sum + Math.max(0, Number(p.amount) || 0), 0));
}

function deriveStatusFromAmount(
  advance: number,
  total: number
): PaymentStatus {
  const cleanAdvance = round2(advance);
  const cleanTotal = round2(total);
  if (cleanAdvance <= 0) return 'Pendiente';
  if (cleanTotal > 0 && cleanAdvance >= cleanTotal) return 'Pagado';
  return 'Anticipo recibido';
}

function isDeliverablePriceValid(item: DeliverableItem): boolean {
  if (!item.serviceName.trim() && !item.description.trim()) return true;
  return item.unitPrice !== null && item.unitPrice > 0 && item.subtotal > 0;
}

function resolveReceiptPayments(r: ReceiptRecord): PaymentInstallment[] {
  if (Array.isArray(r.payments) && r.payments.length > 0) {
    return r.payments.filter((p) => (Number(p.amount) || 0) > 0);
  }
  if ((r.advancePaid || 0) > 0) {
    return [
      {
        id: 'legacy',
        date: r.lastPaymentDate || r.issuedAt,
        amount: r.advancePaid,
        method: r.paymentMethod || 'Transferencia',
      },
    ];
  }
  if (r.paymentStatus === 'Pagado' && r.total > 0) {
    return [
      {
        id: 'legacy-paid',
        date: r.lastPaymentDate || r.issuedAt,
        amount: r.total,
        method: r.paymentMethod || 'Transferencia',
      },
    ];
  }
  return [];
}

const PAYMENT_METHODS: PaymentMethod[] = ['Transferencia', 'Efectivo', 'Otro'];
const PAYMENT_STATUSES: PaymentStatus[] = [
  'Pagado',
  'Anticipo recibido',
  'Pendiente',
];

function getStatusBadgeClasses(status: PaymentStatus): string {
  if (status === 'Pagado') {
    return 'border-[#007491]/40 bg-[#007491]/10 text-[#007491]';
  }
  if (status === 'Anticipo recibido') {
    return 'border-[#d87043]/50 bg-[#d87043]/10 text-[#c25a2d]';
  }
  return 'border-[#b2b1b6] bg-white text-[#7a7f8a]';
}

export const ReceiptsTab: React.FC<ReceiptsTabProps> = ({
  settings,
  clients,
  quotes,
  receipts,
  prefillQuote,
  onConsumePrefill,
  onSaveAndDownloadReceipt,
  onUpdateReceiptStatus,
  onDeleteReceipt,
  onShowToast,
}) => {
  const [draft, setDraft] = useState<ReceiptDraft>(() =>
    loadNormalizedReceiptDraft()
  );

  const [showAiParser, setShowAiParser] = useState(false);
  const [parseLoading, setParseLoading] = useState(false);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [submittedValidation, setSubmittedValidation] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<ReceiptFieldErrors>({
    lineServiceNames: {},
    linePrices: {},
  });
  const [aiErrorMsg, setAiErrorMsg] = useState<string | null>(null);
  const [summaryAiError, setSummaryAiError] = useState<string | null>(null);

  const [pendingAiItems, setPendingAiItems] = useState<DeliverableItem[] | null>(
    null
  );
  const [pendingPrefillQuote, setPendingPrefillQuote] =
    useState<QuoteRecord | null>(null);

  const [payDateModalTarget, setPayDateModalTarget] = useState<{
    receipt: ReceiptRecord;
    date: string;
  } | null>(null);

  const [filterClient, setFilterClient] = useState('');
  const [filterMonth, setFilterMonth] = useState('');
  const [filterStatus, setFilterStatus] = useState<string>('Todos');
  const [deleteTarget, setDeleteTarget] = useState<ReceiptRecord | null>(null);

  const draftRef = useRef(draft);
  draftRef.current = draft;

  useEffect(() => {
    if (isReceiptDraftEmpty(draft)) {
      clearDraft('receipt');
    } else {
      saveDraft('receipt', draft);
    }
  }, [draft]);

  const isSavedMode = Boolean(draft.savedId && draft.savedNumber);
  const nextReceiptNumber = formatDocumentNumber(settings.receiptNextNumber);
  const displayNumber = draft.savedNumber ?? nextReceiptNumber;

  const updateDraft = (patch: Partial<ReceiptDraft>) => {
    setDraft((prev) => ({
      ...prev,
      ...patch,
      isDirty: prev.savedId ? true : prev.isDirty,
    }));
  };

  const applyPrefillQuote = useCallback(
    (q: QuoteRecord) => {
      setDraft({
        savedId: null,
        savedNumber: null,
        isDirty: false,
        issuedAt: todayISO(),
        clientName: q.clientName,
        company: q.company,
        projectPeriod:
          q.projectName || `Servicios según cotización ${q.number}`,
        relatedQuoteNumber: q.number,
        items: q.items.map((qItem) => {
          const isSpecialPct = Boolean(
            qItem.isAdManagement || qItem.isPercentageMode
          );
          const qty = isSpecialPct ? 1 : Math.max(1, qItem.quantity);
          const rawUnit = isSpecialPct
            ? qItem.subtotal
            : (qItem.unitPrice ?? 0);
          const unitPrice = rawUnit > 0 ? rawUnit : null;
          const sub = unitPrice !== null ? round2(qty * unitPrice) : 0;
          const serviceName = qItem.serviceName || qItem.description || '';
          const description = qItem.serviceName ? qItem.description || '' : '';
          return {
            id: createId('deliv'),
            serviceName,
            description,
            quantity: qty,
            unitPrice,
            subtotal: sub,
            deliveryDate: todayISO(),
            platformFormat: '',
            deliveryLink: '',
          };
        }),
        rawMessyText: '',
        payments: [],
        observations: '',
        summaryParagraph: '',
      });
      setFieldErrors({ lineServiceNames: {}, linePrices: {} });
      setSubmittedValidation(false);
      setAiErrorMsg(null);
      setSummaryAiError(null);
      onShowToast(
        `Datos cargados desde la cotización ${q.number}`,
        'info'
      );
    },
    [onShowToast]
  );

  useEffect(() => {
    if (!prefillQuote) return;
    const currentDraft = draftRef.current;
    const hasUnfinishedDraft =
      (!currentDraft.savedId && !isReceiptDraftEmpty(currentDraft)) ||
      currentDraft.isDirty;

    if (hasUnfinishedDraft) {
      setPendingPrefillQuote(prefillQuote);
      onConsumePrefill();
      return;
    }

    applyPrefillQuote(prefillQuote);
    onConsumePrefill();
  }, [prefillQuote, onConsumePrefill, applyPrefillQuote]);

  const total = useMemo(() => computeTotalFromItems(draft.items), [draft.items]);

  const advancePaid = useMemo(
    () => computePaidFromPayments(draft.payments),
    [draft.payments]
  );

  const isOverpaid = useMemo(
    () => advancePaid > total && advancePaid > 0,
    [advancePaid, total]
  );

  const balanceDue = useMemo(
    () => Math.max(0, round2(total - advancePaid)),
    [total, advancePaid]
  );

  const paymentStatus = useMemo<PaymentStatus>(
    () => deriveStatusFromAmount(advancePaid, total),
    [advancePaid, total]
  );

  const validDeliverablesCount = useMemo(
    () =>
      draft.items.filter(
        (i) => i.serviceName.trim().length > 0 || i.description.trim().length > 0
      ).length,
    [draft.items]
  );

  const availableMonths = useMemo(() => {
    const months = new Set<string>();
    months.add(todayISO().slice(0, 7));
    receipts.forEach((r) => {
      if (r.issuedAt && r.issuedAt.length >= 7) {
        months.add(r.issuedAt.slice(0, 7));
      }
      if (r.lastPaymentDate && r.lastPaymentDate.length >= 7) {
        months.add(r.lastPaymentDate.slice(0, 7));
      }
      resolveReceiptPayments(r).forEach((p) => {
        if (p.date && p.date.length >= 7) {
          months.add(p.date.slice(0, 7));
        }
      });
    });
    return Array.from(months).sort().reverse();
  }, [receipts]);

  const filteredReceipts = useMemo(() => {
    return receipts.filter((r) => {
      if (
        filterClient.trim() &&
        !r.clientName
          .toLowerCase()
          .includes(filterClient.trim().toLowerCase()) &&
        !r.company.toLowerCase().includes(filterClient.trim().toLowerCase())
      ) {
        return false;
      }
      if (filterMonth && !r.issuedAt.startsWith(filterMonth)) {
        return false;
      }
      if (filterStatus !== 'Todos' && r.paymentStatus !== filterStatus) {
        return false;
      }
      return true;
    });
  }, [receipts, filterClient, filterMonth, filterStatus]);

  const summaryMetrics = useMemo(() => {
    const targetMonth = filterMonth || todayISO().slice(0, 7);
    const monthReceipts = receipts.filter((r) =>
      r.issuedAt.startsWith(targetMonth)
    );
    const totalEntregadoMes = monthReceipts.reduce((s, r) => s + r.total, 0);

    const totalCobrado = receipts.reduce((s, r) => {
      if (
        filterClient.trim() &&
        !r.clientName
          .toLowerCase()
          .includes(filterClient.trim().toLowerCase()) &&
        !r.company.toLowerCase().includes(filterClient.trim().toLowerCase())
      ) {
        return s;
      }
      if (filterStatus !== 'Todos' && r.paymentStatus !== filterStatus) {
        return s;
      }
      const payments = resolveReceiptPayments(r);
      const matchingSum = payments.reduce((ps, p) => {
        if (filterMonth && !(p.date || r.issuedAt).startsWith(filterMonth)) {
          return ps;
        }
        return ps + (Number(p.amount) || 0);
      }, 0);
      return s + matchingSum;
    }, 0);

    const totalPendiente = filteredReceipts.reduce((s, r) => {
      if (r.paymentStatus === 'Pagado') return s;
      return s + r.balanceDue;
    }, 0);

    return {
      targetMonth,
      totalEntregadoMes: round2(totalEntregadoMes),
      totalCobrado: round2(totalCobrado),
      totalPendiente: round2(totalPendiente),
    };
  }, [receipts, filteredReceipts, filterMonth, filterClient, filterStatus]);

  const handleSelectClient = (val: string) => {
    const match = clients.find(
      (c) => c.name.trim().toLowerCase() === val.trim().toLowerCase()
    );
    setDraft((prev) => ({
      ...prev,
      clientName: val,
      company: !prev.company && match?.company ? match.company : prev.company,
      isDirty: prev.savedId ? true : prev.isDirty,
    }));
    if (val.trim()) {
      setFieldErrors((prev) => ({ ...prev, clientName: undefined }));
    }
  };

  const handleSelectRelatedQuote = (quoteNum: string) => {
    const q = quotes.find((item) => item.number === quoteNum);
    setDraft((prev) => ({
      ...prev,
      relatedQuoteNumber: quoteNum,
      clientName: !prev.clientName && q ? q.clientName : prev.clientName,
      company: !prev.company && q?.company ? q.company : prev.company,
      isDirty: prev.savedId ? true : prev.isDirty,
    }));
  };

  const updateDeliverable = (
    id: string,
    patch: Partial<DeliverableItem>
  ) => {
    setDraft((prev) => {
      const nextItems = prev.items.map((row) => {
        if (row.id !== id) return row;
        const updated = { ...row, ...patch };
        const qty = Math.max(0, Number(updated.quantity) || 0);
        const unit =
          updated.unitPrice === null
            ? 0
            : Math.max(0, Number(updated.unitPrice) || 0);
        updated.subtotal = round2(qty * unit);
        return updated;
      });
      return {
        ...prev,
        items: nextItems,
        isDirty: prev.savedId ? true : prev.isDirty,
      };
    });

    setFieldErrors((prev) => {
      const nextPrices = { ...prev.linePrices };
      const nextServiceNames = { ...prev.lineServiceNames };
      delete nextPrices[id];
      delete nextServiceNames[id];
      return {
        ...prev,
        itemsGeneral: undefined,
        linePrices: nextPrices,
        lineServiceNames: nextServiceNames,
      };
    });
  };

  const handleAddDeliverable = () => {
    setDraft((prev) => ({
      ...prev,
      isDirty: prev.savedId ? true : prev.isDirty,
      items: [...prev.items, createEmptyDeliverable()],
    }));
  };

  const handleRemoveDeliverable = (id: string) => {
    setDraft((prev) => {
      const nextItems =
        prev.items.length > 1
          ? prev.items.filter((r) => r.id !== id)
          : prev.items;
      return {
        ...prev,
        items: nextItems,
        isDirty: prev.savedId ? true : prev.isDirty,
      };
    });
  };

  const handleAddPayment = () => {
    setDraft((prev) => ({
      ...prev,
      payments: [...prev.payments, createEmptyPayment(0)],
      isDirty: prev.savedId ? true : prev.isDirty,
    }));
    setFieldErrors((prev) => ({ ...prev, advancePaid: undefined }));
  };

  const handleUpdatePayment = (
    id: string,
    patch: Partial<PaymentInstallment>
  ) => {
    setDraft((prev) => ({
      ...prev,
      payments: prev.payments.map((p) =>
        p.id === id
          ? {
              ...p,
              ...patch,
              amount:
                patch.amount !== undefined
                  ? Math.max(0, Number(patch.amount) || 0)
                  : p.amount,
            }
          : p
      ),
      isDirty: prev.savedId ? true : prev.isDirty,
    }));
    setFieldErrors((prev) => ({ ...prev, advancePaid: undefined }));
  };

  const handleRemovePayment = (id: string) => {
    setDraft((prev) => ({
      ...prev,
      payments: prev.payments.filter((p) => p.id !== id),
      isDirty: prev.savedId ? true : prev.isDirty,
    }));
    setFieldErrors((prev) => ({ ...prev, advancePaid: undefined }));
  };

  const handlePaymentStatusChange = (status: PaymentStatus) => {
    setDraft((prev) => {
      const currentTotal = computeTotalFromItems(prev.items);
      const currentPaid = computePaidFromPayments(prev.payments);
      const remaining = Math.max(0, round2(currentTotal - currentPaid));

      if (status === 'Pagado') {
        if (remaining > 0) {
          return {
            ...prev,
            payments: [...prev.payments, createEmptyPayment(remaining)],
            isDirty: prev.savedId ? true : prev.isDirty,
          };
        }
        return prev;
      }

      if (status === 'Pendiente') {
        return {
          ...prev,
          payments: [],
          isDirty: prev.savedId ? true : prev.isDirty,
        };
      }

      // Anticipo recibido
      if (currentPaid === 0 || (currentTotal > 0 && currentPaid >= currentTotal)) {
        return {
          ...prev,
          payments: [createEmptyPayment(0)],
          isDirty: prev.savedId ? true : prev.isDirty,
        };
      }
      return prev;
    });
    setFieldErrors((prev) => ({ ...prev, advancePaid: undefined }));
  };

  const applyParsedItems = (
    parsedItems: DeliverableItem[],
    mode: 'replace' | 'append'
  ) => {
    setDraft((prev) => {
      const nextItems =
        mode === 'replace' ? parsedItems : [...prev.items, ...parsedItems];
      return {
        ...prev,
        items: nextItems,
        isDirty: prev.savedId ? true : prev.isDirty,
      };
    });
    setShowAiParser(false);
    setPendingAiItems(null);
    onShowToast(
      mode === 'replace'
        ? 'Entregables ordenados. Escribe el precio de cada línea'
        : 'Entregables agregados al final. Escribe los precios',
      'info'
    );
  };

  const handleParseMessyTextAI = async () => {
    setAiErrorMsg(null);
    if (!draft.rawMessyText.trim()) {
      setAiErrorMsg(
        'Pega o escribe primero el listado de entregables antes de ordenar.'
      );
      return;
    }

    setParseLoading(true);
    try {
      const parsedItems = await parseDeliverablesWithAI({
        rawText: draft.rawMessyText.trim(),
        defaultDate: draft.issuedAt || todayISO(),
        voicePerson: settings.aiVoicePerson,
        clientAddress: settings.aiClientAddress,
      });
      if (parsedItems.length === 0) {
        setAiErrorMsg(
          'No se identificaron entregables claros en el texto. Intenta detallarlos un poco más.'
        );
        return;
      }

      const newRows: DeliverableItem[] = parsedItems.map((p) => ({
        id: createId('deliv'),
        serviceName: p.serviceName || p.description,
        description: p.serviceName ? p.description : '',
        quantity: p.quantity,
        unitPrice: null,
        subtotal: 0,
        deliveryDate: p.deliveryDate,
        platformFormat: p.platformFormat,
        deliveryLink: p.deliveryLink || '',
      }));

      const hasExistingContent = draft.items.some(
        (i) =>
          i.serviceName.trim().length > 0 ||
          i.description.trim().length > 0 ||
          (i.unitPrice !== null && i.unitPrice > 0)
      );

      if (hasExistingContent) {
        setPendingAiItems(newRows);
      } else {
        applyParsedItems(newRows, 'replace');
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'No se pudo ordenar la lista de entregables con IA.';
      setAiErrorMsg(msg);
      onShowToast(msg, 'error');
    } finally {
      setParseLoading(false);
    }
  };

  const handleGenerateSummaryAI = async () => {
    setSummaryAiError(null);
    const validItems = draft.items.filter(
      (i) => i.serviceName.trim().length > 0 || i.description.trim().length > 0
    );
    if (!draft.clientName.trim()) {
      setFieldErrors((prev) => ({
        ...prev,
        clientName: 'Escribe el nombre del cliente',
      }));
      onShowToast('Escribe el nombre del cliente en el paso 1', 'error');
      return;
    }
    if (validItems.length === 0) {
      setFieldErrors((prev) => ({
        ...prev,
        itemsGeneral: 'Agrega al menos un entregable con nombre o descripción',
      }));
      onShowToast('Agrega al menos un entregable en el paso 2', 'error');
      return;
    }

    setSummaryLoading(true);
    try {
      const text = await generateReceiptSummaryWithAI({
        clientName: draft.clientName.trim(),
        company: draft.company.trim(),
        projectPeriod: draft.projectPeriod.trim() || 'Servicios entregados',
        items: validItems.map((i) => ({
          serviceName: i.serviceName,
          description: i.description,
          quantity: i.quantity,
          platformFormat: i.platformFormat,
          deliveryDate: i.deliveryDate,
          subtotal: i.subtotal,
        })),
        senderName: settings.name,
        senderBrand: settings.brand,
        voicePerson: settings.aiVoicePerson,
        clientAddress: settings.aiClientAddress,
      });
      updateDraft({ summaryParagraph: text });
      onShowToast('Resumen redactado con IA');
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'No se pudo redactar el resumen con IA';
      setSummaryAiError(msg);
      onShowToast(msg, 'error');
    } finally {
      setSummaryLoading(false);
    }
  };

  const handleResetForm = () => {
    clearDraft('receipt');
    setDraft(createFreshReceiptDraft());
    setShowAiParser(false);
    setPendingAiItems(null);
    setFieldErrors({ lineServiceNames: {}, linePrices: {} });
    setSubmittedValidation(false);
    setAiErrorMsg(null);
    setSummaryAiError(null);
  };

  const validateBeforeDownload = (): boolean => {
    setSubmittedValidation(true);
    const nextErrors: ReceiptFieldErrors = {
      lineServiceNames: {},
      linePrices: {},
    };
    let valid = true;

    if (!draft.clientName.trim()) {
      nextErrors.clientName = 'Escribe el nombre del cliente';
      valid = false;
    }

    if (!draft.projectPeriod.trim()) {
      nextErrors.projectPeriod = 'Escribe el proyecto o periodo';
      valid = false;
    }

    const activeRows = draft.items.filter(
      (i) =>
        i.serviceName.trim().length > 0 ||
        i.description.trim().length > 0 ||
        (i.unitPrice ?? 0) > 0
    );

    if (activeRows.length === 0) {
      nextErrors.itemsGeneral = 'Agrega al menos un entregable antes de descargar';
      if (draft.items[0]) {
        nextErrors.lineServiceNames[draft.items[0].id] =
          'Escribe el nombre del servicio';
        nextErrors.linePrices[draft.items[0].id] = 'Escribe el precio';
      }
      valid = false;
    } else {
      activeRows.forEach((row) => {
        if (!row.serviceName.trim() && !row.description.trim()) {
          nextErrors.lineServiceNames[row.id] = 'Escribe el nombre del servicio';
          valid = false;
        }
        if (!isDeliverablePriceValid(row)) {
          nextErrors.linePrices[row.id] = 'Escribe el precio';
          valid = false;
        }
      });
    }

    if (isOverpaid) {
      nextErrors.advancePaid = 'El monto recibido supera el total';
      valid = false;
    }

    setFieldErrors(nextErrors);
    return valid;
  };

  const handlePrimaryPDFAction = async () => {
    if (!validateBeforeDownload()) {
      onShowToast('Revisa los campos marcados en naranja', 'error');
      return;
    }

    const validItems = draft.items
      .filter(
        (i) => i.serviceName.trim().length > 0 || i.description.trim().length > 0
      )
      .map((i) => ({
        ...i,
        serviceName: i.serviceName.trim() || i.description.trim(),
        description: i.serviceName.trim() ? i.description.trim() : '',
        unitPrice: i.unitPrice ?? 0,
      }));

    const cleanPayments = draft.payments
      .filter((p) => (Number(p.amount) || 0) > 0)
      .map((p) => ({
        ...p,
        date: p.date || todayISO(),
        amount: round2(p.amount),
      }));

    const cleanAdvance = computePaidFromPayments(cleanPayments);
    const effectiveStatus = deriveStatusFromAmount(cleanAdvance, total);
    const effectivePayDate =
      cleanPayments.length > 0
        ? cleanPayments
            .map((p) => p.date)
            .filter(Boolean)
            .sort()
            .pop() || todayISO()
        : '';
    const lastMethod =
      cleanPayments.length > 0
        ? cleanPayments[cleanPayments.length - 1].method
        : 'Transferencia';

    const isUpdate = Boolean(draft.savedId && draft.savedNumber);

    const receipt: ReceiptRecord = {
      id: draft.savedId ?? createId('cmp'),
      number: draft.savedNumber ?? nextReceiptNumber,
      issuedAt: draft.issuedAt || todayISO(),
      clientName: draft.clientName.trim(),
      company: draft.company.trim(),
      projectPeriod: draft.projectPeriod.trim(),
      relatedQuoteNumber: draft.relatedQuoteNumber.trim(),
      items: validItems,
      summaryParagraph: draft.summaryParagraph.trim(),
      observations: draft.observations.trim(),
      total,
      advancePaid: cleanAdvance,
      balanceDue: Math.max(0, round2(total - cleanAdvance)),
      paymentMethod: lastMethod,
      paymentStatus: effectiveStatus,
      lastPaymentDate: effectivePayDate,
      payments: cleanPayments,
    };

    setPdfLoading(true);
    try {
      await generateReceiptPDF(receipt, settings);

      if (!isUpdate) {
        onSaveAndDownloadReceipt(receipt, false);
        setDraft((prev) => ({
          ...prev,
          savedId: receipt.id,
          savedNumber: receipt.number,
          isDirty: false,
          items: validItems,
          payments: cleanPayments,
        }));
        onShowToast(`Comprobante ${receipt.number} guardado y descargado`);
      } else if (draft.isDirty) {
        onSaveAndDownloadReceipt(receipt, true);
        setDraft((prev) => ({
          ...prev,
          isDirty: false,
          items: validItems,
          payments: cleanPayments,
        }));
        onShowToast(`Cambios guardados en comprobante ${receipt.number}`);
      } else {
        onShowToast(`PDF ${receipt.number} descargado de nuevo`);
      }
    } catch {
      onShowToast('No se pudo generar el PDF del comprobante', 'error');
    } finally {
      setPdfLoading(false);
    }
  };

  const handleEditFromHistory = (r: ReceiptRecord) => {
    const normalizedItems = r.items.map((item) => normalizeDeliverableItem(item));
    const normalizedPayments = normalizePaymentInstallments(
      r.payments,
      r.advancePaid,
      r.lastPaymentDate || r.issuedAt,
      r.paymentMethod
    );
    setDraft({
      savedId: r.id,
      savedNumber: r.number,
      isDirty: false,
      issuedAt: r.issuedAt,
      clientName: r.clientName,
      company: r.company,
      projectPeriod: r.projectPeriod,
      relatedQuoteNumber: r.relatedQuoteNumber,
      items:
        normalizedItems.length > 0
          ? normalizedItems
          : [createEmptyDeliverable()],
      rawMessyText: '',
      payments: normalizedPayments,
      observations: r.observations,
      summaryParagraph: r.summaryParagraph,
    });
    setShowAiParser(false);
    setFieldErrors({ lineServiceNames: {}, linePrices: {} });
    setSubmittedValidation(false);
    onShowToast(`Editando comprobante ${r.number}`, 'info');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleHistoryStatusChange = (
    r: ReceiptRecord,
    nextStatus: PaymentStatus
  ) => {
    if (nextStatus === 'Pagado' && r.paymentStatus !== 'Pagado') {
      setPayDateModalTarget({
        receipt: r,
        date: todayISO(),
      });
      return;
    }

    if (nextStatus === 'Pendiente') {
      onUpdateReceiptStatus(r.id, 'Pendiente', 0, '', []);
      onShowToast(`Estado de ${r.number}: Pendiente`, 'info');
      if (draft.savedId === r.id) {
        setDraft((prev) => ({ ...prev, payments: [] }));
      }
      return;
    }

    const existingPayments = resolveReceiptPayments(r);
    const existingPaid = round2(
      existingPayments.reduce((s, p) => s + (Number(p.amount) || 0), 0)
    );
    const nextPayDate =
      existingPayments
        .map((p) => p.date)
        .filter(Boolean)
        .sort()
        .pop() || r.lastPaymentDate || '';

    onUpdateReceiptStatus(
      r.id,
      nextStatus,
      existingPaid,
      nextPayDate,
      existingPayments
    );
    onShowToast(`Estado de ${r.number}: ${nextStatus}`, 'info');

    if (draft.savedId === r.id) {
      setDraft((prev) => ({ ...prev, payments: existingPayments }));
    }
  };

  const handleConfirmPayDateModal = () => {
    if (!payDateModalTarget) return;
    const { receipt, date } = payDateModalTarget;
    const cleanDate = date || todayISO();

    const existingPayments = normalizePaymentInstallments(
      receipt.payments,
      receipt.advancePaid,
      receipt.lastPaymentDate || receipt.issuedAt,
      receipt.paymentMethod
    ).filter((p) => p.amount > 0);

    const existingPaid = round2(
      existingPayments.reduce((s, p) => s + p.amount, 0)
    );
    const remaining = Math.max(0, round2(receipt.total - existingPaid));

    const nextPayments: PaymentInstallment[] =
      remaining > 0
        ? [
            ...existingPayments,
            {
              id: createId('pay'),
              date: cleanDate,
              amount: remaining,
              method: receipt.paymentMethod || 'Transferencia',
            },
          ]
        : existingPayments;

    const totalPaidAfter = round2(
      nextPayments.reduce((s, p) => s + p.amount, 0)
    );

    onUpdateReceiptStatus(
      receipt.id,
      'Pagado',
      Math.max(receipt.total, totalPaidAfter),
      cleanDate,
      nextPayments
    );

    if (draft.savedId === receipt.id) {
      setDraft((prev) => ({
        ...prev,
        payments: nextPayments,
      }));
    }
    onShowToast(`Pago registrado en comprobante ${receipt.number}`);
    setPayDateModalTarget(null);
  };

  const primaryButtonLabel = pdfLoading
    ? 'Generando PDF...'
    : !isSavedMode
    ? 'Descargar PDF'
    : draft.isDirty
    ? 'Guardar cambios y descargar'
    : 'Descargar de nuevo';

  return (
    <div className="space-y-12">
      {/* Encabezado de estado del documento + Layout con panel lateral fijo */}
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-8">
          {/* Barra superior del número */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#b2b1b6] bg-[#eae5e0] px-5 py-4">
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="text-xs font-bold uppercase tracking-wide text-[#7a7f8a]">
                  {isSavedMode
                    ? 'Comprobante guardado'
                    : 'Nuevo comprobante de entrega'}
                </span>
                {isSavedMode && (
                  <span className="rounded border border-[#007491]/40 bg-white px-2.5 py-0.5 text-xs font-bold text-[#007491]">
                    Guardado como {draft.savedNumber}
                  </span>
                )}
              </div>
              <p className="mt-1 text-2xl font-bold text-[#000a29] tabular-nums">
                {displayNumber}
              </p>
            </div>
            <div className="text-right text-xs text-[#7a7f8a]">
              <p>Emisión: {formatDateSlash(draft.issuedAt || todayISO())}</p>
              <p>Constancia de entrega (no es factura fiscal)</p>
            </div>
          </div>

          {/* PASO 1: Cliente y proyecto */}
          <section className="rounded-xl border border-[#b2b1b6] bg-white p-5 sm:p-7">
            <div className="flex items-center gap-3 border-b border-[#eae5e0] pb-4">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#000a29] text-xs font-bold text-white">
                1
              </span>
              <div>
                <h2 className="text-base font-bold text-[#000a29] sm:text-lg">
                  Cliente y proyecto
                </h2>
                <p className="text-xs text-[#7a7f8a]">
                  Los campos con punto naranja son obligatorios.
                </p>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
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
                  list="saved-clients-receipt"
                  value={draft.clientName}
                  onChange={(e) => handleSelectClient(e.target.value)}
                  placeholder="Ej. María José Alvarado"
                  className={`w-full rounded-lg border bg-white px-3.5 py-2.5 text-sm text-[#3b404c] placeholder:text-[#7a7f8a]/70 focus:outline-none ${
                    fieldErrors.clientName
                      ? 'border-[#d87043] ring-1 ring-[#d87043]/30'
                      : 'border-[#b2b1b6] focus:border-[#007491]'
                  }`}
                />
                {fieldErrors.clientName && (
                  <p className="mt-1 text-xs font-semibold text-[#d87043]">
                    {fieldErrors.clientName}
                  </p>
                )}
                <datalist id="saved-clients-receipt">
                  {clients.map((c) => (
                    <option key={c.id} value={c.name} />
                  ))}
                </datalist>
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
                  Fecha de emisión
                </label>
                <input
                  type="date"
                  value={draft.issuedAt}
                  onChange={(e) => updateDraft({ issuedAt: e.target.value })}
                  className="w-full rounded-lg border border-[#b2b1b6] bg-white px-3.5 py-2.5 text-sm text-[#3b404c] tabular-nums focus:border-[#007491] focus:outline-none"
                />
              </div>

              <div className="md:col-span-2">
                <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[#3b404c]">
                  <span
                    className="inline-block h-2 w-2 rounded-full bg-[#d87043]"
                    aria-hidden="true"
                  />
                  Proyecto o periodo
                </label>
                <input
                  type="text"
                  value={draft.projectPeriod}
                  onChange={(e) => {
                    updateDraft({ projectPeriod: e.target.value });
                    if (e.target.value.trim()) {
                      setFieldErrors((prev) => ({
                        ...prev,
                        projectPeriod: undefined,
                      }));
                    }
                  }}
                  placeholder="Ej. Gestión de contenido · Noviembre 2026"
                  className={`w-full rounded-lg border bg-white px-3.5 py-2.5 text-sm text-[#3b404c] placeholder:text-[#7a7f8a]/70 focus:outline-none ${
                    fieldErrors.projectPeriod
                      ? 'border-[#d87043] ring-1 ring-[#d87043]/30'
                      : 'border-[#b2b1b6] focus:border-[#007491]'
                  }`}
                />
                {fieldErrors.projectPeriod && (
                  <p className="mt-1 text-xs font-semibold text-[#d87043]">
                    {fieldErrors.projectPeriod}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#3b404c]">
                  Cotización relacionada (opcional)
                </label>
                <select
                  value={draft.relatedQuoteNumber}
                  onChange={(e) => handleSelectRelatedQuote(e.target.value)}
                  className="w-full rounded-lg border border-[#b2b1b6] bg-white px-3.5 py-2.5 text-sm text-[#3b404c] focus:border-[#007491] focus:outline-none"
                >
                  <option value="">Ninguna</option>
                  {quotes.map((q) => (
                    <option key={q.id} value={q.number}>
                      {q.number} · {q.clientName}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </section>

          {/* PASO 2: Entregables */}
          <section className="rounded-xl border border-[#b2b1b6] bg-white p-5 sm:p-7">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#eae5e0] pb-4">
              <div className="flex items-center gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#000a29] text-xs font-bold text-white">
                  2
                </span>
                <div>
                  <h2 className="text-base font-bold text-[#000a29] sm:text-lg">
                    Entregables
                  </h2>
                  <p className="text-xs text-[#7a7f8a]">
                    Servicio, detalle, cantidad y precio unitario manual de cada entrega.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setShowAiParser((v) => !v)}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#007491] bg-white px-4 py-2 text-xs font-semibold text-[#007491] transition-colors hover:bg-[#007491] hover:text-white whitespace-nowrap shrink-0"
                >
                  <Wand2 className="h-4 w-4" />
                  Ordenar con IA
                </button>
                <button
                  type="button"
                  onClick={handleAddDeliverable}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#000a29] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#007491] whitespace-nowrap shrink-0"
                >
                  <Plus className="h-4 w-4" />
                  Agregar entregable
                </button>
              </div>
            </div>

            {showAiParser && (
              <div className="mt-5 rounded-xl border border-[#007491] bg-[#eae5e0]/50 p-4 sm:p-5">
                <label className="mb-1.5 block text-xs font-bold text-[#000a29]">
                  Pega aquí el detalle desordenado de lo que hiciste en el periodo
                </label>
                <textarea
                  rows={3}
                  value={draft.rawMessyText}
                  onChange={(e) => {
                    setDraft((prev) => ({
                      ...prev,
                      rawMessyText: e.target.value,
                    }));
                    setAiErrorMsg(null);
                  }}
                  placeholder="Ej. Hice 4 reels para Instagram, animación de logo y cobertura del evento del sábado."
                  className="w-full rounded-lg border border-[#b2b1b6] bg-white px-3.5 py-2.5 text-sm text-[#3b404c] placeholder:text-[#7a7f8a]/70 focus:border-[#007491] focus:outline-none"
                />
                {aiErrorMsg && (
                  <p className="mt-2 rounded-lg border border-[#d87043] border-l-4 bg-[#d87043]/10 px-3.5 py-2 text-xs font-semibold text-[#c25a2d]">
                    {aiErrorMsg}
                  </p>
                )}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-[#7a7f8a]">
                    La IA ordenará servicio, detalle, cantidad, fecha y formato; luego tú escribes cada precio.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAiParser(false)}
                      className="inline-flex min-h-[44px] items-center rounded-lg border border-[#b2b1b6] bg-white px-4 py-2 text-xs font-semibold text-[#3b404c] hover:bg-[#eae5e0]"
                    >
                      Cerrar
                    </button>
                    <button
                      type="button"
                      onClick={handleParseMessyTextAI}
                      disabled={parseLoading}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#007491] px-4 py-2 text-xs font-semibold text-white hover:bg-[#000a29] disabled:opacity-60"
                    >
                      <Sparkles className="h-4 w-4" />
                      {parseLoading ? 'Pensando…' : 'Convertir en filas'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {fieldErrors.itemsGeneral && (
              <p className="mt-4 text-xs font-semibold text-[#d87043]">
                {fieldErrors.itemsGeneral}
              </p>
            )}

            <div className="mt-5 space-y-4">
              {draft.items.map((item, idx) => {
                const priceErr = fieldErrors.linePrices[item.id];
                const svcErr = fieldErrors.lineServiceNames[item.id];
                const hasRowError = Boolean(
                  priceErr ||
                    svcErr ||
                    (submittedValidation && !isDeliverablePriceValid(item))
                );

                return (
                  <div
                    key={item.id}
                    className={`rounded-xl border bg-white p-4 sm:p-5 transition-colors ${
                      hasRowError
                        ? 'border-[#d87043] ring-1 ring-[#d87043]/30'
                        : 'border-[#b2b1b6]'
                    }`}
                  >
                    <div className="mb-3 flex items-center justify-between border-b border-[#eae5e0] pb-2.5">
                      <span className="text-xs font-bold uppercase tracking-wide text-[#7a7f8a]">
                        Entregable {idx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveDeliverable(item.id)}
                        disabled={draft.items.length === 1}
                        title="Quitar entregable"
                        className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-[#7a7f8a] transition-colors hover:bg-[#eae5e0] hover:text-[#d87043] disabled:opacity-30"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
                      <div className="md:col-span-5">
                        <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-[#3b404c]">
                          <span
                            className="inline-block h-2 w-2 rounded-full bg-[#d87043]"
                            aria-hidden="true"
                          />
                          Servicio / Entregable
                        </label>
                        <input
                          type="text"
                          value={item.serviceName}
                          onChange={(e) =>
                            updateDeliverable(item.id, {
                              serviceName: e.target.value,
                            })
                          }
                          placeholder="Ej. Gestión de pauta digital"
                          className={`w-full rounded-lg border bg-white px-3 py-2 text-sm font-semibold text-[#000a29] focus:outline-none ${
                            svcErr
                              ? 'border-[#d87043]'
                              : 'border-[#b2b1b6] focus:border-[#007491]'
                          }`}
                        />
                        {svcErr && (
                          <p className="mt-1 text-xs font-semibold text-[#d87043]">
                            {svcErr}
                          </p>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-3 md:col-span-4">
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
                              updateDeliverable(item.id, {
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
                            value={item.unitPrice === null ? '' : item.unitPrice}
                            placeholder="0.00"
                            onChange={(e) =>
                              updateDeliverable(item.id, {
                                unitPrice:
                                  e.target.value === ''
                                    ? null
                                    : Number(e.target.value),
                              })
                            }
                            className={`w-full rounded-lg border bg-white px-3 py-2 text-sm text-[#3b404c] tabular-nums placeholder:text-[#7a7f8a]/60 focus:outline-none ${
                              priceErr
                                ? 'border-[#d87043]'
                                : 'border-[#b2b1b6] focus:border-[#007491]'
                            }`}
                          />
                          {priceErr && (
                            <p className="mt-1 text-xs font-semibold text-[#d87043]">
                              {priceErr}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="md:col-span-3">
                        <label className="mb-1 block text-xs font-semibold text-[#3b404c]">
                          Fecha entrega
                        </label>
                        <input
                          type="date"
                          value={item.deliveryDate}
                          onChange={(e) =>
                            updateDeliverable(item.id, {
                              deliveryDate: e.target.value,
                            })
                          }
                          className="w-full rounded-lg border border-[#b2b1b6] bg-white px-2.5 py-2 text-xs text-[#3b404c] tabular-nums focus:border-[#007491] focus:outline-none"
                        />
                      </div>

                      <div className="md:col-span-7">
                        <label className="mb-1 block text-xs font-semibold text-[#3b404c]">
                          Descripción o detalle
                        </label>
                        <input
                          type="text"
                          value={item.description}
                          onChange={(e) =>
                            updateDeliverable(item.id, {
                              description: e.target.value,
                            })
                          }
                          placeholder="Ej. Planificación, optimización y seguimiento de campañas..."
                          className="w-full rounded-lg border border-[#b2b1b6] bg-white px-3 py-2 text-sm text-[#3b404c] focus:border-[#007491] focus:outline-none"
                        />
                      </div>

                      <div className="md:col-span-5">
                        <label className="mb-1 block text-xs font-semibold text-[#3b404c]">
                          Formato o plataforma
                        </label>
                        <input
                          type="text"
                          value={item.platformFormat}
                          onChange={(e) =>
                            updateDeliverable(item.id, {
                              platformFormat: e.target.value,
                            })
                          }
                          placeholder="Ej. Reel 9:16 · Instagram"
                          className="w-full rounded-lg border border-[#b2b1b6] bg-white px-3 py-2 text-sm text-[#3b404c] focus:border-[#007491] focus:outline-none"
                        />
                      </div>

                      <div className="flex flex-wrap items-end justify-between gap-3 md:col-span-12">
                        <div className="min-w-[200px] flex-1">
                          <label className="mb-1 block text-xs font-semibold text-[#7a7f8a]">
                            Enlace de entrega opcional (Drive, WeTransfer)
                          </label>
                          <input
                            type="url"
                            value={item.deliveryLink}
                            onChange={(e) =>
                              updateDeliverable(item.id, {
                                deliveryLink: e.target.value,
                              })
                            }
                            placeholder="https://drive.google.com/..."
                            className="w-full rounded-lg border border-[#b2b1b6] bg-[#eae5e0]/40 px-3 py-2 text-xs text-[#3b404c] placeholder:text-[#7a7f8a]/70 focus:border-[#007491] focus:bg-white focus:outline-none"
                          />
                        </div>
                        <div className="rounded-lg bg-[#eae5e0]/70 px-3.5 py-2 text-right">
                          <span className="block text-[11px] font-semibold text-[#7a7f8a]">
                            Subtotal
                          </span>
                          <span className="text-sm font-bold text-[#000a29] tabular-nums">
                            {formatCurrency(item.subtotal, settings.currency)}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* PASO 3: Pago y PDF */}
          <section className="rounded-xl border border-[#b2b1b6] bg-white p-5 sm:p-7">
            <div className="flex items-center gap-3 border-b border-[#eae5e0] pb-4">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#000a29] text-xs font-bold text-white">
                3
              </span>
              <div>
                <h2 className="text-base font-bold text-[#000a29] sm:text-lg">
                  Pago y PDF
                </h2>
                <p className="text-xs text-[#7a7f8a]">
                  Resumen del trabajo, registro de abonos y descarga del comprobante oficial.
                </p>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="space-y-4 lg:col-span-5">
                <div>
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-[#3b404c]">
                      Resumen del trabajo realizado
                    </label>
                    <button
                      type="button"
                      onClick={handleGenerateSummaryAI}
                      disabled={summaryLoading}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#007491] bg-white px-3 py-1.5 text-xs font-semibold text-[#007491] transition-colors hover:bg-[#007491] hover:text-white disabled:opacity-60 whitespace-nowrap shrink-0"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      {summaryLoading ? 'Pensando…' : 'Redactar resumen con IA'}
                    </button>
                  </div>
                  <textarea
                    rows={4}
                    value={draft.summaryParagraph}
                    onChange={(e) => {
                      updateDraft({ summaryParagraph: e.target.value });
                      if (summaryAiError) setSummaryAiError(null);
                    }}
                    placeholder="Resumen breve del trabajo entregado en el periodo..."
                    className="w-full rounded-lg border border-[#b2b1b6] bg-white px-3.5 py-2.5 text-sm leading-relaxed text-[#3b404c] placeholder:text-[#7a7f8a]/70 focus:border-[#007491] focus:outline-none"
                  />
                  {summaryAiError && (
                    <p className="mt-2 rounded-lg border border-[#d87043] border-l-4 bg-[#d87043]/10 px-3.5 py-2 text-xs font-semibold text-[#c25a2d]">
                      {summaryAiError}
                    </p>
                  )}
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#3b404c]">
                    Observaciones o avisos (aparecen en caja crema en el PDF)
                  </label>
                  <textarea
                    rows={3}
                    value={draft.observations}
                    onChange={(e) =>
                      updateDraft({ observations: e.target.value })
                    }
                    placeholder="Ej. Revisiones aplicadas según comentarios del cliente, material bruto respaldado por 30 días."
                    className="w-full rounded-lg border border-[#b2b1b6] bg-white px-3.5 py-2.5 text-sm text-[#3b404c] placeholder:text-[#7a7f8a]/70 focus:border-[#007491] focus:outline-none"
                  />
                </div>
              </div>

              <div className="rounded-xl border border-[#b2b1b6] bg-[#eae5e0]/50 p-5 lg:col-span-7">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#b2b1b6] pb-3">
                  <h3 className="text-sm font-bold text-[#000a29]">
                    Estado de pago y abonos
                  </h3>
                  <span
                    className={`rounded border px-2 py-0.5 text-[11px] font-bold ${getStatusBadgeClasses(
                      paymentStatus
                    )}`}
                  >
                    {paymentStatus}
                  </span>
                </div>

                <div className="mt-4 space-y-4">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-[#3b404c]">Total entregado</span>
                    <span className="text-lg font-bold text-[#000a29] tabular-nums">
                      {formatCurrency(total, settings.currency)}
                    </span>
                  </div>

                  {/* Lista de abonos */}
                  <div>
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-[#3b404c]">
                        Abonos recibidos ({draft.payments.length})
                      </label>
                      <button
                        type="button"
                        onClick={handleAddPayment}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#007491] bg-white px-2.5 py-1 text-xs font-semibold text-[#007491] transition-colors hover:bg-[#007491] hover:text-white"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Agregar abono
                      </button>
                    </div>

                    {draft.payments.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-[#b2b1b6] bg-white/70 px-3 py-3 text-center text-xs text-[#7a7f8a]">
                        Sin abonos registrados todavía.
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {draft.payments.map((pay) => (
                          <div
                            key={pay.id}
                            className="rounded-lg border border-[#b2b1b6] bg-white p-3"
                          >
                            <div className="flex flex-wrap items-end gap-2">
                              <div className="min-w-[130px] flex-1">
                                <label className="mb-1 block text-[11px] font-semibold text-[#7a7f8a]">
                                  Fecha
                                </label>
                                <input
                                  type="date"
                                  aria-label="Fecha del abono"
                                  value={pay.date}
                                  onChange={(e) =>
                                    handleUpdatePayment(pay.id, {
                                      date: e.target.value,
                                    })
                                  }
                                  className="w-full rounded border border-[#b2b1b6] bg-white px-2.5 py-1.5 text-xs text-[#3b404c] tabular-nums focus:border-[#007491] focus:outline-none"
                                />
                              </div>

                              <div className="min-w-[155px] flex-1">
                                <label className="mb-1 block text-[11px] font-semibold text-[#7a7f8a]">
                                  Método de pago
                                </label>
                                <select
                                  aria-label="Método del abono"
                                  value={pay.method}
                                  onChange={(e) =>
                                    handleUpdatePayment(pay.id, {
                                      method: e.target.value as PaymentMethod,
                                    })
                                  }
                                  className="w-full rounded border border-[#b2b1b6] bg-white px-2.5 py-1.5 text-xs text-[#3b404c] focus:border-[#007491] focus:outline-none"
                                >
                                  {PAYMENT_METHODS.map((m) => (
                                    <option key={m} value={m}>
                                      {m}
                                    </option>
                                  ))}
                                </select>
                              </div>

                              <button
                                type="button"
                                onClick={() => handleRemovePayment(pay.id)}
                                title="Quitar abono"
                                className="flex h-8 w-8 shrink-0 items-center justify-center rounded text-[#7a7f8a] hover:bg-[#eae5e0] hover:text-[#d87043]"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>

                            <div className="mt-2.5 flex items-end gap-2">
                              <div className="min-w-0 flex-1">
                                <label className="mb-1 block text-[11px] font-semibold text-[#3b404c]">
                                  Monto ({settings.currency})
                                </label>
                                <input
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  aria-label={`Monto del abono en ${settings.currency}`}
                                  value={pay.amount === 0 ? '' : pay.amount}
                                  placeholder={
                                    balanceDue > 0
                                      ? `Saldo: ${formatCurrency(
                                          balanceDue,
                                          settings.currency
                                        )}`
                                      : '0.00'
                                  }
                                  onChange={(e) =>
                                    handleUpdatePayment(pay.id, {
                                      amount:
                                        e.target.value === ''
                                          ? 0
                                          : Number(e.target.value),
                                    })
                                  }
                                  className="w-full rounded border border-[#b2b1b6] bg-white px-2.5 py-1.5 text-xs text-[#3b404c] tabular-nums placeholder:text-[#7a7f8a]/75 focus:border-[#007491] focus:outline-none"
                                />
                              </div>

                              {balanceDue > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleUpdatePayment(pay.id, {
                                      amount: round2(pay.amount + balanceDue),
                                    })
                                  }
                                  className="shrink-0 rounded border border-[#007491] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#007491] transition-colors hover:bg-[#007491] hover:text-white whitespace-nowrap"
                                >
                                  Pagar saldo
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {(isOverpaid || fieldErrors.advancePaid) && (
                      <p className="mt-1.5 text-xs font-semibold text-[#d87043]">
                        El monto recibido supera el total
                      </p>
                    )}
                  </div>

                  <div className="space-y-2 border-t border-[#b2b1b6] pt-3 text-sm">
                    <div className="flex items-center justify-between">
                      <span className="text-[#3b404c]">Total recibido</span>
                      <span className="font-bold text-[#007491] tabular-nums">
                        {formatCurrency(advancePaid, settings.currency)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[#3b404c]">
                        Saldo pendiente
                      </span>
                      <span className="text-lg font-bold text-[#000a29] tabular-nums">
                        {formatCurrency(balanceDue, settings.currency)}
                      </span>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#3b404c]">
                      Estado rápido
                    </label>
                    <select
                      value={paymentStatus}
                      onChange={(e) =>
                        handlePaymentStatusChange(
                          e.target.value as PaymentStatus
                        )
                      }
                      className="w-full rounded-lg border border-[#b2b1b6] bg-white px-3 py-2 text-sm text-[#3b404c] focus:border-[#007491] focus:outline-none"
                    >
                      {PAYMENT_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-end gap-3 border-t border-[#b2b1b6] pt-5">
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
                disabled={pdfLoading || isOverpaid}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#000a29] px-6 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#007491] disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <Download className="h-4 w-4" />
                {primaryButtonLabel}
              </button>
            </div>
          </section>
        </div>

        {/* Panel lateral fijo con resumen en vivo (desktop) */}
        <aside className="hidden lg:block lg:col-span-4 lg:sticky lg:top-6">
          <div className="rounded-xl border border-[#b2b1b6] bg-[#eae5e0] p-6">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wide text-[#007491]">
                Resumen en vivo
              </p>
              <span
                className={`rounded border px-2 py-0.5 text-[11px] font-bold ${getStatusBadgeClasses(
                  paymentStatus
                )}`}
              >
                {paymentStatus}
              </span>
            </div>
            <h3 className="mt-1 text-2xl font-bold text-[#000a29] tabular-nums">
              Comprobante {displayNumber}
            </h3>

            <dl className="mt-5 space-y-3 border-t border-[#b2b1b6] pt-4 text-sm">
              <div className="flex items-start justify-between gap-3">
                <dt className="text-xs font-semibold text-[#7a7f8a]">Cliente</dt>
                <dd className="text-right font-semibold text-[#000a29]">
                  {draft.clientName.trim() || 'Sin definir'}
                </dd>
              </div>
              {draft.projectPeriod.trim() && (
                <div className="flex items-start justify-between gap-3">
                  <dt className="text-xs font-semibold text-[#7a7f8a]">
                    Proyecto
                  </dt>
                  <dd className="text-right text-xs font-medium text-[#3b404c]">
                    {draft.projectPeriod.trim()}
                  </dd>
                </div>
              )}
              <div className="flex items-center justify-between gap-3">
                <dt className="text-xs font-semibold text-[#7a7f8a]">
                  Entregables
                </dt>
                <dd className="font-bold text-[#000a29] tabular-nums">
                  {validDeliverablesCount}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-xs font-semibold text-[#7a7f8a]">
                  Total recibido ({draft.payments.length})
                </dt>
                <dd className="font-semibold text-[#007491] tabular-nums">
                  {formatCurrency(advancePaid, settings.currency)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-xs font-semibold text-[#7a7f8a]">
                  Saldo pendiente
                </dt>
                <dd className="font-bold text-[#3b404c] tabular-nums">
                  {formatCurrency(balanceDue, settings.currency)}
                </dd>
              </div>
            </dl>

            <div className="mt-5 border-t border-[#b2b1b6] pt-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#7a7f8a]">
                Total entregado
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
                disabled={pdfLoading || isOverpaid}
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
                  Nuevo comprobante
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
              {displayNumber} · Saldo:{' '}
              {formatCurrency(balanceDue, settings.currency)}
            </p>
            <p className="text-lg font-bold text-[#000a29] tabular-nums">
              {formatCurrency(total, settings.currency)} {settings.currency}
            </p>
          </div>
          <button
            type="button"
            onClick={handlePrimaryPDFAction}
            disabled={pdfLoading || isOverpaid}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#000a29] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#007491] disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4" />
            {primaryButtonLabel}
          </button>
        </div>
      </div>

      {/* Resumen financiero y filtros del historial */}
      <section className="space-y-6 border-t border-[#b2b1b6] pt-8">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-[#b2b1b6] bg-[#eae5e0]/60 p-5">
            <p className="text-xs font-semibold text-[#7a7f8a]">
              Total entregado ({formatMonthYearSpanish(summaryMetrics.targetMonth)})
            </p>
            <p className="mt-1.5 text-2xl font-bold text-[#000a29] tabular-nums">
              {formatCurrency(
                summaryMetrics.totalEntregadoMes,
                settings.currency
              )}
            </p>
          </div>
          <div className="rounded-xl border border-[#b2b1b6] bg-[#eae5e0]/60 p-5">
            <p className="text-xs font-semibold text-[#7a7f8a]">
              {filterMonth
                ? `Total cobrado (${formatMonthYearSpanish(filterMonth)})`
                : 'Total cobrado (por fecha de abono)'}
            </p>
            <p className="mt-1.5 text-2xl font-bold text-[#007491] tabular-nums">
              {formatCurrency(summaryMetrics.totalCobrado, settings.currency)}
            </p>
          </div>
          <div className="rounded-xl border border-[#b2b1b6] bg-[#eae5e0]/60 p-5">
            <p className="text-xs font-semibold text-[#7a7f8a]">
              Total pendiente por cobrar
            </p>
            <p className="mt-1.5 text-2xl font-bold text-[#d87043] tabular-nums">
              {formatCurrency(summaryMetrics.totalPendiente, settings.currency)}
            </p>
          </div>
        </div>

        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <h3 className="text-lg font-bold text-[#000a29]">
              Historial de comprobantes
            </h3>
            <p className="text-xs text-[#7a7f8a]">
              {filteredReceipts.length}{' '}
              {filteredReceipts.length === 1
                ? 'comprobante mostrado'
                : 'comprobantes mostrados'}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <input
              type="text"
              value={filterClient}
              onChange={(e) => setFilterClient(e.target.value)}
              placeholder="Filtrar por cliente..."
              className="rounded-lg border border-[#b2b1b6] bg-white px-3 py-2 text-xs text-[#3b404c] placeholder:text-[#7a7f8a]/70 focus:border-[#007491] focus:outline-none"
            />
            <select
              value={filterMonth}
              onChange={(e) => setFilterMonth(e.target.value)}
              className="rounded-lg border border-[#b2b1b6] bg-white px-3 py-2 text-xs text-[#3b404c] focus:border-[#007491] focus:outline-none"
            >
              <option value="">Todos los meses</option>
              {availableMonths.map((m) => (
                <option key={m} value={m}>
                  {formatMonthYearSpanish(m)}
                </option>
              ))}
            </select>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="rounded-lg border border-[#b2b1b6] bg-white px-3 py-2 text-xs text-[#3b404c] focus:border-[#007491] focus:outline-none"
            >
              <option value="Todos">Todos los estados</option>
              {PAYMENT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        </div>

        {filteredReceipts.length === 0 ? (
          <div className="rounded-xl border border-[#b2b1b6] bg-[#eae5e0]/60 px-6 py-12 text-center">
            <p className="text-sm font-semibold text-[#3b404c]">
              {receipts.length === 0
                ? 'Aún no tienes comprobantes. Crea el primero ↑'
                : 'No hay comprobantes que coincidan con los filtros seleccionados.'}
            </p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-[#b2b1b6] bg-white">
            <div className="divide-y divide-[#b2b1b6]">
              {filteredReceipts.map((r) => (
                <div
                  key={r.id}
                  className="flex flex-col justify-between gap-4 p-4 transition-colors hover:bg-[#eae5e0]/35 lg:flex-row lg:items-center lg:px-6"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#7a7f8a]">
                      <span className="font-bold text-[#000a29] tabular-nums">
                        {r.number}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{formatDateSpanish(r.issuedAt)}</span>
                      {r.lastPaymentDate && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-[#007491]">
                            Pago: {formatDateShortNoDot(r.lastPaymentDate)}
                          </span>
                        </>
                      )}
                      {r.relatedQuoteNumber && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Ref. {r.relatedQuoteNumber}</span>
                        </>
                      )}
                      {r.items.some((i) => i.deliveryLink.trim()) && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-[#007491]">
                            <ExternalLink className="h-3 w-3" />
                            Con enlaces
                          </span>
                        </>
                      )}
                    </div>
                    <p className="mt-1 truncate text-base font-bold text-[#000a29]">
                      {r.clientName}
                      {r.company ? (
                        <span className="font-normal text-[#7a7f8a]">
                          {' '}
                          · {r.company}
                        </span>
                      ) : null}
                    </p>
                    <p className="text-xs text-[#3b404c]">{r.projectPeriod}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 lg:shrink-0">
                    <div className="mr-1 text-left lg:text-right">
                      <p className="text-sm font-bold text-[#000a29] tabular-nums">
                        {formatCurrency(r.total, settings.currency)}
                      </p>
                      <p className="text-xs text-[#7a7f8a] tabular-nums">
                        Saldo: {formatCurrency(r.balanceDue, settings.currency)}
                      </p>
                    </div>

                    <select
                      aria-label={`Estado de pago de ${r.number}`}
                      value={r.paymentStatus}
                      onChange={(e) =>
                        handleHistoryStatusChange(
                          r,
                          e.target.value as PaymentStatus
                        )
                      }
                      className={`min-h-[38px] rounded-lg border px-2.5 py-1 text-xs font-bold focus:outline-none ${getStatusBadgeClasses(
                        r.paymentStatus
                      )}`}
                    >
                      {PAYMENT_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      onClick={() => handleEditFromHistory(r)}
                      title="Editar comprobante"
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#b2b1b6] bg-white px-3 py-1.5 text-xs font-semibold text-[#3b404c] transition-colors hover:bg-[#eae5e0] whitespace-nowrap shrink-0"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Editar
                    </button>

                    <button
                      type="button"
                      onClick={() => generateReceiptPDF(r, settings)}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#b2b1b6] bg-white px-3 py-1.5 text-xs font-semibold text-[#007491] transition-colors hover:border-[#007491] hover:bg-[#007491] hover:text-white whitespace-nowrap shrink-0"
                    >
                      <Download className="h-3.5 w-3.5" />
                      PDF
                    </button>

                    <button
                      type="button"
                      onClick={() => setDeleteTarget(r)}
                      title="Eliminar comprobante"
                      className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg text-[#7a7f8a] transition-colors hover:bg-[#eae5e0] hover:text-[#d87043]"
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

      {/* Modal: Reemplazar o agregar entregables con IA */}
      {pendingAiItems && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ai-merge-modal-title"
        >
          <div className="w-full max-w-md rounded-xl border border-[#b2b1b6] bg-white p-6 shadow-xl">
            <h3
              id="ai-merge-modal-title"
              className="text-base font-bold text-[#000a29]"
            >
              Entregables detectados ({pendingAiItems.length})
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-[#3b404c]">
              ¿Reemplazar los entregables actuales o agregarlos al final?
            </p>
            <div className="mt-6 flex flex-wrap justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setPendingAiItems(null)}
                className="min-h-[44px] rounded-lg border border-[#b2b1b6] bg-white px-4 py-2 text-xs font-semibold text-[#3b404c] hover:bg-[#eae5e0]"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => applyParsedItems(pendingAiItems, 'replace')}
                className="min-h-[44px] rounded-lg border border-[#007491] bg-white px-4 py-2 text-xs font-semibold text-[#007491] hover:bg-[#007491] hover:text-white"
              >
                Reemplazar actuales
              </button>
              <button
                type="button"
                onClick={() => applyParsedItems(pendingAiItems, 'append')}
                className="min-h-[44px] rounded-lg bg-[#000a29] px-4 py-2 text-xs font-semibold text-white hover:bg-[#007491]"
              >
                Agregar al final
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Preguntar fecha de pago al marcar Pagado desde el historial */}
      {payDateModalTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pay-date-modal-title"
        >
          <div className="w-full max-w-sm rounded-xl border border-[#b2b1b6] bg-white p-6 shadow-xl">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#eae5e0] text-[#007491]">
                <Calendar className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3
                  id="pay-date-modal-title"
                  className="text-base font-bold text-[#000a29]"
                >
                  Fecha del pago
                </h3>
                <p className="mt-1 text-xs text-[#7a7f8a]">
                  Indica la fecha en que se pagó el comprobante{' '}
                  {payDateModalTarget.receipt.number}.
                </p>
              </div>
            </div>

            <div className="mt-4">
              <label className="mb-1.5 block text-xs font-semibold text-[#3b404c]">
                Fecha de pago
              </label>
              <input
                type="date"
                value={payDateModalTarget.date}
                onChange={(e) =>
                  setPayDateModalTarget((prev) =>
                    prev ? { ...prev, date: e.target.value } : null
                  )
                }
                className="w-full rounded-lg border border-[#b2b1b6] bg-white px-3 py-2 text-sm text-[#3b404c] tabular-nums focus:border-[#007491] focus:outline-none"
              />
            </div>

            <div className="mt-6 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setPayDateModalTarget(null)}
                className="min-h-[44px] rounded-lg border border-[#b2b1b6] bg-white px-4 py-2 text-xs font-semibold text-[#3b404c] hover:bg-[#eae5e0]"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmPayDateModal}
                className="min-h-[44px] rounded-lg bg-[#000a29] px-4 py-2 text-xs font-semibold text-white hover:bg-[#007491]"
              >
                Guardar pago
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(pendingPrefillQuote)}
        title="Reemplazar comprobante actual"
        message="Tienes un comprobante sin terminar. ¿Reemplazarlo?"
        confirmLabel="Reemplazar"
        onCancel={() => setPendingPrefillQuote(null)}
        onConfirm={() => {
          if (pendingPrefillQuote) {
            applyPrefillQuote(pendingPrefillQuote);
            setPendingPrefillQuote(null);
          }
        }}
      />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Eliminar comprobante"
        message={
          deleteTarget
            ? `¿Seguro que deseas eliminar el comprobante ${deleteTarget.number} de ${deleteTarget.clientName}?`
            : ''
        }
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            const deletedNum = deleteTarget.number;
            if (draft.savedId === deleteTarget.id) {
              clearDraft('receipt');
              setDraft(createFreshReceiptDraft());
            }
            onDeleteReceipt(deleteTarget.id);
            setDeleteTarget(null);
            onShowToast(`Comprobante ${deletedNum} eliminado`, 'info');
          }
        }}
      />
    </div>
  );
};
