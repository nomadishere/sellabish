#!/usr/bin/env python3
"""Wait for the single approved Talk to Tina release check and use the exact runner."""

import argparse
import json
from pathlib import Path
import re
import subprocess
import sys
import time

STATUS_RPC = "gm_tina_voice_release_check_worker_status"
PHASES = {"waiting": "execute", "awaiting_verification": "verify"}
TRANSIENT = {"claimed", "running", "verifying"}
TERMINAL = {"verified", "failed", "stopped", "verification_blocked", "execution_retry_blocked"}


def read_target(value):
    if value is None:
        return None
    states = PHASES.keys() | TRANSIENT | TERMINAL
    if not isinstance(value, dict):
        raise RuntimeError("Invalid exact release check receipt.")
    state = value.get("state")
    fields = {"assignment_id", "state"}
    if state == "waiting":
        fields.add("resume_retries")
    if set(value) != fields:
        raise RuntimeError("Invalid exact release check receipt.")
    assignment_id = value["assignment_id"]
    if (not isinstance(assignment_id, str) or not re.fullmatch(r"[1-9][0-9]{0,18}", assignment_id)
            or int(assignment_id) > 2**63 - 1 or not isinstance(state, str) or state not in states):
        raise RuntimeError("Invalid exact release check state or assignment ID.")
    generation = value.get("resume_retries")
    if state == "waiting" and (type(generation) is not int or generation not in (0, 1)):
        raise RuntimeError("Invalid exact release check retry generation.")
    return assignment_id, state, generation


def run_phase(runner, dispatcher_dir, phase, assignment_id):
    completed = subprocess.run(
        [sys.executable, "-B", str(runner), "--dispatcher-dir", str(dispatcher_dir), phase, assignment_id],
        capture_output=True, text=True, check=False,
    )
    if completed.returncode:
        if not completed.stdout.strip() and completed.stderr.strip() == "BlockingIOError in exact dispatcher operation.":
            return False
        raise RuntimeError("Exact runner failed. Reconcile that assignment before retrying.")
    first_line = completed.stdout.partition("\n")[0]
    try:
        data = json.loads(first_line)
    except ValueError:
        raise RuntimeError("Exact runner returned no valid claim receipt.") from None
    if (not isinstance(data, dict) or type(data.get("assignment_id")) is not int
            or data["assignment_id"] != int(assignment_id) or type(data.get("claimed")) is not bool
            or (data["claimed"] and data.get("phase") != phase)):
        raise RuntimeError("Exact runner returned a different assignment receipt.")
    return data["claimed"]


def listen(read, operate, *, seconds, interval, now=time.monotonic, sleep=time.sleep):
    deadline = now() + seconds
    assignment_id = None
    last_state = None
    claimed_phases = set()
    latest_execute_generation = 0
    recorded_execution = False
    while now() < deadline:
        target = read_target(read())
        if target is None:
            if assignment_id is not None:
                return {"assignment_id": assignment_id, "state": "target_unavailable"}
        else:
            current_id, last_state, generation = target
            if assignment_id is None:
                assignment_id = current_id
            elif assignment_id != current_id:
                return {"assignment_id": assignment_id, "state": "target_changed"}
            if last_state in TERMINAL:
                return {"assignment_id": assignment_id, "state": last_state}
            if last_state in {"running", "awaiting_verification", "verifying"}:
                recorded_execution = True
            phase = PHASES.get(last_state)
            if phase == "execute":
                if recorded_execution or generation < latest_execute_generation:
                    return {"assignment_id": assignment_id, "state": "execution_retry_blocked"}
                latest_execute_generation = generation
            claim = (phase, generation)
            if phase and claim not in claimed_phases and now() < deadline:
                # Recheck the token-gated projection before invoking an existing
                # exact claim, including when the dispatcher was previously busy.
                confirmed = read_target(read())
                if confirmed is None:
                    return {"assignment_id": assignment_id, "state": "target_unavailable"}
                if confirmed[0] != assignment_id:
                    return {"assignment_id": assignment_id, "state": "target_changed"}
                if confirmed == target and now() < deadline and operate(phase, assignment_id):
                    claimed_phases.add(claim)
        remaining = deadline - now()
        if remaining > 0:
            sleep(min(interval, remaining))
    if assignment_id is None:
        return {"state": "no_matching_owner_request"}
    return {"assignment_id": assignment_id, "state": "deadline_reached", "last_state": last_state}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dispatcher-dir", required=True, type=Path)
    parser.add_argument("--exact-runner", required=True, type=Path)
    parser.add_argument("--wait-seconds", default=14400, type=int)
    parser.add_argument("--poll-seconds", default=10, type=int)
    args = parser.parse_args()
    if not 1 <= args.wait_seconds <= 43200 or not 2 <= args.poll_seconds <= 120:
        parser.error("Wait must be 1–43200 seconds and polling 2–120 seconds.")
    dispatcher = args.dispatcher_dir.resolve()
    runner = args.exact_runner.resolve()
    if not (dispatcher / "worker.py").is_file() or runner.name != "tina_run_exact_assignment.py" or not runner.is_file():
        parser.error("Supply the existing dispatcher folder and exact assignment runner.")
    sys.path.insert(0, str(dispatcher))
    from worker import rpc
    print(json.dumps({"state": "listening_for_exact_owner_request", "wait_seconds": args.wait_seconds}), flush=True)
    receipt = listen(
        lambda: rpc("read", endpoint=STATUS_RPC),
        lambda phase, assignment_id: run_phase(runner, dispatcher, phase, assignment_id),
        seconds=args.wait_seconds, interval=args.poll_seconds,
    )
    print(json.dumps(receipt), flush=True)


if __name__ == "__main__":
    try:
        main()
    except (OSError, RuntimeError, ValueError) as error:
        print(type(error).__name__ + " in the exact voice release listener.", file=sys.stderr)
        sys.exit(1)
