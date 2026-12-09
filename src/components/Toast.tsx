import React from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

export interface ToastItem {
  id: string;
  message: string;
  variant?: 'success' | 'error' | 'info';
}

interface ToastContainerProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

export const ToastContainer: React.FC<ToastContainerProps> = ({
  toasts,
  onDismiss,
}) => {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed right-4 bottom-24 z-50 flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2.5 md:right-6 md:bottom-6"
    >
      {toasts.map((toast) => {
        const variant = toast.variant ?? 'success';
        const borderClass =
          variant === 'error'
            ? 'border-[#d87043]'
            : variant === 'success'
            ? 'border-[#007491]'
            : 'border-[#b2b1b6]';
        const iconColor =
          variant === 'error'
            ? 'text-[#d87043]'
            : variant === 'success'
            ? 'text-[#007491]'
            : 'text-[#000a29]';

        return (
          <div
            key={toast.id}
            role="status"
            className={`pointer-events-auto flex items-center justify-between gap-3 rounded-lg border bg-white px-4 py-3 shadow-lg transition-all ${borderClass}`}
          >
            <div className="flex min-w-0 items-center gap-2.5">
              {variant === 'error' ? (
                <AlertCircle className={`h-4 w-4 shrink-0 ${iconColor}`} />
              ) : variant === 'success' ? (
                <CheckCircle2 className={`h-4 w-4 shrink-0 ${iconColor}`} />
              ) : (
                <Info className={`h-4 w-4 shrink-0 ${iconColor}`} />
              )}
              <p className="text-sm font-medium text-[#3b404c] break-words">
                {toast.message}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label="Cerrar notificación"
              className="rounded p-1 text-[#7a7f8a] transition-colors hover:bg-[#eae5e0] hover:text-[#000a29]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
