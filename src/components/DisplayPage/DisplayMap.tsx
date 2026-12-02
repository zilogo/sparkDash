import { useMemo } from "react";
import type { SiteRollup } from "../../display/aggregate";
import { MAP_HEIGHT, MAP_WIDTH, chinaOutlinePath, siteMarkers } from "../../display/map";
import { formatNumber } from "../../display/format";

const CHINA_PATH = chinaOutlinePath();

const STATE_LABEL: Record<SiteRollup["state"], string> = {
  running: "运行中",
  degraded: "降级",
  offline: "离线",
};

/**
 * China map with one marker per configured site, coloured and shaped by its state:
 * circle = running, triangle = degraded, square = offline. The outline is a
 * decorative Natural Earth outline (see src/display/map.ts); points are city
 * centres, and sites sharing a city are fanned out slightly.
 */
export function DisplayMap({ sites }: { sites: SiteRollup[] }) {
  const mapped = useMemo(() => sites.filter((s) => s.key !== "__other__" && s.nodes > 0), [sites]);
  const markers = useMemo(
    () => siteMarkers(mapped.map((s) => ({ key: s.key, displayName: s.displayName, city: s.city, lat: s.lat, lng: s.lng, labelSide: s.labelSide }))),
    [mapped]
  );
  const byKey = useMemo(() => new Map(mapped.map((s) => [s.key, s])), [mapped]);
  return (
    <svg
      className="display-map__surface"
      viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}
      role="img"
      aria-label={`全国站点分布，${mapped.length} 个站点`}
    >
      {[0.25, 0.5, 0.75].map((f) => (
        <line key={`h${f}`} className="display-map__grid" x1={0} x2={MAP_WIDTH} y1={MAP_HEIGHT * f} y2={MAP_HEIGHT * f} />
      ))}
      {[0.25, 0.5, 0.75].map((f) => (
        <line key={`v${f}`} className="display-map__grid" x1={MAP_WIDTH * f} x2={MAP_WIDTH * f} y1={0} y2={MAP_HEIGHT} />
      ))}
      <path className="display-map__land" d={CHINA_PATH} fillRule="evenodd" />
      {markers.map((marker) => {
        const site = byKey.get(marker.key);
        if (!site) return null;
        const { x, y } = marker;
        return (
          <g key={marker.key}>
            {site.state === "running" ? (
              <>
                <circle className="display-map__halo" cx={x} cy={y} r={12} stroke="var(--display-run)" />
                <circle className="display-map__marker display-map__marker--running" cx={x} cy={y} r={6} />
              </>
            ) : site.state === "degraded" ? (
              <polygon
                className="display-map__marker display-map__marker--degraded"
                points={`${x},${y - 8} ${x + 8},${y + 6} ${x - 8},${y + 6}`}
              />
            ) : (
              <rect className="display-map__marker display-map__marker--offline" x={x - 6} y={y - 6} width={12} height={12} rx={1} />
            )}
            <text className="display-map__label" x={x + marker.labelDx} y={y + marker.labelDy} textAnchor={marker.labelAnchor}>
              {marker.label}
            </text>
            <text
              className="display-map__label-sub"
              x={x + marker.labelDx}
              y={y + marker.labelDy + 21}
              textAnchor={marker.labelAnchor}
            >
              {formatNumber(site.nodes)} 台 · {STATE_LABEL[site.state]}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
