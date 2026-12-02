import { describe, expect, it } from "vitest";
import type { SparkSnapshot, TokenHistory } from "../../api/types";
import { makeSpark } from "../../testing/fixtures";
import { cleanupRenders, render } from "../../testing/render";
import { DisplayBoard } from "./DisplayBoard";

const NOW = Date.parse("2026-12-02T02:00:00Z");

function spark(id: string, online: boolean, group: string): SparkSnapshot {
  const s = makeSpark(id, online);
  s.name = id;
  s.group = group;
  s.role = "standalone";
  return s;
}

function history(): TokenHistory {
  return {
    generatedAt: NOW,
    retention: { days: 35, hours: 72 },
    firstDay: null,
    firstHour: null,
    day: [],
    hour: [
      { t: "2026-12-02T01", sparkId: "beijing-1", port: 8888, modelId: "deepseek-v4.1-flash", promptTokens: 1000, completionTokens: 500, cachedTokens: 600, cacheReported: true },
      { t: "2026-12-01T15", sparkId: "hefei-1", port: 8888, modelId: "qwen3.6-35b", promptTokens: 99999, completionTokens: 1, cachedTokens: 0 },
    ],
  };
}

function board(overrides: Partial<Parameters<typeof DisplayBoard>[0]> = {}) {
  return render(
    <DisplayBoard
      sparks={[spark("beijing-1", true, "国贸"), spark("hefei-1", true, "合肥"), spark("xingtai-1", false, "邢台")]}
      connected
      now={NOW}
      clock={NOW}
      refreshInterval={10000}
      lastSnapshotAt={NOW}
      tokenHistory={history()}
      energyHistory={null}
      fleetEnergy={null}
      gateways={null}
      events={null}
      alerts={null}
      {...overrides}
    />
  );
}

describe("DisplayBoard", () => {
  it("renders the title, today's China-day tokens and the per-site offline strip", () => {
    const { container } = board();
    expect(container.textContent).toContain("全国算力集群实时态势");
    expect(container.textContent).toContain("KARMA CLOUD");
    // Only the UTC+8 bucket of 2026-12-02 counts: 1000 + 500.
    expect(container.textContent).toContain("1,500");
    expect(container.textContent).not.toContain("99,999");
    expect(container.textContent).toContain("邢台");
    expect(container.textContent).toContain("台离线");
    cleanupRenders();
  });

  it("shows — wherever a feed is missing, and never invents a zero", () => {
    const { container } = board({ tokenHistory: null, sparks: [] });
    const text = container.textContent || "";
    expect(text).toContain("—");
    // No data: the hero must not read as 0 tokens.
    expect(text).not.toContain("0 TOKENS");
    cleanupRenders();
  });

  it("has no control that could change the fleet: no buttons, links or form fields", () => {
    const { container } = board();
    expect(container.querySelectorAll("button, a, input, select, textarea, form")).toHaveLength(0);
    cleanupRenders();
  });

  it("labels the board for assistive tech", () => {
    const { container } = board();
    const main = container.querySelector('[role="main"]');
    expect(main?.getAttribute("aria-label")).toContain("全国算力集群实时态势");
    expect(main?.getAttribute("aria-label")).toContain("只读");
    cleanupRenders();
  });
});
