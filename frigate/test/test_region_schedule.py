"""Daily region grid refreshes use one offset per camera process."""

import unittest
from datetime import UTC, datetime, timedelta
from queue import Empty
from unittest.mock import MagicMock, patch

from frigate.video.detect import process_frames


class TestRegionSchedule(unittest.TestCase):
    def test_offset_is_reused_on_the_next_day(self):
        base = datetime(2026, 1, 1, 2, tzinfo=UTC)
        camera = MagicMock(name="camera")
        camera.name = "front"
        model = MagicMock(width=320, height=320)
        stop = MagicMock()
        stop.is_set.side_effect = [False] * 4 + [True]
        frames = MagicMock()
        requestor = MagicMock()
        refresh_counts = []

        def empty_frame_queue(*args):
            refresh_counts.append(requestor.send_data.call_count)
            raise Empty

        frames.get.side_effect = empty_frame_queue
        with (
            patch("frigate.video.detect.CameraConfigUpdateSubscriber"),
            patch("frigate.video.detect.random.randrange", return_value=900) as offset,
            patch("frigate.video.detect.get_tomorrow_at_time") as tomorrow,
            patch("frigate.video.detect.datetime") as clock,
        ):
            tomorrow.side_effect = [base + timedelta(days=i) for i in range(3)]
            clock.now.side_effect = [
                base + timedelta(days=day, minutes=minute)
                for day in (0, 1)
                for minute in (10, 20)
            ]
            process_frames(
                requestor,
                frames,
                (720, 1280),
                model,
                camera,
                MagicMock(),
                MagicMock(),
                MagicMock(),
                MagicMock(),
                MagicMock(),
                MagicMock(),
                stop,
                MagicMock(),
                [],
            )
        offset.assert_called_once_with(3600)
        self.assertEqual(refresh_counts, [0, 1, 1, 2])
