export type TabId = 'cotizar' | 'briefing' | 'copy' | 'comprobantes';

export interface CatalogItem {
  id: string;
  name: string;
  description: string;
}

export type VoicePerson = 'singular' | 'plural';
export type ClientAddressForm = 'usted' | 'tu';
export type QuoteStatus = 'Borrador' | 'Enviada' | 'Aceptada' | 'Rechazada';

export interface StudioSettings {
  name: string;
  brand: string;
  email: string;
  phone: string;
  instagram: string;
  website: string;
  currency: string;
  quoteNextNumber: number;
  receiptNextNumber: number;
  quoteValidityDays?: number;
  defaultPaymentTerms: string;
  aiVoicePerson: VoicePerson;
  aiClientAddress: ClientAddressForm;
  catalog: CatalogItem[];
  nodoMigrated?: boolean;
}

export interface ClientRecord {
  id: string;
  name: string;
  company: string;
  email: string;
  updatedAt: string;
}

export interface QuoteLineItem {
  id: string;
  serviceName: string;
  description: string;
  quantity: number;
  unitPrice: number | null;
  subtotal: number;
  isAdManagement?: boolean;
  adBudget?: number | null;
  commissionRate?: number | null;
  useFixedAmount?: boolean;
  fixedAmount?: number | null;
  isPercentageMode?: boolean;
  baseAmount?: number | null;
}

export interface QuoteOptionalItem {
  id: string;
  name: string;
  price: number | null;
}

export interface QuoteRecord {
  id: string;
  number: string;
  createdAt: string;
  validUntil: string;
  clientName: string;
  company: string;
  clientEmail: string;
  projectName?: string;
  currency: string;
  items: QuoteLineItem[];
  optionalItems?: QuoteOptionalItem[];
  introParagraph: string;
  notes: string;
  includesList?: string;
  clientProvidesList?: string;
  paymentTerms: string;
  total: number;
  status?: QuoteStatus;
  isVariant?: boolean;
}

export interface BriefingAnswers {
  businessName: string;
  businessActivity: string;
  locationAndPresence: string;
  activeNetworks: string;
  idealClient: string;
  competitors: string;
  mainGoal: string;
  visualIdentity: string;
  forbiddenTopics: string;
  monthlyBudget: string;
}

export interface BriefingSections {
  resumenNegocio: string;
  publicoObjetivo: string;
  competencia: string;
  objetivos: string;
  tonoEstilo: string;
  temasProhibidos: string;
  pilaresContenido: string;
  siguientesPasos: string;
  datosPorConfirmar?: string;
}

export interface BriefingRecord {
  id: string;
  clientName: string;
  updatedAt: string;
  answers: BriefingAnswers;
  sections: BriefingSections;
  brandVoicePerson?: VoicePerson;
  audienceAddress?: ClientAddressForm;
}

export type SocialNetwork = 'Instagram' | 'TikTok' | 'Facebook' | 'LinkedIn';
export type ContentFormat = 'Reel' | 'Carrusel' | 'Post' | 'Historia';
export type CopyMode = 'hooks' | 'reel' | 'caption';

export interface FavoriteCopy {
  id: string;
  createdAt: string;
  clientName: string;
  network: SocialNetwork;
  format: ContentFormat;
  mode: CopyMode;
  topic: string;
  goal: string;
  tone: string;
  content: string;
}

export type PaymentMethod = 'Transferencia' | 'Efectivo' | 'Otro';
export type PaymentStatus = 'Pagado' | 'Anticipo recibido' | 'Pendiente';

export interface PaymentInstallment {
  id: string;
  date: string;
  amount: number;
  method: PaymentMethod;
}

export interface DeliverableItem {
  id: string;
  serviceName: string;
  description: string;
  quantity: number;
  unitPrice: number | null;
  subtotal: number;
  deliveryDate: string;
  platformFormat: string;
  deliveryLink: string;
  amount?: number;
}

export interface ReceiptRecord {
  id: string;
  number: string;
  issuedAt: string;
  clientName: string;
  company: string;
  projectPeriod: string;
  relatedQuoteNumber: string;
  items: DeliverableItem[];
  summaryParagraph: string;
  observations: string;
  total: number;
  advancePaid: number;
  balanceDue: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  lastPaymentDate?: string;
  payments?: PaymentInstallment[];
}

export interface AppDataState {
  settings: StudioSettings;
  clients: ClientRecord[];
  quotes: QuoteRecord[];
  briefings: BriefingRecord[];
  favoriteCopies: FavoriteCopy[];
  receipts: ReceiptRecord[];
}
