import React, { useEffect } from 'react';

interface AppSplashScreenProps {
  logoUrl?: string;
  onFinish: () => void;
}

/**
 * Splash page LUMAREEL :
 * Fond noir pur, aucune couleur, aucune animation, uniquement le logo officiel LUMAREEL.
 */
export const AppSplashScreen: React.FC<AppSplashScreenProps> = ({
  logoUrl = '/assets/logo-lumareel.png',
  onFinish,
}) => {
  useEffect(() => {
    const timer = window.setTimeout(() => {
      onFinish();
    }, 900);
    return () => window.clearTimeout(timer);
  }, [onFinish]);

  return (
    <div
      className="fixed inset-0 z-[200] bg-black text-white flex items-center justify-center px-6 select-none"
      aria-label="LUMAREEL"
    >
      <img
        src={logoUrl}
        alt="LUMAREEL"
        draggable={false}
        className="h-12 sm:h-16 w-auto max-w-[240px] sm:max-w-[300px] object-contain"
      />
    </div>
  );
};
