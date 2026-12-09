import { DEFAULT_APP_STATE, DEFAULT_SETTINGS, EMPTY_BRIEFING_SECTIONS } from './defaults';
import {
  AppDataState,
  BriefingRecord,
  CatalogItem,
  ClientRecord,
  DeliverableItem,
  PaymentInstallment,
  PaymentMethod,
  QuoteLineItem,
  QuoteOptionalItem,
  QuoteRecord,
  ReceiptRecord,
  StudioSettings,
} from './types';

const STORAGE_KEY = 'estudio_ruben_data_v1';

export function normalizeDeliverableItem(
  raw: Partial<DeliverableItem> & { amount?: number }
): DeliverableItem {
  const qty = Number(raw.quantity) > 0 ? Number(raw.quantity) : 1;
  let unitPrice: number | null =
    raw.unitPrice === null || raw.unitPrice === undefined
      ? null
      : Number(raw.unitPrice);

  if (unitPrice === null && typeof raw.amount === 'number' && raw.amount > 0) {
    unitPrice = Math.round((raw.amount / qty) * 100) / 100;
  }

  const subtotal =
    typeof raw.subtotal === 'number'
      ? raw.subtotal
      : unitPrice !== null
      ? Math.round(qty * unitPrice * 100) / 100
      : Number(raw.amount) || 0;

  const hasExplicitServiceName = typeof raw.serviceName === 'string';
  const serviceName = hasExplicitServiceName
    ? raw.serviceName!
    : raw.description || '';
  const description = hasExplicitServiceName ? raw.description || '' : '';

  return {
    id:
      raw.id ||
      `deliv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    serviceName,
    description,
    quantity: qty,
    unitPrice,
    subtotal,
    deliveryDate: raw.deliveryDate || '',
    platformFormat: raw.platformFormat || '',
    deliveryLink: raw.deliveryLink || '',
  };
}

const VALID_METHODS: PaymentMethod[] = ['Transferencia', 'Efectivo', 'Otro'];

export function normalizePaymentInstallments(
  rawPayments: unknown,
  fallbackAdvance = 0,
  fallbackDate = '',
  fallbackMethod: PaymentMethod = 'Transferencia'
): PaymentInstallment[] {
  if (Array.isArray(rawPayments)) {
    return rawPayments.map((p, idx) => {
      const rec = p as Partial<PaymentInstallment>;
      const method = VALID_METHODS.includes(rec.method as PaymentMethod)
        ? (rec.method as PaymentMethod)
        : 'Transferencia';
      return {
        id:
          rec.id ||
          `pay-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
        date: typeof rec.date === 'string' ? rec.date : fallbackDate,
        amount: Math.max(0, Number(rec.amount) || 0),
        method,
      };
    });
  }

  const adv = Math.round((Number(fallbackAdvance) || 0) * 100) / 100;
  if (adv > 0) {
    return [
      {
        id: `pay-legacy-${Date.now()}`,
        date: fallbackDate || new Date().toISOString().slice(0, 10),
        amount: adv,
        method: VALID_METHODS.includes(fallbackMethod)
          ? fallbackMethod
          : 'Transferencia',
      },
    ];
  }

  return [];
}

function normalizeReceipts(rawList: unknown): ReceiptRecord[] {
  if (!Array.isArray(rawList)) return [];
  return rawList.map((r) => {
    const rec = r as ReceiptRecord;
    const payments = normalizePaymentInstallments(
      rec.payments,
      rec.advancePaid,
      rec.lastPaymentDate || rec.issuedAt,
      rec.paymentMethod
    );
    const computedAdvance =
      payments.length > 0
        ? Math.round(payments.reduce((s, p) => s + p.amount, 0) * 100) / 100
        : 0;
    const lastPayDate =
      payments.length > 0
        ? payments
            .map((p) => p.date)
            .filter(Boolean)
            .sort()
            .pop() || rec.lastPaymentDate || ''
        : '';

    return {
      ...rec,
      items: Array.isArray(rec.items)
        ? rec.items.map((item) => normalizeDeliverableItem(item))
        : [],
      payments,
      advancePaid: computedAdvance,
      lastPaymentDate: lastPayDate,
    };
  });
}

