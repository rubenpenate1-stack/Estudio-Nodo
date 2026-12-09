import React, { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  Check,
  Copy,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  BriefingRecord,
  ClientAddressForm,
  ClientRecord,
  ContentFormat,
  CopyMode,
  FavoriteCopy,
  SocialNetwork,
  StudioSettings,
  VoicePerson,
} from '../types';
import { createId, formatDateSpanish } from '../lib/format';
import { generateCopyWithAI } from '../lib/ai';
import { clearDraft, loadDraft, saveDraft } from '../storage';
import { ConfirmModal } from './ConfirmModal';

interface CopyDraft {
  clientName: string;
  network: SocialNetwork;
  format: ContentFormat;
  topic: string;
  goal: string;
  tone: string;
  brandVoicePerson: VoicePerson;
  audienceAddress: ClientAddressForm;
  results: Partial<Record<CopyMode, string>>;
}

const DEFAULT_GOAL = 'Atraer clientes y generar mensajes directos';
const DEFAULT_TONE = 'Profesional, cercano y claro';

function createFreshCopyDraft(): CopyDraft {
  return {
    clientName: '',
    network: 'Instagram',
    format: 'Reel',
    topic: '',
    goal: DEFAULT_GOAL,
    tone: DEFAULT_TONE,
    brandVoicePerson: 'plural',
    audienceAddress: 'tu',
    results: {},
  };
}

function isCopyDraftEmpty(draft: CopyDraft): boolean {
  return (
    !draft.clientName &&
    draft.network === 'Instagram' &&
    draft.format === 'Reel' &&
    !draft.topic &&
    draft.goal === DEFAULT_GOAL &&
    draft.tone === DEFAULT_TONE &&
    draft.brandVoicePerson === 'plural' &&
    draft.audienceAddress === 'tu' &&
    Object.keys(draft.results).length === 0
  );
}

interface CopyTabProps {
  settings: StudioSettings;
  clients: ClientRecord[];
  briefings: BriefingRecord[];
  favoriteCopies: FavoriteCopy[];
  onSaveFavorite: (fav: FavoriteCopy) => void;
  onDeleteFavorite: (id: string) => void;
  onUpdateBriefingVoice?: (
    briefingId: string,
    brandVoicePerson: VoicePerson,
    audienceAddress: ClientAddressForm
  ) => void;
  onShowToast: (message: string, variant?: 'success' | 'error' | 'info') => void;
}

const NETWORKS: SocialNetwork[] = [
  'Instagram',
  'TikTok',
  'Facebook',
  'LinkedIn',
];
const FORMATS: ContentFormat[] = ['Reel', 'Carrusel', 'Post', 'Historia'];

const MODE_LABELS: Record<CopyMode, string> = {
  hooks: 'Hooks (10 ganchos)',
  reel: 'Guion de Reel (30 a 45 s)',
  caption: 'Caption + Hashtags',
};

