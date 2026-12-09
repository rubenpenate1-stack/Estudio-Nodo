import React, { useState } from 'react';
import { Delete, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import {
  PinMode,
  PinSource,
  setupInitialPin,
  verifyAccessPin,
} from '../lib/auth';
import { PWAInstallButton } from './PWAInstallButton';

interface PinLockScreenProps {
  mode: PinMode;
  onUnlocked: (token: string, pinSource: PinSource) => void;
}

const KEYPAD_DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

export const PinLockScreen: React.FC<PinLockScreenProps> = ({
  mode,
  onUnlocked,
}) => {
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleUnlockSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const clean = pin.trim();
    if (!clean) {
      setError('Ingresa tu PIN para continuar.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await verifyAccessPin(clean);
      setPin('');
      onUnlocked(res.token, res.pinSource);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'PIN incorrecto. Intenta de nuevo.'
      );
      setPin('');
    } finally {
      setLoading(false);
    }
  };

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPin = pin.trim();
    const cleanConfirm = confirmPin.trim();
    if (!/^\d{4,8}$/.test(cleanPin)) {
      setError('El PIN debe tener entre 4 y 8 dígitos numéricos.');
      return;
    }
    if (cleanPin !== cleanConfirm) {
      setError('Los dos PIN no coinciden. Verifícalos.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await setupInitialPin(cleanPin);
      setPin('');
      setConfirmPin('');
      onUnlocked(res.token, res.pinSource);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudo configurar el PIN de acceso.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleKeypadPress = (digit: string) => {
    if (loading || pin.length >= 8) return;
    setError(null);
    setPin((prev) => `${prev}${digit}`);
  };

  const handleKeypadBackspace = () => {
    if (loading) return;
    setError(null);
    setPin((prev) => prev.slice(0, -1));
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#eae5e0]/45 px-4 py-10 text-[#3b404c]">
      <div className="w-full max-w-md rounded-2xl border border-[#b2b1b6] bg-white shadow-xl">
        {/* Encabezado NODO */}
        <div className="flex flex-col items-center rounded-t-2xl bg-[#000a29] px-6 py-6 text-center text-white">
          <div className="rounded-lg bg-white px-3.5 py-1.5">
            <img
              src="/assets/aistudio/logo-nodo_bc304bc2.png"
              alt="NODO · Powered by Rubén Peñate"
              className="h-9 w-auto object-contain"
            />
          </div>
          <p className="mt-3 text-xs font-semibold uppercase tracking-wider text-white/75">
            Espacio de trabajo privado
          </p>
        </div>

        <div className="p-6 sm:p-8">
          {mode === 'setup' ? (
            <form onSubmit={handleSetupSubmit} className="space-y-5">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#eae5e0] text-[#007491]">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div>
                  <h1 className="text-lg font-bold text-[#000a29]">
                    Configura tu PIN de acceso
                  </h1>
                  <p className="mt-1 text-xs leading-relaxed text-[#7a7f8a]">
                    Crea un PIN numérico de 4 a 8 dígitos para proteger tus cotizaciones, briefings y comprobantes.
                  </p>
                </div>
              </div>

              <div>
                <label
                  htmlFor="setup-pin-input"
                  className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[#3b404c]"
                >
                  <span
                    className="inline-block h-2 w-2 rounded-full bg-[#d87043]"
                    aria-hidden="true"
                  />
                  Nuevo PIN (4 a 8 dígitos)
                </label>
                <input
                  id="setup-pin-input"
                  type="password"
                  inputMode="numeric"
                  autoComplete="new-password"
                  maxLength={8}
                  autoFocus
                  value={pin}
                  onChange={(e) => {
                    setError(null);
                    setPin(e.target.value.replace(/\D/g, '').slice(0, 8));
                  }}
                  placeholder="••••"
                  className="w-full rounded-lg border border-[#b2b1b6] bg-white px-4 py-3 text-center text-lg font-bold tracking-[0.4em] text-[#000a29] tabular-nums placeholder:tracking-[0.3em] focus:border-[#007491] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="setup-pin-confirm"
                  className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[#3b404c]"
                >
                  <span
                    className="inline-block h-2 w-2 rounded-full bg-[#d87043]"
                    aria-hidden="true"
                  />
                  Confirmar PIN
                </label>
                <input
                  id="setup-pin-confirm"
                  type="password"
                  inputMode="numeric"
                  autoComplete="new-password"
                  maxLength={8}
                  value={confirmPin}
                  onChange={(e) => {
                    setError(null);
                    setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 8));
                  }}
                  placeholder="••••"
                  className="w-full rounded-lg border border-[#b2b1b6] bg-white px-4 py-3 text-center text-lg font-bold tracking-[0.4em] text-[#000a29] tabular-nums placeholder:tracking-[0.3em] focus:border-[#007491] focus:outline-none"
                />
              </div>

              {error && (
                <p className="rounded-lg border border-[#d87043] border-l-4 bg-[#d87043]/10 px-3.5 py-2.5 text-xs font-semibold text-[#c25a2d]">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={loading}
                className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg bg-[#000a29] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#007491] disabled:opacity-60"
              >
                <KeyRound className="h-4 w-4" />
                {loading ? 'Activando PIN…' : 'Activar PIN y entrar'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleUnlockSubmit} className="space-y-5">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#eae5e0] text-[#000a29]">
                  <Lock className="h-5 w-5" />
                </div>
                <div>
                  <h1 className="text-lg font-bold text-[#000a29]">
                    Acceso protegido
                  </h1>
                  <p className="mt-1 text-xs leading-relaxed text-[#7a7f8a]">
                    Ingresa tu PIN de acceso para abrir NODO.
                  </p>
                </div>
              </div>

              <div>
                <label
                  htmlFor="unlock-pin-input"
                  className="mb-1.5 block text-xs font-semibold text-[#3b404c]"
                >
                  PIN de acceso
                </label>
                <input
                  id="unlock-pin-input"
                  type="password"
                  inputMode="numeric"
                  autoComplete="current-password"
                  autoFocus
                  value={pin}
                  onChange={(e) => {
                    setError(null);
                    setPin(e.target.value);
                  }}
                  placeholder="Ingresa tu PIN"
                  className="w-full rounded-lg border border-[#b2b1b6] bg-white px-4 py-3 text-center text-lg font-bold tracking-[0.35em] text-[#000a29] tabular-nums placeholder:text-sm placeholder:font-normal placeholder:tracking-normal focus:border-[#007491] focus:outline-none"
                />
              </div>

              {/* Teclado numérico rápido para celular o escritorio */}
              <div className="grid grid-cols-3 gap-2">
                {KEYPAD_DIGITS.map((digit) => (
                  <button
                    key={digit}
                    type="button"
                    disabled={loading}
                    onClick={() => handleKeypadPress(digit)}
                    className="min-h-[46px] rounded-lg border border-[#b2b1b6] bg-[#eae5e0]/40 text-base font-bold text-[#000a29] transition-colors hover:border-[#007491] hover:bg-[#eae5e0] active:bg-[#007491]/15 disabled:opacity-50"
                  >
                    {digit}
                  </button>
                ))}
                <button
                  type="button"
                  disabled={loading || pin.length === 0}
                  onClick={() => {
                    setError(null);
                    setPin('');
                  }}
                  className="min-h-[46px] rounded-lg border border-[#b2b1b6] bg-white text-xs font-semibold text-[#7a7f8a] transition-colors hover:bg-[#eae5e0] hover:text-[#3b404c] disabled:opacity-40"
                >
                  Limpiar
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleKeypadPress('0')}
                  className="min-h-[46px] rounded-lg border border-[#b2b1b6] bg-[#eae5e0]/40 text-base font-bold text-[#000a29] transition-colors hover:border-[#007491] hover:bg-[#eae5e0] active:bg-[#007491]/15 disabled:opacity-50"
                >
                  0
                </button>
                <button
                  type="button"
                  disabled={loading || pin.length === 0}
                  onClick={handleKeypadBackspace}
                  aria-label="Borrar último dígito"
                  className="flex min-h-[46px] items-center justify-center rounded-lg border border-[#b2b1b6] bg-white text-[#3b404c] transition-colors hover:bg-[#eae5e0] disabled:opacity-40"
                >
                  <Delete className="h-4 w-4" />
                </button>
              </div>

              {error && (
                <p className="rounded-lg border border-[#d87043] border-l-4 bg-[#d87043]/10 px-3.5 py-2.5 text-xs font-semibold text-[#c25a2d]">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={loading || pin.length === 0}
                className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg bg-[#000a29] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#007491] disabled:opacity-60"
              >
                <Lock className="h-4 w-4" />
                {loading ? 'Verificando…' : 'Desbloquear'}
              </button>
            </form>
          )}
        </div>
      </div>

      <div className="mt-5 flex justify-center">
        <PWAInstallButton variant="card" />
      </div>
    </div>
  );
};
