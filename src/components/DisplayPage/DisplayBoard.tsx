import { useMemo, useRef } from "react";
import type {
  ActivityEvent,
  AlertInstance,
  EnergyHistory,
  FleetEnergy,
  SiteGatewayList,
  SparkSnapshot,
  TokenHistory,
} from "../../api/types";
import {
  DISPLAY_TZ,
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
} from "../../display/aggregate";
import { DISPLAY_BRAND, DISPLAY_BRAND_SUB, DISPLAY_SUBTITLE, DISPLAY_TITLE } from "../../display/constants";
import { DASH, formatClock, formatCompact, formatDecimal, formatNumber, formatPercent } from "../../display/format";
import { KarmaBoxLogo } from "../ui/KarmaBoxLogo";
import { BarList, LoadChart, SparkArea, StateRing } from "./DisplayCharts";
import { DisplayMap } from "./DisplayMap";

export interface DisplayBoardProps {
  sparks: SparkSnapshot[];
  connected: boolean;
  /** Aggregation clock (now); the header uses `clock`, which ticks every second. */
  now: number;
  clock: number;
  refreshInterval: number | null;
  lastSnapshotAt: number | null;
  tokenHistory: TokenHistory | null;
  energyHistory: EnergyHistory | null;
  fleetEnergy: FleetEnergy | null;
  gateways: SiteGatewayList | null;
  events: ActivityEvent[] | null;
  alerts: AlertInstance[] | null;
}

function dateText(ms: number): string {
  return new Date(ms).toLocaleDateString("zh-CN", {
    timeZone: DISPLAY_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
  });
}

function timeText(ms: number): string {
  return new Date(ms).toLocaleTimeString("zh-CN", { timeZone: DISPLAY_TZ, hour12: false });
}

/**
 * The whole 1920×1080 board, presentational: every number comes from props so the
 * smoke test can render it without a socket or a server. Read-only by construction:
 * no buttons, no links, no form controls.
 */
