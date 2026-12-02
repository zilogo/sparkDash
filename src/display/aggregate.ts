import type {
  AlertInstance,
  EnergyHistory,
  FleetEnergy,
  SiteGatewayList,
  SparkSnapshot,
  TokenHistory,
} from "../api/types";
import { isLlmMonitoringEnabled, resolveSparkRole } from "../api/sparkRole";
import { OTHER_SITE_LABEL, isUnitVisible, siteForGroup, visibleSites } from "./sites";

/**
 * Display-board aggregations. Everything here is pure so it can be memoised once
 * per snapshot (123 units ≈ 950 KB every 10 s) and unit-tested without a browser.
 *
 * "Today" is the China standard-time (UTC+8) natural day: the token ledger buckets
 * by UTC day/hour, so this module shifts the hourly buckets by +8 h before
 * deciding which day they belong to. The board labels this as 北京时间.
 */
export const DISPLAY_TZ = "Asia/Shanghai";
export const DISPLAY_TZ_OFFSET_MINUTES = 8 * 60;

const HOUR_MS = 3_600_000;

/** UTC "YYYY-MM-DDTHH" bucket key → epoch ms of its start. */
export function hourKeyMs(key: string): number {
  return Date.parse(`${key}:00:00Z`);
}

/** Local (UTC+8) calendar day of an instant, "YYYY-MM-DD". */
export function localDayKey(ms: number): string {
  return new Date(ms + DISPLAY_TZ_OFFSET_MINUTES * 60_000).toISOString().slice(0, 10);
}

/** The local day an hourly bucket belongs to. */
export function bucketLocalDay(key: string): string {
  return localDayKey(hourKeyMs(key));
}

export interface TokenToday {
  /** prompt + completion; null when the history is unavailable. */
  total: number | null;
  prompt: number | null;
  completion: number | null;
  cached: number | null;
  /** cached / prompt over buckets that report the prefix-cache split; null when none does. */
  cacheHitRate: number | null;
}

interface TokenBucket {
  prompt: number;
  completion: number;
  cached: number;
  reportedPrompt: number;
  reportedCached: number;
  reported: boolean;
}

function emptyBucket(): TokenBucket {
  return { prompt: 0, completion: 0, cached: 0, reportedPrompt: 0, reportedCached: 0, reported: false };
}

function addRow(bucket: TokenBucket, row: TokenHistory["hour"][number]): void {
  bucket.prompt += row.promptTokens || 0;
  bucket.completion += row.completionTokens || 0;
  bucket.cached += row.cachedTokens || 0;
  // cacheReported === false means the engine publishes no prefix-cache counter:
  // its cachedTokens is not a measured value, so it stays out of the hit rate.
  if (row.cacheReported !== false) {
    bucket.reportedPrompt += row.promptTokens || 0;
    bucket.reportedCached += row.cachedTokens || 0;
    bucket.reported = true;
  }
}

/** Tokens produced today (UTC+8), summed over the hourly buckets of that day. */
export function todayTokens(history: TokenHistory | null | undefined, nowMs: number): TokenToday {
  if (!history) return { total: null, prompt: null, completion: null, cached: null, cacheHitRate: null };
  const day = localDayKey(nowMs);
  const bucket = emptyBucket();
  for (const row of history.hour) {
    if (bucketLocalDay(row.t) !== day) continue;
    addRow(bucket, row);
  }
  return {
    total: bucket.prompt + bucket.completion,
    prompt: bucket.prompt,
    completion: bucket.completion,
    cached: bucket.cached,
    cacheHitRate: bucket.reported && bucket.reportedPrompt > 0 ? bucket.reportedCached / bucket.reportedPrompt : null,
  };
}

export interface ModelShare {
  modelId: string;
  tokens: number;
}

/** Today's tokens per model (id), largest first; cached tokens are a subset of prompt, so not added twice. */
export function modelDistribution(history: TokenHistory | null | undefined, nowMs: number): ModelShare[] {
  if (!history) return [];
  const day = localDayKey(nowMs);
  const byModel = new Map<string, number>();
  for (const row of history.hour) {
    if (bucketLocalDay(row.t) !== day) continue;
    byModel.set(row.modelId, (byModel.get(row.modelId) || 0) + (row.promptTokens || 0) + (row.completionTokens || 0));
  }
  return [...byModel]
    .map(([modelId, tokens]) => ({ modelId, tokens }))
    .sort((a, b) => b.tokens - a.tokens);
}

