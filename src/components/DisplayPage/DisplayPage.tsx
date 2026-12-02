import { useEffect, useMemo, useRef } from "react";
import "../../styles/display.css";
import { fetchAlerts, fetchEnergyHistory, fetchEvents, fetchFleetEnergy, fetchSiteGateways, fetchTokenHistory } from "../../api/client";
import type { AlertInstance } from "../../api/types";
import { useSnapshot } from "../../hooks/useSnapshot";
import { DISPLAY_HEIGHT, DISPLAY_WIDTH } from "../../display/constants";
import { DisplayBoard } from "./DisplayBoard";
import { useAggregationClock, useClock, usePolled } from "./useDisplayFeeds";

const TOKEN_REFRESH_MS = 60_000;
const ENERGY_REFRESH_MS = 60_000;
const FLEET_REFRESH_MS = 30_000;
const GATEWAY_REFRESH_MS = 30_000;
const EVENT_REFRESH_MS = 15_000;
const ALERT_REFRESH_MS = 15_000;

/**
 * /display — the exhibition-hall board.
 *
 * Read-only: the live snapshot comes from the same WebSocket the Overview uses, and
 * the side panels poll GET endpoints only (token history, energy, fleet power, Site
 * Gateways, events, alerts). There is no POST/PATCH/DELETE here and no control that
 * could change the fleet.
 *
 * The board is drawn at 1920×1080 and scaled to the window with letterboxing: the
 * only value JavaScript writes is the `--display-scale` custom property.
 */
export function DisplayPage() {
  const { sparks, connected, lastValidSnapshotAt, refreshInterval } = useSnapshot();
  const clock = useClock();
  const now = useAggregationClock();
  const tokenHistory = usePolled(fetchTokenHistory, TOKEN_REFRESH_MS);
  const energyHistory = usePolled(fetchEnergyHistory, ENERGY_REFRESH_MS);
  const fleetEnergy = usePolled(fetchFleetEnergy, FLEET_REFRESH_MS);
  const gateways = usePolled(fetchSiteGateways, GATEWAY_REFRESH_MS);
  const events = usePolled(() => fetchEvents({ limit: 12 }), EVENT_REFRESH_MS);
  const alertsResponse = usePolled(fetchAlerts, ALERT_REFRESH_MS);
  const alerts: AlertInstance[] | null = useMemo(
    () => (alertsResponse ? [...alertsResponse.active, ...alertsResponse.pending] : null),
    [alertsResponse]
  );

  // The board always reads in the KarmaBox dark palette; restore the viewer's theme on leave.
  useEffect(() => {
    const root = document.documentElement;
    const previous = root.getAttribute("data-theme");
    root.setAttribute("data-theme", "karmabox-dark");
    return () => {
      if (previous) root.setAttribute("data-theme", previous);
      else root.removeAttribute("data-theme");
    };
  }, []);

  const stageRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const fit = () => {
      const scale = Math.min(window.innerWidth / DISPLAY_WIDTH, window.innerHeight / DISPLAY_HEIGHT);
      const stage = stageRef.current;
      if (stage) stage.style.setProperty("--display-scale", String(scale));
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);

  return (
    <div className="display-viewport">
      <div className="display-stage" ref={stageRef}>
        <DisplayBoard
          sparks={sparks}
          connected={connected}
          now={now}
          clock={clock}
          refreshInterval={refreshInterval}
          lastSnapshotAt={lastValidSnapshotAt}
          tokenHistory={tokenHistory}
          energyHistory={energyHistory}
          fleetEnergy={fleetEnergy}
          gateways={gateways}
          events={events}
          alerts={alerts}
        />
      </div>
    </div>
  );
}
