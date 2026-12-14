import React, { useState } from 'react';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
  variant?: 'primary' | 'teal' | 'outline';
  showFallbackGuide?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
  variant = 'primary',
  showFallbackGuide = false,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);

  if (isInstalled) {
    return null;
  }

  const shouldRender = isInstallable || isIOS || showFallbackGuide;
  if (!shouldRender) {
    return null;
  }

  const buttonStyles =
    variant === 'teal'
      ? 'bg-[#25A89A] text-white hover:bg-[#1E8E82]'
      : variant === 'outline'
      ? 'border border-slate-200 bg-white text-[#26334A] hover:border-[#2457A6] hover:text-[#2457A6]'
      : 'bg-[#2457A6] text-white hover:bg-[#1D4687]';

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuideModal(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        className={`inline-flex items-center gap-2 rounded-xl font-medium transition-colors cursor-pointer ${
          compact ? 'px-3 py-2 text-xs' : 'px-4 py-3 text-sm'
        } ${buttonStyles}`}
      >
        {isInstallable ? (
          <Download className="w-4 h-4 shrink-0" />
        ) : (
          <Smartphone className="w-4 h-4 shrink-0" />
        )}
        <span>
          {compact
            ? 'Install App'
            : isIOS
            ? 'Install on iPhone / iPad'
            : 'Install Mobile App'}
        </span>
      </button>

      {showGuideModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-[#EBF2FC] text-[#2457A6]">
                  <Smartphone className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display font-bold text-base text-[#26334A]">
                    Install Ithuteng as a Mobile App
                  </h3>
                  <p className="text-xs text-slate-500">
                    Add Ithuteng Extra Lessons directly to your phone&apos;s app drawer
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                aria-label="Close install instructions"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-2.5 text-sm text-slate-600 bg-[#F6F8FC] border border-slate-200 rounded-xl p-4 list-decimal list-inside">
                <li>
                  Open this page in <strong className="text-[#26334A]">Safari</strong> on your iPhone or iPad.
                </li>
                <li>
                  Tap the <strong className="text-[#26334A]">Share</strong> button at the bottom or top bar.
                </li>
                <li>
                  Scroll down and tap <strong className="text-[#26334A]">Add to Home Screen</strong>, then tap <strong className="text-[#26334A]">Add</strong>.
                </li>
              </ol>
            ) : (
              <div className="space-y-3 text-sm text-slate-600 bg-[#F6F8FC] border border-slate-200 rounded-xl p-4">
                <p>
                  <strong className="text-[#26334A]">Android (Chrome / Edge):</strong> Open the browser menu (<strong className="text-[#26334A]">⋮</strong>) and tap <strong className="text-[#26334A]">Install app</strong> or <strong className="text-[#26334A]">Add to Home screen</strong>. Android creates a full standalone app icon inside your phone&apos;s app drawer.
                </p>
                <p>
                  <strong className="text-[#26334A]">iPhone / iPad (Safari):</strong> Tap <strong className="text-[#26334A]">Share</strong> then <strong className="text-[#26334A]">Add to Home Screen</strong>.
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuideModal(false)}
              className="w-full py-2.5 rounded-xl bg-[#2457A6] text-white text-sm font-medium hover:bg-[#1D4687] cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 lg:bottom-5 left-4 z-50 flex items-center gap-2 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-medium text-white shadow-lg"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Offline Mode — Viewing cached app shell</span>
    </div>
  );
};