/** Token total per UTC hour bucket, keyed by the bucket string. */
function hourlyTotals(history: TokenHistory | null | undefined): Map<string, number> {
  const map = new Map<string, number>();
  if (!history) return map;
  for (const row of history.hour) {
    map.set(row.t, (map.get(row.t) || 0) + (row.promptTokens || 0) + (row.completionTokens || 0));
  }
  return map;
}

/** One hourly point for the charts: the bucket start and its value, or null when the hour has no data. */
export interface HourPoint {
  t: number;
  value: number | null;
}

/** The last `hours` hourly token buckets ending with the hour `nowMs` falls in; missing hours are null, never 0. */
export function hourlyTokenSeries(history: TokenHistory | null | undefined, nowMs: number, hours = 24): HourPoint[] {
  const totals = hourlyTotals(history);
  const end = Math.floor(nowMs / HOUR_MS) * HOUR_MS;
  const points: HourPoint[] = [];
  for (let i = hours - 1; i >= 0; i--) {
    const t = end - i * HOUR_MS;
    const key = new Date(t).toISOString().slice(0, 13);
    points.push({ t, value: totals.has(key) ? (totals.get(key) as number) : null });
  }
  return points;
}

/** Fleet power per hour from the hourly energy history, aligned to the same last `hours` window. */
export function hourlyPowerSeries(energy: EnergyHistory | null | undefined, nowMs: number, hours = 24): HourPoint[] {
  const byHour = new Map<number, number>();
  if (energy) for (const row of energy.hourly) byHour.set(row.t, row.avgWatts ?? Number.NaN);
  const end = Math.floor(nowMs / HOUR_MS) * HOUR_MS;
  const points: HourPoint[] = [];
  for (let i = hours - 1; i >= 0; i--) {
    const t = end - i * HOUR_MS;
    const watts = byHour.get(t);
    points.push({ t, value: typeof watts === "number" && Number.isFinite(watts) ? watts : null });
  }
  return points;
}

export interface InferenceRollup {
  /** Summed vLLM-internal running requests; null when no engine reports it. */
  inflight: number | null;
  waiting: number | null;
  /** Mean KV-cache occupancy across engines that report it (0–1); null when none does. */
  kvCache: number | null;
  /** Summed live generation tok/s across serving units; null when nothing measured it. */
  generationTps: number | null;
}

/** Live inference figures across every LLM-monitored unit (heads and standalone units). */
export function inferenceRollup(sparks: readonly SparkSnapshot[]): InferenceRollup {
  let inflight: number | null = null;
  let waiting: number | null = null;
  let kvSum = 0;
  let kvCount = 0;
  let tpsSum = 0;
  let tpsSeen = false;
  for (const spark of sparks) {
    if (!spark.online || !isLlmMonitoringEnabled(spark)) continue;
    for (const llm of spark.metrics.llm) {
      if (typeof llm.requestsRunning === "number") inflight = (inflight ?? 0) + llm.requestsRunning;
      if (typeof llm.requestsWaiting === "number") waiting = (waiting ?? 0) + llm.requestsWaiting;
      if (typeof llm.kvCacheUsage === "number" && Number.isFinite(llm.kvCacheUsage)) {
        kvSum += llm.kvCacheUsage;
        kvCount += 1;
      }
      if (llm.available && llm.measurementValid !== false) {
        tpsSum += llm.generationTps || 0;
        tpsSeen = true;
      }
    }
  }
  return { inflight, waiting, kvCache: kvCount ? kvSum / kvCount : null, generationTps: tpsSeen ? tpsSum : null };
}

export interface GatewayRollup {
  /** Display name of this rollup (empty for the fleet-wide total). */
  name: string;
  /** Every configured gateway. */
  configured: number;
  /** Ops-mode gateways that answered with a traffic window: only these report requests. */
  reporting: number;
  requests: number | null;
  status5xx: number | null;
  /** 5xx / requests over the reporting gateways' windows; null with no requests or no report. */
  errorRate: number | null;
  /** Fleet GPU power when this rollup was built from the snapshot; null here. */
  watts: number | null;
}

