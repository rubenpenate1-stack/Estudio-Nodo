import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MODEL_NAME = 'gemini-4-hydrogen';

const BASE_WRITING_RULES = `
REGLAS OBLIGATORIAS DE ESCRITURA (cumple cada una sin excepción):
1. Escribe siempre en español latino natural, con tono profesional pero cercano (estilo El Salvador / Latinoamérica, sin modismos exagerados ni voseo forzado).
2. NUNCA uses corchetes [ ni ]. Si necesitas aclarar algo, usa paréntesis ( y ).
3. NUNCA uses comillas angulares « ni ». Usa comillas dobles normales " y " en su lugar.
4. NUNCA uses guiones (-) ni asteriscos (*) como viñetas. Cuando necesites viñetas, usa viñetas redondas (•) o listas numeradas (1., 2., 3.). Tampoco uses Markdown como **negritas** o ## encabezados en textos pensados para leerse directo o ir a PDF.
5. Evita por completo frases cliché de inteligencia artificial: está prohibido usar "en el dinámico mundo de", "potenciar", "sinergia", "sumérgete", "desbloquea", "eleva tu marca", "en la era digital", "transforma tu presencia", o exceso de emojis. Usa vocabulario claro, directo y humano.
6. REGLA ESTRICTA DE VERACIDAD: Usa solo la información que te doy (formulario, briefing, entregables). No inventes cifras, plazos, ingredientes, procesos, garantías ni beneficios. Si un dato útil falta, escribe un marcador entre paréntesis para que el usuario lo complete, por ejemplo (confirmar días de anticipación).
7. CERO PRECIOS INVENTADOS: Nunca propongas, sugieras ni inventes precios, tarifas ni montos monetarios que no hayan sido proporcionados explícitamente.
`.trim();

function buildSystemInstruction(
  voicePerson?: string,
  clientAddress?: string
): string {
  const isPlural = voicePerson === 'plural';
  const isTu = clientAddress === 'tu';

  const voiceRule = isPlural
    ? '7. VOZ DEL EMISOR: Habla siempre en primera persona plural ("nosotros", "nos", "nuestro estudio", "hemos preparado", "les/te/le enviamos"), nunca en primera persona singular ("yo").'
    : '7. VOZ DEL EMISOR: Habla siempre en primera persona singular ("yo", "me", "mi", "he preparado", "te/le envío"), nunca en plural como "nosotros" o "nuestro estudio".';

  const addressRule = isTu
    ? '8. TRATO AL CLIENTE / LECTOR: Trata siempre de "tú" ("su/tu marca", "puedes", "te envío", "revisa", "tu proyecto"). Mantén exactamente el trato de "tú" en todo el texto, sin mezclar nunca con "usted" ni con voseo.'
    : '8. TRATO AL CLIENTE / LECTOR: Trata siempre de "usted" ("su marca", "puede", "le envío", "revise", "su proyecto"). Mantén exactamente el trato de "usted" en todo el texto, sin mezclar nunca con "tú" ni con voseo.';

  return `${BASE_WRITING_RULES}\n${voiceRule}\n${addressRule}`;
}

