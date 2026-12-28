"""Tests for weekly detection scheduling."""

import unittest
from datetime import datetime
from unittest.mock import Mock, call, patch
from zoneinfo import ZoneInfo

from pydantic import ValidationError

from frigate.detection_schedule import (
    DetectionScheduler,
    DetectionWindow,
    scheduled_states,
)


class TestDetectionSchedule(unittest.TestCase):
    def setUp(self) -> None:
        self.window = DetectionWindow(
            cameras=["gate"], days=[6], start="22:00", end="06:00"
        )
        self.config = Mock()
        self.config.cameras = {"gate": Mock(), "yard": Mock(), "_replay_gate": Mock()}
        self.config.detection_schedule = [self.window]

    def test_week_boundary_and_exclusive_end(self) -> None:
        self.assertFalse(self.window.contains(6, "21:59"))
        self.assertTrue(self.window.contains(6, "22:00"))
        self.assertTrue(self.window.contains(0, "05:59"))
        self.assertFalse(self.window.contains(0, "06:00"))
        self.assertFalse(self.window.contains(0, "22:00"))

    def test_full_day(self) -> None:
        self.window.end = self.window.start
        self.assertTrue(self.window.contains(6, "22:00"))
        self.assertTrue(self.window.contains(0, "21:59"))
        self.assertFalse(self.window.contains(0, "22:00"))

    def test_union_and_wildcard(self) -> None:
        self.config.detection_schedule.append(
            DetectionWindow(cameras=["*"], days=[0], start="05:00", end="07:00")
        )
        for hour, gate, yard in [
            (4, True, False),
            (5, True, True),
            (6, True, True),
            (7, False, False),
        ]:
            self.assertEqual(
                scheduled_states(self.config, datetime(2026, 1, 5, hour)),
                {"gate": gate, "yard": yard},
            )

    def test_disabled_window_and_unknown_camera_leave_cameras_alone(self) -> None:
        self.window.enabled = False
        self.assertEqual(scheduled_states(self.config, datetime(2026, 1, 5)), {})
        self.window.enabled = True
        self.window.cameras = ["removed"]
        self.assertEqual(scheduled_states(self.config, datetime(2026, 1, 5)), {})

    def test_invalid_fields(self) -> None:
        for field, value in [
            ("start", "24:00"),
            ("end", "12:60"),
            ("days", [7]),
            ("days", []),
            ("cameras", []),
        ]:
            with self.subTest(field=field), self.assertRaises(ValidationError):
                DetectionWindow.model_validate(
                    self.window.model_dump() | {field: value}
                )

    @patch("frigate.detection_schedule.datetime")
    def test_timezone(self, clock: Mock) -> None:
        clock.now.return_value = datetime(2026, 1, 5)
        self.config.ui.timezone = "Europe/Berlin"
        self.assertEqual(scheduled_states(self.config), {"gate": True})
        clock.now.assert_called_once_with(ZoneInfo("Europe/Berlin"))
        self.config.ui.timezone = None
        scheduled_states(self.config)
        clock.now.assert_called_with(None)

    def test_transitions_and_live_removal(self) -> None:
        dispatcher = Mock(config=self.config)
        scheduler = DetectionScheduler(dispatcher, Mock())
        for hour in [4, 5, 6, 7]:
            scheduler.update(datetime(2026, 1, 5, hour))
        dispatcher.config = Mock(detection_schedule=[], cameras={"gate": Mock()})
        dispatcher.config.cameras["gate"].detect.enabled = True
        scheduler.update(datetime(2026, 1, 5, 7))
        self.assertEqual(
            dispatcher.apply_scheduled_detection.call_args_list,
            [call("gate", True), call("gate", False), call("gate", True)],
        )
