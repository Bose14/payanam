/** "95" -> "1 h 35 min", "40" -> "40 min". */
export function formatMinutes(min: number): string {
  const m = Math.max(0, Math.round(min));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r === 0 ? `${h} h` : `${h} h ${r} min`;
}

export const formatKm = (km: number): string => `${km >= 100 ? Math.round(km) : km.toFixed(1).replace(/\.0$/, '')} km`;
