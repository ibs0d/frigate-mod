"""Tests that watchdogs are not fooled by wall clock steps, such as an NTP sync at boot."""

import time
import unittest
from unittest.mock import MagicMock, patch

from frigate.stats.util import _monotonic_to_wall
from frigate.watchdog import FrigateWatchdog


class TestDetectorWatchdogClock(unittest.TestCase):
    def test_restart_depends_on_elapsed_inference_time(self):
        for elapsed, stuck in [(1, False), (10, False), (11, True)]:
            with self.subTest(elapsed=elapsed):
                detector = MagicMock()
                detector.detection_start.value = 100.0
                detector.detect_process.is_alive.return_value = True
                stop = MagicMock()
                stop.wait.side_effect = [False, True]
                watchdog = FrigateWatchdog({"coral": detector}, stop)

                with patch("frigate.watchdog.time") as clock:
                    clock.monotonic.return_value = 100.0 + elapsed
                    clock.time.return_value = 1730000000.0
                    watchdog.run()

                self.assertEqual(detector.start_or_restart.call_count, int(stuck))


class TestDetectionStartStats(unittest.TestCase):
    def test_idle_detector_reports_zero(self):
        self.assertEqual(_monotonic_to_wall(0.0), 0.0)

    def test_running_inference_reports_wall_clock_start(self):
        start = _monotonic_to_wall(time.monotonic() - 5)
        self.assertAlmostEqual(start, time.time() - 5, delta=0.5)