export function gatewayRollup(list: SiteGatewayList | null | undefined, lastUpdated: Record<string, GatewayRollup> = {}): GatewayRollup {
  // Each configured gateway keeps its own last report. A polling refresh that comes back with a
  // gateway in liveness mode (or a null window, which /api/site-gateways returns for a gateway whose
  // probe has not run yet) must not hide what that gateway reported a minute ago, and one slow
  // gateway must not blank the panel the way a summed 30 s window does.
  const gateways = list?.gateways ?? [];
  const merged = gateways.map((g) => {
    const fresh: GatewayRollup = {
      name: g.name,
      configured: 1,
      reporting: g.mode === "ops" && g.requests != null ? 1 : 0,
      requests: g.mode === "ops" ? g.requests ?? null : null,
      status5xx: g.mode === "ops" ? g.status5xx ?? null : null,
      errorRate: null,
      watts: null,
    };
    const key = g.url || g.id || g.name;
    if (fresh.reporting) { lastUpdated[key] = fresh; return fresh; }
    return lastUpdated[key] ?? fresh;
  });
  let reporting = 0, requests: number | null = null, status5xx: number | null = null;
  for (const m of merged) {
    reporting += m.reporting;
    if (m.requests != null) requests = (requests ?? 0) + m.requests;
    if (m.status5xx != null) status5xx = (status5xx ?? 0) + m.status5xx;
  }
  return {
    name: "",
    configured: gateways.length,
    reporting,
    requests,
    status5xx,
    errorRate: requests != null && requests > 0 && status5xx != null ? status5xx / requests : null,
    watts: null,
  };
}

export type ClusterState = "running" | "degraded" | "offline";

export interface ClusterRollup {
  /** Head id, or the unit id when the head is missing. */
  headId: string;
  name: string;
  state: ClusterState;
  members: number;
  onlineMembers: number;
  headOnline: boolean;
  llmAvailable: boolean;
}

export interface ClusterSummary {
  clusters: ClusterRollup[];
  counts: Record<ClusterState, number>;
  total: number;
}

/**
 * Cluster = one head plus its workers (`workerHeadId`); a standalone unit is its own
 * cluster. Running: the head's LLM answers and every member is online. Degraded: the
 * head answers but a member is offline, or the head's LLM endpoint does not answer.
 * Offline: the head is offline.
 */
export function clusterRollups(sparks: readonly SparkSnapshot[]): ClusterSummary {
  const byId = new Map<string, SparkSnapshot>();
  for (const s of sparks) byId.set(s.id, s);
  const grouped = new Map<string, SparkSnapshot[]>();
  for (const spark of sparks) {
    const role = resolveSparkRole(spark);
    const key = role === "worker" ? (spark.workerHeadId || `__orphan__:${spark.id}`) : spark.id;
    const list = grouped.get(key) || [];
    list.push(spark);
    grouped.set(key, list);
  }
  const clusters: ClusterRollup[] = [];
  const counts: Record<ClusterState, number> = { running: 0, degraded: 0, offline: 0 };
  for (const [key, members] of grouped) {
    const head = members.find((m) => resolveSparkRole(m) !== "worker") ?? byId.get(key) ?? null;
    const headOnline = Boolean(head?.online);
    const llmMonitored = head ? isLlmMonitoringEnabled(head) : false;
    const llmAvailable = Boolean(head && head.metrics.llm.some((l) => l.available));
    const allOnline = members.every((m) => m.online);
    let state: ClusterState;
    if (!head) {
      // An orphan worker: its head is not in the fleet. Say "degraded" while it answers.
      state = members.some((m) => m.online) ? "degraded" : "offline";
    } else if (!head.online) {
      state = "offline";
    } else if (!llmMonitored) {
      state = allOnline ? "running" : "degraded";
    } else {
      state = llmAvailable && allOnline ? "running" : "degraded";
    }
    counts[state] += 1;
    clusters.push({
      headId: key,
      name: head?.name ?? members[0]?.name ?? key,
      state,
      members: members.length,
      onlineMembers: members.filter((m) => m.online).length,
      headOnline,
      llmAvailable,
    });
  }
  return { clusters, counts, total: clusters.length };
}

