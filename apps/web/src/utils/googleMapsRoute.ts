export interface RoutePoint { lat: number; lng: number }

/** Google Maps links take a start, a destination and a limited number of stops in between. */
export const MAX_VIA_STOPS = 8;

const fmt = (p: RoutePoint) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;

/**
 * Links that open Google Maps with the whole trip already filled in. A long trip is split into
 * parts; each part starts where the one before ended, so riding them in order covers every stop.
 */
export function buildGoogleMapsRouteUrls(points: RoutePoint[], travelmode: 'driving' | 'two-wheeler' = 'two-wheeler'): string[] {
  const pts = points.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
  if (pts.length < 2) return [];
  const per = MAX_VIA_STOPS + 2;
  const urls: string[] = [];
  for (let i = 0; i < pts.length - 1; i += per - 1) {
    const part = pts.slice(i, i + per);
    if (part.length < 2) break;
    const via = part.slice(1, -1).map(fmt).join('|');
    urls.push(
      `https://www.google.com/maps/dir/?api=1&origin=${fmt(part[0])}&destination=${fmt(part[part.length - 1])}` +
        (via ? `&waypoints=${encodeURIComponent(via)}` : '') +
        `&travelmode=${travelmode}`,
    );
  }
  return urls;
}
