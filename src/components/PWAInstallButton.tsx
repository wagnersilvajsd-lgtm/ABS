import React, { useState } from 'react';
import { usePWAInstall, useOnlineStatus } from '../hooks/usePWAInstall';
import { AppWindow, Check, Copy, ExternalLink, Monitor, Smartphone, X } from 'lucide-react';

interface PWAInstallButtonProps {
  variant?: 'navbar' | 'portal';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'navbar' }) => {
  const { isInstallable, isInstalled, isIOS, isInIframe, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  // If already running as an installed standalone app, hide the button
  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (!accepted) {
        setShowGuide(true);
      }
      return;
    }
    setShowGuide(true);
  };

  const handleCopyLink = () => {
    const url = typeof window !== 'undefined' ? window.location.origin : '';
    if (!url) return;
    navigator.clipboard.writeText(url).then(() => {
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    });
  };

  const buttonClasses =
    variant === 'portal'
      ? 'h-9 px-3 flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg btn-press whitespace-nowrap shrink-0 cursor-pointer'
      : 'h-9 px-2.5 flex items-center gap-1.5 text-xs font-semibold text-[#006772] dark:text-[#2dd4bf] bg-teal-50/80 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 hover:bg-teal-100/70 dark:hover:bg-teal-900/50 rounded-lg btn-press whitespace-nowrap shrink-0 cursor-pointer';

  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '/';

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        title="Criar ícone na área de trabalho para abrir em tela cheia como aplicativo"
        className={buttonClasses}
      >
        <AppWindow className="w-3.5 h-3.5 shrink-0" />
        <span className="hidden lg:inline">Criar App</span>
        <span className="lg:hidden hidden sm:inline">App</span>
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 animate-backdrop-in">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 w-full max-w-md shadow-2xl overflow-hidden animate-scale-in">
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#006772]/10 dark:bg-[#2dd4bf]/10 text-[#006772] dark:text-[#2dd4bf] flex items-center justify-center">
                  <AppWindow className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Criar Ícone na Área de Trabalho
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Abre em janela própria, sem barra do navegador.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs text-slate-700 dark:text-slate-300">
              {isInIframe && (
                <div className="p-3 rounded-xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800 space-y-2">
                  <p className="font-semibold text-[#005059] dark:text-[#2dd4bf]">
                    1. Abra o sistema fora da pré-visualização:
                  </p>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    Para o navegador liberar o botão direto de instalação no computador, abra o endereço em uma aba própria.
                  </p>
                  <div className="flex items-center gap-2 pt-0.5">
                    <a
                      href={currentOrigin}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#006772] hover:bg-[#005059] text-white font-semibold transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Abrir em Nova Aba</span>
                    </a>
                    <button
                      type="button"
                      onClick={handleCopyLink}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-medium hover:bg-slate-50 cursor-pointer"
                    >
                      {copiedUrl ? <Check className="w-3.5 h-3.5 text-[#006772]" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedUrl ? 'Link Copiado!' : 'Copiar Link'}</span>
                    </button>
                  </div>
                </div>
              )}

              {isIOS ? (
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
                  <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-slate-100">
                    <Smartphone className="w-4 h-4 text-[#006772] dark:text-[#2dd4bf]" />
                    <span>No iPhone / iPad (Safari):</span>
                  </div>
                  <ol className="list-decimal list-inside space-y-1 text-slate-600 dark:text-slate-300 leading-relaxed">
                    <li>
                      Toque no botão <strong>Compartilhar</strong> na barra do Safari.
                    </li>
                    <li>
                      Role para baixo e toque em <strong>Adicionar à Tela de Início</strong>.
                    </li>
                  </ol>
                </div>
              ) : (
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
                  <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-slate-100">
                    <Monitor className="w-4 h-4 text-[#006772] dark:text-[#2dd4bf]" />
                    <span>No Computador (Chrome ou Microsoft Edge):</span>
                  </div>
                  <ol className="list-decimal list-inside space-y-1.5 text-slate-600 dark:text-slate-300 leading-relaxed">
                    <li>
                      Clique no ícone de instalação na barra de endereço ou no menu <strong>(⋮)</strong> do navegador.
                    </li>
                    <li>
                      Acesse <strong>Transmitir, salvar e compartilhar</strong> → <strong>Instalar página como aplicativo...</strong> (ou <strong>Criar atalho</strong> marcando <strong>&quot;Abrir como janela&quot;</strong>).
                    </li>
                    <li>
                      Um ícone será criado na sua <strong>Área de Trabalho</strong> abrindo o sistema como aplicativo em janela cheia.
                    </li>
                  </ol>
                </div>
              )}
            </div>

            <div className="px-5 py-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex justify-end">
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#006772] hover:bg-[#005059] rounded-lg cursor-pointer"
              >
                Entendi
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white shadow-lg">
      <span className="h-2 w-2 rounded-full bg-white animate-pulse" />
      <span>Modo Offline — Dados salvos localmente disponíveis.</span>
    </div>
  );
};
