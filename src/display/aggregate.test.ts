import { describe, expect, it } from "vitest";
import type { SparkSnapshot, TokenHistory, TokenHistoryRow } from "../api/types";
import { makeSpark } from "../testing/fixtures";
import {
  clusterRollups,
  coverage,
  eventRows,
  fleetKpis,
  gatewayRollup,
  hourlyPowerSeries,
  hourlyTokenSeries,
  inferenceRollup,
  modelDistribution,
  offlineBySite,
  siteRollups,
  todayTokens,
  visibleSparks,
} from "./aggregate";
import { siteForGroup } from "./sites";

const NOW = Date.parse("2026-12-02T02:00:00Z"); // 2026-12-02 10:00 in UTC+8

function row(
  t: string,
  sparkId: string,
  modelId: string,
  promptTokens: number,
  completionTokens: number,
  cachedTokens = 0,
  cacheReported = true
): TokenHistoryRow {
  return { t, sparkId, port: 8888, modelId, promptTokens, completionTokens, cachedTokens, cacheReported };
}

function history(rows: TokenHistoryRow[]): TokenHistory {
  return { generatedAt: NOW, retention: { days: 35, hours: 72 }, firstDay: null, firstHour: null, day: [], hour: rows };
}

function spark(
  id: string,
  opts: {
    online?: boolean;
    role?: "head" | "worker" | "standalone";
    headId?: string | null;
    group?: string | null;
    llm?: boolean;
    llmAvailable?: boolean;
    running?: number | null;
    waiting?: number | null;
    kv?: number | null;
    tps?: number;
    power?: number | null;
  } = {}
): SparkSnapshot {
  const s = makeSpark(id, opts.online ?? true);
  s.name = id;
  s.group = opts.group ?? null;
  s.role = opts.role ?? "standalone";
  s.workerHeadId = opts.headId ?? null;
  const gpu = s.metrics.gpu;
  if (gpu) gpu.power = { draw: (opts.power === undefined ? 100 : opts.power) as number, limit: 100 };
  if (opts.llm === false) {
    s.metrics.llm = [];
  } else if (s.metrics.llm[0]) {
    s.metrics.llm = [
      {
        ...s.metrics.llm[0],
        available: opts.llmAvailable ?? true,
        generationTps: opts.tps ?? 10,
        requestsRunning: opts.running ?? null,
        requestsWaiting: opts.waiting ?? null,
        kvCacheUsage: opts.kv ?? null,
      },
    ];
  }
  return s;
}

describe("todayTokens", () => {
  it("counts the China (UTC+8) natural day, not the UTC day", () => {
    const h = history([
      // 2026-12-01T15:00Z is 2026-12-01 23:00 in UTC+8 — yesterday.
      row("2026-12-01T15", "a", "m1", 1000, 1000),
      // 2026-12-01T20:00Z is 2026-12-02 04:00 in UTC+8 — today.
      row("2026-12-01T20", "a", "m1", 200, 50),
      // 2026-12-02T01:00Z is 2026-12-02 09:00 in UTC+8 — today.
      row("2026-12-02T01", "b", "m2", 300, 100),
    ]);
    const t = todayTokens(h, NOW);
    expect(t).toMatchObject({ prompt: 500, completion: 150, total: 650 });
  });

  it("keeps the cache hit rate out of buckets whose engine reports no cache split", () => {
    const h = history([
      row("2026-12-02T01", "a", "m1", 100, 10, 50, true),
      row("2026-12-02T00", "b", "m1", 100, 10, 0, false),
    ]);
    const t = todayTokens(h, NOW);
    expect(t.total).toBe(220);
    // Only the 100 reported prompt tokens count: 50 / 100.
    expect(t.cacheHitRate).toBe(0.5);
  });

  it("reports unknown, never zero, when the history is missing", () => {
    expect(todayTokens(null, NOW)).toEqual({ total: null, prompt: null, completion: null, cached: null, cacheHitRate: null });
  });
});

