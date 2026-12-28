import { act } from "react";
import { createRoot } from "react-dom/client";
import axios from "axios";
import { expect, it, vi, afterEach } from "vitest";
import DetectionScheduleView from "./DetectionScheduleView";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "ru" } }),
}));
vi.mock("swr", () => ({
  default: () => ({
    data: {
      ui: {},
      cameras: { gate: { name: "gate" } },
      camera_groups: { yard: { cameras: ["gate", "birdseye"] } },
    },
    mutate: vi.fn(),
  }),
}));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it.each([
  ["all", "*"],
  ["group", "gate"],
])(
  "saves overnight detection for %s without a restart",
  async (target, camera) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const put = vi.spyOn(axios, "put").mockResolvedValue({});
    const container = document.createElement("div");
    const root = createRoot(container);
    const button = (text: string) =>
      Array.from(container.querySelectorAll("button")).find((b) =>
        b.textContent?.includes(text),
      )!;
    try {
      act(() => root.render(<DetectionScheduleView />));
      act(() => button("add").click());
      expect(button("save").disabled).toBe(true);
      expect(container.textContent).toContain("overnight");
      if (target === "group") {
        act(() => {
          const select = container.querySelector("select")!;
          select.value = "yard";
          select.dispatchEvent(new Event("change", { bubbles: true }));
        });
      } else
        act(() =>
          container
            .querySelector<HTMLInputElement>("input[type=checkbox]")!
            .click(),
        );
      await act(async () => button("save").click());
      expect(put).toHaveBeenCalledWith("config/set", {
        requires_restart: 0,
        config_data: {
          detection_schedule: [
            {
              enabled: true,
              cameras: [camera],
              days: [0, 1, 2, 3, 4, 5, 6],
              start: "20:00",
              end: "08:00",
            },
          ],
        },
      });
    } finally {
      act(() => root.unmount());
    }
  },
);
