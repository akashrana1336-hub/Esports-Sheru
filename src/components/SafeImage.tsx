import React, { useState, useEffect } from 'react';
import { Loader2 } from 'lucide-react';

interface SafeImageProps {
  src?: string;
  alt?: string;
  className?: string;
  imgClassName?: string;
  fallbackSrc?: string;
  objectFit?: 'cover' | 'contain' | 'fill' | 'none' | 'scale-down';
  showLoader?: boolean;
}

const APP_LOGO = "/assets/aistudio/66816a4c-48dd-4e0d-9d7d-d6484a7f52a2_d34d1b76.png";

export default function SafeImage({
  src,
  alt = "Image",
  className = "",
  imgClassName = "",
  fallbackSrc = APP_LOGO,
  objectFit = 'cover',
  showLoader = true
}: SafeImageProps) {
  const isInstantSrc = Boolean(src && (src.startsWith('/') || src.startsWith('data:')));
  const [isLoading, setIsLoading] = useState(!isInstantSrc && Boolean(src));
  const [error, setError] = useState(false);
  const [currentSrc, setCurrentSrc] = useState<string | undefined>(src || fallbackSrc);

  useEffect(() => {
    if (!src) {
      setError(true);
      setCurrentSrc(fallbackSrc);
      setIsLoading(false);
      return;
    }

    const instant = src.startsWith('/') || src.startsWith('data:');
    setIsLoading(!instant);
    setError(false);
    setCurrentSrc(src);

    if (instant) return;

    const timer = setTimeout(() => {
      setIsLoading(false);
    }, 1500);

    return () => clearTimeout(timer);
  }, [src, fallbackSrc]);

  const handleError = () => {
    if (!error) {
      setError(true);
      setCurrentSrc(fallbackSrc);
      setIsLoading(false);
    }
  };

  const handleLoad = () => {
    setIsLoading(false);
  };

  return (
    <div className={`relative overflow-hidden ${className}`}>
      {isLoading && showLoader && (
        <div className="absolute inset-0 bg-neutral-900 flex items-center justify-center z-0">
          <Loader2 className="text-amber-400 animate-spin" size={18} />
        </div>
      )}

      <img
        src={currentSrc}
        alt={alt}
        loading="lazy"
        decoding="async"
        onLoad={handleLoad}
        onError={handleError}
        className={`w-full h-full object-${objectFit} relative z-10 transition-opacity duration-150 ${
          isLoading ? 'opacity-0' : 'opacity-100'
        } ${imgClassName}`}
        referrerPolicy="no-referrer"
      />
    </div>
  );
}
