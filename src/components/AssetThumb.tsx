import { useEffect, useRef, useState } from 'react';
import { ImageOff } from 'lucide-react';
import type { CropRect, PhotoAsset } from '../types/photobook';
import {
  getCachedThumbnailUrlSync,
  getOriginalUrl,
  getThumbnailUrl,
  subscribeThumbnailReady,
  thumbnailCacheKey,
} from '../engine/assetStorage';
import { requestThumbnailPriority } from '../engine/importPipeline';
import { exifOrientationToCssTransform } from '../engine/exifParser';
import { cropRectToBoxStyle } from '../engine/cropMath';

interface AssetThumbProps {
  asset: PhotoAsset;
  className?: string;
  useOriginal?: boolean;
  fit?: 'contain' | 'cover';
  crop?: CropRect | null;
  alt?: string;
  draggable?: boolean;
  priority?: boolean;
}

export function AssetThumb({
  asset,
  className = '',
  useOriginal = false,
  fit = 'contain',
  crop = null,
  alt,
  draggable = false,
  priority = false,
}: AssetThumbProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const resolvedCacheKey =
    asset.thumbnailCacheKey ||
    (asset.contentHash
      ? thumbnailCacheKey(asset.contentHash)
      : asset.quickHash
        ? thumbnailCacheKey(asset.quickHash)
        : '');

  const [inView, setInView] = useState<boolean>(priority || useOriginal);
  const [src, setSrc] = useState<string | null>(() =>
    !useOriginal && resolvedCacheKey ? getCachedThumbnailUrlSync(resolvedCacheKey) : null
  );
  const [failed, setFailed] = useState(false);

  // Lazy visibility detection so off-screen grid/tray photos don't stampede IndexedDB or RAM
  useEffect(() => {
    if (inView || priority || useOriginal) return;
    const el = hostRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setInView(true);
            observer.disconnect();
            break;
          }
        }
      },
      { rootMargin: '220px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [inView, priority, useOriginal]);

  // Load thumbnail (never falling back to full-res original for grid thumbnails!)
  useEffect(() => {
    if (!inView) return;
    let active = true;
    setFailed(false);
    const immediate =
      !useOriginal && resolvedCacheKey ? getCachedThumbnailUrlSync(resolvedCacheKey) : null;
    setSrc(immediate);
    if (immediate) return;

    const load = async () => {
      if (useOriginal) {
        const orig = await getOriginalUrl(asset.id);
        if (active && orig) {
          setSrc(orig);
          return;
        }
      }

      if (resolvedCacheKey) {
        const syncHit = getCachedThumbnailUrlSync(resolvedCacheKey);
        if (syncHit) {
          if (active) setSrc(syncHit);
          return;
        }
        const thumb = await getThumbnailUrl(resolvedCacheKey);
        if (active && thumb) {
          setSrc(thumb);
          return;
        }
      }

      // Backward compatibility for legacy v1 thumbnails keyed by contentHash
      if (asset.contentHash) {
        const legacyThumb = await getThumbnailUrl(asset.contentHash);
        if (active && legacyThumb) {
          setSrc(legacyThumb);
          return;
        }
      }

      // Thumbnail not generated yet: boost priority in the active worker pool
      if (active && !asset.thumbnailReady) {
        requestThumbnailPriority(asset.id);
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, [inView, asset.id, asset.contentHash, asset.thumbnailReady, resolvedCacheKey, useOriginal]);

  // Subscribe to background worker completion so placeholder snaps to real thumbnail instantly
  useEffect(() => {
    if (useOriginal || src || !resolvedCacheKey) return;
    return subscribeThumbnailReady(resolvedCacheKey, (url) => {
      setSrc(url);
      setFailed(false);
    });
  }, [useOriginal, src, resolvedCacheKey]);

  const isUnsupported =
    asset.qualityFlags.includes('corrupt') || asset.qualityFlags.includes('unsupported');

  if (failed || (!src && isUnsupported)) {
    return (
      <div
        ref={hostRef}
        className={`flex flex-col items-center justify-center bg-[#ECEEF1] text-[#666E7A] ${className}`}
        aria-label={alt || asset.fileName}
      >
        <ImageOff className="h-4 w-4 opacity-55" strokeWidth={1.5} />
      </div>
    );
  }

  if (!src) {
    return (
      <div
        ref={hostRef}
        className={`animate-pulse bg-[#E7EAEE] ${className}`}
        aria-label={alt || asset.fileName}
      />
    );
  }

  const userRot = asset.userRotationDeg ?? 0;
  const exifTransform =
    useOriginal && asset.exifOrientation !== 1
      ? exifOrientationToCssTransform(asset.exifOrientation)
      : '';
  const extraTransform = exifTransform && exifTransform !== 'none' ? exifTransform : '';

  if (crop) {
    const box = cropRectToBoxStyle(crop);
    return (
      <div
        ref={hostRef}
        className={`relative overflow-hidden ${className}`}
      >
        <div
          className="pointer-events-none absolute"
          style={{
            left: box.left,
            top: box.top,
            width: box.width,
            height: box.height,
            containerType: 'size',
          }}
        >
          {userRot === 90 || userRot === 270 ? (
            <img
              src={src}
              alt={alt || asset.title || asset.fileName}
              loading="lazy"
              decoding="async"
              draggable={draggable}
              referrerPolicy="no-referrer"
              onError={() => setFailed(true)}
              className="pointer-events-none max-w-none"
              style={{
                position: 'absolute',
                left: '50%',
                top: '50%',
                width: '100cqh',
                height: '100cqw',
                objectFit: 'fill',
                transform: `translate(-50%, -50%) rotate(${userRot}deg)${extraTransform ? ` ${extraTransform}` : ''}`,
              }}
            />
          ) : (
            <img
              src={src}
              alt={alt || asset.title || asset.fileName}
              loading="lazy"
              decoding="async"
              draggable={draggable}
              referrerPolicy="no-referrer"
              onError={() => setFailed(true)}
              className="pointer-events-none h-full w-full max-w-none"
              style={{
                objectFit: 'fill',
                transform: [userRot === 180 ? 'rotate(180deg)' : '', extraTransform].filter(Boolean).join(' ') || undefined,
              }}
            />
          )}
        </div>
      </div>
    );
  }

  if (userRot === 90 || userRot === 270) {
    return (
      <div
        ref={hostRef}
        className={`relative overflow-hidden ${className}`}
        style={{ containerType: 'size' }}
      >
        <img
          src={src}
          alt={alt || asset.title || asset.fileName}
          loading="lazy"
          decoding="async"
          draggable={draggable}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className={`pointer-events-none max-w-none ${fit === 'cover' ? 'object-cover' : 'object-contain'}`}
          style={{
            position: 'absolute',
            left: '50%',
            top: '50%',
            width: '100cqh',
            height: '100cqw',
            transform: `translate(-50%, -50%) rotate(${userRot}deg)${extraTransform ? ` ${extraTransform}` : ''}`,
          }}
        />
      </div>
    );
  }

  const combinedTransform = [
    userRot === 180 ? 'rotate(180deg)' : '',
    extraTransform,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <img
      src={src}
      alt={alt || asset.title || asset.fileName}
      loading="lazy"
      decoding="async"
      draggable={draggable}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${fit === 'cover' ? 'object-cover' : 'object-contain'} ${className}`}
      style={combinedTransform ? { transform: combinedTransform } : undefined}
    />
  );
}
