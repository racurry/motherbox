import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

import prune


class PruneTest(unittest.TestCase):
    def test_stopped_time(self):
        cutoff = datetime(2026, 12, 1, tzinfo=timezone.utc)
        state = dict(Status="exited", Running=False, FinishedAt="2026-11-30T23:59:58.123456789Z")
        self.assertTrue(prune.expired(state, cutoff))
        self.assertFalse(prune.expired(state, cutoff - timedelta(days=1)))
        for update in [dict(Status="created"), dict(Running=True), dict(Status="running"),
                       dict(FinishedAt="0001-01-01T00:00:00Z"), dict(FinishedAt="invalid"),
                       dict(FinishedAt="2026-12-01T00:00:00.1Z")]:
            self.assertFalse(prune.expired({**state, **update}, cutoff))

    @patch("prune.docker")
    @patch("prune.SOCKET")
    def test_policy(self, socket, docker):
        socket.is_socket.return_value = False
        prune.prune(True)
        docker.assert_not_called()
        socket.is_socket.return_value = True
        inventory = ["old\nnew", '{"Status":"exited","Running":false,"FinishedAt":"2020-01-01T00:00:00Z"}',
                     '{"Status":"exited","Running":false,"FinishedAt":"2099-01-01T00:00:00Z"}']
        docker.side_effect = inventory
        prune.prune(False)
        self.assertEqual(docker.call_count, 3)
        docker.reset_mock()
        docker.side_effect = inventory[:2] + ["", inventory[2], "", "", ""]
        prune.prune(True)
        self.assertEqual([c.args for c in docker.call_args_list if c.args[1] in ("rm", "prune")], [
            ("container", "rm", "old"),
            ("image", "prune", "--force"),
            ("image", "prune", "--all", "--force", "--filter", "until=720h"),
            ("network", "prune", "--force", "--filter", "until=720h"),
        ])
