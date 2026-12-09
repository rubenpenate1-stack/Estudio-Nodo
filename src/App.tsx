import React, { useCallback, useEffect, useState } from 'react';
import {
  ClipboardList,
  FileText,
  Lock,
  Receipt,
  Settings,
  Sparkles,
} from 'lucide-react';
import {
  AppDataState,
  BriefingRecord,
  ClientAddressForm,
  FavoriteCopy,
  PaymentInstallment,
  PaymentStatus,
  QuoteRecord,
  QuoteStatus,
  ReceiptRecord,
  StudioSettings,
  TabId,
  VoicePerson,
} from './types';
import {
  loadAppState,
  loadDraft,
  saveAppState,
  saveDraft,
  upsertClientRecord,
} from './storage';
import { createId } from './lib/format';
import {
  fetchAuthStatus,
  onUnauthorized,
  PinMode,
  PinSource,
  setAuthToken,
} from './lib/auth';
import { QuoteTab } from './components/QuoteTab';
import { BriefingTab } from './components/BriefingTab';
import { CopyTab } from './components/CopyTab';
import { ReceiptsTab } from './components/ReceiptsTab';
import { SettingsModal } from './components/SettingsModal';
import { PinLockScreen } from './components/PinLockScreen';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { ToastContainer, ToastItem } from './components/Toast';

const TABS: Array<{
  id: TabId;
  label: string;
  mobileLabel: string;
  title: string;
  subtitle: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'cotizar',
    label: 'Cotizar',
    mobileLabel: 'Cotizar',
    title: 'Cotizaciones de servicios',
    subtitle: 'Arma una cotización en 3 pasos',
    Icon: FileText,
  },
  {
    id: 'briefing',
    label: 'Briefing',
    mobileLabel: 'Briefing',
    title: 'Briefing de cliente',
    subtitle: 'Ordena la información del cliente en 2 pasos',
    Icon: ClipboardList,
  },
  {
    id: 'copy',
    label: 'Copy',
    mobileLabel: 'Copy',
    title: 'Copywriting y guiones',
    subtitle: 'Genera textos para publicar en 2 pasos',
    Icon: Sparkles,
  },
  {
    id: 'comprobantes',
    label: 'Comprobantes',
    mobileLabel: 'Comprobantes',
    title: 'Comprobantes de entrega',
    subtitle: 'Documenta entregables y pagos en 3 pasos',
    Icon: Receipt,
  },
];

