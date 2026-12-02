import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { ThemeSwitch } from "./ThemeSwitch";
import { render } from "../testing/render";

describe("ThemeSwitch default", () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute("data-theme");
  });
  afterEach(() => localStorage.clear());

  it("starts on KarmaBox Dark when nothing is stored", () => {
    render(<ThemeSwitch />);
    expect(document.documentElement.getAttribute("data-theme")).toBe("karmabox-dark");
    expect(localStorage.getItem("sparkdash-theme")).toBe("karmabox-dark");
  });

  it("keeps a stored explicit choice", () => {
    localStorage.setItem("sparkdash-theme", "oled");
    render(<ThemeSwitch />);
    expect(document.documentElement.getAttribute("data-theme")).toBe("oled");
  });

  it("cycles through the neutral themes and the two KarmaBox themes", () => {
    localStorage.setItem("sparkdash-theme", "karmabox-light");
    const { container } = render(<ThemeSwitch />);
    const btn = container.querySelector("button")!;
    act(() => btn.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(document.documentElement.getAttribute("data-theme")).toBe("karmabox-dark");
    act(() => btn.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(document.documentElement.getAttribute("data-theme")).toBe("white");
  });
});