describe("modelDistribution", () => {
  it("sums today's tokens per model, largest first", () => {
    const h = history([
      row("2026-12-02T01", "a", "big", 700, 300),
      row("2026-12-02T01", "b", "small", 100, 0),
      row("2026-12-02T01", "c", "big", 0, 100),
      row("2026-12-01T15", "a", "yesterday", 99999, 1),
    ]);
    expect(modelDistribution(h, NOW)).toEqual([
      { modelId: "big", tokens: 1100 },
      { modelId: "small", tokens: 100 },
    ]);
  });
});

describe("hourlyTokenSeries", () => {
  it("returns 24 buckets aligned to the current UTC hour, with gaps as null", () => {
    const h = history([row("2026-12-02T01", "a", "m", 10, 5)]);
    const points = hourlyTokenSeries(h, NOW, 24);
    expect(points).toHaveLength(24);
    expect(points[23]).toEqual({ t: Date.parse("2026-12-02T02:00:00Z"), value: null });
    expect(points[22]).toEqual({ t: Date.parse("2026-12-02T01:00:00Z"), value: 15 });
  });
});

describe("hourlyPowerSeries", () => {
  it("aligns hourly mean watts and keeps missing hours null", () => {
    const energy = {
      estimated: false,
      membershipChanged: false,
      generatedAt: NOW,
      retentionMs: 0,
      nodeIds: [],
      hourly: [
        { t: Date.parse("2026-12-02T01:00:00Z"), nodeWh: {}, nodeCoverageMs: {}, avgWatts: 4200, fleetEnergyWh: 0, fleetCoverageMs: 0, outputTokens: 0, coveredOutputTokens: 0 },
        { t: Date.parse("2026-12-02T00:00:00Z"), nodeWh: {}, nodeCoverageMs: {}, avgWatts: null, fleetEnergyWh: 0, fleetCoverageMs: 0, outputTokens: 0, coveredOutputTokens: 0 },
      ],
    };
    const points = hourlyPowerSeries(energy, NOW, 24);
    expect(points[22].value).toBe(4200);
    expect(points[23].value).toBe(null);
  });
});

describe("clusterRollups", () => {
  it("groups a head with its workers and judges the cluster by the head", () => {
    const fleet = [
      spark("head", { role: "head", group: "合肥" }),
      spark("w1", { role: "worker", headId: "head", group: "合肥", llm: false }),
      spark("solo", { role: "standalone" }),
    ];
    const c = clusterRollups(fleet);
    expect(c.total).toBe(2);
    expect(c.counts).toEqual({ running: 2, degraded: 0, offline: 0 });
    const head = c.clusters.find((x) => x.headId === "head")!;
    expect(head.members).toBe(2);
  });

  it("calls a cluster degraded when a member is offline or the head's LLM does not answer", () => {
    const offlineWorker = clusterRollups([
      spark("head", { role: "head" }),
      spark("w1", { role: "worker", headId: "head", llm: false, online: false }),
    ]);
    expect(offlineWorker.counts).toEqual({ running: 0, degraded: 1, offline: 0 });

    const deadEndpoint = clusterRollups([spark("head", { role: "head", llmAvailable: false })]);
    expect(deadEndpoint.counts).toEqual({ running: 0, degraded: 1, offline: 0 });
  });

  it("calls a cluster offline when its head is offline, whatever its workers do", () => {
    const c = clusterRollups([
      spark("head", { role: "head", online: false }),
      spark("w1", { role: "worker", headId: "head", llm: false }),
    ]);
    expect(c.counts).toEqual({ running: 0, degraded: 0, offline: 1 });
  });

  it("keeps an orphan worker visible as degraded while it answers", () => {
    const c = clusterRollups([spark("w1", { role: "worker", headId: "gone", llm: false })]);
    expect(c.counts).toEqual({ running: 0, degraded: 1, offline: 0 });
  });
});

describe("inferenceRollup", () => {
  it("sums running/waiting requests, averages KV cache and the live tok/s of serving units", () => {
    const r = inferenceRollup([
      spark("a", { running: 3, waiting: 1, kv: 0.5, tps: 10 }),
      spark("b", { running: 2, waiting: 0, kv: 0.25, tps: 5 }),
      spark("w", { role: "worker", llm: false }),
    ]);
    expect(r).toMatchObject({ inflight: 5, waiting: 1, generationTps: 15 });
    expect(r.kvCache).toBeCloseTo(0.375);
  });

  it("stays unknown when no engine reports", () => {
    expect(inferenceRollup([spark("a", { llm: false })])).toEqual({ inflight: null, waiting: null, kvCache: null, generationTps: null });
  });
});

