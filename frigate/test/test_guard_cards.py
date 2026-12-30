import unittest
from datetime import datetime
from types import SimpleNamespace

from frigate.detection_schedule import DetectionWindow, GuardCards, guard_card_status


class TestGuardCards(unittest.TestCase):
    def setUp(self):
        self.settings = GuardCards(
            enabled=True,
            away_cameras=["door", "private"],
            periods=[
                DetectionWindow(cameras=["*"], days=[6], start="20:00", end="08:00")
            ],
        )
        self.allowed = ["door", "yard", "off"]
        self.config = SimpleNamespace(
            guard_cards=self.settings,
            cameras={
                name: SimpleNamespace(
                    enabled=True, detect=SimpleNamespace(enabled=name != "off")
                )
                for name in self.allowed + ["private"]
            },
        )

    def status(self, hour):
        return guard_card_status(self.config, self.allowed, datetime(2026, 1, 5, hour))

    def test_only_away_selection_by_day(self):
        state = self.status(8)
        self.assertEqual(state["starts"], {})
        self.assertEqual(state["away"], ["door"])
        self.assertFalse(self.config.cameras["off"].detect.enabled)

    def test_night_includes_only_allowed_detecting_cameras(self):
        start = datetime(2026, 1, 4, 20).timestamp()
        self.assertEqual(self.status(7)["starts"], {"door": start, "yard": start})
        self.settings.periods[0].cameras = ["yard", "private"]
        self.assertEqual(self.status(7)["starts"], {"yard": start})

    def test_disabled_restores_dashboard(self):
        self.settings.enabled = False
        self.assertEqual(self.status(7), {"enabled": False})

    def test_empty_selection_is_never_all(self):
        self.settings.away_cameras = []
        self.assertEqual(self.status(10)["away"], [])
