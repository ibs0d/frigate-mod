"""Object filter changes must not interrupt frame processing."""

import unittest
from unittest.mock import Mock

from frigate.config import FilterConfig
from frigate.config.camera.objects import ObjectConfig
from frigate.track.tracked_object import TrackedObject


class TestTrackedObjectReload(unittest.TestCase):
    def setUp(self):
        self.camera = Mock(name="yard", zones={})
        self.camera.detect.stationary.threshold = 50
        self.camera.detect.width = self.camera.detect.height = None
        self.camera.objects = ObjectConfig(
            track=["bird"], filters={"bird": FilterConfig(threshold=0.95)}
        )
        self.frame = {
            "id": "1",
            "label": "bird",
            "start_time": 1,
            "frame_time": 1,
            "score": 0.9,
            "box": (0, 0, 10, 10),
            "centroid": (5, 5),
            "region": (0, 0, 20, 20),
            "area": 100,
            "ratio": 1,
            "motionless_count": 0,
            "position_changes": 1,
            "attributes": [],
        }
        self.camera.review.alerts.labels = []
        self.camera.review.detections.labels = []
        self.camera.review.detections.required_zones = []
        self.obj = TrackedObject(
            Mock(attributes_map={}),
            self.camera,
            Mock(),
            {},
            dict(self.frame, score_history=[0.9]),
        )

    def advance(self, timestamp):
        self.obj.update(timestamp, dict(self.frame, frame_time=timestamp), False)
        self.assertEqual(self.obj.obj_data["frame_time"], timestamp)

    def test_pending_object_after_removal(self):
        self.advance(2)
        self.assertTrue(self.obj.false_positive)
        self.camera.objects = ObjectConfig(track=["person"])
        self.advance(3)
        self.assertTrue(self.obj.false_positive)

    def test_tracked_label_without_explicit_filter(self):
        self.camera.objects = ObjectConfig(track=["bird"])
        self.advance(2)
        self.assertFalse(self.obj.false_positive)
        self.camera.objects = ObjectConfig(track=["person"])
        self.advance(3)
        self.assertFalse(self.obj.false_positive)

    def test_missing_filter_does_not_confirm_low_score(self):
        self.camera.objects = ObjectConfig(track=["bird"])
        self.frame["score"] = 0.1
        self.obj.score_history = [0.1]
        self.advance(2)
        self.assertTrue(self.obj.false_positive)
