import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { useGuardCards } from "./useGuardCards";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string) => k }),
}));
vi.mock("swr", () => ({
  default: (key: unknown[]) => ({
    data:
      key?.[0] === "guard_cards"
        ? {
            data: {
              enabled: true,
              starts: { yard: 1 },
              away: ["door"],
              timeout: 30,
            },
            offset: 0,
          }
        : [],
    mutate: vi.fn(),
  }),
}));
it("toggles on a single middle click, keeps scheduled display and ignores card clicks", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const child = vi.fn();
  function Grid() {
    const guard = useGuardCards("test", ["door", "yard"], false);
    return (
      <div {...guard.handlers}>
        <video onAuxClick={child} />
        <div data-alert-cards="" onAuxClick={child} />
        {guard.required ? "night" : ""}
        {guard.active ? "away" : guard.period ? "summary" : ""}
      </div>
    );
  }
  const container = document.createElement("div");
  const root = createRoot(container);
  function click(selector: string, button = 1) {
    act(() => {
      for (const name of ["mousedown", "auxclick"])
        container
          .querySelector(selector)!
          .dispatchEvent(
            new MouseEvent(name, { button, bubbles: true, cancelable: true }),
          );
    });
  }
  try {
    act(() => root.render(<Grid />));
    click("video", 2);
    expect(container.textContent).toBe("night");
    click("video");
    expect(container.textContent).toBe("nightaway");
    expect(child).toHaveBeenCalledTimes(1);
    click("[data-alert-cards]");
    expect(child).toHaveBeenCalledTimes(2);
    expect(container.textContent).toBe("nightaway");
    click("video");
    expect(container.textContent).toBe("nightsummary");
  } finally {
    act(() => root.unmount());
    sessionStorage.removeItem("guard-away:test");
    vi.unstubAllGlobals();
  }
});