export interface Coverage {
  online: number;
  total: number;
}

/** Units contributing live telemetry, over every unit the board shows. */
export function coverage(sparks: readonly SparkSnapshot[]): Coverage {
  return { online: sparks.filter((s) => s.online).length, total: sparks.length };
}

export interface OfflineGroup {
  name: string;
  count: number;
}

/** Offline units per site, busiest first; units with an unconfigured group fall under "其他". */
export function offlineBySite(sparks: readonly SparkSnapshot[]): OfflineGroup[] {
  const byName = new Map<string, number>();
  for (const spark of sparks) {
    if (spark.online) continue;
    const site = siteForGroup(spark.group);
    const name = site ? site.displayName : OTHER_SITE_LABEL;
    byName.set(name, (byName.get(name) || 0) + 1);
  }
  return [...byName]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "zh-CN"));
}

export interface SiteRollup {
  key: string;
  labelSide?: "left" | "right";
  displayName: string;
  city: string;
  lat: number;
  lng: number;
  nodes: number;
  online: number;
  state: ClusterState;
  /** 24 h average from the hourly token history; null when the history is unavailable. */
  tokensPerHour: number | null;
  /** Summed GPU power draw of online members; null when none reports power. */
  powerKw: number | null;
}

/** Per-site figures for the bars and the map. Unmapped groups are counted under "其他" and left off the map. */
export function siteRollups(
  sparks: readonly SparkSnapshot[],
  history: TokenHistory | null | undefined,
  nowMs: number
): SiteRollup[] {
  const sites = visibleSites();
  const rollups = new Map<string, SiteRollup>();
  for (const site of sites) {
    rollups.set(site.key, {
      key: site.key,
      labelSide: site.labelSide,
      displayName: site.displayName,
      city: site.city,
      lat: site.lat,
      lng: site.lng,
      nodes: 0,
      online: 0,
      state: "offline",
      tokensPerHour: history ? 0 : null,
      powerKw: null,
    });
  }
  const other: SiteRollup = {
    key: "__other__",
    displayName: OTHER_SITE_LABEL,
    city: "",
    lat: 0,
    lng: 0,
    nodes: 0,
    online: 0,
    state: "offline",
    tokensPerHour: history ? 0 : null,
    powerKw: null,
  };
  const siteKeyOf = new Map<string, string>();
  const powerSum = new Map<string, number>();
  const powerSeen = new Set<string>();
  for (const spark of sparks) {
    if (!isUnitVisible(spark)) continue;
    const site = siteForGroup(spark.group);
    const target = site ? rollups.get(site.key) : other;
    if (!target) continue;
    siteKeyOf.set(spark.id, target.key);
    target.nodes += 1;
    if (spark.online) target.online += 1;
    const gpu = spark.metrics.gpu;
    const draw = gpu?.power?.draw;
    if (spark.online && gpu?.metricAvailability?.powerDraw !== false && typeof draw === "number" && Number.isFinite(draw)) {
      powerSum.set(target.key, (powerSum.get(target.key) || 0) + draw);
      powerSeen.add(target.key);
    }
  }
  // Tokens per hour: the last 24 hourly buckets (UTC labels), averaged over 24 buckets.
  if (history) {
    const end = Math.floor(nowMs / HOUR_MS) * HOUR_MS;
    const start = end - 23 * HOUR_MS;
    const perSite = new Map<string, number>();
    for (const row of history.hour) {
      const t = hourKeyMs(row.t);
      if (t < start || t > end) continue;
      const key = siteKeyOf.get(row.sparkId);
      if (!key) continue;
      perSite.set(key, (perSite.get(key) || 0) + (row.promptTokens || 0) + (row.completionTokens || 0));
    }
    for (const rollup of [...rollups.values(), other]) {
      rollup.tokensPerHour = (perSite.get(rollup.key) || 0) / 24;
    }
  }
  for (const rollup of [...rollups.values(), other]) {
    rollup.state = rollup.nodes === 0 ? "offline" : rollup.online === 0 ? "offline" : rollup.online < rollup.nodes ? "degraded" : "running";
    rollup.powerKw = powerSeen.has(rollup.key) ? (powerSum.get(rollup.key) as number) / 1000 : null;
  }
  const list = [...rollups.values()];
  if (other.nodes > 0) list.push(other);
  return list;
}

