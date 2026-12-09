import React, { useEffect, useState } from 'react';
import {
  Download,
  FolderOpen,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  EMPTY_BRIEFING_ANSWERS,
  EMPTY_BRIEFING_SECTIONS,
} from '../defaults';
import {
  BriefingAnswers,
  BriefingRecord,
  BriefingSections,
  ClientRecord,
  StudioSettings,
} from '../types';
import { createId, formatDateSpanish } from '../lib/format';
import { organizeBriefingWithAI } from '../lib/ai';
import { generateBriefingPDF } from '../lib/pdf';
import { clearDraft, loadDraft, saveDraft } from '../storage';
import { ConfirmModal } from './ConfirmModal';

interface BriefingDraft {
  editingId: string | null;
  answers: BriefingAnswers;
  sections: BriefingSections;
}

function createFreshBriefingDraft(): BriefingDraft {
  return {
    editingId: null,
    answers: { ...EMPTY_BRIEFING_ANSWERS },
    sections: { ...EMPTY_BRIEFING_SECTIONS },
  };
}

function isBriefingDraftEmpty(draft: BriefingDraft): boolean {
  const hasAnswer = Object.values(draft.answers).some((v) => v.length > 0);
  const hasSection = Object.values(draft.sections).some(
    (v) => (v ?? '').length > 0
  );
  return !draft.editingId && !hasAnswer && !hasSection;
}

interface BriefingTabProps {
  settings: StudioSettings;
  clients: ClientRecord[];
  briefings: BriefingRecord[];
  onSaveBriefing: (briefing: BriefingRecord) => void;
  onDeleteBriefing: (id: string) => void;
  onShowToast: (message: string, variant?: 'success' | 'error' | 'info') => void;
}

const QUESTION_FIELDS: Array<{
  key: keyof BriefingAnswers;
  label: string;
  placeholder: string;
  required?: boolean;
  multiline?: boolean;
}> = [
  {
    key: 'businessName',
    label: '1. Nombre del negocio o marca',
    placeholder: 'Ej. Café del Volcán · El Salvador',
    required: true,
  },
  {
    key: 'businessActivity',
    label: '2. ¿A qué se dedica y qué vende?',
    placeholder:
      'Ej. Tostaduría artesanal de café de altura y cafetería en Santa Tecla. Venta de bolsas de café y bebidas.',
    multiline: true,
  },
  {
    key: 'locationAndPresence',
    label: '3. País o ciudad y presencia digital actual',
    placeholder:
      'Ej. San Salvador, El Salvador. Cuenta con página web básica y perfil en Instagram sin constancia.',
  },
  {
    key: 'activeNetworks',
    label: '4. Redes sociales activas',
    placeholder:
      'Ej. Instagram (4,200 seguidores), Facebook (2,100), TikTok recién abierto.',
  },
  {
    key: 'idealClient',
    label: '5. Cliente ideal (edad, género, intereses, poder adquisitivo)',
    placeholder:
      'Ej. Hombres y mujeres de 25 a 45 años, profesionales, amantes del café especial, nivel medio-alto.',
    multiline: true,
  },
  {
    key: 'competitors',
    label: '6. Competidores principales',
    placeholder:
      'Ej. Viva Espresso, Cadejo Coffee, cafeterías boutique de Escalón y Santa Elena.',
  },
  {
    key: 'mainGoal',
    label:
      '7. Objetivo principal en redes (ventas, reconocimiento, comunidad, tráfico)',
    placeholder:
      'Ej. Incrementar visitas a sucursal entre semana y pedidos de café molido por WhatsApp.',
  },
  {
    key: 'visualIdentity',
    label: '8. Identidad visual (colores, tipografía, logo)',
    placeholder:
      'Ej. Logo en azul y blanco, estilo limpio editorial, tipografía sin serif.',
  },
  {
    key: 'forbiddenTopics',
    label: '9. Temas o contenidos que NO quieren publicar',
    placeholder:
      'Ej. Política, humor vulgar, memes de baja calidad o comparaciones directas con otras marcas.',
    multiline: true,
  },
  {
    key: 'monthlyBudget',
    label: '10. Presupuesto mensual aproximado para redes',
    placeholder: 'Ej. $450 producción + $150 en pauta digital.',
  },
];

