import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { useGuardCards } from "./useGuardCards";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string) => k }),
}));
const ready = {
  data: { enabled: true, starts: { yard: 1 }, away: ["door"], timeout: 30 },
  offset: 0,
};
let current: unknown = ready;
vi.mock("swr", () => ({
  default: (key: unknown[]) => ({
    data: key?.[0] === "guard_cards" ? current : [],
    mutate: vi.fn(),
  }),
}));

it.each([
  { name: "loading", response: undefined, expected: "loading" },
  {
    name: "disabled",
    response: { data: { enabled: false } },
    expected: "disabled",
  },
  {
    name: "empty",
    response: { data: { enabled: true, away: [] } },
    expected: "noCameras",
  },
  { name: "inaccessible", response: ready, expected: "noCameras" },
  { name: "regular user", response: undefined, expected: "" },
])("handles camera middle-click when $name", ({ response, expected }) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  current = response;
  const open = vi.fn();
  function Grid() {
    const guard = useGuardCards(
      expected ? "guard" : undefined,
      ["yard"],
      false,
    );
    return (
      <div {...guard.handlers}>
        <div data-camera="yard" onAuxClick={open}>
          <video />
        </div>
        {guard.notice}
      </div>
    );
  }
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    act(() => root.render(<Grid />));
    const event = new MouseEvent("auxclick", {
      button: 1,
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      container.querySelector("video")!.dispatchEvent(event);
    });
    expect(open).toHaveBeenCalledTimes(expected ? 0 : 1);
    expect(event.defaultPrevented).toBe(Boolean(expected));
    expect(container.textContent).toBe(expected);
  } finally {
    act(() => root.unmount());
    current = ready;
    vi.unstubAllGlobals();
  }
});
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
