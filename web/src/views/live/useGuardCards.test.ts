import { describe, it, expect } from "vitest";
import { selectCards } from "./useGuardCards";
import type { ReviewSegment } from "@/types/review";
const event = (camera: string, start_time: number) =>
  ({ camera, start_time, id: camera + start_time }) as ReviewSegment;
const door = event("door", 12),
  yard = event("yard", 14),
  later = event("door", 19);
const events = [later, yard, door, event("door", 8)];
describe("guard cards", () => {
  it("limits daytime alerts to the selected camera and break", () => {
    expect(
      selectCards([], events, {}, ["door"], { start: 10, end: 18 }),
    ).toEqual({ events: [door], unread: 1 });
  });
  it("keeps mandatory alerts after a break and deduplicates shared alerts", () => {
    const starts = { door: 11, yard: 13 };
    expect(
      selectCards(events, events, starts, ["door"], { start: 10, end: 18 }),
    ).toEqual({ events: [door, later, yard], unread: 1 });
    expect(selectCards(events, [], starts, ["door"]).events).toEqual([
      later,
      yard,
      door,
    ]);
  });
  it("never falls back to all cameras outside a period", () => {
    expect(selectCards(events, events, {}, []).events).toEqual([]);
  });
});