describe("gatewayRollup", () => {
  it("counts only ops-mode gateways that answered and keeps ratios from their windows", () => {
    const r = gatewayRollup({
      enabled: true,
      gateways: [
        { id: "a", mode: "ops", requests: 100, status5xx: 2 } as never,
        { id: "b", mode: "ops", requests: 50, status5xx: 3 } as never,
        { id: "c", mode: "liveness", requests: null, status5xx: null } as never,
      ],
    });
    expect(r).toMatchObject({ configured: 3, reporting: 2, requests: 150, status5xx: 5 });
    expect(r.errorRate).toBeCloseTo(5 / 150);
  });

  it("reports unknown rather than zero when nothing reports", () => {
    expect(gatewayRollup(null)).toEqual({
      name: "", configured: 0, reporting: 0, requests: null, status5xx: null, errorRate: null, watts: null,
    });
  });
});

describe("gatewayRollup keeps each gateway's last report", () => {
  const gw = (url: string, mode: "ops" | "liveness", requests: number | null, status5xx: number | null) =>
    ({ id: url, name: url, url, mode, requests, status5xx }) as never;

  it("counts every configured gateway and only ops-mode ones as reporting", () => {
    const r = gatewayRollup({ enabled: true, gateways: [gw("a", "ops", 10, 1), gw("b", "liveness", null, null), gw("c", "ops", 30, 3)] } as never);
    expect(r).toMatchObject({ configured: 3, reporting: 2, requests: 40, status5xx: 4 });
    expect(r.errorRate).toBeCloseTo(0.1);
  });

  it("does not blank a gateway that flips to a null window on the next refresh", () => {
    const memory: Record<string, never> = {};
    gatewayRollup({ enabled: true, gateways: [gw("a", "ops", 10, 1)] } as never, memory);
    const again = gatewayRollup({ enabled: true, gateways: [gw("a", "ops", null, null)] } as never, memory);
    expect(again).toMatchObject({ configured: 1, reporting: 1, requests: 10, status5xx: 1 });
  });

  it("says nothing is reported when no gateway ever answered with a window", () => {
    expect(gatewayRollup({ enabled: true, gateways: [gw("a", "liveness", null, null)] } as never)).toMatchObject({
      configured: 1, reporting: 0, requests: null, errorRate: null,
    });
  });
});

describe("coverage and offline banner", () => {
  it("counts live telemetry over every unit", () => {
    expect(coverage([spark("a"), spark("b", { online: false })])).toEqual({ online: 1, total: 2 });
  });

  it("lists offline units per site, unmapped groups under 其他", () => {
    const groups = offlineBySite([
      spark("a", { online: false, group: "合肥" }),
      spark("b", { online: false, group: "合肥" }),
      spark("c", { online: false, group: "云南" }),
      spark("d", { online: false, group: null }),
      spark("e", { online: true, group: "合肥" }),
    ]);
    expect(groups).toEqual([
      { name: "合肥", count: 2 },
      { name: "其他", count: 1 },
      { name: "云南", count: 1 },
    ]);
  });
});

