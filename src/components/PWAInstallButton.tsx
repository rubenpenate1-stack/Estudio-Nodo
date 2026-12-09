import React, { useState } from 'react';
import { Download, Share, Smartphone } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'header' | 'card';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'header',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const buttonClasses =
    variant === 'card'
      ? 'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-[#007491] bg-white px-4 py-2 text-xs font-semibold text-[#007491] transition-colors hover:bg-[#007491] hover:text-white whitespace-nowrap shrink-0'
      : 'inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#d87043] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#c25a2d] whitespace-nowrap shrink-0';

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        aria-label="Instalar aplicación en este dispositivo"
        className={buttonClasses}
      >
        <Download className="h-4 w-4 shrink-0" />
        <span>Instalar</span>
        <span className="hidden sm:inline">app</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          aria-label="Cómo instalar en iPhone o iPad"
          className={buttonClasses}
        >
          <Smartphone className="h-4 w-4 shrink-0" />
          <span>Instalar</span>
          <span className="hidden sm:inline">en iPhone</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#000a29]/55 p-4 text-left"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
          >
            <div className="w-full max-w-sm rounded-xl border border-[#b2b1b6] bg-white p-6 text-[#3b404c] shadow-2xl">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#eae5e0] text-[#007491]">
                  <Share className="h-5 w-5" />
                </div>
                <div>
                  <h3
                    id="ios-install-title"
                    className="text-base font-bold text-[#000a29]"
                  >
                    Instalar NODO en iPhone o iPad
                  </h3>
                  <p className="mt-1 text-xs text-[#7a7f8a]">
                    Sigue estos dos pasos desde Safari:
                  </p>
                </div>
              </div>

              <ol className="mt-4 space-y-2.5 rounded-lg bg-[#eae5e0]/60 p-4 text-sm text-[#3b404c]">
                <li>
                  1. Toca el botón <strong>Compartir</strong> en la barra de herramientas de Safari.
                </li>
                <li>
                  2. Desliza hacia abajo y elige{' '}
                  <strong>Agregar a pantalla de inicio</strong>.
                </li>
              </ol>

              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 min-h-[44px] w-full rounded-lg bg-[#000a29] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#007491]"
              >
                Entendido
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
