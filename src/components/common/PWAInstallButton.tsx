import { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall.ts';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        title="Install SyncRoom as a full-screen app"
        aria-label="Install SyncRoom app"
        className={
          compact
            ? 'sr-btn-ghost h-8 px-2 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap'
            : 'sr-btn-secondary h-8 px-3 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap'
        }
      >
        <Download className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
        <span className={compact ? 'hidden md:inline' : ''}>Install App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          title="Install SyncRoom full-screen on iOS"
          aria-label="Install SyncRoom on iOS"
          className={
            compact
              ? 'sr-btn-ghost h-8 px-2 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap'
              : 'sr-btn-secondary h-8 px-3 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap'
          }
        >
          <Download className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
          <span className={compact ? 'hidden md:inline' : ''}>Install</span>
        </button>

        {showIOSGuide && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Install SyncRoom on iPhone or iPad"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
          >
            <div className="sr-dialog w-full max-w-sm p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-display font-bold text-[var(--sr-text)]">
                  Install Full-Screen App
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close install instructions"
                  className="sr-btn-icon w-8 h-8 flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="space-y-2.5 text-sm text-[var(--sr-text-secondary)] leading-relaxed list-decimal list-inside">
                <li>
                  Tap the{' '}
                  <span className="inline-flex items-center gap-1 font-semibold text-[var(--sr-text)]">
                    <Share className="w-3.5 h-3.5 inline" /> Share
                  </span>{' '}
                  button in Safari&apos;s toolbar.
                </li>
                <li>
                  Scroll down and choose{' '}
                  <strong className="text-[var(--sr-text)]">Add to Home Screen</strong>.
                </li>
                <li>Launch SyncRoom from your home screen with zero browser chrome.</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="sr-btn-primary w-full h-10 text-xs font-semibold"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
