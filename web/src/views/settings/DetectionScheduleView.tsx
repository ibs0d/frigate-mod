import { useState } from "react";
import { useTranslation } from "react-i18next";
import axios from "axios";
import useSWR from "swr";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { isReplayCamera } from "@/utils/cameraUtil";
import { resolveCameraName } from "@/hooks/use-camera-friendly-name";
import type {
  DetectionWindow,
  FrigateConfig,
  GuardCards,
} from "@/types/frigateConfig";

const week = [0, 1, 2, 3, 4, 5, 6];

function toggle<T>(values: T[], value: T) {
  return values.includes(value)
    ? values.filter((v) => v !== value)
    : [...values, value];
}

export function GuardCardsView() {
  return <ScheduleEditor guard />;
}
export default function DetectionScheduleView() {
  return <ScheduleEditor guard={false} />;
}
function ScheduleEditor({ guard }: { guard: boolean }) {
  const { t, i18n } = useTranslation("views/settings", {
    keyPrefix: "schedule",
  });
  const { data: config, mutate } = useSWR<FrigateConfig>("config");
  const [draft, setDraft] = useState<DetectionWindow[]>();
  const [options, setOptions] = useState<GuardCards>();
  const [saving, setSaving] = useState(false);
  if (!config) return null;
  const settings = options ??
    config.guard_cards ?? {
      enabled: false,
      periods: [],
      away_cameras: [],
      timeout_minutes: 30,
    };
  const rules =
    draft ?? (guard ? settings.periods : config.detection_schedule) ?? [];
  const dirty = !!draft || !!options;
  function reset() {
    setDraft(undefined);
    setOptions(undefined);
  }
  const cameras = Object.keys(config.cameras).filter(
    (id) => !isReplayCamera(id),
  );
  const invalid =
    (guard &&
      (!Number.isInteger(settings.timeout_minutes) ||
        settings.timeout_minutes < 0 ||
        settings.timeout_minutes > 1440)) ||
    rules.some(
      (rule) =>
        !rule.days.length || !rule.cameras.length || !rule.start || !rule.end,
    );
  const change = (index: number, patch: Partial<DetectionWindow>) =>
    setDraft(rules.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  const weekday = new Intl.DateTimeFormat(i18n.language, { weekday: "short" });
  async function save() {
    if (!dirty || invalid || !config) return;
    const changes = guard
      ? { guard_cards: { ...settings, periods: rules } }
      : { detection_schedule: rules };
    setSaving(true);
    try {
      await axios.put("config/set", {
        requires_restart: 0,
        config_data: changes,
      });
      await mutate({ ...config, ...changes }, { revalidate: false });
      reset();
      toast.success(t("saved"));
    } catch (error) {
      toast.error(t("error"), {
        description: axios.isAxiosError(error)
          ? error.response?.data?.message
          : undefined,
      });
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="mx-auto max-w-4xl space-y-4 p-3 text-sm">
      <h2 className="text-xl font-semibold">
        {t(guard ? "guardTitle" : "title")}
      </h2>
      <p>
        {guard ? (
          t("guardHelp")
        ) : (
          <>
            {t("help")} {t("manual")}
          </>
        )}
      </p>
      <p className="text-muted-foreground">
        {t("zone")} · {config.ui.timezone || t("local")}
      </p>
      <fieldset disabled={saving} className="min-w-0 space-y-4">
        {guard && (
          <>
            <label className="flex items-center gap-2">
              <Switch
                checked={settings.enabled}
                onCheckedChange={(enabled) =>
                  setOptions({ ...settings, enabled })
                }
              />
              {t("manage")}
            </label>
            <section className="space-y-3 rounded-lg border p-4">
              <h3 className="font-semibold">{t("away")}</h3>
              <p>{t("awayHelp")}</p>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {cameras.map((id) => (
                  <label key={id} className="flex items-center gap-2 break-all">
                    <input
                      type="checkbox"
                      checked={settings.away_cameras.includes(id)}
                      onChange={() =>
                        setOptions({
                          ...settings,
                          away_cameras: toggle(settings.away_cameras, id),
                        })
                      }
                    />
                    {resolveCameraName(config, id)}
                  </label>
                ))}
              </div>
              <label className="flex flex-wrap items-center gap-2">
                {t("timeout")}
                <Input
                  type="number"
                  className="w-24"
                  min={0}
                  max={1440}
                  value={
                    Number.isNaN(settings.timeout_minutes)
                      ? ""
                      : settings.timeout_minutes
                  }
                  onChange={(e) =>
                    setOptions({
                      ...settings,
                      timeout_minutes: e.target.valueAsNumber,
                    })
                  }
                />
              </label>
            </section>
            <h3 className="font-semibold">{t("required")}</h3>
            <p>{t("requiredHelp")}</p>
          </>
        )}
        {!rules.length && (
          <p className="rounded-lg border border-dashed p-6 text-center">
            {t("empty")}
          </p>
        )}
        {rules.map((rule, index) => {
          const all = rule.cameras.includes("*");
          return (
            <section key={index} className="space-y-4 rounded-lg border p-4">
              <div className="flex flex-wrap items-center gap-3">
                <h3 className="mr-auto font-semibold">
                  {t("period")} {index + 1}
                </h3>
                <label className="flex items-center gap-2">
                  <Switch
                    checked={rule.enabled}
                    onCheckedChange={(enabled) => change(index, { enabled })}
                  />
                  {t("enabled")}
                </label>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setDraft(rules.filter((_, i) => i !== index))}
                >
                  {t("remove")}
                </Button>
              </div>
              <fieldset>
                <legend className="mb-2">{t("days")}</legend>
                <div className="flex flex-wrap gap-1">
                  {week.map((day) => (
                    <Button
                      key={day}
                      size="sm"
                      aria-pressed={rule.days.includes(day)}
                      variant={rule.days.includes(day) ? "select" : "outline"}
                      onClick={() =>
                        change(index, { days: toggle(rule.days, day) })
                      }
                    >
                      {weekday.format(new Date(2024, 0, 1 + day))}
                    </Button>
                  ))}
                </div>
              </fieldset>
              <div className="flex flex-wrap items-end gap-3">
                {(["start", "end"] as const).map((key) => (
                  <label key={key}>
                    {t(key)}
                    <Input
                      type="time"
                      required
                      value={rule[key]}
                      onChange={(e) => change(index, { [key]: e.target.value })}
                    />
                  </label>
                ))}
                {rule.end && rule.end <= rule.start && (
                  <span className="py-2 text-muted-foreground">
                    {t(rule.end === rule.start ? "full" : "overnight")}
                  </span>
                )}
              </div>
              <fieldset className="space-y-3">
                <legend className="font-medium">{t("cameras")}</legend>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={all}
                    onChange={() =>
                      change(index, { cameras: all ? [] : ["*"] })
                    }
                  />
                  {t("all")}
                </label>
                {!all && (
                  <>
                    {Object.keys(config.camera_groups).length > 0 && (
                      <select
                        className="max-w-full rounded-md border bg-background p-2"
                        value=""
                        aria-label={t("group")}
                        onChange={(e) => {
                          const group = config.camera_groups[e.target.value];
                          if (group)
                            change(index, {
                              cameras: [
                                ...new Set([
                                  ...rule.cameras,
                                  ...group.cameras.filter((id) =>
                                    cameras.includes(id),
                                  ),
                                ]),
                              ],
                            });
                        }}
                      >
                        <option disabled value="">
                          {t("group")}
                        </option>
                        {Object.keys(config.camera_groups).map((name) => (
                          <option key={name} value={name}>
                            {name}
                          </option>
                        ))}
                      </select>
                    )}
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {Array.from(new Set([...cameras, ...rule.cameras])).map(
                        (id) => (
                          <label
                            key={id}
                            className="flex items-center gap-2 break-all"
                          >
                            <input
                              type="checkbox"
                              checked={rule.cameras.includes(id)}
                              onChange={() =>
                                change(index, {
                                  cameras: toggle(rule.cameras, id),
                                })
                              }
                            />
                            {resolveCameraName(config, id)}
                          </label>
                        ),
                      )}
                    </div>
                  </>
                )}
              </fieldset>
            </section>
          );
        })}
        <Button
          onClick={() =>
            setDraft([
              ...rules,
              {
                enabled: true,
                cameras: guard ? ["*"] : [],
                days: week,
                start: "20:00",
                end: "08:00",
              },
            ])
          }
        >
          + {t("add")}
        </Button>
        {dirty && (
          <div className="sticky bottom-0 flex flex-wrap items-center gap-2 border-t bg-background py-3">
            {invalid && (
              <span className="mr-auto text-danger">{t("invalid")}</span>
            )}
            <Button
              variant="select"
              disabled={invalid || saving}
              onClick={save}
            >
              {t("save")}
            </Button>
            <Button onClick={reset}>{t("cancel")}</Button>
          </div>
        )}
      </fieldset>
    </div>
  );
}
