"use client";

import Image from "next/image";
import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Maximize, Minimize, Search, X } from "lucide-react";

export interface ProductLightboxImage {
  id?: number;
  src: string;
  alt?: string;
}

interface ProductImageLightboxProps {
  isOpen: boolean;
  initialIndex: number;
  images: ProductLightboxImage[];
  productName: string;
  resolveImageSrc: (src: string | undefined) => string;
  markImageFailed: (src: string | undefined) => void;
  onClose: () => void;
}

/**
 * PhotoSwipe-style fullscreen lightbox dialog for product gallery images.
 * Encapsulates zoom, browser fullscreen toggle, body scroll lock, and arrow/Escape keybindings.
 */
export function ProductImageLightbox({
  isOpen,
  initialIndex,
  images,
  productName,
  resolveImageSrc,
  markImageFailed,
  onClose,
}: ProductImageLightboxProps) {
  const [lightboxIndex, setLightboxIndex] = useState(initialIndex);
  const [lightboxFullscreen, setLightboxFullscreen] = useState(false);
  const [lightboxZoomed, setLightboxZoomed] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setLightboxIndex(initialIndex);
      setLightboxZoomed(false);
    }
  }, [isOpen, initialIndex]);

  const toggleBrowserFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
      setLightboxFullscreen(true);
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
      setLightboxFullscreen(false);
    }
  }, []);

  const handleClose = useCallback(() => {
    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
    setLightboxFullscreen(false);
    setLightboxZoomed(false);
    onClose();
  }, [onClose]);

  useEffect(() => {
    const handleFullscreenChange = () => {
      setLightboxFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", handleFullscreenChange);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        handleClose();
      } else if (e.key === "ArrowLeft") {
        setLightboxZoomed(false);
        setLightboxIndex((prev) => (prev > 0 ? prev - 1 : (images.length || 1) - 1));
      } else if (e.key === "ArrowRight") {
        setLightboxZoomed(false);
        setLightboxIndex((prev) => (prev < (images.length || 1) - 1 ? prev + 1 : 0));
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, images.length, handleClose]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Image lightbox"
      className={`fixed inset-0 z-[100] flex items-center justify-center transition-colors duration-200 select-none ${
        lightboxFullscreen ? "bg-black" : "bg-black/85 backdrop-blur-[2px]"
      }`}
      onClick={handleClose}
    >
      {/* Top Bar: Counter & Controls */}
      <div className="absolute top-0 left-0 right-0 z-[110] flex h-12 items-center justify-between px-3 sm:px-6">
        <div className="text-[13px] font-normal tracking-wide text-white/90">
          {lightboxIndex + 1} / {images.length}
        </div>

        <div className="flex items-center gap-1 sm:gap-2">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setLightboxZoomed(!lightboxZoomed);
            }}
            className="flex h-10 w-10 items-center justify-center rounded text-white/80 transition hover:bg-white/10 hover:text-white cursor-pointer"
            title={lightboxZoomed ? "Zoom out" : "Zoom in"}
            aria-label="Toggle zoom"
          >
            <Search className="h-4.5 w-4.5 stroke-[2]" />
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              toggleBrowserFullscreen();
            }}
            className="flex h-10 w-10 items-center justify-center rounded text-white/80 transition hover:bg-white/10 hover:text-white cursor-pointer"
            title={lightboxFullscreen ? "Exit full screen" : "Toggle full screen"}
            aria-label="Toggle full screen"
          >
            {lightboxFullscreen ? (
              <Minimize className="h-4.5 w-4.5 stroke-[2]" />
            ) : (
              <Maximize className="h-4.5 w-4.5 stroke-[2]" />
            )}
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleClose();
            }}
            className="flex h-10 w-10 items-center justify-center rounded text-white/80 transition hover:bg-white/10 hover:text-white cursor-pointer"
            title="Close"
            aria-label="Close"
          >
            <X className="h-5 w-5 stroke-[2]" />
          </button>
        </div>
      </div>

      {images.length > 1 && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setLightboxZoomed(false);
            setLightboxIndex((prev) => (prev > 0 ? prev - 1 : images.length - 1));
          }}
          className="absolute left-0 top-1/2 -translate-y-1/2 z-[110] flex h-24 w-12 items-center justify-center text-white/70 hover:text-white hover:bg-white/5 transition cursor-pointer"
          aria-label="Previous image"
        >
          <ChevronLeft className="h-8 w-8 stroke-[1.5]" />
        </button>
      )}

      <div
        className={`relative flex items-center justify-center transition-all duration-200 ${
          lightboxFullscreen
            ? "h-[94vh] w-[94vw]"
            : "h-[88vh] max-h-[88vh] w-[88vw] max-w-[88vw]"
        }`}
        onClick={(e) => {
          e.stopPropagation();
          setLightboxZoomed(!lightboxZoomed);
        }}
      >
        <div
          className={`relative w-full h-full transition-transform duration-200 select-none ${
            lightboxZoomed ? "scale-[1.65] cursor-zoom-out" : "scale-100 cursor-zoom-in"
          }`}
        >
          {images.map((img, i) => {
            const isCurrent = lightboxIndex === i;
            const isAdjacent =
              Math.abs(lightboxIndex - i) === 1 ||
              (lightboxIndex === 0 && i === images.length - 1) ||
              (lightboxIndex === images.length - 1 && i === 0);
            if (!isCurrent && !isAdjacent) return null;

            const resolved = resolveImageSrc(img.src);
            return (
              <div
                key={img.id ?? i}
                className={`absolute inset-0 transition-opacity duration-200 ease-in-out ${
                  isCurrent
                    ? "opacity-100 z-10 pointer-events-auto"
                    : "opacity-0 z-0 pointer-events-none"
                }`}
              >
                <Image
                  src={resolved}
                  alt={img.alt || `${productName} Lightbox View ${i + 1}`}
                  fill
                  className="object-contain"
                  priority={isCurrent}
                  loading={isCurrent ? undefined : "lazy"}
                  sizes="100vw"
                  onError={() => markImageFailed(img.src)}
                />
              </div>
            );
          })}
        </div>
      </div>

      {images.length > 1 && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setLightboxZoomed(false);
            setLightboxIndex((prev) => (prev < images.length - 1 ? prev + 1 : 0));
          }}
          className="absolute right-0 top-1/2 -translate-y-1/2 z-[110] flex h-24 w-12 items-center justify-center text-white/70 hover:text-white hover:bg-white/5 transition cursor-pointer"
          aria-label="Next image"
        >
          <ChevronRight className="h-8 w-8 stroke-[1.5]" />
        </button>
      )}
    </div>
  );
}
