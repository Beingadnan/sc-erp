'use client';

import type { StaffStatus } from '@school-erp/validation';

export const STATUS_TONE: Record<StaffStatus, 'green' | 'amber' | 'blue' | 'red' | 'neutral'> = {
  present: 'green',
  late: 'amber',
  half_day: 'amber',
  absent: 'red',
  on_leave: 'blue',
};
/** Where location is needed, ask the browser for it once (nothing is stored). */
export const getLocation = () =>
  new Promise<{ lat: number; lng: number } | null>((resolve) => {
    if (!('geolocation' in navigator)) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  });