function buildCopySystemInstruction(
  clientName?: string,
  brandVoicePerson?: string,
  audienceAddress?: string
): string {
  const isSingular = brandVoicePerson === 'singular';
  const isUsted = audienceAddress === 'usted';
  const brandLabel = clientName?.trim() || 'la marca';

  const brandRoleRule = `
8. IDENTIDAD EN COPYWRITING: Escribes EN NOMBRE DE LA MARCA CLIENTE (${brandLabel}) hablando directamente con sus clientes o seguidores en redes sociales. NUNCA hables como agencia, community manager ni como Rubén Peñate. Adopta por completo la perspectiva de ${brandLabel}.
  `.trim();

  const voiceRule = isSingular
    ? `9. LA MARCA HABLA COMO "YO": Habla en primera persona singular en nombre de la marca ("yo", "mi", "preparo", "te comparto", "escríbeme"), nunca en plural como "nosotros".`
    : `9. LA MARCA HABLA COMO "NOSOTROS": Habla siempre en primera persona plural en nombre de la marca ("nosotros", "nuestro", "preparamos", "te compartimos", "escríbenos"), nunca en primera persona singular ("yo").`;

  const addressRule = isUsted
    ? `10. TRATO A LA AUDIENCIA: Dirígete siempre a los seguidores o clientes finales de "usted" ("su", "descubra", "pruebe", "pida el suyo", "escríbanos"). No mezcles nunca con "tú" ni voseo.`
    : `10. TRATO A LA AUDIENCIA: Dirígete siempre a los seguidores o clientes finales de "tú" ("tu", "descubre", "prueba", "pide el tuyo", "escríbenos"). No mezcles nunca con "usted" ni voseo.`;

  return `${BASE_WRITING_RULES}\n${brandRoleRule}\n${voiceRule}\n${addressRule}`;
}

function sanitizeSpanishText(text: string): string {
  return text
    .replace(/\[/g, '(')
    .replace(/\]/g, ')')
    .replace(/«/g, '"')
    .replace(/»/g, '"')
    .replace(/^\s*[-*]\s+/gm, '• ')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .trim();
}

function getGenAIClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('NO_API_KEY');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg === 'NO_API_KEY') {
    return {
      status: 503,
      message: 'No hay una clave de Gemini configurada en el servidor. Revisa el panel de Secrets en AI Studio.',
    };
  }
  if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('403') || msg.includes('401')) {
    return {
      status: 401,
      message: 'La clave de Gemini no es válida o no tiene permisos. Verifica la configuración en Secrets.',
    };
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return {
      status: 429,
      message: 'La IA está ocupada en este momento. Espera un minuto y vuelve a intentar.',
    };
  }
  if (msg.includes('NOT_FOUND') || msg.includes('404')) {
    return {
      status: 502,
      message: 'El modelo de IA configurado no está disponible en este momento.',
    };
  }
  return {
    status: 500,
    message: 'No se pudo completar la redacción con IA en este momento. Intenta nuevamente.',
  };
}

const RETRY_DELAYS_MS = [1000, 2000, 4000];

function isRetryableGeminiError(err: unknown): boolean {
  if (err instanceof Error && err.message === 'NO_API_KEY') {
    return false;
  }
  const errObj = (err && typeof err === 'object' ? err : {}) as {
    status?: number;
    code?: number | string;
    message?: string;
  };
  const msg = errObj.message ?? String(err ?? '');
  if (
    errObj.status === 429 ||
    errObj.code === 429 ||
    /\b429\b|RESOURCE_EXHAUSTED/i.test(msg)
  ) {
    return false;
  }
  if (errObj.status === 500 || errObj.status === 503) {
    return true;
  }
  if (errObj.code === 500 || errObj.code === 503) {
    return true;
  }
  return /\b(500|503)\b|INTERNAL|UNAVAILABLE|Service Unavailable|Internal Server Error|fetch failed|ECONNRESET|ETIMEDOUT/i.test(
    msg
  );
}

async function generateWithRetry<T>(fn: () => Promise<T>): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt < RETRY_DELAYS_MS.length && isRetryableGeminiError(err)) {
        await new Promise((resolve) =>
          setTimeout(resolve, RETRY_DELAYS_MS[attempt])
        );
        continue;
      }
      throw err;
    }
  }
  throw lastError;
}

// --- Autenticación por PIN y sesión Bearer en memoria ---
const SESSION_SIGNING_KEY = process.env.SESSION_SECRET
  ? crypto.createHash('sha256').update(process.env.SESSION_SECRET).digest()
  : crypto.randomBytes(32);

const PIN_TOKEN_TTL_SECONDS = 12 * 60 * 60;
const PIN_REGEX = /^\d{4,8}$/;
const MAX_PIN_ATTEMPTS = 5;
const PIN_LOCK_WINDOW_MS = 5 * 60 * 1000;

