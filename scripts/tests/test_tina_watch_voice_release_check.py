import importlib.util
from pathlib import Path
import unittest
from unittest.mock import patch


def load_listener():
    path = Path(__file__).resolve().parents[1] / "tina_watch_voice_release_check.py"
    spec = importlib.util.spec_from_file_location("tina_watch_voice_release_check", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


listener = load_listener()


def row(state, assignment_id="13", generation=0):
    value = {"state": state, "assignment_id": assignment_id}
    if state == "waiting":
        value["resume_retries"] = generation
    return value


class ReleaseListenerTests(unittest.TestCase):
    def simulate(self, values, claim=True, seconds=20):
        clock = [0]
        phases = []
        pending = iter(values)

        def read():
            return next(pending)

        def operate(phase, assignment_id):
            phases.append((phase, assignment_id))
            return claim

        state = listener.listen(
            read, operate, seconds=seconds, interval=2, now=lambda: clock[0],
            sleep=lambda seconds: clock.__setitem__(0, clock[0] + seconds),
        )
        return state, phases

    def test_no_match_does_not_call_any_worker(self):
        state, actions = self.simulate([None, None], seconds=4)
        self.assertEqual(state, {"state": "no_matching_owner_request"})
        self.assertEqual(actions, [])

    def test_exact_two_phases_no_redelivery(self):
        states = [None, row("waiting"), row("waiting"), row("waiting"), row("running"),
                  row("awaiting_verification"), row("awaiting_verification"),
                  row("awaiting_verification"), row("verifying"), row("verified")]
        state, actions = self.simulate(states)
        self.assertEqual(state, row("verified"))
        self.assertEqual(actions, [("execute", "13"), ("verify", "13")])

    def test_different_or_unavailable_during_confirmation(self):
        for confirmed, expected in ((None, "target_unavailable"), (row("waiting", "91"), "target_changed")):
            state, actions = self.simulate([row("waiting"), confirmed])
            self.assertEqual(state, row(expected))
            self.assertEqual(actions, [])

    def test_busy_exact_runner_can_recheck_without_broad_poll(self):
        state, actions = self.simulate([row("waiting")] * 4, claim=False, seconds=4)
        self.assertEqual(state, {"assignment_id": "13", "state": "deadline_reached", "last_state": "waiting"})
        self.assertEqual(actions, [("execute", "13"), ("execute", "13")])

    def test_one_pre_start_retry_uses_same_id_and_next_generation(self):
        first = row("waiting")
        retry = row("waiting", generation=1)
        states = [first, first, retry, retry, retry, row("running"),
                  row("awaiting_verification"), row("awaiting_verification"), row("verified")]
        state, actions = self.simulate(states)
        self.assertEqual(state, row("verified"))
        self.assertEqual(actions, [("execute", "13"), ("execute", "13"), ("verify", "13")])

    def test_recorded_turn_and_generation_regression_never_replay(self):
        blocked = row("execution_retry_blocked")
        state, actions = self.simulate([row("waiting"), row("waiting"), blocked])
        self.assertEqual(state, blocked)
        self.assertEqual(actions, [("execute", "13")])
        retry = row("waiting", generation=1)
        state, actions = self.simulate([row("running"), retry])
        self.assertEqual(state, blocked)
        self.assertEqual(actions, [])
        state, actions = self.simulate([retry, retry, row("waiting")])
        self.assertEqual(state, blocked)
        self.assertEqual(actions, [("execute", "13")])

    def test_executor_receives_only_the_pinned_assignment(self):
        command = listener.subprocess.CompletedProcess(
            [], 0, '{"assignment_id":13,"claimed":true,"phase":"execute"}\n', "",
        )
        with patch.object(listener.subprocess, "run", return_value=command) as run:
            self.assertTrue(listener.run_phase("/fixture/tina_run_exact_assignment.py", "/fixture/dispatcher", "execute", "13"))
            self.assertEqual(run.call_args.args[0][-4:], ["--dispatcher-dir", "/fixture/dispatcher", "execute", "13"])
        command = listener.subprocess.CompletedProcess([], 0, '{"assignment_id":91,"claimed":true,"phase":"execute"}', "")
        with patch.object(listener.subprocess, "run", return_value=command):
            with self.assertRaisesRegex(RuntimeError, "different assignment"):
                listener.run_phase("/fixture/tina_run_exact_assignment.py", "/fixture/dispatcher", "execute", "13")

    def test_malformed_projection_fails_before_work(self):
        for data in ({"state": "waiting", "assignment_id": 13},
                     {"state": "all", "assignment_id": "13"},
                     {"state": "waiting", "assignment_id": "9223372036854775808"},
                     {"state": "waiting", "assignment_id": "13", "scope": "Leak"},
                     row("waiting", generation=True), row("waiting", generation=2)):
            with self.assertRaises(RuntimeError):
                listener.read_target(data)


if __name__ == "__main__":
    unittest.main()
