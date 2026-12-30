import { useCallback, useEffect, useState, type MouseEvent } from "react";
import useSWR from "swr";
import axios from "axios";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import type { ReviewSegment } from "@/types/review";

export type GuardStatus =
  | { enabled: false }
  | {
      enabled: true;
      now: number;
      starts: Record<string, number>;
      away: string[];
      timeout: number;
    };
export type Absence = { start: number; end?: number };

export function selectCards(
  scheduled: ReviewSegment[],
  away: ReviewSegment[],
  starts: Record<string, number>,
  cameras: string[],
  period?: Absence,
) {
  const priority = period
    ? away.filter(
        (e) =>
          cameras.includes(e.camera) &&
          e.start_time >= period.start &&
          (period.end === undefined || e.start_time < period.end),
      )
    : [];
  const ids = new Set(priority.map((e) => e.id));
  return {
    unread: priority.length,
    events: [
      ...priority,
      ...scheduled.filter(
        (e) => e.start_time >= starts[e.camera] && !ids.has(e.id),
      ),
    ],
  };
}

async function fetchStatus() {
  const { data } = await axios.get<GuardStatus>("guard_cards");
  return { data, offset: data.enabled ? data.now - Date.now() / 1000 : 0 };
}

export function useGuardCards(
  username: string | undefined,
  allowed: string[],
  blocked: boolean,
) {
  const { t } = useTranslation("views/live", { keyPrefix: "guard" });
  const { data: response, error } = useSWR(
    username ? ["guard_cards", username] : null,
    fetchStatus,
    { refreshInterval: 5000 },
  );
  const status = username && response?.data.enabled ? response.data : undefined;
  const key = "guard-away:" + username;
  const [saved, setSaved] = useState<{ key: string; value?: Absence }>();
  useEffect(() => {
    let value: Absence | undefined;
    try {
      value = JSON.parse(sessionStorage.getItem(key) || "null") ?? undefined;
    } catch {
      /* storage unavailable */
    }
    setSaved({ key, value });
  }, [key]);
  const store = useCallback(
    (value?: Absence) => {
      setSaved({ key, value });
      try {
        if (value) sessionStorage.setItem(key, JSON.stringify(value));
        else sessionStorage.removeItem(key);
      } catch {
        /* keep in memory */
      }
    },
    [key],
  );
  const savedPeriod = saved?.key === key ? saved.value : undefined;
  const cameras = status?.away.filter((id) => allowed.includes(id)) ?? [];
  const period = cameras.length ? savedPeriod : undefined;
  const active = !!period && !period.end;
  const offset = response?.offset ?? 0;
  const [now, setNow] = useState(Date.now() / 1000);
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now() / 1000 + offset), 1000);
    return () => clearInterval(id);
  }, [active, offset]);
  const timeout = status?.timeout ?? 0;
  useEffect(() => {
    if (!period || !active || !timeout) return;
    const end = period.start + timeout * 60;
    if (now >= end) {
      store({ ...period, end });
      toast.info(t("ended"));
    }
  }, [period, active, timeout, now, store, t]);
  useEffect(() => {
    if (
      savedPeriod &&
      response &&
      (!response.data.enabled || !response.data.away.length)
    )
      store();
  }, [response, savedPeriod, store]);
  const [notice, setNotice] = useState<{ message: string }>();
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(undefined), 5000);
    return () => clearTimeout(timer);
  }, [notice]);
  // Reserve the grid gesture even while settings load. Otherwise LivePlayer
  // handles the same auxclick by opening the camera in another tab.

  function intercept(e: MouseEvent<HTMLDivElement>) {
    if (
      !username ||
      e.button !== 1 ||
      !e.currentTarget.contains(e.target as Node) ||
      (e.target as Element).closest("[data-alert-cards]") ||
      (!(e.target as Element).closest("[data-camera]") &&
        (e.target as Element).closest("a,button,input,select,[role=dialog]"))
    )
      return false;
    e.preventDefault();
    e.stopPropagation();
    return true;
  }
  function toggle(e: MouseEvent<HTMLDivElement>) {
    if (!intercept(e)) return;
    if (blocked) return;
    if (!response || saved?.key !== key) {
      setNotice({ message: t(error ? "failed" : "loading") });
      return;
    }
    if (!status || !cameras.length) {
      setNotice({ message: t(!status ? "disabled" : "noCameras") });
      return;
    }
    setNotice(undefined);
    const time = Date.now() / 1000 + offset;
    setNow(time);
    store(active && period ? { ...period, end: time } : { start: time });
    toast.info(t(active ? "ended" : "started"));
  }
  const starts = Object.fromEntries(
    Object.entries(status?.starts ?? {}).filter(([name]) =>
      allowed.includes(name),
    ),
  );
  const required = Object.keys(starts).sort();
  const {
    data: scheduled = [],
    mutate: refreshScheduled,
    error: scheduledError,
  } = useSWR<ReviewSegment[]>(
    required.length
      ? [
          "review",
          {
            severity: "alert",
            reviewed: 0,
            cameras: required.join(","),
            after: Math.min(...Object.values(starts)),
            limit: 100,
          },
        ]
      : null,
    { refreshInterval: 5000 },
  );
  const {
    data: away = [],
    mutate: refreshAway,
    error: awayError,
    isLoading,
  } = useSWR<ReviewSegment[]>(
    period
      ? [
          "review",
          {
            severity: "alert",
            reviewed: 0,
            cameras: cameras.join(","),
            after: period.start,
            before: period.end,
          },
        ]
      : null,
    { refreshInterval: active ? 5000 : 0 },
  );
  const refresh = useCallback(() => {
    void refreshScheduled();
    void refreshAway();
  }, [refreshScheduled, refreshAway]);
  const { events, unread } = selectCards(
    scheduled,
    away,
    starts,
    cameras,
    period,
  );
  const elapsed = period
    ? Math.max(0, Math.floor((period.end ?? now) - period.start))
    : 0;
  const timer = [
    Math.floor(elapsed / 3600),
    Math.floor(elapsed / 60) % 60,
    elapsed % 60,
  ]
    .map((v) => String(v).padStart(2, "0"))
    .join(":");
  return {
    notice: notice?.message,
    managed: !!username && (!response || !!status),
    events,
    unread,
    refresh,
    period,
    active,
    timer,
    required: required.length > 0,
    clear: () => store(),
    isLoading,
    failed: !!username && !!(error || scheduledError || awayError),
    handlers: { onMouseDownCapture: intercept, onAuxClickCapture: toggle },
  };
}
