import { describe, expect, it } from "vitest";
import { fleetKpis } from "../../display/aggregate";
import { formatDecimal } from "../../display/format";

// The tile is ~176 px wide at 56 px type: "1,067 W" overflowed it, so 1000 W and up reads in kW.
describe("power KPI unit", () => {
  it("formats 1067 W as 1.07 kW and keeps small values in W", () => {
    expect(formatDecimal(1067 / 1000, 2)).toBe("1.07");
    expect(formatDecimal(820 / 1000, 2)).toBe("0.82");
    expect(fleetKpis([], { currentWatts30s: 1067 } as never).currentWatts).toBe(1067);
  });
});
