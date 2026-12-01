'use client';

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

/** A QR code drawn in the browser (nothing is sent anywhere to make it). */
export function QrImage({
  value,
  size = 96,
  label = 'QR code',
  className,
}: {
  value: string;
  size?: number;
  label?: string;
  className?: string;
}) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let live = true;
    void QRCode.toDataURL(value, { margin: 0, width: size * 3, errorCorrectionLevel: 'M' }).then(
      (d) => live && setSrc(d),
    );
    return () => {
      live = false;
    };
  }, [value, size]);
  return src ? (
    <img src={src} alt={label} width={size} height={size} className={className} />
  ) : (
    <span style={{ width: size, height: size }} className="inline-block bg-slate-100" />
  );
}