let claimedPinRecord: { salt: string; hash: string } | null = null;
let pinGeneration = 1;
const failedPinAttempts = new Map<string, { count: number; resetAt: number }>();

function getConfiguredEnvPin(): string {
  return (process.env.ACCESS_PIN ?? '').trim();
}

function getPinSource(): 'env' | 'claimed' | 'none' {
  if (getConfiguredEnvPin()) return 'env';
  if (claimedPinRecord) return 'claimed';
  return 'none';
}

function hashPinWithScrypt(pin: string): { salt: string; hash: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pin, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPinWithScrypt(
  pin: string,
  record: { salt: string; hash: string }
): boolean {
  const derived = crypto.scryptSync(pin, record.salt, 64);
  const expected = Buffer.from(record.hash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function verifyPinValue(candidate: string): boolean {
  const envPin = getConfiguredEnvPin();
  if (envPin) {
    const a = crypto.createHash('sha256').update(candidate).digest();
    const b = crypto.createHash('sha256').update(envPin).digest();
    return crypto.timingSafeEqual(a, b);
  }
  if (claimedPinRecord) {
    return verifyPinWithScrypt(candidate, claimedPinRecord);
  }
  return false;
}

function signSessionToken(gen: number): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const payload = {
    sub: 'owner',
    gen,
    iat: nowSec,
    exp: nowSec + PIN_TOKEN_TTL_SECONDS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString(
    'base64url'
  );
  const sigB64 = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sigB64}`;
}

function verifySessionToken(token: string): boolean {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return false;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(payloadB64)
    .digest();
  let actualSig: Buffer;
  try {
    actualSig = Buffer.from(sigB64, 'base64url');
  } catch {
    return false;
  }
  if (expectedSig.length !== actualSig.length) return false;
  if (!crypto.timingSafeEqual(expectedSig, actualSig)) return false;

  try {
    const decoded = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    ) as { sub?: string; gen?: number; exp?: number };
    const nowSec = Math.floor(Date.now() / 1000);
    return (
      decoded.sub === 'owner' &&
      decoded.gen === pinGeneration &&
      typeof decoded.exp === 'number' &&
      decoded.exp > nowSec
    );
  } catch {
    return false;
  }
}

function extractBearerToken(req: Request): string {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return '';
  if (!header.startsWith('Bearer ')) return '';
  return header.slice(7).trim();
}

function getClientThrottleKey(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'local';
}

function isRateLimited(key: string): boolean {
  const entry = failedPinAttempts.get(key);
  if (!entry) return false;
  if (Date.now() > entry.resetAt) {
    failedPinAttempts.delete(key);
    return false;
  }
  return entry.count >= MAX_PIN_ATTEMPTS;
}

function recordFailedAttempt(key: string): void {
  const now = Date.now();
  const existing = failedPinAttempts.get(key);
  if (!existing || now > existing.resetAt) {
    failedPinAttempts.set(key, { count: 1, resetAt: now + PIN_LOCK_WINDOW_MS });
  } else {
    existing.count += 1;
  }
}

function clearFailedAttempts(key: string): void {
  failedPinAttempts.delete(key);
}

function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!verifySessionToken(token)) {
    res.status(401).json({
      error: 'Sesión bloqueada o expirada. Ingresa tu PIN para continuar.',
    });
    return;
  }
  next();
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  // Estado y validación de PIN de acceso
  app.get('/api/auth/status', (req, res) => {
    const pinSource = getPinSource();
    const token = extractBearerToken(req);
    const authenticated = pinSource !== 'none' && verifySessionToken(token);
    res.json({
      mode: pinSource === 'none' ? 'setup' : 'unlock',
      pinSource,
      authenticated,
    });
  });

  app.post('/api/auth/setup', (req, res) => {
    if (getPinSource() !== 'none') {
      res.status(409).json({
        error: 'El PIN de acceso ya fue configurado. Ingresa tu PIN actual.',
      });
      return;
    }
    const rawPin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
    if (!PIN_REGEX.test(rawPin)) {
      res.status(400).json({
        error: 'El PIN debe tener entre 4 y 8 dígitos numéricos.',
      });
      return;
    }
    claimedPinRecord = hashPinWithScrypt(rawPin);
    pinGeneration += 1;
    const token = signSessionToken(pinGeneration);
    res.json({ token, pinSource: 'claimed' });
  });

  app.post('/api/auth/verify', (req, res) => {
    const pinSource = getPinSource();
    if (pinSource === 'none') {
      res.status(400).json({
        error: 'Todavía no hay un PIN configurado. Configúralo primero.',
      });
      return;
    }

    const throttleKey = getClientThrottleKey(req);
    if (isRateLimited(throttleKey)) {
      res.status(429).json({
        error:
          'Demasiados intentos incorrectos. Espera unos minutos antes de volver a intentar.',
      });
      return;
    }

    const rawPin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
    if (!rawPin || !verifyPinValue(rawPin)) {
      recordFailedAttempt(throttleKey);
      res.status(401).json({
        error: 'PIN incorrecto. Verifica e intenta de nuevo.',
      });
      return;
    }

    clearFailedAttempts(throttleKey);
    const token = signSessionToken(pinGeneration);
    res.json({ token, pinSource });
  });

  app.post('/api/auth/change-pin', requireAuth, (req, res) => {
    if (getConfiguredEnvPin()) {
      res.status(400).json({
        error:
          'El PIN está definido mediante ACCESS_PIN en Secrets del servidor y no puede modificarse desde aquí.',
      });
      return;
    }

    const throttleKey = getClientThrottleKey(req);
    if (isRateLimited(throttleKey)) {
      res.status(429).json({
        error:
          'Demasiados intentos incorrectos. Espera unos minutos antes de volver a intentar.',
      });
      return;
    }

    const currentPin =
      typeof req.body?.currentPin === 'string' ? req.body.currentPin.trim() : '';
    const newPin =
      typeof req.body?.newPin === 'string' ? req.body.newPin.trim() : '';

    if (!currentPin || !verifyPinValue(currentPin)) {
      recordFailedAttempt(throttleKey);
      res.status(401).json({
        error: 'El PIN actual no coincide.',
      });
      return;
    }

    if (!PIN_REGEX.test(newPin)) {
      res.status(400).json({
        error: 'El nuevo PIN debe tener entre 4 y 8 dígitos numéricos.',
      });
      return;
    }

    clearFailedAttempts(throttleKey);
    claimedPinRecord = hashPinWithScrypt(newPin);
    pinGeneration += 1;
    const token = signSessionToken(pinGeneration);
    res.json({ token, pinSource: 'claimed' });
  });

  // Proteger todas las rutas de IA detrás del PIN de acceso
  app.use('/api/ai', requireAuth);

  // 1. Cotizar: redactar introducción breve
  app.post('/api/ai/quote-intro', async (req, res) => {
    try {
      const {
        clientName,
        company,
        items,
        currency,
        notes,
        senderName,
        senderBrand,
        voicePerson,
        clientAddress,
      } = req.body ?? {};
      if (!clientName || !Array.isArray(items) || items.length === 0) {
        res.status(400).json({ error: 'Agrega el nombre del cliente y al menos un servicio antes de redactar con IA.' });
        return;
      }

      const ai = getGenAIClient();
      const servicesText = items
        .map(
          (item: {
            serviceName?: string;
            description: string;
            quantity: number;
            subtotal: number;
            isAdManagement?: boolean;
            adBudget?: number | null;
          }) => {
            const label = item.serviceName
              ? `${item.serviceName}${item.description ? `: ${item.description}` : ''}`
              : item.description;
            if (item.isAdManagement) {
              return `• ${label} (presupuesto de pauta: ${item.adBudget ?? 0} ${currency ?? 'USD'})`;
            }
            return `• ${label} (cantidad: ${item.quantity})`;
          }
        )
        .join('\n');

      const prompt = `
Redacta un único párrafo breve (entre 3 y 4 líneas, máximo 75 palabras) de introducción cordial y profesional para enviar una cotización de servicios de contenido y redes sociales.

Datos del proveedor: ${senderName || 'Rubén Peñate'} (${senderBrand || 'NODO LATAM'}) en El Salvador.
Cliente: ${clientName}${company ? ` de ${company}` : ''}.
Servicios incluidos:
${servicesText}
${notes ? `Notas adicionales consideradas: ${notes}` : ''}

El párrafo debe agradecer el interés, mencionar de forma natural los servicios incluidos en la lista y abrir la puerta a resolver cualquier duda. No incluyas saludo inicial ni firma, solo el párrafo de introducción listo para colocarse en la cotización.
      `.trim();

      const response = await generateWithRetry(() =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: prompt,
          config: {
            systemInstruction: buildSystemInstruction(voicePerson, clientAddress),
          },
        })
      );

      const text = sanitizeSpanishText(response.text ?? '');
      if (!text) {
        res.status(502).json({ error: 'La IA no devolvió texto. Intenta de nuevo.' });
        return;
      }
      res.json({ text });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 2. Briefing: ordenar respuestas en 8 secciones
  app.post('/api/ai/briefing-organize', async (req, res) => {
    try {
      const { answers, voicePerson, clientAddress } = req.body ?? {};
      if (!answers || !answers.businessName) {
        res.status(400).json({ error: 'Completa al menos el nombre del negocio o marca para ordenar el briefing.' });
        return;
      }

      const ai = getGenAIClient();
      const prompt = `
Convierte las siguientes respuestas de un cliente en un briefing estratégico claro, ordenado y práctico para gestionar sus redes sociales. Basa cada sección únicamente en lo proporcionado en el formulario.

REGLA ESPECIAL DE FORMATO PARA ESTE BRIEFING:
• En las primeras 8 secciones (resumenNegocio hasta siguientesPasos), escribe ÚNICAMENTE lo que sí se sabe con certeza según el formulario, en texto limpio y fácil de leer. NO insertes marcadores entre paréntesis como "(confirmar ...)" ni "(por definir)" dentro de esas 8 secciones. Si para una de esas 8 secciones aún no hay datos suficientes, redacta brevemente solo con lo disponible o indica "Información pendiente por recopilar."
• Reúne todos los datos que falten o deban confirmarse con el cliente en la novena propiedad "datosPorConfirmar", como una lista clara con viñetas redondas (•), un punto por línea (por ejemplo: "• Confirmar los colores y tipografía de la marca." o "• Definir el presupuesto mensual destinado a pauta."). Si toda la información está completa, deja "datosPorConfirmar" vacío "".

Respuestas del formulario:
1. Nombre del negocio o marca: ${answers.businessName || 'No especificado'}
2. A qué se dedica y qué vende: ${answers.businessActivity || 'No especificado'}
3. País o ciudad y presencia digital actual: ${answers.locationAndPresence || 'No especificado'}
4. Redes sociales activas: ${answers.activeNetworks || 'No especificado'}
5. Cliente ideal (edad, género, intereses, poder adquisitivo): ${answers.idealClient || 'No especificado'}
6. Competidores principales: ${answers.competitors || 'No especificado'}
7. Objetivo principal en redes: ${answers.mainGoal || 'No especificado'}
8. Identidad visual (colores, tipografía, logo): ${answers.visualIdentity || 'No especificado'}
9. Temas o contenidos que NO quieren publicar: ${answers.forbiddenTopics || 'Ninguno especificado'}
10. Presupuesto mensual aproximado para redes: ${answers.monthlyBudget || 'No especificado'}

Devuelve un JSON con exactamente estas 9 propiedades de texto limpio (sin Markdown, sin corchetes, sin comillas angulares, sin guiones como viñetas; usa viñetas redondas • o numeración 1., 2., 3. cuando corresponda):
- resumenNegocio
- publicoObjetivo
- competencia
- objetivos
- tonoEstilo (sugiere un tono y estilo de comunicación concreto para la marca)
- temasProhibidos
- pilaresContenido (propón exactamente 3 pilares de contenido recomendados numerados del 1 al 3, con breve explicación práctica de cada uno)
- siguientesPasos (lista numerada de acciones concretas iniciales)
- datosPorConfirmar (lista con viñetas redondas • de todo dato faltante o por validar con el cliente)
      `.trim();

      const response = await generateWithRetry(() =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: prompt,
          config: {
            systemInstruction: buildSystemInstruction(voicePerson, clientAddress),
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                resumenNegocio: { type: Type.STRING },
                publicoObjetivo: { type: Type.STRING },
                competencia: { type: Type.STRING },
                objetivos: { type: Type.STRING },
                tonoEstilo: { type: Type.STRING },
                temasProhibidos: { type: Type.STRING },
                pilaresContenido: { type: Type.STRING },
                siguientesPasos: { type: Type.STRING },
                datosPorConfirmar: { type: Type.STRING },
              },
              required: [
                'resumenNegocio',
                'publicoObjetivo',
                'competencia',
                'objetivos',
                'tonoEstilo',
                'temasProhibidos',
                'pilaresContenido',
                'siguientesPasos',
                'datosPorConfirmar',
              ],
            },
          },
        })
      );

      const raw = (response.text ?? '{}').trim();
      const parsed = JSON.parse(raw) as Record<string, string>;
      const sections = {
        resumenNegocio: sanitizeSpanishText(parsed.resumenNegocio ?? ''),
        publicoObjetivo: sanitizeSpanishText(parsed.publicoObjetivo ?? ''),
        competencia: sanitizeSpanishText(parsed.competencia ?? ''),
        objetivos: sanitizeSpanishText(parsed.objetivos ?? ''),
        tonoEstilo: sanitizeSpanishText(parsed.tonoEstilo ?? ''),
        temasProhibidos: sanitizeSpanishText(parsed.temasProhibidos ?? ''),
        pilaresContenido: sanitizeSpanishText(parsed.pilaresContenido ?? ''),
        siguientesPasos: sanitizeSpanishText(parsed.siguientesPasos ?? ''),
        datosPorConfirmar: sanitizeSpanishText(parsed.datosPorConfirmar ?? ''),
      };

      res.json({ sections });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 3. Copy: Hooks, Guion de Reel, Caption
  app.post('/api/ai/copy-generate', async (req, res) => {
    try {
      const {
        mode,
        clientName,
        network,
        format,
        topic,
        goal,
        tone,
        briefingContext,
        brandVoicePerson,
        audienceAddress,
      } = req.body ?? {};
      if (!mode || !topic) {
        res.status(400).json({ error: 'Escribe el tema o idea principal antes de generar el copy.' });
        return;
      }

      const ai = getGenAIClient();

      let briefingText = '';
      if (briefingContext) {
        briefingText = `
Contexto del briefing guardado para ${clientName || 'este cliente'} (úsalo para alinear público, tono, pilares y evitar temas prohibidos):
• Resumen del negocio: ${briefingContext.resumenNegocio || ''}
• Público objetivo: ${briefingContext.publicoObjetivo || ''}
• Objetivos: ${briefingContext.objetivos || ''}
• Tono y estilo sugeridos: ${briefingContext.tonoEstilo || ''}
• Temas que NO se deben publicar: ${briefingContext.temasProhibidos || ''}
• Pilares de contenido: ${briefingContext.pilaresContenido || ''}
        `.trim();
      }

      let taskInstruction = '';
      if (mode === 'hooks') {
        taskInstruction = `
Genera exactamente 10 ganchos (hooks) numerados del 1 al 10, pensados para captar atención en los primeros 3 segundos.
Regla estricta: cada gancho debe tener máximo 12 palabras.
Varía los ángulos (pregunta directa, dato concreto, mito común, contraste, situación cotidiana).
Solo entrega la lista numerada del 1 al 10, sin introducción ni cierre.
        `.trim();
      } else if (mode === 'reel') {
        taskInstruction = `
Escribe un guion completo para un Reel o video vertical de entre 30 y 45 segundos, dividido en 4 o 5 escenas claras (Escena 1, Escena 2, etc.).
En cada escena incluye exactamente estas tres líneas usando viñetas redondas:
• Qué se ve: (descripción visual concreta y grabable)
• Qué se dice: (locución o diálogo natural en español latino)
• Texto en pantalla: (frase breve y legible para subtítulo o rótulo)
Indica el rango aproximado en segundos de cada escena entre paréntesis, por ejemplo: Escena 1 (0 a 4 s).
        `.trim();
      } else {
        taskInstruction = `
Escribe un caption listo para publicar en la red social indicada, hablando como la propia marca ${clientName || 'cliente'} hacia su audiencia.
Debe incluir:
1. Una primera línea que enganche al lector.
2. Desarrollo claro y cercano en 2 o 3 párrafos cortos (o con viñetas redondas • si aporta claridad).
3. Un llamado a la acción concreto al final.
4. Entre 5 y 8 hashtags relevantes en la última línea.
No uses exceso de emojis (máximo 2 o 3 en todo el texto si realmente aportan).
        `.trim();
      }

      const prompt = `
Solicitud de copywriting:
• Cliente o marca: ${clientName || 'Marca personal / negocio'}
• Red social: ${network || 'Instagram'}
• Formato: ${format || 'Reel'}
• Tema o idea: ${topic}
• Objetivo de la pieza: ${goal || 'Generar interacción y ventas'}
• Tono deseado: ${tone || 'Profesional y cercano'}

${briefingText ? `${briefingText}\n` : ''}
Instrucción específica:
${taskInstruction}
      `.trim();

      const response = await generateWithRetry(() =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: prompt,
          config: {
            systemInstruction: buildCopySystemInstruction(
              clientName,
              brandVoicePerson,
              audienceAddress
            ),
          },
        })
      );

      const text = sanitizeSpanishText(response.text ?? '');
      if (!text) {
        res.status(502).json({ error: 'La IA no devolvió contenido. Intenta regenerar.' });
        return;
      }
      res.json({ text });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 4. Comprobantes: convertir texto desordenado en filas de entregables
  app.post('/api/ai/receipt-parse', async (req, res) => {
    try {
      const { rawText, defaultDate, voicePerson, clientAddress } = req.body ?? {};
      if (!rawText || !String(rawText).trim()) {
        res.status(400).json({ error: 'Pega primero la lista o descripción de lo que entregaste.' });
        return;
      }

      const ai = getGenAIClient();
      const prompt = `
Convierte el siguiente texto desordenado sobre entregables realizados para un cliente en una lista estructurada de filas para un comprobante de entrega.
No calcules ni inventes precios.

Texto del usuario:
"${rawText}"

Fecha sugerida si el texto no indica una fecha específica: ${defaultDate || new Date().toISOString().slice(0, 10)}

Reglas para cada fila:
- serviceName: nombre corto y claro del servicio o entregable (ej. "Reels mensuales editados", "Animación de logo", "Cobertura de evento").
- description: detalle adicional breve si aplica (ej. "Edición vertical con ritmo dinámico y subtítulos"), o vacío si no hace falta.
- quantity: número entero o decimal positivo (ej. 4 si dijo "4 reels").
- deliveryDate: fecha en formato YYYY-MM-DD (usa la fecha sugerida si no se menciona otra).
- platformFormat: formato o plataforma inferida (ej. "Reel 9:16 · Instagram", "Post · Instagram / Facebook", "Cobertura en sitio · Foto y Video", "Pauta digital · Meta Ads").
      `.trim();

      const response = await generateWithRetry(() =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: prompt,
          config: {
            systemInstruction: buildSystemInstruction(voicePerson, clientAddress),
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                items: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      serviceName: { type: Type.STRING },
                      description: { type: Type.STRING },
                      quantity: { type: Type.NUMBER },
                      deliveryDate: { type: Type.STRING },
                      platformFormat: { type: Type.STRING },
                    },
                    required: ['serviceName', 'description', 'quantity', 'deliveryDate', 'platformFormat'],
                  },
                },
              },
              required: ['items'],
            },
          },
        })
      );

      const raw = (response.text ?? '{"items":[]}').trim();
      const parsed = JSON.parse(raw) as {
        items?: Array<{
          serviceName?: string;
          description: string;
          quantity: number;
          deliveryDate: string;
          platformFormat: string;
        }>;
      };

      const items = (parsed.items ?? []).map((item) => ({
        serviceName: sanitizeSpanishText(item.serviceName || item.description || ''),
        description: item.serviceName ? sanitizeSpanishText(item.description || '') : '',
        quantity: Number(item.quantity) > 0 ? Number(item.quantity) : 1,
        unitPrice: null,
        subtotal: 0,
        deliveryDate: item.deliveryDate || defaultDate || new Date().toISOString().slice(0, 10),
        platformFormat: sanitizeSpanishText(item.platformFormat || ''),
        deliveryLink: '',
      }));

      res.json({ items });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 5. Comprobantes: redactar resumen del periodo
  app.post('/api/ai/receipt-summary', async (req, res) => {
    try {
      const {
        clientName,
        company,
        projectPeriod,
        items,
        senderName,
        senderBrand,
        voicePerson,
        clientAddress,
      } = req.body ?? {};
      if (!clientName || !Array.isArray(items) || items.length === 0) {
        res.status(400).json({ error: 'Agrega el cliente y al menos un entregable antes de redactar el resumen.' });
        return;
      }

      const ai = getGenAIClient();
      const deliverablesText = items
        .map(
          (i: {
            serviceName?: string;
            description?: string;
            quantity: number;
            platformFormat?: string;
          }) => {
            const name = i.serviceName
              ? `${i.serviceName}${i.description ? ` (${i.description})` : ''}`
              : i.description || '';
            return `• ${i.quantity} × ${name}${i.platformFormat ? ` (${i.platformFormat})` : ''}`;
          }
        )
        .join('\n');

      const prompt = `
Redacta un único párrafo breve (entre 3 y 4 líneas, máximo 75 palabras) que describa los entregables incluidos en este comprobante para el cliente y periodo indicados.

Proveedor: ${senderName || 'Rubén Peñate'} (${senderBrand || 'Nodo Latam · Content Lab'}).
Cliente: ${clientName}${company ? ` de ${company}` : ''}.
Proyecto o periodo: ${projectPeriod || 'Servicios de contenido'}.
Lista de entregables de este comprobante:
${deliverablesText}

Regla obligatoria: Describe únicamente los entregables enumerados en la lista anterior (sus cantidades y formatos si aparecen). NO afirmes que se completaron "todos los servicios acordados", NO hables de "cumplimiento total", y NO compares ni hagas referencia a ninguna cotización o acuerdo previo. Debe sonar profesional, cercano y claro. No uses saludo ni firma, solo el párrafo descriptivo.
      `.trim();

      const response = await generateWithRetry(() =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: prompt,
          config: {
            systemInstruction: buildSystemInstruction(voicePerson, clientAddress),
          },
        })
      );

      const text = sanitizeSpanishText(response.text ?? '');
      if (!text) {
        res.status(502).json({ error: 'La IA no devolvió el resumen. Intenta nuevamente.' });
        return;
      }
      res.json({ text });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Estudio Rubén listo en http://localhost:${PORT}`);
  });
}

startServer();
