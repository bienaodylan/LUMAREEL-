import React from 'react';
import { ArrowLeft } from 'lucide-react';

interface AccountSubPageHeaderProps {
  title: string;
  subtitle?: string;
  backLabel?: string;
  onBack: () => void;
  rightSlot?: React.ReactNode;
}

export const AccountSubPageHeader: React.FC<AccountSubPageHeaderProps> = ({
  title,
  subtitle,
  backLabel = 'Mon compte',
  onBack,
  rightSlot,
}) => {
  return (
    <header className="pb-5 border-b border-black/10 dark:border-white/10 space-y-2.5">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-[40px] -ml-1 px-1 items-center gap-1.5 text-[13px] font-agrandir-semibold text-black/60 dark:text-white/60 hover:text-black dark:hover:text-white transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" strokeWidth={1.7} />
          <span>{backLabel}</span>
        </button>
        {rightSlot}
      </div>
      <div className="space-y-1">
        <h1 className="font-agrandir-extrabold text-2xl sm:text-[28px] tracking-tight text-[#111111] dark:text-white leading-tight">
          {title}
        </h1>
        {subtitle && (
          <p className="text-xs sm:text-sm text-black/55 dark:text-white/55 leading-relaxed">
            {subtitle}
          </p>
        )}
      </div>
    </header>
  );
};
