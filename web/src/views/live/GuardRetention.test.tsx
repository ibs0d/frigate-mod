import { act } from "react";
import { createRoot } from "react-dom/client";
import { SWRConfig } from "swr";
import axios from "axios";
import { expect, it, vi } from "vitest";
import { useGuardCards } from "./useGuardCards";
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
it("keeps the same alert mounted while the final request is pending and excludes later alerts", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const now = Date.now() / 1000;
  vi.spyOn(axios, "get").mockResolvedValue({
    data: { enabled: true, now, starts: {}, away: ["door"], timeout: 0 },
  });
  sessionStorage.setItem(
    "guard-away:test",
    JSON.stringify({ start: now - 10 }),
  );
  const card = { camera: "door", id: "first", start_time: now - 5 };
  let finish!: () => void;
  const fetcher = vi.fn(async ([, params]: [string, { before?: number }]) => {
    if (!params.before) return [card];
    await new Promise<void>((resolve) => {
      finish = resolve;
    });
    return [card, { ...card, id: "later", start_time: params.before + 1 }];
  });
  function Grid() {
    const guard = useGuardCards("test", ["door"], false);
    return (
      <div {...guard.handlers} data-active={guard.active}>
        {guard.events.map((e) => (
          <span key={e.id}>{e.id}</span>
        ))}
      </div>
    );
  }
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        <SWRConfig value={{ provider: () => new Map(), fetcher }}>
          <Grid />
        </SWRConfig>,
      ),
    );
    const tile = container.querySelector("div")!;
    const original = tile.firstChild;
    expect(tile.textContent).toBe("first");
    expect(tile.dataset.active).toBe("true");
    await act(async () => {
      tile.dispatchEvent(
        new MouseEvent("auxclick", {
          button: 1,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(tile.dataset.active).toBe("false");
    expect(tile.firstChild).toBe(original);
    await act(async () => finish());
    expect(tile.firstChild).toBe(original);
    expect(tile.textContent).toBe("first");
  } finally {
    act(() => root.unmount());
    sessionStorage.removeItem("guard-away:test");
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});
