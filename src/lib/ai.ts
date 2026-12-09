import { ClientAddressForm, VoicePerson } from '../types';
import { getAuthToken, notifyUnauthorized } from './auth';

async function postAI<TResponse>(endpoint: string, payload: unknown): Promise<TResponse> {
  let response: Response;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const token = getAuthToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error('No se pudo conectar con el servidor. Verifica tu conexión e intenta nuevamente.');
  }

  let data: Record<string, unknown> = {};
  try {
    data = (await response.json()) as Record<string, unknown>;
  } catch {
    // Non-JSON response
  }

  if (response.status === 401) {
    notifyUnauthorized();
  }

  if (!response.ok) {
    const message =
      typeof data.error === 'string' && data.error.trim()
        ? data.error
        : response.status === 429
        ? 'La IA está ocupada en este momento. Espera un minuto y vuelve a intentar.'
        : 'Ocurrió un error al consultar la inteligencia artificial. Intenta de nuevo.';
    throw new Error(message);
  }

  return data as TResponse;
}

export async function generateQuoteIntro(payload: {
  clientName: string;
  company: string;
  items: Array<{
    serviceName?: string;
    description: string;
    quantity: number;
    subtotal: number;
    isAdManagement?: boolean;
    adBudget?: number | null;
  }>;
  currency: string;
  notes: string;
  senderName: string;
  senderBrand: string;
  voicePerson: VoicePerson;
  clientAddress: ClientAddressForm;
}): Promise<string> {
  const res = await postAI<{ text: string }>('/api/ai/quote-intro', payload);
  return res.text;
}

export async function organizeBriefingWithAI(payload: {
  answers: Record<string, string>;
  voicePerson: VoicePerson;
  clientAddress: ClientAddressForm;
}): Promise<{
  resumenNegocio: string;
  publicoObjetivo: string;
  competencia: string;
  objetivos: string;
  tonoEstilo: string;
  temasProhibidos: string;
  pilaresContenido: string;
  siguientesPasos: string;
  datosPorConfirmar: string;
}> {
  const res = await postAI<{
    sections: {
      resumenNegocio: string;
      publicoObjetivo: string;
      competencia: string;
      objetivos: string;
      tonoEstilo: string;
      temasProhibidos: string;
      pilaresContenido: string;
      siguientesPasos: string;
      datosPorConfirmar: string;
    };
  }>('/api/ai/briefing-organize', payload);
  return res.sections;
}

export async function generateCopyWithAI(payload: {
  mode: 'hooks' | 'reel' | 'caption';
  clientName: string;
  network: string;
  format: string;
  topic: string;
  goal: string;
  tone: string;
  briefingContext?: Record<string, string> | null;
  brandVoicePerson: VoicePerson;
  audienceAddress: ClientAddressForm;
}): Promise<string> {
  const res = await postAI<{ text: string }>('/api/ai/copy-generate', payload);
  return res.text;
}

export async function parseDeliverablesWithAI(payload: {
  rawText: string;
  defaultDate: string;
  voicePerson: VoicePerson;
  clientAddress: ClientAddressForm;
}): Promise<
  Array<{
    serviceName: string;
    description: string;
    quantity: number;
    unitPrice: number | null;
    subtotal: number;
    deliveryDate: string;
    platformFormat: string;
    deliveryLink: string;
  }>
> {
  const res = await postAI<{
    items: Array<{
      serviceName: string;
      description: string;
      quantity: number;
      unitPrice: number | null;
      subtotal: number;
      deliveryDate: string;
      platformFormat: string;
      deliveryLink: string;
    }>;
  }>('/api/ai/receipt-parse', payload);
  return res.items;
}

export async function generateReceiptSummaryWithAI(payload: {
  clientName: string;
  company: string;
  projectPeriod: string;
  items: Array<{
    serviceName?: string;
    description: string;
    quantity: number;
    platformFormat: string;
    deliveryDate: string;
    subtotal: number;
  }>;
  senderName: string;
  senderBrand: string;
  voicePerson: VoicePerson;
  clientAddress: ClientAddressForm;
}): Promise<string> {
  const res = await postAI<{ text: string }>('/api/ai/receipt-summary', payload);
  return res.text;
}