export function normalizeQuoteLineItem(
  raw: Partial<QuoteLineItem>
): QuoteLineItem {
  const serviceName =
    typeof raw.serviceName === 'string' && raw.serviceName.trim()
      ? raw.serviceName
      : raw.description || '';
  const description =
    typeof raw.serviceName === 'string' ? raw.description || '' : '';

  return {
    id:
      raw.id ||
      `qitem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    serviceName,
    description,
    quantity: Number(raw.quantity) > 0 ? Number(raw.quantity) : 1,
    unitPrice:
      raw.unitPrice === null || raw.unitPrice === undefined
        ? null
        : Number(raw.unitPrice),
    subtotal: Number(raw.subtotal) || 0,
    isAdManagement: Boolean(raw.isAdManagement),
    adBudget:
      raw.adBudget === null || raw.adBudget === undefined
        ? null
        : Number(raw.adBudget),
    commissionRate:
      raw.commissionRate === null || raw.commissionRate === undefined
        ? null
        : Number(raw.commissionRate),
    useFixedAmount: Boolean(raw.useFixedAmount),
    fixedAmount:
      raw.fixedAmount === null || raw.fixedAmount === undefined
        ? null
        : Number(raw.fixedAmount),
    isPercentageMode: Boolean(raw.isPercentageMode),
    baseAmount:
      raw.baseAmount === null || raw.baseAmount === undefined
        ? null
        : Number(raw.baseAmount),
  };
}

export function normalizeOptionalItem(
  raw: Partial<QuoteOptionalItem>
): QuoteOptionalItem {
  return {
    id:
      raw.id || `qopt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: typeof raw.name === 'string' ? raw.name : '',
    price:
      raw.price === null || raw.price === undefined ? null : Number(raw.price),
  };
}

function normalizeQuotes(rawList: unknown): QuoteRecord[] {
  if (!Array.isArray(rawList)) return [];
  return rawList.map((q) => {
    const rec = q as QuoteRecord;
    return {
      ...rec,
      projectName: rec.projectName ?? '',
      includesList: rec.includesList ?? '',
      clientProvidesList: rec.clientProvidesList ?? '',
      items: Array.isArray(rec.items)
        ? rec.items.map((item) => normalizeQuoteLineItem(item))
        : [],
      optionalItems: Array.isArray(rec.optionalItems)
        ? rec.optionalItems.map((opt) => normalizeOptionalItem(opt))
        : [],
      status: rec.status ?? 'Borrador',
    };
  });
}

function normalizeBriefings(rawList: unknown): BriefingRecord[] {
  if (!Array.isArray(rawList)) return [];
  return rawList.map((b) => {
    const rec = b as BriefingRecord;
    return {
      ...rec,
      sections: {
        ...EMPTY_BRIEFING_SECTIONS,
        ...(rec.sections || {}),
      },
      brandVoicePerson: rec.brandVoicePerson === 'singular' ? 'singular' : 'plural',
      audienceAddress: rec.audienceAddress === 'usted' ? 'usted' : 'tu',
    };
  });
}

function normalizeCatalog(rawCatalog: unknown): CatalogItem[] {
  if (!Array.isArray(rawCatalog)) return DEFAULT_SETTINGS.catalog;
  return rawCatalog.map((item, idx) => {
    const rec = item as Partial<CatalogItem>;
    const matchDefault = DEFAULT_SETTINGS.catalog.find(
      (d) =>
        d.id === rec.id ||
        d.name.trim().toLowerCase() === (rec.name ?? '').trim().toLowerCase()
    );
    return {
      id: rec.id || `cat-${idx + 1}`,
      name: rec.name || matchDefault?.name || '',
      description:
        typeof rec.description === 'string'
          ? rec.description
          : matchDefault?.description || '',
    };
  });
}