export default function App() {
  const [appState, setAppState] = useState<AppDataState>(() => loadAppState());
  const [activeTab, setActiveTab] = useState<TabId>(() =>
    loadDraft<TabId>('active_tab', 'cotizar')
  );
  const [authChecking, setAuthChecking] = useState(true);
  const [authMode, setAuthMode] = useState<PinMode>('unlock');
  const [pinSource, setPinSource] = useState<PinSource>('none');
  const [authToken, setAuthTokenState] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [prefillQuoteForReceipt, setPrefillQuoteForReceipt] =
    useState<QuoteRecord | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const checkAuthStatus = useCallback(async () => {
    setAuthChecking(true);
    setAuthError(null);
    try {
      const status = await fetchAuthStatus();
      setAuthMode(status.mode);
      setPinSource(status.pinSource);
      if (!status.authenticated) {
        setAuthToken(null);
        setAuthTokenState(null);
      }
    } catch {
      setAuthError('No se pudo conectar con el servidor para verificar el acceso.');
    } finally {
      setAuthChecking(false);
    }
  }, []);

  useEffect(() => {
    void checkAuthStatus();
    return onUnauthorized(() => {
      setAuthToken(null);
      setAuthTokenState(null);
      setSettingsOpen(false);
      void checkAuthStatus();
    });
  }, [checkAuthStatus]);

  useEffect(() => {
    saveAppState(appState);
  }, [appState]);

  useEffect(() => {
    saveDraft('active_tab', activeTab);
  }, [activeTab]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, variant: 'success' | 'error' | 'info' = 'success') => {
      const id = createId('toast');
      setToasts((prev) => [...prev.slice(-3), { id, message, variant }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, variant === 'error' ? 6500 : 3400);
    },
    []
  );

  const handleSaveAndDownloadQuote = useCallback(
    (quote: QuoteRecord, isUpdate = false) => {
      setAppState((prev) => {
        const exists = prev.quotes.some((q) => q.id === quote.id);
        const shouldUpdate = isUpdate || exists;
        const isVariantDoc =
          Boolean(quote.isVariant) || quote.number.includes('-');
        return {
          ...prev,
          settings:
            shouldUpdate || isVariantDoc
              ? prev.settings
              : {
                  ...prev.settings,
                  quoteNextNumber: prev.settings.quoteNextNumber + 1,
                },
          clients: upsertClientRecord(prev.clients, {
            name: quote.clientName,
            company: quote.company,
            email: quote.clientEmail,
          }),
          quotes: shouldUpdate
            ? prev.quotes.map((q) => (q.id === quote.id ? quote : q))
            : [quote, ...prev.quotes],
        };
      });
    },
    []
  );

  const handleUpdateQuoteStatus = useCallback(
    (id: string, status: QuoteStatus) => {
      setAppState((prev) => ({
        ...prev,
        quotes: prev.quotes.map((q) => (q.id === id ? { ...q, status } : q)),
      }));
    },
    []
  );

  const handleRenameQuoteNumber = useCallback(
    (id: string, newNumber: string) => {
      setAppState((prev) => {
        const target = prev.quotes.find((q) => q.id === id);
        if (!target || target.number === newNumber) return prev;
        const oldNumber = target.number;
        return {
          ...prev,
          quotes: prev.quotes.map((q) =>
            q.id === id ? { ...q, number: newNumber, isVariant: true } : q
          ),
          receipts: prev.receipts.map((r) =>
            r.relatedQuoteNumber === oldNumber
              ? { ...r, relatedQuoteNumber: newNumber }
              : r
          ),
        };
      });
    },
    []
  );

  const handleBatchUpdateQuoteStatus = useCallback(
    (ids: string[], status: QuoteStatus) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      setAppState((prev) => ({
        ...prev,
        quotes: prev.quotes.map((q) =>
          idSet.has(q.id) ? { ...q, status } : q
        ),
      }));
    },
    []
  );

  const handleDeleteQuote = useCallback((id: string) => {
    setAppState((prev) => ({
      ...prev,
      quotes: prev.quotes.filter((q) => q.id !== id),
    }));
  }, []);

  const handleConvertToReceipt = useCallback((quote: QuoteRecord) => {
    setAppState((prev) => ({
      ...prev,
      quotes: prev.quotes.map((q) =>
        q.id === quote.id ? { ...q, status: 'Aceptada' } : q
      ),
    }));
    setPrefillQuoteForReceipt({ ...quote, status: 'Aceptada' });
    setActiveTab('comprobantes');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleConsumePrefill = useCallback(() => {
    setPrefillQuoteForReceipt(null);
  }, []);

  const handleSaveBriefing = useCallback((briefing: BriefingRecord) => {
    setAppState((prev) => {
      const existsIdx = prev.briefings.findIndex((b) => b.id === briefing.id);
      const nextBriefings =
        existsIdx >= 0
          ? prev.briefings.map((b, idx) => (idx === existsIdx ? briefing : b))
          : [briefing, ...prev.briefings];

      return {
        ...prev,
        clients: upsertClientRecord(prev.clients, {
          name: briefing.clientName,
        }),
        briefings: nextBriefings,
      };
    });
  }, []);

  const handleDeleteBriefing = useCallback((id: string) => {
    setAppState((prev) => ({
      ...prev,
      briefings: prev.briefings.filter((b) => b.id !== id),
    }));
  }, []);

  const handleUpdateBriefingVoice = useCallback(
    (
      briefingId: string,
      brandVoicePerson: VoicePerson,
      audienceAddress: ClientAddressForm
    ) => {
      setAppState((prev) => ({
        ...prev,
        briefings: prev.briefings.map((b) =>
          b.id === briefingId
            ? { ...b, brandVoicePerson, audienceAddress }
            : b
        ),
      }));
    },
    []
  );

  const handleSaveFavoriteCopy = useCallback((fav: FavoriteCopy) => {
    setAppState((prev) => ({
      ...prev,
      clients:
        fav.clientName && fav.clientName !== 'General'
          ? upsertClientRecord(prev.clients, { name: fav.clientName })
          : prev.clients,
      favoriteCopies: [fav, ...prev.favoriteCopies],
    }));
  }, []);

  const handleDeleteFavoriteCopy = useCallback((id: string) => {
    setAppState((prev) => ({
      ...prev,
      favoriteCopies: prev.favoriteCopies.filter((c) => c.id !== id),
    }));
  }, []);

  const handleSaveAndDownloadReceipt = useCallback(
    (receipt: ReceiptRecord, isUpdate = false) => {
      setAppState((prev) => {
        const exists = prev.receipts.some((r) => r.id === receipt.id);
        const shouldUpdate = isUpdate || exists;
        return {
          ...prev,
          settings: shouldUpdate
            ? prev.settings
            : {
                ...prev.settings,
                receiptNextNumber: prev.settings.receiptNextNumber + 1,
              },
          clients: upsertClientRecord(prev.clients, {
            name: receipt.clientName,
            company: receipt.company,
          }),
          receipts: shouldUpdate
            ? prev.receipts.map((r) => (r.id === receipt.id ? receipt : r))
            : [receipt, ...prev.receipts],
        };
      });
    },
    []
  );

  const handleUpdateReceiptStatus = useCallback(
    (
      id: string,
      status: PaymentStatus,
      advancePaid: number,
      lastPaymentDate?: string,
      payments?: PaymentInstallment[]
    ) => {
      setAppState((prev) => ({
        ...prev,
        receipts: prev.receipts.map((r) => {
          if (r.id !== id) return r;
          const nextAdvance = Math.max(0, advancePaid);
          const nextBalance =
            status === 'Pagado'
              ? 0
              : Math.max(0, Math.round((r.total - nextAdvance) * 100) / 100);
          return {
            ...r,
            paymentStatus: status,
            advancePaid: nextAdvance,
            balanceDue: nextBalance,
            lastPaymentDate:
              lastPaymentDate !== undefined
                ? lastPaymentDate
                : status === 'Pendiente'
                ? ''
                : r.lastPaymentDate,
            payments: payments !== undefined ? payments : r.payments,
          };
        }),
      }));
    },
    []
  );

  const handleDeleteReceipt = useCallback((id: string) => {
    setAppState((prev) => ({
      ...prev,
      receipts: prev.receipts.filter((r) => r.id !== id),
    }));
  }, []);

  const handleSaveSettings = useCallback((nextSettings: StudioSettings) => {
    setAppState((prev) => ({
      ...prev,
      settings: nextSettings,
    }));
  }, []);

  const handleImportBackup = useCallback((imported: AppDataState) => {
    setAppState(imported);
  }, []);

  const handleLockApp = useCallback(() => {
    setAuthToken(null);
    setAuthTokenState(null);
    setSettingsOpen(false);
    setAuthMode('unlock');
    void checkAuthStatus();
  }, [checkAuthStatus]);

  const currentTabMeta =
    TABS.find((t) => t.id === activeTab) ?? TABS[0];

  if (authChecking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#eae5e0]/45 px-4 text-sm font-semibold text-[#7a7f8a]">
        Verificando acceso…
      </div>
    );
  }

  if (authError && !authToken) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#eae5e0]/45 px-4">
        <div className="w-full max-w-sm rounded-xl border border-[#b2b1b6] bg-white p-6 text-center shadow-lg">
          <p className="text-sm font-semibold text-[#c25a2d]">{authError}</p>
          <button
            type="button"
            onClick={() => void checkAuthStatus()}
            className="mt-4 min-h-[44px] rounded-lg bg-[#000a29] px-5 py-2 text-xs font-semibold text-white hover:bg-[#007491]"
          >
            Reintentar
          </button>
        </div>
      </div>
    );
  }

  if (!authToken) {
    return (
      <PinLockScreen
        mode={authMode}
        onUnlocked={(token, source) => {
          setAuthToken(token);
          setAuthTokenState(token);
          setPinSource(source);
          setAuthMode('unlock');
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-white text-[#3b404c]">
      {/* Barra superior NODO */}
      <header className="bg-[#000a29] text-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:gap-8 sm:px-8">
          <button
            type="button"
            onClick={() => setActiveTab('cotizar')}
            aria-label="Ir al inicio de NODO"
            className="rounded-lg bg-white px-2.5 py-1 transition-opacity hover:opacity-95 shrink-0"
          >
            <img
              src="/assets/aistudio/logo-nodo_bc304bc2.png"
              alt="NODO · Powered by Rubén Peñate"
              className="h-9 w-auto object-contain"
            />
          </button>

          <nav
            aria-label="Navegación principal"
            className="hidden md:flex items-center gap-7"
          >
            {TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`relative border-b-2 py-2 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-[#d87043] text-white'
                      : 'border-transparent text-white/75 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton variant="header" />
            <button
              type="button"
              onClick={handleLockApp}
              aria-label="Bloquear aplicación con PIN"
              title="Bloquear con PIN"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-white/20 whitespace-nowrap shrink-0"
            >
              <Lock className="h-4 w-4" />
              <span className="hidden sm:inline">Bloquear</span>
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Abrir configuración"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-white/20 bg-[#007491] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#007491]/85 whitespace-nowrap shrink-0"
            >
              <Settings className="h-4 w-4" />
              <span className="hidden sm:inline">Configuración</span>
            </button>
          </div>
        </div>
      </header>

      {/* Contenido principal */}
      <main className="mx-auto max-w-6xl px-4 pt-7 pb-40 sm:px-8 sm:pt-10 md:pb-14">
        {/* Encabezado contextual de pestaña */}
        <div className="mb-8 flex flex-col justify-between gap-2 border-b border-[#b2b1b6] pb-5 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[#007491]">
              {appState.settings.brand} · {appState.settings.name}
            </p>
            <h1 className="mt-1 text-2xl font-bold text-[#000a29] sm:text-3xl">
              {currentTabMeta.title}
            </h1>
          </div>
          <p className="text-sm font-medium text-[#7a7f8a]">
            {currentTabMeta.subtitle}
          </p>
        </div>

        {activeTab === 'cotizar' && (
          <QuoteTab
            settings={appState.settings}
            clients={appState.clients}
            quotes={appState.quotes}
            onSaveAndDownloadQuote={handleSaveAndDownloadQuote}
            onUpdateQuoteStatus={handleUpdateQuoteStatus}
            onRenameQuoteNumber={handleRenameQuoteNumber}
            onBatchUpdateQuoteStatus={handleBatchUpdateQuoteStatus}
            onDeleteQuote={handleDeleteQuote}
            onConvertToReceipt={handleConvertToReceipt}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'briefing' && (
          <BriefingTab
            settings={appState.settings}
            clients={appState.clients}
            briefings={appState.briefings}
            onSaveBriefing={handleSaveBriefing}
            onDeleteBriefing={handleDeleteBriefing}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'copy' && (
          <CopyTab
            settings={appState.settings}
            clients={appState.clients}
            briefings={appState.briefings}
            favoriteCopies={appState.favoriteCopies}
            onSaveFavorite={handleSaveFavoriteCopy}
            onDeleteFavorite={handleDeleteFavoriteCopy}
            onUpdateBriefingVoice={handleUpdateBriefingVoice}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'comprobantes' && (
          <ReceiptsTab
            settings={appState.settings}
            clients={appState.clients}
            quotes={appState.quotes}
            receipts={appState.receipts}
            prefillQuote={prefillQuoteForReceipt}
            onConsumePrefill={handleConsumePrefill}
            onSaveAndDownloadReceipt={handleSaveAndDownloadReceipt}
            onUpdateReceiptStatus={handleUpdateReceiptStatus}
            onDeleteReceipt={handleDeleteReceipt}
            onShowToast={showToast}
          />
        )}
      </main>

      {/* Navegación móvil fija abajo */}
      <nav
        aria-label="Navegación móvil"
        className="fixed inset-x-0 bottom-0 z-40 grid h-[64px] grid-cols-4 border-t border-[#b2b1b6] bg-white md:hidden"
      >
        {TABS.map((tab) => {
          const active = activeTab === tab.id;
          const Icon = tab.Icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`relative flex flex-col items-center justify-center gap-1 px-0.5 text-[10px] sm:text-[11px] font-semibold leading-tight transition-colors ${
                active ? 'text-[#007491]' : 'text-[#7a7f8a] hover:text-[#000a29]'
              }`}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 inset-x-3 h-[3px] rounded-b bg-[#d87043]"
                />
              )}
              <Icon className="h-5 w-5" />
              <span>{tab.mobileLabel}</span>
            </button>
          );
        })}
      </nav>

      {settingsOpen && (
        <SettingsModal
          open={settingsOpen}
          appState={appState}
          pinSource={pinSource}
          onClose={() => setSettingsOpen(false)}
          onSaveSettings={handleSaveSettings}
          onImportBackup={handleImportBackup}
          onLockApp={handleLockApp}
          onPinChanged={(newToken) => {
            setAuthToken(newToken);
            setAuthTokenState(newToken);
          }}
          onShowToast={showToast}
        />
      )}

      <OfflineIndicator />
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
