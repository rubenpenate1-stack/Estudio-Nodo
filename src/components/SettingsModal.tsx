import React, { useRef, useState } from 'react';
import {
  Download,
  Lock,
  Plus,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  AppDataState,
  CatalogItem,
  ClientAddressForm,
  StudioSettings,
  VoicePerson,
} from '../types';
import { createId, formatDocumentNumber, todayISO } from '../lib/format';
import { changeAccessPin, PinSource } from '../lib/auth';
import { validateBackupPayload } from '../storage';

interface SettingsModalProps {
  open: boolean;
  appState: AppDataState;
  pinSource?: PinSource;
  onClose: () => void;
  onSaveSettings: (nextSettings: StudioSettings) => void;
  onImportBackup: (imported: AppDataState) => void;
  onLockApp?: () => void;
  onPinChanged?: (token: string) => void;
  onShowToast?: (message: string, variant?: 'success' | 'error' | 'info') => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  appState,
  pinSource = 'claimed',
  onClose,
  onSaveSettings,
  onImportBackup,
  onLockApp,
  onPinChanged,
  onShowToast,
}) => {
  const [draft, setDraft] = useState<StudioSettings>(() =>
    structuredClone(appState.settings)
  );
  const [quoteNextText, setQuoteNextText] = useState<string>(() =>
    formatDocumentNumber(appState.settings.quoteNextNumber)
  );
  const [receiptNextText, setReceiptNextText] = useState<string>(() =>
    formatDocumentNumber(appState.settings.receiptNextNumber)
  );
  const [newServiceName, setNewServiceName] = useState('');
  const [newServiceDesc, setNewServiceDesc] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{
    name?: string;
    brand?: string;
    newCatalog?: string;
    backup?: string;
  }>({});
  const [pendingImport, setPendingImport] = useState<AppDataState | null>(null);
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmNewPin, setConfirmNewPin] = useState('');
  const [pinSaving, setPinSaving] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const formatBackupSummary = (data: AppDataState): string => {
    const q = data.quotes.length;
    const r = data.receipts.length;
    const b = data.briefings.length;
    const qLabel = `${q} ${q === 1 ? 'cotización' : 'cotizaciones'}`;
    const rLabel = `${r} ${r === 1 ? 'comprobante' : 'comprobantes'}`;
    const bLabel = `${b} ${b === 1 ? 'briefing' : 'briefings'}`;
    return `${qLabel}, ${rLabel} y ${bLabel}`;
  };

  const downloadBackupJson = (payload: AppDataState, filename: string) => {
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const updateField = <K extends keyof StudioSettings>(
    key: K,
    value: StudioSettings[K]
  ) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  const handleCatalogChange = (
    id: string,
    patch: Partial<CatalogItem>
  ) => {
    setDraft((prev) => ({
      ...prev,
      catalog: prev.catalog.map((item) =>
        item.id === id ? { ...item, ...patch } : item
      ),
    }));
  };

  const handleAddCatalogItem = () => {
    if (!newServiceName.trim()) {
      setFieldErrors((prev) => ({
        ...prev,
        newCatalog: 'Escribe el nombre del servicio para agregarlo al catálogo.',
      }));
      return;
    }
    setDraft((prev) => ({
      ...prev,
      catalog: [
        ...prev.catalog,
        {
          id: createId('cat'),
          name: newServiceName.trim(),
          description: newServiceDesc.trim(),
        },
      ],
    }));
    setNewServiceName('');
    setNewServiceDesc('');
    setFieldErrors((prev) => ({ ...prev, newCatalog: undefined }));
  };

  const handleDeleteCatalogItem = (id: string) => {
    setDraft((prev) => ({
      ...prev,
      catalog: prev.catalog.filter((item) => item.id !== id),
    }));
  };

  const handleSave = () => {
    const errors: { name?: string; brand?: string } = {};
    if (!draft.name.trim()) {
      errors.name = 'Escribe tu nombre.';
    }
    if (!draft.brand.trim()) {
      errors.brand = 'Escribe el nombre de la marca.';
    }
    if (errors.name || errors.brand) {
      setFieldErrors(errors);
      return;
    }
    setFieldErrors({});
    onSaveSettings(draft);
    onShowToast?.('Configuración guardada', 'success');
    onClose();
  };

  const handleExportBackup = () => {
    const payload: AppDataState = {
      ...appState,
      settings: draft,
    };
    downloadBackupJson(payload, `NODO_Respaldo_${todayISO()}.json`);
    onShowToast?.('Respaldo JSON descargado', 'success');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const valid = validateBackupPayload(parsed);
      if (!valid) {
        setFieldErrors((prev) => ({
          ...prev,
          backup:
            'El archivo seleccionado no corresponde a un respaldo válido.',
        }));
        return;
      }
      setFieldErrors((prev) => ({ ...prev, backup: undefined }));
      setPendingImport(valid);
    } catch {
      setFieldErrors((prev) => ({
        ...prev,
        backup: 'No se pudo leer el archivo JSON. Verifica que no esté dañado.',
      }));
    } finally {
      e.target.value = '';
    }
  };

  const handleConfirmImport = () => {
    if (!pendingImport) return;
    const currentPayload: AppDataState = {
      ...appState,
      settings: draft,
    };
    downloadBackupJson(
      currentPayload,
      `NODO_Respaldo_Seguridad_${todayISO()}.json`
    );
    onImportBackup(pendingImport);
    setDraft(structuredClone(pendingImport.settings));
    setQuoteNextText(formatDocumentNumber(pendingImport.settings.quoteNextNumber));
    setReceiptNextText(
      formatDocumentNumber(pendingImport.settings.receiptNextNumber)
    );
    setFieldErrors((prev) => ({ ...prev, backup: undefined }));
    setPendingImport(null);
    onShowToast?.('Respaldo importado correctamente', 'success');
  };

  const handleChangePin = async () => {
    setPinError(null);
    if (!currentPin.trim()) {
      setPinError('Escribe tu PIN actual.');
      return;
    }
    if (!/^\d{4,8}$/.test(newPin.trim())) {
      setPinError('El nuevo PIN debe tener entre 4 y 8 dígitos numéricos.');
      return;
    }
    if (newPin.trim() !== confirmNewPin.trim()) {
      setPinError('La confirmación del nuevo PIN no coincide.');
      return;
    }
    setPinSaving(true);
    try {
      const res = await changeAccessPin(currentPin.trim(), newPin.trim());
      onPinChanged?.(res.token);
      setCurrentPin('');
      setNewPin('');
      setConfirmNewPin('');
      onShowToast?.('PIN de acceso actualizado', 'success');
    } catch (err) {
      setPinError(
        err instanceof Error ? err.message : 'No se pudo cambiar el PIN.'
      );
    } finally {
      setPinSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[#000a29]/50 p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
    >
      <div className="my-4 w-full max-w-4xl rounded-xl border border-[#b2b1b6] bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between rounded-t-xl border-b border-[#b2b1b6] bg-[#000a29] px-6 py-4 text-white">
          <div>
            <h2 id="settings-modal-title" className="text-lg font-bold">
              Configuración de NODO
            </h2>
            <p className="text-xs text-white/75">
              Datos de contacto, numeración, voz de IA, catálogo de servicios y respaldo
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar configuración"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-white/80 transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="max-h-[75vh] space-y-8 overflow-y-auto p-5 sm:p-8">
          {/* Datos generales */}
          <section>
            <h3 className="mb-4 text-sm font-bold uppercase tracking-wide text-[#000a29]">
              Identidad y contacto (pie de página en PDF)
            </h3>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[#3b404c]">
                  <span
                    className="inline-block h-2 w-2 rounded-full bg-[#d87043]"
                    aria-hidden="true"
                  />
                  Nombre
                </label>
                <input
                  type="text"
                  value={draft.name}
                  onChange={(e) => {
                    updateField('name', e.target.value);
                    if (fieldErrors.name) {
                      setFieldErrors((p) => ({ ...p, name: undefined }));
                    }
                  }}
                  className={`w-full rounded-lg border px-3 py-2.5 text-sm text-[#3b404c] focus:outline-none ${
                    fieldErrors.name
                      ? 'border-[#d87043] bg-[#d87043]/5'
                      : 'border-[#b2b1b6] focus:border-[#007491]'
                  }`}
                />
                {fieldErrors.name && (
                  <p className="mt-1 text-xs font-semibold text-[#d87043]">
                    {fieldErrors.name}
                  </p>
                )}
              </div>
              <div>
                <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[#3b404c]">
                  <span
                    className="inline-block h-2 w-2 rounded-full bg-[#d87043]"
                    aria-hidden="true"
                  />
                  Marca
                </label>
                <input
                  type="text"
                  value={draft.brand}
                  onChange={(e) => {
                    updateField('brand', e.target.value);
                    if (fieldErrors.brand) {
                      setFieldErrors((p) => ({ ...p, brand: undefined }));
                    }
                  }}
                  className={`w-full rounded-lg border px-3 py-2.5 text-sm text-[#3b404c] focus:outline-none ${
                    fieldErrors.brand
                      ? 'border-[#d87043] bg-[#d87043]/5'
                      : 'border-[#b2b1b6] focus:border-[#007491]'
                  }`}
                />
                {fieldErrors.brand && (
                  <p className="mt-1 text-xs font-semibold text-[#d87043]">
                    {fieldErrors.brand}
                  </p>
                )}
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#3b404c]">
                  Teléfono / WhatsApp
                </label>
                <input
                  type="text"
                  value={draft.phone}
                  onChange={(e) => updateField('phone', e.target.value)}
                  placeholder="+503 7000 0000"
                  className="w-full rounded-lg border border-[#b2b1b6] px-3 py-2.5 text-sm text-[#3b404c] placeholder:text-[#7a7f8a]/70 focus:border-[#007491] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#3b404c]">
                  Correo electrónico
                </label>
                <input
                  type="email"
                  value={draft.email}
                  onChange={(e) => updateField('email', e.target.value)}
                  placeholder="hola@nodolatam.com"
                  className="w-full rounded-lg border border-[#b2b1b6] px-3 py-2.5 text-sm text-[#3b404c] placeholder:text-[#7a7f8a]/70 focus:border-[#007491] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#3b404c]">
                  Instagram
                </label>
                <input
                  type="text"
                  value={draft.instagram}
                  onChange={(e) => updateField('instagram', e.target.value)}
                  placeholder="@nodolatam"
                  className="w-full rounded-lg border border-[#b2b1b6] px-3 py-2.5 text-sm text-[#3b404c] placeholder:text-[#7a7f8a]/70 focus:border-[#007491] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#3b404c]">
                  Sitio web
                </label>
                <input
                  type="text"
                  value={draft.website}
                  onChange={(e) => updateField('website', e.target.value)}
                  placeholder="www.nodolatam.com"
                  className="w-full rounded-lg border border-[#b2b1b6] px-3 py-2.5 text-sm text-[#3b404c] placeholder:text-[#7a7f8a]/70 focus:border-[#007491] focus:outline-none"
                />
              </div>
            </div>
          </section>

          {/* Voz y trato para IA */}
          <section className="border-t border-[#b2b1b6] pt-6">
            <h3 className="mb-1 text-sm font-bold uppercase tracking-wide text-[#000a29]">
              Voz y trato en redacción con IA
            </h3>
            <p className="mb-4 text-xs text-[#7a7f8a]">
              Aplica a tus documentos y correos (cotizaciones, comprobantes y briefings). La pestaña Copy usa la voz propia de cada marca cliente.
            </p>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#3b404c]">
                  Hablo como
                </label>
                <select
                  value={draft.aiVoicePerson}
                  onChange={(e) =>
                    updateField('aiVoicePerson', e.target.value as VoicePerson)
                  }
                  className="w-full rounded-lg border border-[#b2b1b6] bg-white px-3 py-2.5 text-sm text-[#3b404c] focus:border-[#007491] focus:outline-none"
                >
                  <option value="singular">
                    Primera persona singular (yo, Rubén)
                  </option>
                  <option value="plural">
                    Plural (nosotros, el estudio)
                  </option>
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#3b404c]">
                  Trato al cliente
                </label>
                <select
                  value={draft.aiClientAddress}
                  onChange={(e) =>
                    updateField(
                      'aiClientAddress',
                      e.target.value as ClientAddressForm
                    )
                  }
                  className="w-full rounded-lg border border-[#b2b1b6] bg-white px-3 py-2.5 text-sm text-[#3b404c] focus:border-[#007491] focus:outline-none"
                >
                  <option value="usted">Usted</option>
                  <option value="tu">Tú</option>
                </select>
              </div>
            </div>
          </section>

          {/* Numeración y términos */}
          <section className="border-t border-[#b2b1b6] pt-6">
            <h3 className="mb-4 text-sm font-bold uppercase tracking-wide text-[#000a29]">
              Moneda, numeración y términos
            </h3>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#3b404c]">
                  Moneda
                </label>
                <input
                  type="text"
                  value={draft.currency}
                  onChange={(e) => updateField('currency', e.target.value)}
                  className="w-full rounded-lg border border-[#b2b1b6] px-3 py-2.5 text-sm text-[#3b404c] focus:border-[#007491] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#3b404c]">
                  Siguiente cotización
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={quoteNextText}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/\D/g, '');
                    setQuoteNextText(digits);
                    const parsed = parseInt(digits, 10);
                    if (Number.isFinite(parsed) && parsed > 0) {
                      updateField('quoteNextNumber', parsed);
                    }
                  }}
                  onBlur={() => {
                    const parsed = Math.max(
                      1,
                      parseInt(quoteNextText.replace(/\D/g, ''), 10) ||
                        draft.quoteNextNumber ||
                        1
                    );
                    updateField('quoteNextNumber', parsed);
                    setQuoteNextText(formatDocumentNumber(parsed));
                  }}
                  className="w-full rounded-lg border border-[#b2b1b6] px-3 py-2.5 text-sm font-semibold text-[#000a29] tabular-nums focus:border-[#007491] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#3b404c]">
                  Siguiente comprobante
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={receiptNextText}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/\D/g, '');
                    setReceiptNextText(digits);
                    const parsed = parseInt(digits, 10);
                    if (Number.isFinite(parsed) && parsed > 0) {
                      updateField('receiptNextNumber', parsed);
                    }
                  }}
                  onBlur={() => {
                    const parsed = Math.max(
                      1,
                      parseInt(receiptNextText.replace(/\D/g, ''), 10) ||
                        draft.receiptNextNumber ||
                        1
                    );
                    updateField('receiptNextNumber', parsed);
                    setReceiptNextText(formatDocumentNumber(parsed));
                  }}
                  className="w-full rounded-lg border border-[#b2b1b6] px-3 py-2.5 text-sm font-semibold text-[#000a29] tabular-nums focus:border-[#007491] focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-4">
              <label className="mb-1.5 block text-xs font-semibold text-[#3b404c]">
                Términos y condiciones comerciales por defecto (una cláusula por línea)
              </label>
              <textarea
                rows={3}
                value={draft.defaultPaymentTerms}
                onChange={(e) =>
                  updateField('defaultPaymentTerms', e.target.value)
                }
                className="w-full rounded-lg border border-[#b2b1b6] px-3 py-2.5 text-sm text-[#3b404c] focus:border-[#007491] focus:outline-none"
              />
            </div>
          </section>

          {/* Catálogo de servicios sin precios */}
          <section className="border-t border-[#b2b1b6] pt-6">
            <h3 className="mb-1 text-sm font-bold uppercase tracking-wide text-[#000a29]">
              Catálogo rápido de servicios
            </h3>
            <p className="mb-4 text-xs text-[#7a7f8a]">
              Guarda el nombre y la descripción base para agilizar tus cotizaciones. El precio siempre se define manualmente en cada propuesta.
            </p>

            <div className="space-y-2.5">
              {draft.catalog.map((cat) => (
                <div
                  key={cat.id}
                  className="grid grid-cols-1 items-start gap-2.5 rounded-lg border border-[#b2b1b6] bg-[#eae5e0]/60 p-3 sm:grid-cols-12"
                >
                  <div className="sm:col-span-5">
                    <label className="mb-1 block text-[11px] font-semibold text-[#7a7f8a]">
                      Nombre del servicio
                    </label>
                    <input
                      type="text"
                      value={cat.name}
                      onChange={(e) =>
                        handleCatalogChange(cat.id, { name: e.target.value })
                      }
                      className="w-full rounded-lg border border-[#b2b1b6] bg-white px-2.5 py-2 text-xs font-semibold text-[#000a29] focus:border-[#007491] focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-6">
                    <label className="mb-1 block text-[11px] font-semibold text-[#7a7f8a]">
                      Descripción base editable
                    </label>
                    <input
                      type="text"
                      value={cat.description}
                      onChange={(e) =>
                        handleCatalogChange(cat.id, {
                          description: e.target.value,
                        })
                      }
                      placeholder="Describe qué incluye este servicio..."
                      className="w-full rounded-lg border border-[#b2b1b6] bg-white px-2.5 py-2 text-xs text-[#3b404c] focus:border-[#007491] focus:outline-none"
                    />
                  </div>
                  <div className="flex justify-end pt-4 sm:col-span-1">
                    <button
                      type="button"
                      onClick={() => handleDeleteCatalogItem(cat.id)}
                      title="Eliminar servicio"
                      className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[#7a7f8a] transition-colors hover:bg-white hover:text-[#d87043]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Agregar nuevo servicio al catálogo */}
            <div className="mt-4 rounded-lg border border-dashed border-[#007491] bg-white p-3.5">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                <div className="sm:col-span-5">
                  <input
                    type="text"
                    value={newServiceName}
                    onChange={(e) => {
                      setNewServiceName(e.target.value);
                      if (fieldErrors.newCatalog) {
                        setFieldErrors((p) => ({
                          ...p,
                          newCatalog: undefined,
                        }));
                      }
                    }}
                    placeholder="Nombre del nuevo servicio..."
                    className="w-full rounded-lg border border-[#b2b1b6] px-3 py-2 text-xs text-[#3b404c] focus:border-[#007491] focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-5">
                  <input
                    type="text"
                    value={newServiceDesc}
                    onChange={(e) => setNewServiceDesc(e.target.value)}
                    placeholder="Descripción base (opcional)..."
                    className="w-full rounded-lg border border-[#b2b1b6] px-3 py-2 text-xs text-[#3b404c] focus:border-[#007491] focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <button
                    type="button"
                    onClick={handleAddCatalogItem}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-lg bg-[#007491] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#000a29]"
                  >
                    <Plus className="h-4 w-4" />
                    Agregar
                  </button>
                </div>
              </div>
              {fieldErrors.newCatalog && (
                <p className="mt-1.5 text-xs font-semibold text-[#d87043]">
                  {fieldErrors.newCatalog}
                </p>
              )}
            </div>
          </section>

          {/* Seguridad y PIN de acceso */}
          <section className="border-t border-[#b2b1b6] pt-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="mb-1 text-sm font-bold uppercase tracking-wide text-[#000a29]">
                  Seguridad y PIN de acceso
                </h3>
                <p className="text-xs text-[#7a7f8a]">
                  {pinSource === 'env'
                    ? 'El acceso está protegido mediante el PIN configurado en la variable de entorno ACCESS_PIN.'
                    : 'Cambia tu PIN de acceso (4 a 8 dígitos) o bloquea tu sesión en cualquier momento.'}
                </p>
              </div>
              {onLockApp && (
                <button
                  type="button"
                  onClick={onLockApp}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#b2b1b6] bg-white px-3.5 py-2 text-xs font-semibold text-[#000a29] transition-colors hover:bg-[#eae5e0] whitespace-nowrap shrink-0"
                >
                  <Lock className="h-3.5 w-3.5" />
                  Bloquear sesión ahora
                </button>
              )}
            </div>

            {pinSource !== 'env' && (
              <div className="rounded-xl border border-[#b2b1b6] bg-[#eae5e0]/45 p-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-4 sm:items-end">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-[#3b404c]">
                      PIN actual
                    </label>
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={8}
                      value={currentPin}
                      onChange={(e) => {
                        setPinError(null);
                        setCurrentPin(e.target.value.replace(/\D/g, '').slice(0, 8));
                      }}
                      placeholder="••••"
                      className="w-full rounded-lg border border-[#b2b1b6] bg-white px-3 py-2 text-sm text-[#3b404c] tabular-nums focus:border-[#007491] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-[#3b404c]">
                      Nuevo PIN (4 a 8 dígitos)
                    </label>
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={8}
                      value={newPin}
                      onChange={(e) => {
                        setPinError(null);
                        setNewPin(e.target.value.replace(/\D/g, '').slice(0, 8));
                      }}
                      placeholder="••••"
                      className="w-full rounded-lg border border-[#b2b1b6] bg-white px-3 py-2 text-sm text-[#3b404c] tabular-nums focus:border-[#007491] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-[#3b404c]">
                      Confirmar nuevo PIN
                    </label>
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={8}
                      value={confirmNewPin}
                      onChange={(e) => {
                        setPinError(null);
                        setConfirmNewPin(
                          e.target.value.replace(/\D/g, '').slice(0, 8)
                        );
                      }}
                      placeholder="••••"
                      className="w-full rounded-lg border border-[#b2b1b6] bg-white px-3 py-2 text-sm text-[#3b404c] tabular-nums focus:border-[#007491] focus:outline-none"
                    />
                  </div>
                  <div>
                    <button
                      type="button"
                      onClick={handleChangePin}
                      disabled={pinSaving}
                      className="inline-flex min-h-[40px] w-full items-center justify-center rounded-lg bg-[#007491] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#000a29] disabled:opacity-60"
                    >
                      {pinSaving ? 'Guardando…' : 'Cambiar PIN'}
                    </button>
                  </div>
                </div>
                {pinError && (
                  <p className="mt-2.5 text-xs font-semibold text-[#d87043]">
                    {pinError}
                  </p>
                )}
              </div>
            )}
          </section>

          {/* Respaldo JSON */}
          <section className="border-t border-[#b2b1b6] pt-6">
            <h3 className="mb-1 text-sm font-bold uppercase tracking-wide text-[#000a29]">
              Respaldo de datos
            </h3>
            <p className="mb-4 text-xs text-[#7a7f8a]">
              Descarga una copia completa de tu configuración, clientes, cotizaciones, briefings, copys favoritos y comprobantes.
            </p>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={handleExportBackup}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#007491] bg-white px-4 py-2 text-xs font-semibold text-[#007491] transition-colors hover:bg-[#007491] hover:text-white whitespace-nowrap shrink-0"
              >
                <Download className="h-4 w-4" />
                Exportar respaldo
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#b2b1b6] bg-[#eae5e0] px-4 py-2 text-xs font-semibold text-[#3b404c] transition-colors hover:bg-[#b2b1b6]/30 whitespace-nowrap shrink-0"
              >
                <Upload className="h-4 w-4" />
                Importar respaldo
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={handleImportFile}
                className="hidden"
              />
            </div>
            {fieldErrors.backup && (
              <p className="mt-2 text-xs font-semibold text-[#d87043]">
                {fieldErrors.backup}
              </p>
            )}
          </section>
        </div>

        {/* Footer del modal */}
        <div className="flex items-center justify-end gap-3 rounded-b-xl border-t border-[#b2b1b6] bg-[#eae5e0] px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-lg border border-[#b2b1b6] bg-white px-5 py-2 text-sm font-medium text-[#3b404c] transition-colors hover:bg-white/80"
          >
            Cerrar
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#000a29] px-6 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#007491]"
          >
            <Save className="h-4 w-4" />
            Guardar cambios
          </button>
        </div>
      </div>

      {pendingImport && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="import-confirm-title"
        >
          <div className="w-full max-w-md rounded-xl border border-[#b2b1b6] bg-white p-6 shadow-2xl">
            <h3
              id="import-confirm-title"
              className="text-base font-bold text-[#000a29]"
            >
              Confirmar importación de respaldo
            </h3>
            <p className="mt-2.5 text-sm leading-relaxed text-[#3b404c]">
              El respaldo tiene {formatBackupSummary(pendingImport)}. Tus datos actuales ({formatBackupSummary(appState)}) serán reemplazados. ¿Continuar?
            </p>
            <p className="mt-2 rounded-lg border-l-4 border-[#d87043] bg-[#eae5e0] px-3 py-2 text-xs text-[#3b404c]">
              Por seguridad, antes de reemplazar se descargará automáticamente un respaldo con tus datos actuales.
            </p>
            <div className="mt-6 flex flex-wrap justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setPendingImport(null)}
                className="min-h-[44px] rounded-lg border border-[#b2b1b6] bg-white px-4 py-2 text-xs font-semibold text-[#3b404c] transition-colors hover:bg-[#eae5e0]"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmImport}
                className="min-h-[44px] rounded-lg bg-[#d87043] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#c25a2d]"
              >
                Reemplazar mis datos
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
