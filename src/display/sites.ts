/**
 * Display board site configuration.
 *
 * A unit's `group` (set in sparkDash's add/edit dialog) names a site here. Several
 * groups can share one site: the two Beijing exhibition-hall groups are one site
 * on the board. A group that is not listed is grouped as "其他" (other) and gets
 * no point on the map.
 *
 * Coordinates are city centres (decimal degrees); markers for several sites in
 * one city are fanned out slightly by DisplayMap so they stay visible.
 */

export interface DisplaySite {
  /** Stable key shared by every group that maps to this site. */
  key: string;
  /** Short name on the board. */
  displayName: string;
  city: string;
  lat: number;
  lng: number;
  /** Debug-only site, hidden unless SHOW_DEBUG_SITES is on. */
  debug?: boolean;
  /** Which side of the marker its label sits on; "right" when omitted. Use "left" for a site next to a neighbour. */
  labelSide?: "left" | "right";
}

export const DISPLAY_SITES: Record<string, DisplaySite> = {
  "国贸": { key: "guomao", displayName: "国贸", city: "北京", lat: 39.909, lng: 116.461 },
  "北京展厅": { key: "beijing-showroom", displayName: "展厅", city: "北京", lat: 39.904, lng: 116.407 },
  "北京展厅karma-media-pool": { key: "beijing-showroom", displayName: "展厅", city: "北京", lat: 39.904, lng: 116.407 },
  "邢台": { key: "xingtai", displayName: "邢台", city: "邢台", lat: 37.071, lng: 114.505, labelSide: "left" },
  "合肥": { key: "hefei", displayName: "合肥", city: "合肥", lat: 31.821, lng: 117.227 },
  "云南": { key: "yunnan", displayName: "云南", city: "昆明", lat: 25.039, lng: 102.718 },
  "yizhuang_debug": { key: "yizhuang-debug", displayName: "北京调试", city: "北京", lat: 39.795, lng: 116.506, debug: true },
};

/** Show the debug-only site (yizhuang_debug) on the board and the map. */
export const SHOW_DEBUG_SITES = false;

/** Label for units whose group is not configured above. They are counted, never placed on the map. */
export const OTHER_SITE_LABEL = "其他";

export function siteForGroup(group: string | null | undefined): DisplaySite | null {
  if (!group) return null;
  const site = DISPLAY_SITES[group];
  if (!site) return null;
  if (site.debug && !SHOW_DEBUG_SITES) return null;
  return site;
}

/** Whether a unit belongs to a visible site (used to keep hidden/debug units out of every panel). */
export function isUnitVisible(spark: { group?: string | null }): boolean {
  const group = spark.group ?? null;
  if (!group) return true;
  const site = DISPLAY_SITES[group];
  return !site || !site.debug || SHOW_DEBUG_SITES;
}

/** Visible site keys in map order, one entry per site (groups sharing a key collapse). */
export function visibleSites(): DisplaySite[] {
  const seen = new Set<string>();
  const list: DisplaySite[] = [];
  for (const site of Object.values(DISPLAY_SITES)) {
    if (seen.has(site.key)) continue;
    if (site.debug && !SHOW_DEBUG_SITES) continue;
    seen.add(site.key);
    list.push(site);
  }
  return list;
}
