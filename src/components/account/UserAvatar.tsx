import React, { useEffect, useState } from 'react';
import { getDisplayInitials, isSafeAvatarUrl } from './types';

interface UserAvatarProps {
  src?: string | null;
  name?: string | null;
  email?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<UserAvatarProps['size']>, string> = {
  xs: 'w-6 h-6 text-[10px]',
  sm: 'w-9 h-9 text-xs',
  md: 'w-14 h-14 text-base',
  lg: 'w-20 h-20 text-xl',
  xl: 'w-24 h-24 text-2xl',
};

export const UserAvatar: React.FC<UserAvatarProps> = ({
  src,
  name,
  email,
  size = 'md',
  className = '',
}) => {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [src]);

  const validSrc = !imgError && isSafeAvatarUrl(src) ? src!.trim() : null;
  const initials = getDisplayInitials(name, email);

  return (
    <div
      className={`relative rounded-full overflow-hidden shrink-0 select-none flex items-center justify-center bg-[#111111] text-white dark:bg-[#171717] dark:text-white border border-black/10 dark:border-white/15 font-agrandir-extrabold tracking-tight ${SIZE_CLASSES[size]} ${className}`}
    >
      {validSrc ? (
        <img
          src={validSrc}
          alt={name ? `Photo de profil de ${name}` : 'Photo de profil'}
          onError={() => setImgError(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <span aria-hidden="true">{initials}</span>
      )}
    </div>
  );
};