function normalizeSettings(rawSettings: unknown): StudioSettings {
  const s = (rawSettings && typeof rawSettings === 'object'
    ? rawSettings
    : {}) as Record<string, unknown>;

  const alreadyMigrated = Boolean(s.nodoMigrated);
  const rawQuoteNext = Number(s.quoteNextNumber);
  const rawReceiptNext = Number(s.receiptNextNumber);

  const quoteNextNumber = alreadyMigrated
    ? Number.isFinite(rawQuoteNext) && rawQuoteNext > 0
      ? rawQuoteNext
      : 7
    : Number.isFinite(rawQuoteNext) && rawQuoteNext > 7
    ? rawQuoteNext
    : 7;

  const receiptNextNumber =
    Number.isFinite(rawReceiptNext) && rawReceiptNext > 0 ? rawReceiptNext : 1;

  const rawBrand = typeof s.brand === 'string' ? s.brand : '';
  const brand =
    !alreadyMigrated && (!rawBrand || rawBrand === 'Nodo Latam · Content Lab')
      ? DEFAULT_SETTINGS.brand
      : rawBrand || DEFAULT_SETTINGS.brand;

  return {
    name:
      typeof s.name === 'string' && s.name.trim()
        ? s.name
        : DEFAULT_SETTINGS.name,
    brand,
    email: typeof s.email === 'string' ? s.email : '',
    phone: typeof s.phone === 'string' ? s.phone : '',
    instagram: typeof s.instagram === 'string' ? s.instagram : '',
    website: typeof s.website === 'string' ? s.website : '',
    currency:
      typeof s.currency === 'string' && s.currency.trim()
        ? s.currency
        : DEFAULT_SETTINGS.currency,
    quoteNextNumber,
    receiptNextNumber,
    defaultPaymentTerms:
      typeof s.defaultPaymentTerms === 'string'
        ? s.defaultPaymentTerms
        : DEFAULT_SETTINGS.defaultPaymentTerms,
    aiVoicePerson: s.aiVoicePerson === 'plural' ? 'plural' : 'singular',
    aiClientAddress: s.aiClientAddress === 'tu' ? 'tu' : 'usted',
    catalog: normalizeCatalog(s.catalog),
    nodoMigrated: true,
  };
}

export function loadAppState(): AppDataState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return structuredClone(DEFAULT_APP_STATE);
    }
    const parsed = JSON.parse(raw) as Partial<AppDataState>;
    return {
      settings: normalizeSettings(parsed.settings),
      clients: Array.isArray(parsed.clients) ? parsed.clients : [],
      quotes: normalizeQuotes(parsed.quotes),
      briefings: normalizeBriefings(parsed.briefings),
      favoriteCopies: Array.isArray(parsed.favoriteCopies)
        ? parsed.favoriteCopies
        : [],
      receipts: normalizeReceipts(parsed.receipts),
    };
  } catch {
    return structuredClone(DEFAULT_APP_STATE);
  }
}

export function saveAppState(state: AppDataState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors silently
  }
}

export function upsertClientRecord(
  clients: ClientRecord[],
  data: { name: string; company?: string; email?: string }
): ClientRecord[] {
  const cleanName = data.name.trim();
  if (!cleanName) return clients;

  const existingIdx = clients.findIndex(
    (c) => c.name.trim().toLowerCase() === cleanName.toLowerCase()
  );
  const now = new Date().toISOString();

  if (existingIdx >= 0) {
    const existing = clients[existingIdx];
    const updated: ClientRecord = {
      ...existing,
      name: cleanName,
      company: data.company?.trim() || existing.company,
      email: data.email?.trim() || existing.email,
      updatedAt: now,
    };
    const next = [...clients];
    next[existingIdx] = updated;
    return next;
  }

  return [
    {
      id: `cli-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      company: data.company?.trim() || '',
      email: data.email?.trim() || '',
      updatedAt: now,
    },
    ...clients,
  ];
}

export function validateBackupPayload(raw: unknown): AppDataState | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (!obj.settings || typeof obj.settings !== 'object') return null;

  return {
    settings: normalizeSettings(obj.settings),
    clients: Array.isArray(obj.clients)
      ? (obj.clients as AppDataState['clients'])
      : [],
    quotes: normalizeQuotes(obj.quotes),
    briefings: normalizeBriefings(obj.briefings),
    favoriteCopies: Array.isArray(obj.favoriteCopies)
      ? (obj.favoriteCopies as AppDataState['favoriteCopies'])
      : [],
    receipts: normalizeReceipts(obj.receipts),
  };
}

export type DraftKey = 'quote' | 'briefing' | 'copy' | 'receipt' | 'active_tab';

const DRAFT_PREFIX = 'estudio_ruben_draft_v1_';

export function loadDraft<T>(key: DraftKey, fallback: T): T {
  try {
    const raw = localStorage.getItem(`${DRAFT_PREFIX}${key}`);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function saveDraft<T>(key: DraftKey, data: T): void {
  try {
    localStorage.setItem(`${DRAFT_PREFIX}${key}`, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors silently
  }
}

export function clearDraft(key: DraftKey): void {
  try {
    localStorage.removeItem(`${DRAFT_PREFIX}${key}`);
  } catch {
    // Ignore storage errors silently
  }
}