export function DisplayBoard({
  sparks: allSparks,
  connected,
  now,
  clock,
  refreshInterval,
  lastSnapshotAt,
  tokenHistory,
  energyHistory,
  fleetEnergy,
  gateways,
  events,
  alerts,
}: DisplayBoardProps) {
  const sparks = useMemo(() => visibleSparks(allSparks), [allSparks]);
  const kpis = useMemo(() => fleetKpis(sparks, fleetEnergy), [sparks, fleetEnergy]);
  const inference = useMemo(() => inferenceRollup(sparks), [sparks]);
  // Per-gateway memory: a refresh that reports a gateway as liveness-mode or with a null window
  // keeps that gateway's last ops report instead of blanking the panel.
  const gatewayMemory = useRef<Record<string, ReturnType<typeof gatewayRollup>>>({});
  const gateway = useMemo(() => gatewayRollup(gateways, gatewayMemory.current), [gateways]);
  const today = useMemo(() => todayTokens(tokenHistory, now), [tokenHistory, now]);
  const models = useMemo(() => modelDistribution(tokenHistory, now), [tokenHistory, now]);
  const tokens72 = useMemo(() => hourlyTokenSeries(tokenHistory, now, 72), [tokenHistory, now]);
  const tokens24 = useMemo(() => hourlyTokenSeries(tokenHistory, now, 24), [tokenHistory, now]);
  const power24 = useMemo(() => hourlyPowerSeries(energyHistory, now, 24), [energyHistory, now]);
  const sites = useMemo(() => siteRollups(sparks, tokenHistory, now), [sparks, tokenHistory, now]);
  // Site states come from the per-group rollups (mapped groups only; "其他" is not a named site).
  const siteState = useMemo(() => {
    const counts = { running: 0, degraded: 0, offline: 0 };
    const named = sites.filter((x) => x.key !== "__other__");
    for (const x of named) counts[x.state] += 1;
    return { counts, total: named.length };
  }, [sites]);
  const offline = useMemo(() => offlineBySite(sparks), [sparks]);
  const cov = useMemo(() => coverage(sparks), [sparks]);
  const stream = useMemo(() => eventRows(alerts, events, 12), [alerts, events]);

  const modelItems = models.slice(0, 6).map((m) => ({
    key: m.modelId,
    label: m.modelId,
    value: m.tokens,
    display: formatCompact(m.tokens),
  }));

  const siteRows = sites;

  return (
    <div className="display" role="main" aria-label={`${DISPLAY_BRAND} ${DISPLAY_TITLE}，大屏展示，只读`}>
      <header className="display-head">
        <div className="display-brand">
          <span className="display-brand__mark" aria-hidden>
            <KarmaBoxLogo />
          </span>
          <span className="display-brand__name">
            <span className="display-brand__title">{DISPLAY_BRAND}</span>
            <span className="display-brand__sub">{DISPLAY_BRAND_SUB}</span>
          </span>
        </div>
        <div className="display-head__title">
          <h1>{DISPLAY_TITLE}</h1>
          <p>{DISPLAY_SUBTITLE}</p>
        </div>
        <div className="display-clock">
          <span className={`display-live${connected ? "" : " is-off"}`}>
            <i className="display-live__dot" aria-hidden />
            {connected ? "LIVE" : "等待数据"}
          </span>
          <span className="display-clock__text">
            <span className="display-clock__date">{dateText(clock)}</span>
            <span className="display-clock__time">{timeText(clock)}</span>
          </span>
        </div>
      </header>

      <div className={`display-banner${offline.length ? "" : " is-clear"}`} aria-label="离线条幅">
        <span className="display-banner__tag">{offline.length ? "离线提醒" : "状态"}</span>
        {offline.length ? (
          <span className="display-banner__items">
            {offline.map((group) => (
              <span className="display-banner__item" key={group.name}>
                {group.name} <b>{formatNumber(group.count)}</b> 台离线
              </span>
            ))}
          </span>
        ) : (
          <span>全部站点在线</span>
        )}
      </div>

      <div className="display-main">
        <div className="display-col display-col--left">
          <section className="display-panel" aria-label="今日 Token 产出">
            <div className="display-panel__head">
              <h2 className="display-panel__title">今日 Token 产出</h2>
              <span className="display-panel__note">北京时间 · 00:00 起</span>
            </div>
            <div className="display-panel__body">
              <div className="display-hero">
                <span className="display-hero__value">{formatNumber(today.total)}</span>
                <span className="display-hero__unit">TOKENS</span>
              </div>
              <div className="display-substats">
                <div className="display-substat">
                  <div className="display-substat__label">输入 Token</div>
                  <div className="display-substat__value">{formatCompact(today.prompt)}</div>
                </div>
                <div className="display-substat">
                  <div className="display-substat__label">输出 Token</div>
                  <div className="display-substat__value">{formatCompact(today.completion)}</div>
                </div>
                <div className="display-substat">
                  <div className="display-substat__label">缓存命中率</div>
                  <div className="display-substat__value is-green">{formatPercent(today.cacheHitRate)}</div>
                </div>
              </div>
              <div className="display-tps">
                <span className="display-tps__label">当前吞吐</span>
                <span className="display-tps__value">
                  {formatDecimal(inference.generationTps, 1)}
                  <small>tok/s</small>
                </span>
                <span className="display-tps__note">全部推理节点实时合计</span>
              </div>
              <SparkArea points={tokens72} label="近 72 小时每小时 Token 产出" />
            </div>
          </section>

          <section className="display-panel" aria-label="推理服务">
            <div className="display-panel__head">
              <h2 className="display-panel__title">推理服务</h2>
              <span className="display-panel__note">实时</span>
            </div>
            <div className="display-panel__body">
              <div className="display-substats">
                <div className="display-substat">
                  <div className="display-substat__label">在途请求</div>
                  <div className="display-substat__value">{formatNumber(inference.inflight)}</div>
                </div>
                <div className="display-substat">
                  <div className="display-substat__label">排队请求</div>
                  <div className="display-substat__value">{formatNumber(inference.waiting)}</div>
                </div>
                <div className="display-substat">
                  <div className="display-substat__label">KV cache 占用</div>
                  <div className="display-substat__value is-green">{formatPercent(inference.kvCache)}</div>
                </div>
              </div>
              <div className="display-gateway">
                <div className="display-gateway__row">
                  <span className="display-gateway__label">近 5 分钟网关请求</span>
                  <span className="display-gateway__value">{formatNumber(gateway.requests)}</span>
                  <span className="display-gateway__label">5xx 比例</span>
                  <span className="display-gateway__value is-warn">{formatPercent(gateway.errorRate)}</span>
                </div>
                <span className="display-gateway__coverage">
                  {gateways == null
                    ? "读取 Gateway 中…"
                    : gateway.configured === 0
                    ? "未配置 Gateway"
                    : `已上报 ${formatNumber(gateway.reporting)}/${formatNumber(gateway.configured)} Gateway`
                      + (gateway.reporting < gateway.configured ? "（其余仅存活探测）" : "")}
                </span>
              </div>
            </div>
          </section>

          <section className="display-panel" aria-label="模型调用分布">
            <div className="display-panel__head">
              <h2 className="display-panel__title">模型调用分布</h2>
              <span className="display-panel__note">今日 · 按输入+输出</span>
            </div>
            <div className="display-panel__body">
              <BarList items={modelItems} label="今日各模型 Token 占比" />
            </div>
          </section>
        </div>

        <div className="display-col display-col--mid">
          <section className="display-panel display-map" aria-label="全国算力集群分布">
            <div className="display-panel__head">
              <h2 className="display-panel__title">全国算力集群分布</h2>
              <span className="display-panel__note">{formatNumber(sites.filter((s) => s.key !== "__other__").length)} 个站点 · 按城市</span>
            </div>
            <div className="display-panel__body">
              <DisplayMap sites={sites} />
              <div className="display-map__legend" aria-label="图例">
                <span>
                  <i className="display-status display-status--running" aria-hidden />
                  运行中
                </span>
                <span>
                  <i className="display-status display-status--degraded" aria-hidden />
                  降级
                </span>
                <span>
                  <i className="display-status display-status--offline" aria-hidden />
                  离线
                </span>
              </div>
            </div>
          </section>

          <div className="display-kpis" aria-label="站点关键指标">
            <div className="display-kpi">
              <span className="display-kpi__label">在线站点</span>
              <span className="display-kpi__value">{formatNumber(kpis.onlineSites)}</span>
              <span className="display-kpi__sub">共 {formatNumber(kpis.totalSites)} 个</span>
            </div>
            <div className="display-kpi">
              <span className="display-kpi__label">在线节点</span>
              <span className="display-kpi__value display-kpi__value--green">{formatNumber(kpis.onlineNodes)}</span>
              <span className="display-kpi__sub">共 {formatNumber(kpis.totalNodes)} 台</span>
            </div>
            <div className="display-kpi">
              <span className="display-kpi__label">GPU 总数</span>
              <span className="display-kpi__value">
                {formatNumber(kpis.gpuCount)}
                <small>张</small>
              </span>
              <span className="display-kpi__sub">全部节点</span>
            </div>
            <div className="display-kpi">
              <span className="display-kpi__label">当前总功率</span>
              <span className="display-kpi__value">
                {kpis.currentWatts != null && kpis.currentWatts >= 1000
                  ? formatDecimal(kpis.currentWatts / 1000, 2)
                  : formatNumber(kpis.currentWatts)}
                <small>{kpis.currentWatts != null && kpis.currentWatts >= 1000 ? "kW" : "W"}</small>
              </span>
              <span className="display-kpi__sub">
                {fleetEnergy?.currentWatts30s != null ? "近 30 秒" : "各节点 GPU 功耗累加"}
              </span>
            </div>
          </div>

          <section className="display-panel" aria-label="近 24 小时负载">
            <div className="display-panel__head">
              <h2 className="display-panel__title">近 24 小时负载</h2>
              <span className="display-panel__note">每小时</span>
            </div>
            <div className="display-panel__body">
              <LoadChart tokens={tokens24} power={power24} />
            </div>
          </section>
        </div>

        <div className="display-col display-col--right">
          <section className="display-panel" aria-label="站点运行状态">
            <div className="display-panel__head">
              <h2 className="display-panel__title">站点运行状态</h2>
              <span className="display-panel__note">按站点归组</span>
            </div>
            <div className="display-panel__body">
              <StateRing
                total={siteState.total}
                segments={[
                  { key: "running", label: "运行中", value: siteState.counts.running, className: "running" },
                  { key: "degraded", label: "降级", value: siteState.counts.degraded, className: "degraded" },
                  { key: "offline", label: "离线", value: siteState.counts.offline, className: "offline" },
                ]}
              />
            </div>
          </section>

          <section className="display-panel" aria-label="站点分布">
            <div className="display-panel__head">
              <h2 className="display-panel__title">站点分布</h2>
              <span className="display-panel__note">节点 · 在线率 · tok/h · 功率</span>
            </div>
            <div className="display-panel__body">
              <div className="display-sites" role="list">
                <div className="display-sites__row display-sites__row--head" aria-hidden>
                  <span>站点</span>
                  <span>节点</span>
                  <span>在线率</span>
                  <span>tok/h</span>
                  <span>功率</span>
                </div>
                {siteRows.length === 0 ? (
                  <p className="display-events__empty">—</p>
                ) : (
                  siteRows.map((site) => (
                    <div className="display-sites__row" role="listitem" key={site.key}>
                      <span className="display-sites__name">
                        <i className={`display-status display-status--${site.state}`} aria-hidden />
                        {site.displayName}
                        <small>{site.city || "未分组"}</small>
                      </span>
                      <span>{formatNumber(site.nodes)}</span>
                      <span>{site.nodes > 0 ? formatPercent(site.online / site.nodes, 0) : DASH}</span>
                      <span>{formatCompact(site.tokensPerHour)}</span>
                      <span>{site.powerKw == null ? DASH : `${formatDecimal(site.powerKw, 2)} kW`}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </section>

          <section className="display-panel" aria-label="集群事件流">
            <div className="display-panel__head">
              <h2 className="display-panel__title">站点事件流</h2>
              <span className="display-panel__note">告警优先 · 实时</span>
            </div>
            <div className="display-panel__body">
              <div className="display-events" role="list">
                {stream.length === 0 ? (
                  <p className="display-events__empty">暂无事件</p>
                ) : (
                  stream.map((row) => (
                    <div className={`display-events__row display-events__row--${row.severity}`} role="listitem" key={row.key}>
                      <span className="display-events__time">{formatClock(row.at)}</span>
                      <i
                        className={`display-status ${
                          row.kind === "alert"
                            ? "display-status--alert"
                            : row.severity === "warning"
                              ? "display-status--degraded"
                              : "display-status--running"
                        }`}
                        aria-hidden
                      />
                      <span className="display-events__unit">{row.unitName ?? "—"}</span>
                      <span className="display-events__message">{row.message}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </section>
        </div>
      </div>

      <footer className="display-foot">
        <span className="display-foot__left">
          <span className={`display-foot__dot${connected ? "" : " is-stale"}`} aria-hidden />
          <span>
            数据来自 <b>{formatNumber(cov.online)}</b>/<b>{formatNumber(cov.total)}</b> 节点
          </span>
          <span>
            刷新 <b>{refreshInterval != null ? `${Math.round(refreshInterval / 1000)} s` : DASH}</b>
          </span>
          <span>
            最后更新 <b>{lastSnapshotAt != null ? formatClock(lastSnapshotAt) : DASH}</b>
          </span>
        </span>
        <span className="display-foot__right">
          <span>今日口径：北京时间 (UTC+8)</span>
          <span>只读展示 · 不含任何操作</span>
        </span>
      </footer>
    </div>
  );
}
