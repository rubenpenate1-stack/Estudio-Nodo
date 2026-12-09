import { AppDataState, BriefingAnswers, BriefingSections, StudioSettings } from './types';

export const DEFAULT_SETTINGS: StudioSettings = {
  name: 'Rubén Peñate',
  brand: 'NODO LATAM',
  email: '',
  phone: '',
  instagram: '',
  website: '',
  currency: 'USD',
  quoteNextNumber: 7,
  receiptNextNumber: 1,
  defaultPaymentTerms:
    '50% de anticipo al confirmar el proyecto.\n50% restante contra entrega del material final.',
  aiVoicePerson: 'singular',
  aiClientAddress: 'usted',
  nodoMigrated: true,
  catalog: [
    {
      id: 'cat-1',
      name: 'Edición de video básico',
      description:
        'Corte, ritmo narrativo, corrección básica de color y música libre de derechos.',
    },
    {
      id: 'cat-2',
      name: 'Edición de video avanzado (FX + SFX, máximo 30 s)',
      description:
        'Edición dinámica con efectos visuales, diseño sonoro y rotulación animada hasta 30 segundos.',
    },
    {
      id: 'cat-3',
      name: 'Edición de video avanzado (FX + SFX, más de 30 s)',
      description:
        'Edición avanzada con efectos visuales, diseño sonoro y ritmo comercial superior a 30 segundos.',
    },
    {
      id: 'cat-4',
      name: 'Animación',
      description:
        'Pieza animada en motion graphics adaptada a la identidad visual de la marca.',
    },
    {
      id: 'cat-5',
      name: 'Animación de logo',
      description:
        'Animación personalizada del logotipo en alta resolución y versión con fondo transparente.',
    },
    {
      id: 'cat-6',
      name: 'Sesión fotográfica en exteriores',
      description:
        'Captura fotográfica en locación exterior, selección y edición profesional de fotografías.',
    },
    {
      id: 'cat-7',
      name: 'Sesión fotográfica en estudio',
      description:
        'Producción fotográfica en estudio con iluminación controlada (más costo de alquiler de estudio).',
    },
    {
      id: 'cat-8',
      name: 'Cobertura de evento (3 h)',
      description:
        'Cobertura presencial de 3 horas con entrega de fotografías editadas y video resumen de hasta 1 minuto.',
    },
    {
      id: 'cat-9',
      name: 'Tomas de drone',
      description:
        'Grabación aérea por hora en alta resolución para tomas de contexto y marca.',
    },
    {
      id: 'cat-10',
      name: '1 Reel para marca o collab',
      description:
        'Producción y edición de 1 Reel vertical en formato 9:16 listo para publicar.',
    },
    {
      id: 'cat-11',
      name: '1 Reel más 3 historias',
      description:
        'Producción de 1 Reel vertical acompañado de 3 historias diseñadas para conversión.',
    },
    {
      id: 'cat-12',
      name: '2 Reels mensuales más 6 historias',
      description:
        'Paquete mensual de 2 Reels verticales y 6 historias alineadas al calendario de marca.',
    },
  ],
};

export const EMPTY_BRIEFING_ANSWERS: BriefingAnswers = {
  businessName: '',
  businessActivity: '',
  locationAndPresence: '',
  activeNetworks: '',
  idealClient: '',
  competitors: '',
  mainGoal: '',
  visualIdentity: '',
  forbiddenTopics: '',
  monthlyBudget: '',
};

export const EMPTY_BRIEFING_SECTIONS: BriefingSections = {
  resumenNegocio: '',
  publicoObjetivo: '',
  competencia: '',
  objetivos: '',
  tonoEstilo: '',
  temasProhibidos: '',
  pilaresContenido: '',
  siguientesPasos: '',
  datosPorConfirmar: '',
};

export const DEFAULT_APP_STATE: AppDataState = {
  settings: DEFAULT_SETTINGS,
  clients: [],
  quotes: [],
  briefings: [],
  favoriteCopies: [],
  receipts: [],
};
