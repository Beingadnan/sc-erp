import type { Photo } from '@/site/content';

/** A photo from /public/photos with its sizes, so phones download the small copy. */
export function Pic({
  photo,
  sizes,
  eager = false,
  className,
  off,
}: {
  photo: Photo;
  sizes: string;
  eager?: boolean;
  className?: string;
  /** Hidden behind another photo (stacked galleries). */
  off?: boolean;
}) {
  const largest = Math.max(...photo.widths);
  return (
    <img
      className={className}
      data-off={off || undefined}
      aria-hidden={off || undefined}
      src={`${photo.src}-${largest}.webp`}
      srcSet={photo.widths.map((w) => `${photo.src}-${w}.webp ${w}w`).join(', ')}
      sizes={sizes}
      width={photo.w}
      height={photo.h}
      alt={photo.alt}
      loading={eager ? 'eager' : 'lazy'}
      fetchPriority={eager ? 'high' : undefined}
      decoding="async"
    />
  );
}