export const CopyTab: React.FC<CopyTabProps> = ({
  clients,
  briefings,
  favoriteCopies,
  onSaveFavorite,
  onDeleteFavorite,
  onUpdateBriefingVoice,
  onShowToast,
}) => {
  const initialDraft = loadDraft<CopyDraft>('copy', createFreshCopyDraft());
  const [clientName, setClientName] = useState(initialDraft.clientName);
  const [network, setNetwork] = useState<SocialNetwork>(initialDraft.network);
  const [format, setFormat] = useState<ContentFormat>(initialDraft.format);
  const [topic, setTopic] = useState(initialDraft.topic);
  const [goal, setGoal] = useState(initialDraft.goal);
  const [tone, setTone] = useState(initialDraft.tone);
  const [brandVoicePerson, setBrandVoicePerson] = useState<VoicePerson>(
    initialDraft.brandVoicePerson === 'singular' ? 'singular' : 'plural'
  );
  const [audienceAddress, setAudienceAddress] = useState<ClientAddressForm>(
    initialDraft.audienceAddress === 'usted' ? 'usted' : 'tu'
  );

  const [results, setResults] = useState<Partial<Record<CopyMode, string>>>(
    initialDraft.results
  );
  const [loadingMode, setLoadingMode] = useState<CopyMode | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [topicError, setTopicError] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FavoriteCopy | null>(null);
  const lastSyncedBriefingIdRef = React.useRef<string | null>(null);

  useEffect(() => {
    const current: CopyDraft = {
      clientName,
      network,
      format,
      topic,
      goal,
      tone,
      brandVoicePerson,
      audienceAddress,
      results,
    };
    if (isCopyDraftEmpty(current)) {
      clearDraft('copy');
    } else {
      saveDraft('copy', current);
    }
  }, [
    clientName,
    network,
    format,
    topic,
    goal,
    tone,
    brandVoicePerson,
    audienceAddress,
    results,
  ]);

  const handleResetForm = () => {
    clearDraft('copy');
    const fresh = createFreshCopyDraft();
    setClientName(fresh.clientName);
    setNetwork(fresh.network);
    setFormat(fresh.format);
    setTopic(fresh.topic);
    setGoal(fresh.goal);
    setTone(fresh.tone);
    setBrandVoicePerson(fresh.brandVoicePerson);
    setAudienceAddress(fresh.audienceAddress);
    setResults({});
    setTopicError(null);
    setAiError(null);
    lastSyncedBriefingIdRef.current = null;
  };

  const clientOptions = useMemo(() => {
    const names = new Set<string>();
    clients.forEach((c) => names.add(c.name));
    briefings.forEach((b) => names.add(b.clientName));
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [clients, briefings]);

  const matchedBriefing = useMemo(() => {
    const clean = clientName.trim().toLowerCase();
    if (!clean) return null;
    return (
      briefings.find((b) => b.clientName.trim().toLowerCase() === clean) ?? null
    );
  }, [clientName, briefings]);

  // Al cambiar de cliente y detectar un briefing, cargar su preferencia de voz guardada
  useEffect(() => {
    if (!matchedBriefing) {
      lastSyncedBriefingIdRef.current = null;
      return;
    }
    if (lastSyncedBriefingIdRef.current !== matchedBriefing.id) {
      lastSyncedBriefingIdRef.current = matchedBriefing.id;
      setBrandVoicePerson(
        matchedBriefing.brandVoicePerson === 'singular' ? 'singular' : 'plural'
      );
      setAudienceAddress(
        matchedBriefing.audienceAddress === 'usted' ? 'usted' : 'tu'
      );
    }
  }, [matchedBriefing]);

  const handleBrandVoiceChange = (nextVoice: VoicePerson) => {
    setBrandVoicePerson(nextVoice);
    if (matchedBriefing && onUpdateBriefingVoice) {
      onUpdateBriefingVoice(matchedBriefing.id, nextVoice, audienceAddress);
    }
  };

  const handleAudienceAddressChange = (nextAddress: ClientAddressForm) => {
    setAudienceAddress(nextAddress);
    if (matchedBriefing && onUpdateBriefingVoice) {
      onUpdateBriefingVoice(matchedBriefing.id, brandVoicePerson, nextAddress);
    }
  };

  const handleGenerate = async (mode: CopyMode) => {
    setAiError(null);
    if (!topic.trim()) {
      setTopicError('Escribe el tema o idea principal');
      onShowToast('Escribe el tema en el paso 1 antes de generar', 'error');
      return;
    }
    setTopicError(null);

    if (matchedBriefing && onUpdateBriefingVoice) {
      onUpdateBriefingVoice(
        matchedBriefing.id,
        brandVoicePerson,
        audienceAddress
      );
    }

    setLoadingMode(mode);
    try {
      const text = await generateCopyWithAI({
        mode,
        clientName: clientName.trim() || 'Marca general',
        network,
        format,
        topic: topic.trim(),
        goal: goal.trim(),
        tone: tone.trim(),
        briefingContext: matchedBriefing
          ? (matchedBriefing.sections as unknown as Record<string, string>)
          : null,
        brandVoicePerson,
        audienceAddress,
      });
      setResults((prev) => ({ ...prev, [mode]: text }));
      onShowToast(`${MODE_LABELS[mode]} listo en el paso 2`);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'No se pudo generar el texto con IA';
      setAiError(msg);
      onShowToast(msg, 'error');
    } finally {
      setLoadingMode(null);
    }
  };

  const handleCopyText = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      onShowToast('Copiado');
      setTimeout(() => {
        setCopiedId((current) => (current === id ? null : current));
      }, 1800);
    } catch {
      onShowToast(
        'No se pudo copiar al portapapeles en este navegador',
        'error'
      );
    }
  };

  const handleSaveToFavorites = (mode: CopyMode) => {
    const content = results[mode];
    if (!content) return;
    const fav: FavoriteCopy = {
      id: createId('copy'),
      createdAt: new Date().toISOString().slice(0, 10),
      clientName: clientName.trim() || 'General',
      network,
      format,
      mode,
      topic: topic.trim(),
      goal: goal.trim(),
      tone: tone.trim(),
      content,
    };
    onSaveFavorite(fav);
    onShowToast(`${MODE_LABELS[mode]} guardado en favoritos`);
  };

  const activeModes = (Object.keys(results) as CopyMode[]).filter(
    (m) => Boolean(results[m])
  );

  return (
    <div className="space-y-12">
      {/* PASO 1: Contexto y tema */}
      <section className="rounded-xl border border-[#b2b1b6] bg-[#eae5e0]/50 p-5 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#b2b1b6] pb-4">
          <div className="flex items-center gap-3">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#000a29] text-xs font-bold text-white">
              1
            </span>
            <div>
              <h2 className="text-base font-bold text-[#000a29] sm:text-lg">
                Contexto y tema
              </h2>
              <p className="text-xs text-[#7a7f8a]">
                Elige cliente, formato y qué quieres comunicar.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleResetForm}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#b2b1b6] bg-white px-3.5 py-2 text-xs font-semibold text-[#3b404c] transition-colors hover:bg-[#eae5e0] whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Limpiar formulario
          </button>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#3b404c]">
              Cliente (guardado o nuevo)
            </label>
            <input
              type="text"
              list="copy-clients-list"
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              placeholder="Elige o escribe un cliente..."
              className="w-full rounded-lg border border-[#b2b1b6] bg-white px-3.5 py-2.5 text-sm text-[#3b404c] placeholder:text-[#7a7f8a]/70 focus:border-[#007491] focus:outline-none"
            />
            <datalist id="copy-clients-list">
              {clientOptions.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
            {matchedBriefing && (
              <p className="mt-1.5 text-xs font-semibold text-[#007491]">
                Briefing detectado: se usará automáticamente como contexto.
              </p>
            )}
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#3b404c]">
              Red social
            </label>
            <select
              value={network}
              onChange={(e) => setNetwork(e.target.value as SocialNetwork)}
              className="w-full rounded-lg border border-[#b2b1b6] bg-white px-3.5 py-2.5 text-sm text-[#3b404c] focus:border-[#007491] focus:outline-none"
            >
              {NETWORKS.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#3b404c]">
              Formato
            </label>
            <select
              value={format}
              onChange={(e) => setFormat(e.target.value as ContentFormat)}
              className="w-full rounded-lg border border-[#b2b1b6] bg-white px-3.5 py-2.5 text-sm text-[#3b404c] focus:border-[#007491] focus:outline-none"
            >
              {FORMATS.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="md:col-span-2">
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[#3b404c]">
              <span
                className="inline-block h-2 w-2 rounded-full bg-[#d87043]"
                aria-hidden="true"
              />
              Tema o idea principal
            </label>
            <textarea
              rows={2}
              value={topic}
              onChange={(e) => {
                setTopic(e.target.value);
                if (e.target.value.trim()) setTopicError(null);
                if (aiError) setAiError(null);
              }}
              placeholder="Ej. Mostrar por qué el café molido al momento conserva mejor el aroma en casa y cómo pedir por WhatsApp."
              className={`w-full rounded-lg border bg-white px-3.5 py-2.5 text-sm text-[#3b404c] placeholder:text-[#7a7f8a]/70 focus:outline-none ${
                topicError
                  ? 'border-[#d87043] ring-1 ring-[#d87043]/30'
                  : 'border-[#b2b1b6] focus:border-[#007491]'
              }`}
            />
            {topicError && (
              <p className="mt-1 text-xs font-semibold text-[#d87043]">
                {topicError}
              </p>
            )}
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#3b404c]">
              Objetivo de la publicación
            </label>
            <input
              type="text"
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder="Ej. Comentarios, guardados, ventas por mensaje..."
              className="w-full rounded-lg border border-[#b2b1b6] bg-white px-3.5 py-2.5 text-sm text-[#3b404c] focus:border-[#007491] focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#3b404c]">
              Tono deseado
            </label>
            <input
              type="text"
              value={tone}
              onChange={(e) => setTone(e.target.value)}
              placeholder="Ej. Cercano, experto, directo..."
              className="w-full rounded-lg border border-[#b2b1b6] bg-white px-3.5 py-2.5 text-sm text-[#3b404c] focus:border-[#007491] focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#3b404c]">
              La marca habla como
            </label>
            <select
              value={brandVoicePerson}
              onChange={(e) =>
                handleBrandVoiceChange(e.target.value as VoicePerson)
              }
              className="w-full rounded-lg border border-[#b2b1b6] bg-white px-3.5 py-2.5 text-sm text-[#3b404c] focus:border-[#007491] focus:outline-none"
            >
              <option value="plural">Nosotros (marca / equipo)</option>
              <option value="singular">Yo (marca personal)</option>
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#3b404c]">
              Trato a la audiencia
            </label>
            <select
              value={audienceAddress}
              onChange={(e) =>
                handleAudienceAddressChange(
                  e.target.value as ClientAddressForm
                )
              }
              className="w-full rounded-lg border border-[#b2b1b6] bg-white px-3.5 py-2.5 text-sm text-[#3b404c] focus:border-[#007491] focus:outline-none"
            >
              <option value="tu">Tú</option>
              <option value="usted">Usted</option>
            </select>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap gap-3 border-t border-[#b2b1b6] pt-5">
          <button
            type="button"
            onClick={() => handleGenerate('hooks')}
            disabled={loadingMode !== null}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#000a29] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#007491] disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <Sparkles className="h-4 w-4" />
            {loadingMode === 'hooks' ? 'Pensando…' : 'Hooks'}
          </button>

          <button
            type="button"
            onClick={() => handleGenerate('reel')}
            disabled={loadingMode !== null}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#007491] bg-white px-5 py-2.5 text-sm font-semibold text-[#007491] transition-colors hover:bg-[#007491] hover:text-white disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <Sparkles className="h-4 w-4" />
            {loadingMode === 'reel' ? 'Pensando…' : 'Guion de Reel'}
          </button>

          <button
            type="button"
            onClick={() => handleGenerate('caption')}
            disabled={loadingMode !== null}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#007491] bg-white px-5 py-2.5 text-sm font-semibold text-[#007491] transition-colors hover:bg-[#007491] hover:text-white disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <Sparkles className="h-4 w-4" />
            {loadingMode === 'caption' ? 'Pensando…' : 'Caption'}
          </button>
        </div>

        {aiError && (
          <p className="mt-4 rounded-lg border border-[#d87043] border-l-4 bg-[#d87043]/10 px-3.5 py-2.5 text-xs font-semibold text-[#c25a2d]">
            {aiError}
          </p>
        )}
      </section>

      {/* PASO 2: Propuestas generadas y favoritos */}
      <section className="space-y-8">
        <div className="flex items-center gap-3">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#000a29] text-xs font-bold text-white">
            2
          </span>
          <div>
            <h2 className="text-base font-bold text-[#000a29] sm:text-lg">
              Propuestas y favoritos
            </h2>
            <p className="text-xs text-[#7a7f8a]">
              Copia, regenera o guarda las mejores ideas para cada cliente.
            </p>
          </div>
        </div>

        {activeModes.length > 0 && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {activeModes.map((mode) => {
              const content = results[mode] ?? '';
              return (
                <div
                  key={mode}
                  className="flex flex-col justify-between rounded-xl border border-[#b2b1b6] bg-white p-5 sm:p-6"
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#eae5e0] pb-3">
                      <h4 className="text-base font-bold text-[#000a29]">
                        {MODE_LABELS[mode]}
                      </h4>
                      <span className="text-xs font-medium text-[#7a7f8a]">
                        {network} · {format}
                      </span>
                    </div>

                    <div className="mt-4 whitespace-pre-wrap text-sm leading-relaxed text-[#3b404c]">
                      {content}
                    </div>
                  </div>

                  <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-[#eae5e0] pt-4">
                    <button
                      type="button"
                      onClick={() => handleCopyText(content, `res-${mode}`)}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#b2b1b6] bg-white px-3.5 py-2 text-xs font-semibold text-[#000a29] transition-colors hover:bg-[#eae5e0] whitespace-nowrap shrink-0"
                    >
                      {copiedId === `res-${mode}` ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-[#007491]" />
                          Copiado
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          Copiar
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleGenerate(mode)}
                      disabled={loadingMode !== null}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#b2b1b6] bg-white px-3.5 py-2 text-xs font-semibold text-[#3b404c] transition-colors hover:bg-[#eae5e0] disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      {loadingMode === mode ? 'Pensando…' : 'Regenerar'}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSaveToFavorites(mode)}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#007491] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#000a29] whitespace-nowrap shrink-0"
                    >
                      <Bookmark className="h-3.5 w-3.5" />
                      Guardar en favoritos
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="border-t border-[#b2b1b6] pt-6">
          <div className="mb-4">
            <h3 className="text-lg font-bold text-[#000a29]">
              Copys favoritos guardados
            </h3>
            <p className="text-xs text-[#7a7f8a]">
              {favoriteCopies.length}{' '}
              {favoriteCopies.length === 1
                ? 'copy guardado'
                : 'copys guardados'}
            </p>
          </div>

          {favoriteCopies.length === 0 ? (
            <div className="rounded-xl border border-[#b2b1b6] bg-[#eae5e0]/60 px-6 py-12 text-center">
              <p className="text-sm font-semibold text-[#3b404c]">
                Aún no tienes copys favoritos. Genera uno arriba y guárdalo ↑
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {favoriteCopies.map((fav) => (
                <div
                  key={fav.id}
                  className="flex flex-col justify-between rounded-xl border border-[#b2b1b6] bg-white p-5"
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#7a7f8a]">
                      <span className="font-semibold text-[#007491]">
                        {fav.clientName} · {fav.network} · {fav.format}
                      </span>
                      <span>{formatDateSpanish(fav.createdAt)}</span>
                    </div>
                    <p className="mt-1 text-sm font-bold text-[#000a29]">
                      {MODE_LABELS[fav.mode]} — {fav.topic}
                    </p>
                    <div className="mt-3 max-h-56 overflow-y-auto whitespace-pre-wrap text-xs leading-relaxed text-[#3b404c]">
                      {fav.content}
                    </div>
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-[#eae5e0] pt-3">
                    <button
                      type="button"
                      onClick={() => handleCopyText(fav.content, fav.id)}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#b2b1b6] bg-[#eae5e0]/60 px-3 py-1.5 text-xs font-semibold text-[#000a29] transition-colors hover:bg-[#000a29] hover:text-white whitespace-nowrap shrink-0"
                    >
                      {copiedId === fav.id ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          Copiado
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          Copiar texto
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(fav)}
                      title="Eliminar de favoritos"
                      className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg text-[#7a7f8a] transition-colors hover:bg-[#eae5e0] hover:text-[#d87043]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Eliminar copy favorito"
        message={
          deleteTarget
            ? `¿Seguro que deseas eliminar este copy guardado de ${deleteTarget.clientName}?`
            : ''
        }
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            onDeleteFavorite(deleteTarget.id);
            setDeleteTarget(null);
            onShowToast('Copy eliminado de favoritos', 'info');
          }
        }}
      />
    </div>
  );
};
