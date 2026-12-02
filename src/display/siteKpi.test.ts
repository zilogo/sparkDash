import { describe, expect, it } from "vitest";
import { fleetKpis } from "./aggregate";
import { makeSpark } from "../testing/fixtures";

const unit = (id: string, group: string, online: boolean) => ({ ...makeSpark(id), group, online });

describe("fleet KPIs count sites, not clusters", () => {
  it("counts one site per group and treats a group as online when any unit answers", () => {
    const k = fleetKpis(
      [unit("a", "S1", true), unit("b", "S1", false), unit("c", "S2", true), unit("d", "S2", false)],
      null,
    );
    expect(k.totalSites).toBe(2);
    expect(k.onlineSites).toBe(2);
  });

  it("does not count a site as online when all its units are offline", () => {
    const k = fleetKpis([unit("a", "S1", false), unit("b", "S1", false), unit("c", "S2", true)], null);
    expect(k.totalSites).toBe(2);
    expect(k.onlineSites).toBe(1);
  });
});
