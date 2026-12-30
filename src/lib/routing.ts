/**
 * Free, zero-API-key French/European address autocomplete + road routing:
 *  - Address search: French Gov BAN (api-adresse.data.gouv.fr) with Photon (OpenStreetMap)
 *    fallback for international destinations (Geneva, Brussels, Milan, etc.).
 *  - Driving distance & duration: OSRM public driving router.
 */

export interface GeoPlace {
  label: string;
  context?: string;
  lat: number;
  lon: number;
}

export interface RouteMetrics {
  distanceKm: number;
  durationMinutes: number;
}

export async function searchAddresses(query: string, signal?: AbortSignal): Promise<GeoPlace[]> {
  const q = query.trim();
  if (q.length < 3) return [];

  const results: GeoPlace[] = [];
  const seen = new Set<string>();

  // 1. French Government BAN API (fast, accurate for French streets, stations, airports)
  try {
    const banResp = await fetch(
      `https://api-adresse.data.gouv.fr/search/?q=${encodeURIComponent(q)}&limit=5`,
      { signal },
    );
    if (banResp.ok) {
      const banJson = await banResp.json();
      for (const feat of banJson?.features ?? []) {
        const label = feat?.properties?.label;
        const coords = feat?.geometry?.coordinates;
        if (typeof label === 'string' && Array.isArray(coords) && coords.length >= 2) {
          const key = label.toLowerCase();
          if (!seen.has(key)) {
            seen.add(key);
            results.push({
              label,
              context: feat?.properties?.context || undefined,
              lon: Number(coords[0]),
              lat: Number(coords[1]),
            });
          }
        }
      }
    }
  } catch (err: any) {
    if (err?.name === 'AbortError') throw err;
  }

  // 2. Fallback / supplement with OpenStreetMap Photon (airports, hotels, cross-border cities)
  if (results.length < 3) {
    try {
      const photonResp = await fetch(
        `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=5&lang=fr`,
        { signal },
      );
      if (photonResp.ok) {
        const photonJson = await photonResp.json();
        for (const feat of photonJson?.features ?? []) {
          const p = feat?.properties ?? {};
          const coords = feat?.geometry?.coordinates;
          if (!Array.isArray(coords) || coords.length < 2) continue;

          const parts = [p.name, p.housenumber && p.street ? `${p.housenumber} ${p.street}` : p.street, p.postcode, p.city, p.country]
            .filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
          const uniqueParts = parts.filter((val, idx) => parts.indexOf(val) === idx);
          const label = uniqueParts.join(', ');
          if (!label) continue;

          const key = label.toLowerCase();
          if (!seen.has(key)) {
            seen.add(key);
            results.push({
              label,
              context: p.state || p.country || undefined,
              lon: Number(coords[0]),
              lat: Number(coords[1]),
            });
          }
        }
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') throw err;
    }
  }

  return results.slice(0, 6);
}

export async function calculateDrivingRoute(
  from: Pick<GeoPlace, 'lat' | 'lon'>,
  to: Pick<GeoPlace, 'lat' | 'lon'>,
  signal?: AbortSignal,
): Promise<RouteMetrics | null> {
  const url = `https://router.project-osrm.org/route/v1/driving/${from.lon},${from.lat};${to.lon},${to.lat}?overview=false`;
  const resp = await fetch(url, { signal });
  if (!resp.ok) return null;
  const json = await resp.json();
  const route = json?.routes?.[0];
  if (!route) return null;

  const distanceKm = Math.max(0.5, Math.round((Number(route.distance) / 1000) * 10) / 10);
  const durationMinutes = Math.max(1, Math.round(Number(route.duration) / 60));

  return { distanceKm, durationMinutes };
}