const SECTION_FIELDS: Array<{
  key: keyof BriefingSections;
  label: string;
  rows: number;
}> = [
  { key: 'resumenNegocio', label: 'Resumen del negocio', rows: 3 },
  { key: 'publicoObjetivo', label: 'Público objetivo', rows: 3 },
  { key: 'competencia', label: 'Competencia', rows: 2 },
  { key: 'objetivos', label: 'Objetivos', rows: 3 },
  { key: 'tonoEstilo', label: 'Tono y estilo sugeridos', rows: 3 },
  { key: 'temasProhibidos', label: 'Temas prohibidos', rows: 2 },
  {
    key: 'pilaresContenido',
    label: '3 pilares de contenido recomendados',
    rows: 4,
  },
  { key: 'siguientesPasos', label: 'Siguientes pasos', rows: 3 },
  {
    key: 'datosPorConfirmar',
    label: 'Datos por confirmar con el cliente',
    rows: 4,
  },
];

export const BriefingTab: React.FC<BriefingTabProps> = ({
  settings,
  clients,
  briefings,
  onSaveBriefing,
  onDeleteBriefing,
  onShowToast,
}) => {
  const initialDraft = loadDraft<BriefingDraft>(
    'briefing',
    createFreshBriefingDraft()
  );
  const [editingId, setEditingId] = useState<string | null>(
    initialDraft.editingId
  );
  const [answers, setAnswers] = useState<BriefingAnswers>({
    ...EMPTY_BRIEFING_ANSWERS,
    ...initialDraft.answers,
  });
  const [sections, setSections] = useState<BriefingSections>({
    ...EMPTY_BRIEFING_SECTIONS,
    ...initialDraft.sections,
  });
  const [skipDraftSaveOnce, setSkipDraftSaveOnce] = useState(false);

  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{
    businessName?: string;
    sections?: string;
  }>({});
  const [deleteTarget, setDeleteTarget] = useState<BriefingRecord | null>(null);

  useEffect(() => {
    if (skipDraftSaveOnce) {
      setSkipDraftSaveOnce(false);
      return;
    }
    const current: BriefingDraft = { editingId, answers, sections };
    if (isBriefingDraftEmpty(current)) {
      clearDraft('briefing');
    } else {
      saveDraft('briefing', current);
    }
  }, [editingId, answers, sections, skipDraftSaveOnce]);

  const handleAnswerChange = (key: keyof BriefingAnswers, value: string) => {
    setAnswers((prev) => ({ ...prev, [key]: value }));
    if (aiError) setAiError(null);
    if (key === 'businessName' && value.trim()) {
      setFieldErrors((prev) => ({ ...prev, businessName: undefined }));
    }
  };

  const handleSectionChange = (key: keyof BriefingSections, value: string) => {
    setSections((prev) => ({ ...prev, [key]: value }));
    if (value.trim()) {
      setFieldErrors((prev) => ({ ...prev, sections: undefined }));
    }
  };

  const handleNewBriefing = () => {
    clearDraft('briefing');
    setEditingId(null);
    setAnswers({ ...EMPTY_BRIEFING_ANSWERS });
    setSections({ ...EMPTY_BRIEFING_SECTIONS });
    setFieldErrors({});
    setAiError(null);
  };

  const handleLoadBriefing = (b: BriefingRecord) => {
    setEditingId(b.id);
    setAnswers({ ...EMPTY_BRIEFING_ANSWERS, ...b.answers });
    setSections({ ...EMPTY_BRIEFING_SECTIONS, ...b.sections });
    setFieldErrors({});
    setAiError(null);
    onShowToast(`Briefing de ${b.clientName} cargado`, 'info');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOrganizeAI = async () => {
    setAiError(null);
    if (!answers.businessName.trim()) {
      setFieldErrors({
        businessName: 'Escribe el nombre del negocio o marca',
      });
      onShowToast('Escribe el nombre del negocio en el paso 1', 'error');
      return;
    }

    setAiLoading(true);
    try {
      const organized = await organizeBriefingWithAI({
        answers: answers as unknown as Record<string, string>,
        voicePerson: settings.aiVoicePerson,
        clientAddress: settings.aiClientAddress,
      });
      setSections(organized);
      setFieldErrors({});
      onShowToast('Briefing ordenado con IA. Revisa las secciones del paso 2');
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'No se pudo ordenar el briefing con IA';
      setAiError(msg);
      onShowToast(msg, 'error');
    } finally {
      setAiLoading(false);
    }
  };

  const buildRecord = (): BriefingRecord | null => {
    const clientName = answers.businessName.trim();
    if (!clientName) {
      setFieldErrors((prev) => ({
        ...prev,
        businessName: 'Escribe el nombre del negocio o marca',
      }));
      onShowToast('Escribe el nombre del negocio en el paso 1', 'error');
      return null;
    }

    const existingForClient = briefings.find(
      (b) =>
        b.id === editingId ||
        b.clientName.trim().toLowerCase() === clientName.toLowerCase()
    );

    return {
      id: existingForClient?.id ?? createId('brief'),
      clientName,
      updatedAt: new Date().toISOString().slice(0, 10),
      answers: { ...answers, businessName: clientName },
      sections: { ...sections },
      brandVoicePerson: existingForClient?.brandVoicePerson ?? 'plural',
      audienceAddress: existingForClient?.audienceAddress ?? 'tu',
    };
  };

  const handleSave = () => {
    const record = buildRecord();
    if (!record) return;
    setSkipDraftSaveOnce(true);
    clearDraft('briefing');
    setEditingId(record.id);
    onSaveBriefing(record);
    onShowToast(`Briefing de ${record.clientName} guardado`);
  };

  const handleDownloadPDF = async () => {
    const record = buildRecord();
    if (!record) return;

    const hasAnySection = Object.values(record.sections).some(
      (v) => v.trim().length > 0
    );
    if (!hasAnySection) {
      setFieldErrors((prev) => ({
        ...prev,
        sections:
          'Ordena el briefing con IA o llena al menos una sección antes de descargar el PDF',
      }));
      onShowToast('Completa las secciones del paso 2 antes del PDF', 'error');
      return;
    }

    setPdfLoading(true);
    try {
      setSkipDraftSaveOnce(true);
      clearDraft('briefing');
      setEditingId(record.id);
      onSaveBriefing(record);
      await generateBriefingPDF(record, settings);
      onShowToast(`Briefing de ${record.clientName} guardado y descargado`);
    } catch {
      onShowToast('No se pudo generar el PDF del briefing', 'error');
    } finally {
      setPdfLoading(false);
    }
  };

  return (
    <div className="space-y-12">
      <div className="grid grid-cols-1 gap-8 xl:grid-cols-12">
        {/* PASO 1: Cuestionario del cliente */}
        <section className="rounded-xl border border-[#b2b1b6] bg-[#eae5e0]/50 p-5 sm:p-7 xl:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#b2b1b6] pb-4">
            <div className="flex items-center gap-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#000a29] text-xs font-bold text-white">
                1
              </span>
              <div>
                <h2 className="text-base font-bold text-[#000a29] sm:text-lg">
                  Cuestionario del cliente
                </h2>
                <p className="text-xs text-[#7a7f8a]">
                  10 preguntas clave para conocer la marca.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleNewBriefing}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#b2b1b6] bg-white px-3.5 py-2 text-xs font-semibold text-[#3b404c] transition-colors hover:bg-[#eae5e0] whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Limpiar formulario
            </button>
          </div>

          <div className="mt-5 space-y-4">
            {QUESTION_FIELDS.map((field) => {
              const hasBusinessError =
                field.key === 'businessName' && Boolean(fieldErrors.businessName);
              return (
                <div key={field.key}>
                  <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[#3b404c]">
                    {field.required && (
                      <span
                        className="inline-block h-2 w-2 rounded-full bg-[#d87043]"
                        aria-hidden="true"
                      />
                    )}
                    {field.label}
                  </label>
                  {field.multiline ? (
                    <textarea
                      rows={2}
                      value={answers[field.key]}
                      onChange={(e) =>
                        handleAnswerChange(field.key, e.target.value)
                      }
                      placeholder={field.placeholder}
                      className="w-full rounded-lg border border-[#b2b1b6] bg-white px-3.5 py-2 text-sm text-[#3b404c] placeholder:text-[#7a7f8a]/70 focus:border-[#007491] focus:outline-none"
                    />
                  ) : (
                    <input
                      type="text"
                      list={
                        field.key === 'businessName'
                          ? 'saved-clients-briefing'
                          : undefined
                      }
                      value={answers[field.key]}
                      onChange={(e) =>
                        handleAnswerChange(field.key, e.target.value)
                      }
                      placeholder={field.placeholder}
                      className={`w-full rounded-lg border bg-white px-3.5 py-2.5 text-sm text-[#3b404c] placeholder:text-[#7a7f8a]/70 focus:outline-none ${
                        hasBusinessError
                          ? 'border-[#d87043] ring-1 ring-[#d87043]/30'
                          : 'border-[#b2b1b6] focus:border-[#007491]'
                      }`}
                    />
                  )}
                  {hasBusinessError && (
                    <p className="mt-1 text-xs font-semibold text-[#d87043]">
                      {fieldErrors.businessName}
                    </p>
                  )}
                </div>
              );
            })}
            <datalist id="saved-clients-briefing">
              {clients.map((c) => (
                <option key={c.id} value={c.name} />
              ))}
            </datalist>
          </div>

          <div className="mt-6 space-y-3 border-t border-[#b2b1b6] pt-5">
            {aiError && (
              <p className="rounded-lg border border-[#d87043] border-l-4 bg-[#d87043]/10 px-3.5 py-2.5 text-xs font-semibold text-[#c25a2d]">
                {aiError}
              </p>
            )}
            <button
              type="button"
              onClick={handleOrganizeAI}
              disabled={aiLoading}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#000a29] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#007491] disabled:opacity-60"
            >
              <Sparkles className="h-4 w-4" />
              {aiLoading ? 'Pensando…' : 'Ordenar con IA'}
            </button>
          </div>
        </section>

        {/* PASO 2: Briefing estratégico y PDF */}
        <section className="rounded-xl border border-[#b2b1b6] bg-white p-5 sm:p-7 xl:col-span-6">
          <div className="flex items-center gap-3 border-b border-[#eae5e0] pb-4">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#000a29] text-xs font-bold text-white">
              2
            </span>
            <div>
              <h2 className="text-base font-bold text-[#000a29] sm:text-lg">
                Briefing estratégico y PDF
              </h2>
              <p className="text-xs text-[#7a7f8a]">
                Revisa o edita las secciones antes de guardar o descargar.
              </p>
            </div>
          </div>

          {fieldErrors.sections && (
            <p className="mt-4 text-xs font-semibold text-[#d87043]">
              {fieldErrors.sections}
            </p>
          )}

          <div className="mt-5 space-y-4">
            {SECTION_FIELDS.map((sec) => (
              <div key={sec.key}>
                <label className="mb-1.5 block text-xs font-bold text-[#000a29]">
                  {sec.label}
                </label>
                <textarea
                  rows={sec.rows}
                  value={sections[sec.key] ?? ''}
                  onChange={(e) => handleSectionChange(sec.key, e.target.value)}
                  placeholder={`Contenido de ${sec.label.toLowerCase()}...`}
                  className="w-full rounded-lg border border-[#b2b1b6] bg-[#eae5e0]/35 px-3.5 py-2 text-sm leading-relaxed text-[#3b404c] placeholder:text-[#7a7f8a]/65 focus:border-[#007491] focus:bg-white focus:outline-none"
                />
              </div>
            ))}
          </div>

          <div className="mt-6 flex flex-wrap justify-end gap-3 border-t border-[#b2b1b6] pt-5">
            <button
              type="button"
              onClick={handleSave}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#007491] bg-white px-4 py-2 text-sm font-semibold text-[#007491] transition-colors hover:bg-[#007491] hover:text-white whitespace-nowrap shrink-0"
            >
              <Save className="h-4 w-4" />
              Guardar briefing
            </button>
            <button
              type="button"
              onClick={handleDownloadPDF}
              disabled={pdfLoading}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#000a29] px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#007491] disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <Download className="h-4 w-4" />
              {pdfLoading ? 'Generando PDF...' : 'Descargar PDF'}
            </button>
          </div>
        </section>
      </div>

      {/* Briefings guardados por cliente */}
      <section className="border-t border-[#b2b1b6] pt-8">
        <div className="mb-4">
          <h3 className="text-lg font-bold text-[#000a29]">
            Briefings guardados por cliente
          </h3>
          <p className="text-xs text-[#7a7f8a]">
            Al guardar un briefing, la pestaña Copy lo usará automáticamente como contexto para ese cliente.
          </p>
        </div>

        {briefings.length === 0 ? (
          <div className="rounded-xl border border-[#b2b1b6] bg-[#eae5e0]/60 px-6 py-12 text-center">
            <p className="text-sm font-semibold text-[#3b404c]">
              Aún no tienes briefings guardados. Completa el paso 1 ↑
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {briefings.map((b) => (
              <div
                key={b.id}
                className="flex flex-col justify-between rounded-xl border border-[#b2b1b6] bg-white p-5"
              >
                <div>
                  <p className="text-xs text-[#7a7f8a]">
                    Actualizado: {formatDateSpanish(b.updatedAt)}
                  </p>
                  <h4 className="mt-1 text-base font-bold text-[#000a29]">
                    {b.clientName}
                  </h4>
                  <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-[#3b404c]">
                    {b.sections.resumenNegocio ||
                      b.answers.businessActivity ||
                      'Sin resumen registrado.'}
                  </p>
                </div>

                <div className="mt-4 flex items-center justify-between gap-2 border-t border-[#eae5e0] pt-3">
                  <button
                    type="button"
                    onClick={() => handleLoadBriefing(b)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#b2b1b6] bg-[#eae5e0]/60 px-3 py-1.5 text-xs font-semibold text-[#000a29] transition-colors hover:bg-[#000a29] hover:text-white whitespace-nowrap shrink-0"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    Abrir y editar
                  </button>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => generateBriefingPDF(b, settings)}
                      title="Descargar PDF"
                      className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg text-[#007491] transition-colors hover:bg-[#eae5e0]"
                    >
                      <Download className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(b)}
                      title="Eliminar briefing"
                      className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg text-[#7a7f8a] transition-colors hover:bg-[#eae5e0] hover:text-[#d87043]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Eliminar briefing"
        message={
          deleteTarget
            ? `¿Seguro que deseas eliminar el briefing de ${deleteTarget.clientName}?`
            : ''
        }
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            const name = deleteTarget.clientName;
            onDeleteBriefing(deleteTarget.id);
            if (editingId === deleteTarget.id) setEditingId(null);
            setDeleteTarget(null);
            onShowToast(`Briefing de ${name} eliminado`, 'info');
          }
        }}
      />
    </div>
  );
};
