/**
 * China outline for the display map.
 *
 * Source: Natural Earth, 1:50m Admin 0 – Countries (public domain,
 * https://www.naturalearthdata.com/). The CHN, TWN, HKG and MAC features were
 * merged, simplified with Douglas–Peucker (≈0.03°) and rounded to 0.01° to keep
 * `china-outline.json` near 20 KB; the license needs no attribution.
 *
 * The outline is decorative: it places the configured sites, it is not a
 * boundary reference.
 */
import china from "./china-outline.json";

export interface MapPoint {
  x: number;
  y: number;
}

export const MAP_WIDTH = 1000;
export const MAP_HEIGHT = 720;

// Longitude/latitude window of the outline with a little margin.
const LON_MIN = 72;
const LON_MAX = 136;
const LAT_MIN = 17;
const LAT_MAX = 54;

function mercator(lat: number): number {
  const rad = (lat * Math.PI) / 180;
  return Math.log(Math.tan(Math.PI / 4 + rad / 2));
}

const Y_TOP = mercator(LAT_MAX);
const Y_BOTTOM = mercator(LAT_MIN);

/** Equirectangular in longitude, Mercator in latitude: the familiar shape of China. */
export function project(lat: number, lng: number): MapPoint {
  const x = ((lng - LON_MIN) / (LON_MAX - LON_MIN)) * MAP_WIDTH;
  const y = ((Y_TOP - mercator(lat)) / (Y_TOP - Y_BOTTOM)) * MAP_HEIGHT;
  return { x, y };
}

type Ring = number[][];
type Polygon = Ring[];

interface ChinaGeoJson {
  features: Array<{ geometry: { type: string; coordinates: Polygon[] } }>;
}

let cachedPath: string | null = null;

/** The whole outline as one SVG path string (built once). */
export function chinaOutlinePath(): string {
  if (cachedPath !== null) return cachedPath;
  const polygons: Polygon[] = (china as unknown as ChinaGeoJson).features[0]?.geometry.coordinates ?? [];
  let d = "";
  for (const polygon of polygons) {
    for (const ring of polygon) {
      let started = false;
      for (const [lng, lat] of ring) {
        const { x, y } = project(lat, lng);
        d += `${started ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
        started = true;
      }
      if (started) d += "Z";
    }
  }
  cachedPath = d;
  return d;
}

export interface SiteMarker extends MapPoint {
  key: string;
  label: string;
  /** Sites sharing a city are fanned out around the city centre so both stay visible. */
  fanned: boolean;
  /** Label offset and side, so neighbouring labels in one city never sit on top of each other. */
  labelDx: number;
  labelDy: number;
  labelAnchor: "start" | "end";
}

/**
 * Project site coordinates and fan out sites that share one anchor. The offset is a
 * fixed pixel radius on the 1000×720 board (about 25 km on the map), applied in map
 * space only: it keeps two Beijing sites distinguishable without moving them to
 * another city.
 */
export function siteMarkers(
  sites: ReadonlyArray<{ key: string; displayName: string; city?: string; lat: number; lng: number; labelSide?: "left" | "right" }>
): SiteMarker[] {
  // Sites in one city share an anchor even when their configured coordinates differ a little.
  const anchorOf = (site: { key: string; city?: string; lat: number; lng: number }) => site.city || site.key;
  const anchors = new Map<string, number>();
  for (const site of sites) {
    const anchor = anchorOf(site);
    anchors.set(anchor, (anchors.get(anchor) || 0) + 1);
  }
  const seen = new Map<string, number>();
  return sites.map((site) => {
    const anchor = anchorOf(site);
    const base = project(site.lat, site.lng);
    const total = anchors.get(anchor) || 1;
    const index = seen.get(anchor) || 0;
    seen.set(anchor, index + 1);
    if (total <= 1) {
      // A lone site normally labels to the right; a site next to a neighbour can ask for the left.
      const left = site.labelSide === "left";
      return {
        ...base, key: site.key, label: site.displayName, fanned: false,
        labelDx: left ? -16 : 16, labelDy: 6, labelAnchor: left ? "end" : "start",
      };
    }
    // A wider fan and bigger radius: labels for sites in the same city (e.g. the two Beijing sites)
    // used to overlap each other and their own marker.
    const angle = -Math.PI / 2 + (index * Math.PI * 2) / total;
    const radius = 46;
    // Fan around the city centre; the first label goes left, the second right, later ones alternate above/below.
    const left = index % 2 === 0;
    return {
      x: base.x + Math.cos(angle) * radius,
      y: base.y + Math.sin(angle) * radius,
      key: site.key,
      label: site.displayName,
      fanned: true,
      labelDx: left ? -30 : 30,
      labelDy: index > 1 ? (index % 2 === 0 ? -14 : 30) : 4,
      labelAnchor: left ? "end" : "start",
    };
  });
}
