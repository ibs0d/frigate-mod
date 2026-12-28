"""Weekly camera detection windows, evaluated in the configured wall clock."""

import logging
import threading
from datetime import datetime
from multiprocessing.synchronize import Event as MpEvent
from typing import TYPE_CHECKING, Annotated
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ConfigDict, Field

from frigate.const import REPLAY_CAMERA_PREFIX

if TYPE_CHECKING:
    from frigate.comms.dispatcher import Dispatcher
    from frigate.config import FrigateConfig

logger = logging.getLogger(__name__)

ClockTime = Annotated[str, Field(pattern=r"^(?:[01][0-9]|2[0-3]):[0-5][0-9]$")]
Weekday = Annotated[int, Field(strict=True, ge=0, le=6)]


class DetectionWindow(BaseModel):
    model_config = ConfigDict(extra="forbid")

    enabled: bool = True
    cameras: list[Annotated[str, Field(min_length=1)]] = Field(min_length=1)
    days: list[Weekday] = Field(min_length=1)
    start: ClockTime
    end: ClockTime

    def contains(self, day: int, clock: str) -> bool:
        """Days identify the start of the window. Equal times mean 24 hours."""
        if self.start < self.end:
            return day in self.days and self.start <= clock < self.end
        return (day in self.days and clock >= self.start) or (
            (day - 1) % 7 in self.days and clock < self.end
        )


def scheduled_states(
    config: "FrigateConfig", now: datetime | None = None
) -> dict[str, bool]:
    """Union all enabled windows. Omitted cameras remain under manual control."""
    if not config.detection_schedule:
        return {}
    if now is None:
        zone = config.ui.timezone
        now = datetime.now(ZoneInfo(zone) if zone else None)
    states: dict[str, bool] = {}
    clock = now.strftime("%H:%M")
    for window in config.detection_schedule:
        if not window.enabled:
            continue
        active = window.contains(now.weekday(), clock)
        names = list(config.cameras) if "*" in window.cameras else window.cameras
        for name in names:
            if name in config.cameras and not name.startswith(REPLAY_CAMERA_PREFIX):
                states[name] = active or states.get(name, False)
    return states


class DetectionScheduler(threading.Thread):
    """Apply schedule transitions without persisting them as manual overrides."""

    def __init__(self, dispatcher: "Dispatcher", stop_event: MpEvent) -> None:
        super().__init__(name="detection_scheduler")
        self.dispatcher = dispatcher
        self.stop_event = stop_event
        self.previous: dict[str, bool] = {}
        self.config: FrigateConfig | None = None

    def update(self, now: datetime | None = None) -> None:
        config = self.dispatcher.config
        states = scheduled_states(config, now)
        # A live config save replaces the entire config object and restores
        # manual values from disk. Reapply rules and release removed cameras
        # back to those restored values, even if the clock has not advanced.
        targets = states.copy()
        if config is not self.config:
            for name in self.previous.keys() - states.keys():
                if name in config.cameras:
                    targets[name] = config.cameras[name].detect.enabled
        for name, enabled in targets.items():
            if config is self.config and self.previous.get(name) == enabled:
                continue
            self.dispatcher.apply_scheduled_detection(name, enabled)
        self.previous = states
        self.config = config

    def run(self) -> None:
        while not self.stop_event.wait(1):
            try:
                self.update()
            except Exception:
                logger.exception("Failed to apply detection schedule")
