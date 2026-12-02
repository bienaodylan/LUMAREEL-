import React, { useEffect } from 'react';
import { ArrowLeft, Home } from 'lucide-react';
import { useApp } from '../context/AppContext';

interface NotFoundViewProps {
  title?: string;
  description?: string;
}

export const NotFoundView: React.FC<NotFoundViewProps> = ({
  title = 'Erreur 404',
  description = 'La page ou la ressource demandée n’existe pas ou n’est pas disponible.',
}) => {
  const { setCurrentPage, goBack, canGoBack } = useApp();

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const p = window.location.pathname.toLowerCase();
    if (p === '/access' || p.startsWith('/access/')) {
      setCurrentPage('access_app');
    }
  }, [setCurrentPage]);

  return (
    <div className="min-h-[70vh] flex items-center justify-center px-5 py-16 bg-white text-black dark:bg-black dark:text-white">
      <div className="w-full max-w-md text-center space-y-5">
        <p className="text-[11px] font-semibold tracking-[0.22em] uppercase text-black/50 dark:text-white/50">
          ERREUR 404 · LUMAREEL
        </p>

        <div className="space-y-2">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-[-0.03em] text-black dark:text-white">
            {title}
          </h1>
          <p className="text-sm leading-relaxed text-black/60 dark:text-white/60">
            {description}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
          {canGoBack && (
            <button
              type="button"
              onClick={goBack}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg border border-black/20 dark:border-white/20 bg-white dark:bg-black hover:border-black dark:hover:border-white text-sm font-medium text-black dark:text-white transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              Retour
            </button>
          )}
          <button
            type="button"
            onClick={() => setCurrentPage('home')}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-black text-white dark:bg-white dark:text-black hover:opacity-90 text-sm font-medium transition-opacity cursor-pointer"
          >
            <Home className="w-4 h-4" />
            Accueil LUMAREEL
          </button>
        </div>
      </div>
    </div>
  );
};
