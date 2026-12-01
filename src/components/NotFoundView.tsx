import React from 'react';
import { ArrowLeft, Home } from 'lucide-react';
import { useApp } from '../context/AppContext';

interface NotFoundViewProps {
  title?: string;
  description?: string;
}

export const NotFoundView: React.FC<NotFoundViewProps> = ({
  title = 'Page introuvable',
  description = 'La page ou le contenu demandé n’existe pas ou n’est plus disponible.',
}) => {
  const { setCurrentPage, goBack, canGoBack } = useApp();

  return (
    <div className="min-h-[70vh] flex items-center justify-center px-5 py-16">
      <div className="w-full max-w-md text-center space-y-6">
        <p className="text-[11px] font-semibold tracking-[0.22em] uppercase text-[var(--lumareel-text-muted)]">
          404 · LUMAREEL
        </p>

        <div className="space-y-2.5">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-[-0.03em] text-[var(--lumareel-text)]">
            {title}
          </h1>
          <p className="text-sm leading-relaxed text-[var(--lumareel-text-muted)]">
            {description}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
          {canGoBack && (
            <button
              type="button"
              onClick={goBack}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl border border-[var(--lumareel-border)] bg-[var(--lumareel-surface)] hover:bg-[var(--lumareel-surface-2)] text-sm font-medium text-[var(--lumareel-text)] transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              Retour
            </button>
          )}
          <button
            type="button"
            onClick={() => setCurrentPage('home')}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[var(--lumareel-text)] text-[var(--lumareel-bg)] hover:opacity-90 text-sm font-medium transition-opacity"
          >
            <Home className="w-4 h-4" />
            Accueil LUMAREEL
          </button>
        </div>
      </div>
    </div>
  );
};