describe("siteRollups", () => {
  it("counts nodes per configured site, merges groups sharing a site and keeps ungrouped apart", () => {
    const fleet = [
      spark("a", { group: "合肥", power: 600 }),
      spark("b", { group: "北京展厅", power: 400 }),
      spark("c", { group: "北京展厅karma-media-pool", power: 200 }),
      spark("d", { group: null, power: 100 }),
      spark("e", { group: "yizhuang_debug", power: 100 }),
    ];
    const sites = siteRollups(fleet, null, NOW);
    const hefei = sites.find((s) => s.key === "hefei")!;
    expect(hefei.nodes).toBe(1);
    expect(hefei.state).toBe("running");
    expect(hefei.powerKw).toBeCloseTo(0.6);
    const showroom = sites.find((s) => s.key === "beijing-showroom")!;
    expect(showroom.nodes).toBe(2);
    expect(showroom.powerKw).toBeCloseTo(0.6);
    // yizhuang_debug is hidden; the ungrouped unit shows as 其他.
    expect(sites.find((s) => s.key === "yizhuang-debug")).toBeUndefined();
    expect(sites.find((s) => s.key === "__other__")!.nodes).toBe(1);
  });

  it("turns a site degraded when one of its nodes is offline", () => {
    const sites = siteRollups([spark("a", { group: "合肥" }), spark("b", { group: "合肥", online: false })], null, NOW);
    expect(sites.find((s) => s.key === "hefei")!.state).toBe("degraded");
  });

  it("averages the last 24 hourly buckets into tokens per hour", () => {
    const fleet = [spark("a", { group: "合肥" }), spark("b", { group: "云南" })];
    const h = history([row("2026-12-02T01", "a", "m", 1200, 1200), row("2026-12-02T00", "b", "m", 2400, 0)]);
    const sites = siteRollups(fleet, h, NOW);
    expect(sites.find((s) => s.key === "hefei")!.tokensPerHour).toBe(100);
    expect(sites.find((s) => s.key === "yunnan")!.tokensPerHour).toBe(100);
  });

  it("leaves tokens and power unknown without data", () => {
    const sites = siteRollups([spark("a", { group: "合肥", power: null })], null, NOW);
    const hefei = sites.find((s) => s.key === "hefei")!;
    expect(hefei.tokensPerHour).toBe(null);
    expect(hefei.powerKw).toBe(null);
  });
});

describe("fleetKpis", () => {
  it("counts GPUs per unit; fleet energy wins, then summed snapshot draw, else unknown", () => {
    const fleet = [spark("a", { power: 61.5 }), spark("b", { online: false })];
    // fleet-energy answers: use it.
    expect(fleetKpis(fleet, { currentWatts30s: 1240 } as never)).toMatchObject({
      onlineNodes: 1, totalNodes: 2, gpuCount: 2, currentWatts: 1240,
    });
    // fleet-energy is null (one stale node blanks it): fall back to the online units' summed GPU draw.
    expect(fleetKpis(fleet, null).currentWatts).toBe(61.5);
    expect(fleetKpis([spark("a", { power: 61.5 }), spark("b", { power: 38.5 }), spark("c", { online: false, power: 99 })], null).currentWatts).toBe(100);
    // nothing reports power: unknown, never zero.
    expect(fleetKpis([spark("z", { power: null })], null).currentWatts).toBeNull();
  });
});

describe("eventRows", () => {
  it("puts active alerts first, maps severities and caps the stream", () => {
    const alerts = [
      { key: "u:a", unitId: "u", unitName: "Unit A", ruleId: "r", ruleName: "GPU hot", severity: "critical", state: "firing", label: "92 °C", summary: "", startsAt: 5, firingAt: 10 } as never,
      { key: "u:b", unitId: "u", unitName: "Unit B", ruleId: "r", ruleName: "Disk", severity: "warning", state: "resolved", label: "", summary: "", startsAt: 1, firingAt: null } as never,
    ];
    const events = [
      { id: 1, ts: 3, severity: "info" as const, sparkName: "Unit A", message: "restarted" },
      { id: 2, ts: 4, severity: "error" as const, sparkName: "Unit C", message: "failed" },
    ];
    const rows = eventRows(alerts, events, 3);
    expect(rows.map((r) => r.key)).toEqual(["alert:u:a", "event:2", "event:1"]);
    expect(rows[0].severity).toBe("critical");
    expect(rows[1].severity).toBe("critical");
  });
});

describe("visibleSparks and site config", () => {
  it("hides the debug site by default and maps the exhibition-pool group to the showroom", () => {
    expect(siteForGroup("yizhuang_debug")).toBe(null);
    expect(siteForGroup("北京展厅karma-media-pool")?.key).toBe("beijing-showroom");
    expect(visibleSparks([spark("a", { group: "yizhuang_debug" }), spark("b")])).toHaveLength(1);
  });
});