/**
 * Summed GPU board draw of every online unit that reports power, in watts; null when none does.
 * Used when /api/fleet-energy answers null (it does whenever one unit's sample is stale, which
 * would otherwise blank the KPI for any single offline node).
 */
function snapshotWatts(sparks: readonly SparkSnapshot[]): number | null {
  let sum = 0;
  let seen = false;
  for (const spark of sparks) {
    const gpu = spark.metrics.gpu;
    const draw = gpu?.power?.draw;
    if (spark.online && gpu?.metricAvailability?.powerDraw !== false && typeof draw === "number" && Number.isFinite(draw)) {
      sum += draw;
      seen = true;
    }
  }
  return seen ? sum : null;
}

export interface FleetKpis {
  onlineSites: number;
  totalSites: number;
  onlineNodes: number;
  totalNodes: number;
  gpuCount: number;
  /** Fleet power over the last 30 s from /api/fleet-energy; null when no node reports. */
  currentWatts: number | null;
}

export function fleetKpis(sparks: readonly SparkSnapshot[], energy: FleetEnergy | null | undefined): FleetKpis {
  // A "site" is one group: the units of a group report as one site on the board, so the KPI counts
  // sites, not head+worker clusters (a standalone unit is not a cluster).
  const siteKey = (s: SparkSnapshot) => siteForGroup(s.group)?.key ?? (s.group ? `__other__:${s.group}` : "__other__");
  const visible = sparks.filter((s) => isUnitVisible(s));
  const groupKeys = new Set(visible.map(siteKey));
  const onlineGroupKeys = new Set(visible.filter((s) => s.online).map(siteKey));
  let gpuCount = 0;
  for (const spark of sparks) {
    const gpu = spark.metrics.gpu;
    if (gpu?.gpus?.length) gpuCount += gpu.gpus.length;
    else if (gpu || spark.hardware.gpuChip) gpuCount += 1;
  }
  return {
    onlineSites: onlineGroupKeys.size,
    totalSites: groupKeys.size,
    onlineNodes: sparks.filter((s) => s.online).length,
    totalNodes: sparks.length,
    gpuCount,
    currentWatts:
      typeof energy?.currentWatts30s === "number"
        ? energy.currentWatts30s
        : snapshotWatts(sparks),
  };
}

export interface DisplayEventRow {
  key: string;
  at: number;
  severity: "info" | "warning" | "critical";
  unitName: string | null;
  message: string;
  kind: "alert" | "event";
}

/**
 * The right column's stream: active alerts first, then recent activity, newest
 * first within each group, capped at `limit`.
 */
export function eventRows(
  alerts: readonly AlertInstance[] | null | undefined,
  events: readonly { id: number; ts: number; severity: "info" | "warn" | "error" | "success"; sparkName?: string | null; message: string }[] | null | undefined,
  limit = 12
): DisplayEventRow[] {
  const rows: DisplayEventRow[] = [];
  for (const alert of alerts ?? []) {
    if (alert.state !== "firing" && alert.state !== "pending") continue;
    rows.push({
      key: `alert:${alert.key}`,
      at: alert.firingAt ?? alert.startsAt,
      severity: alert.severity === "critical" ? "critical" : "warning",
      unitName: alert.unitName,
      message: `${alert.ruleName} · ${alert.label}`,
      kind: "alert",
    });
  }
  rows.sort((a, b) => b.at - a.at);
  const seen = new Set(rows.map((r) => r.key));
  const ordered = [...(events ?? [])].sort((a, b) => b.ts - a.ts);
  for (const event of ordered) {
    if (rows.length >= limit) break;
    const key = `event:${event.id}`;
    if (seen.has(key)) continue;
    rows.push({
      key,
      at: event.ts,
      severity: event.severity === "error" ? "critical" : event.severity === "warn" ? "warning" : "info",
      unitName: event.sparkName ?? null,
      message: event.message,
      kind: "event",
    });
  }
  return rows.slice(0, limit);
}

/** Units the board renders: debug-only sites hidden, everything else kept. */
export function visibleSparks(sparks: readonly SparkSnapshot[]): SparkSnapshot[] {
  return sparks.filter((s) => isUnitVisible(s));
}
