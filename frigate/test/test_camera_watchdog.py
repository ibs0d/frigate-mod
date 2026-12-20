"""Tests for stopping camera capture without concurrent reads from FFmpeg."""

import subprocess as sp
import unittest
from unittest.mock import MagicMock, call, patch

from frigate.config.camera.ffmpeg import CameraRoleEnum
from frigate.video.ffmpeg import CameraWatchdog


class TestCameraWatchdogStop(unittest.TestCase):
    def _build_stopping_watchdog(self, capture_reading: bool) -> CameraWatchdog:
        watchdog = CameraWatchdog.__new__(CameraWatchdog)
        watchdog.config = MagicMock()
        watchdog.logger = MagicMock()
        watchdog.ffmpeg_other_processes = []
        watchdog.ffmpeg_detect_process = MagicMock()
        watchdog.capture_thread = MagicMock()
        watchdog.capture_thread.is_alive.return_value = capture_reading
        return watchdog

    def test_live_capture_thread_terminates_without_reading_stdout(self):
        watchdog = self._build_stopping_watchdog(capture_reading=True)
        process = watchdog.ffmpeg_detect_process

        with patch("frigate.video.ffmpeg.stop_ffmpeg") as stop_ffmpeg:
            watchdog.stop_all_ffmpeg()

        process.terminate.assert_called_once()
        process.wait.assert_called_once_with(timeout=30)
        process.kill.assert_not_called()
        process.communicate.assert_not_called()
        stop_ffmpeg.assert_not_called()
        self.assertIsNone(watchdog.ffmpeg_detect_process)

    def test_live_capture_thread_kills_ffmpeg_that_ignores_sigterm(self):
        watchdog = self._build_stopping_watchdog(capture_reading=True)
        process = watchdog.ffmpeg_detect_process
        process.wait.side_effect = [sp.TimeoutExpired("ffmpeg", 30), 0]

        watchdog.stop_all_ffmpeg()

        process.kill.assert_called_once()
        self.assertEqual(process.wait.call_args_list, [call(timeout=30), call()])
        process.communicate.assert_not_called()

    def test_joined_capture_thread_uses_stop_ffmpeg(self):
        watchdog = self._build_stopping_watchdog(capture_reading=False)
        process = watchdog.ffmpeg_detect_process
        watchdog.capture_thread.is_alive.side_effect = [True, False]

        with patch("frigate.video.ffmpeg.stop_ffmpeg") as stop_ffmpeg:
            watchdog.stop_all_ffmpeg()

        stop_ffmpeg.assert_called_once_with(process, watchdog.logger)
        process.terminate.assert_not_called()
        self.assertIsNone(watchdog.ffmpeg_detect_process)


class TestCameraWatchdogStatus(unittest.TestCase):
    def test_recovery_published_immediately_after_record_restart(self):
        watchdog = CameraWatchdog.__new__(CameraWatchdog)
        watchdog.config = MagicMock()
        watchdog.config.name = "entrance"
        watchdog.requestor = MagicMock()
        watchdog.sleeptime = 60
        watchdog._last_record_status = "online"
        watchdog._last_record_status_update_time = 100

        watchdog._send_roles_offline([CameraRoleEnum.record], 101)
        watchdog._send_record_status("online", 102)
        watchdog._send_record_status("online", 103)

        self.assertEqual(
            watchdog.requestor.send_data.call_args_list,
            [
                call("entrance/status/record", "offline"),
                call("entrance/status/record", "online"),
            ],
        )


class TestRecordingHealth(unittest.TestCase):
    def setUp(self):
        self.watchdog = CameraWatchdog.__new__(CameraWatchdog)
        self.watchdog.logger = MagicMock()
        self.watchdog.config = MagicMock()
        self.watchdog.record_enable_time = None
        self.watchdog.record_stale_threshold = 120
        self.watchdog.latest_cache_segment_time = 0
        self.watchdog.latest_valid_segment_time = 0
        self.watchdog._send_record_status = MagicMock()

    def test_first_segment_timeout_and_restart_backoff(self):
        check = self.watchdog._check_recording
        self.assertFalse(check(100, True))
        self.assertFalse(check(219, True))
        self.assertFalse(check(221, False))
        self.watchdog._send_record_status.assert_called_with("offline", 221)
        self.assertTrue(check(222, True))

    def test_new_cache_files_without_valid_segments(self):
        self.watchdog.record_enable_time = 100
        self.watchdog.latest_cache_segment_time = 299
        self.assertTrue(self.watchdog._check_recording(300, True))
        self.watchdog.latest_valid_segment_time = 290
        self.assertFalse(self.watchdog._check_recording(300, True))

    def test_restart_only_the_process_that_records(self):
        for shared in (True, False):
            with (
                self.subTest(shared=shared),
                patch("frigate.video.ffmpeg.time.sleep"),
                patch("frigate.video.ffmpeg.start_or_restart_ffmpeg") as restart,
                patch("frigate.video.ffmpeg.CameraCaptureRunner") as capture,
                patch("frigate.video.ffmpeg.LogPipe"),
            ):
                w = self.watchdog
                w.config.enabled = w.was_enabled = True
                w.config.record.enabled = w.config.record.enabled_in_config = True
                w.was_record_enabled_in_config = True
                w.config.detect.fps = 5
                w.config.ffmpeg_cmds = [{"cmd": ["detect"], "roles": ["detect"]}]
                if shared:
                    w.config.ffmpeg_cmds[0]["roles"].append(CameraRoleEnum.record)
                else:
                    w.config.ffmpeg_cmds.append(
                        {"cmd": ["record"], "roles": [CameraRoleEnum.record]}
                    )
                w.ffmpeg_other_processes = []
                w.frame_shape = (10, 10)
                w.frame_size = 100
                w.frame_index = w.shm_frame_count = w.sleeptime = 0
                w.ffmpeg_pid = w.camera_fps = MagicMock(value=5)
                restart.return_value.pid = 5
                restart.return_value.poll.return_value = None
                w.frame_queue = w.skipped_fps = w.reconnects = w.detection_frame = None
                w.reconnect_timestamps = []
                w.config_subscriber = MagicMock()
                w.segment_subscriber = MagicMock()
                w.segment_subscriber.check_for_update.return_value = (None, None)
                w.logpipe = MagicMock()
                w.stop_event = MagicMock()
                w.stop_event.wait.side_effect = [False, True]
                w.reset_capture_thread = MagicMock()
                w.stop_all_ffmpeg = MagicMock()
                w._send_detect_status = MagicMock()
                capture.return_value.current_frame.value = float("inf")
                with patch("frigate.video.ffmpeg.time.time", return_value=100):
                    w.run()
                self.assertEqual(w.reset_capture_thread.call_count, int(shared))
                self.assertEqual(restart.call_count, 1 if shared else 3)
                if not shared:
                    self.assertEqual(restart.call_args.args[0], ["record"])
