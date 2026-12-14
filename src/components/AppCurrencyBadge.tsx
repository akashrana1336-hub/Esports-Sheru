import React, { useState, useEffect } from 'react';
import { useBranding, DEFAULT_APP_LOGO } from '../context/BrandingContext';

interface AppCurrencyBadgeProps {
  size?: number;
  className?: string;
}

export default function AppCurrencyBadge({ size = 18, className = '' }: AppCurrencyBadgeProps) {
  const { logoUrl, appName } = useBranding();
  const [imgSrc, setImgSrc] = useState(logoUrl || DEFAULT_APP_LOGO);

  useEffect(() => {
    setImgSrc(logoUrl || DEFAULT_APP_LOGO);
  }, [logoUrl]);

  return (
    <span
      style={{ width: size, height: size }}
      className={`inline-flex items-center justify-center rounded-full overflow-hidden border border-amber-400/75 bg-[#090d16] shadow-xs shrink-0 select-none ${className}`}
    >
      <img
        src={imgSrc}
        alt={appName}
        referrerPolicy="no-referrer"
        onError={() => {
          if (imgSrc !== DEFAULT_APP_LOGO) {
            setImgSrc(DEFAULT_APP_LOGO);
          }
        }}
        className="w-full h-full object-contain rounded-full"
      />
    </span>
  );
}
