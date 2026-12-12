#!/usr/bin/env python3
"""Spend meter math for the Wave 5 capped box test. Offline only: no network, no credentials.

Usage examples:
  python3 budget_math.py meter --start-credit 9.00 --run-start 2026-12-12T10:00 --now 2026-12-12T10:35
  python3 budget_math.py meter --start-credit 9.00 --run-start 2026-12-12T10:00 --now 2026-12-12T10:35 --current-credit 8.67
  python3 budget_math.py proven --t1 10:40 --c1 8.55 --t2 10:43 --c2 8.55
  python3 budget_math.py selftest
Times are local ISO (YYYY-MM-DDTHH:MM[:SS]) or HH:MM (today). Use one clock for everything.
"""
import argparse, sys
from datetime import datetime, timedelta

RUN_RATE = 0.562      # $/hr running (1x RTX 4090, instance 65373985)
STOP_RATE = 0.028     # $/hr stopped
CAP = 2.00            # max spend for the whole test
CHECK_MIN = 5         # billing check interval while running
LAG_MIN = 3           # allowance for the stop click + page to confirm
PROOF_GAP_MIN = 3     # 'stop means proven': two reads at least this far apart

def pt(s):
    s = s.strip()
    if "T" in s:
        return datetime.fromisoformat(s)
    h, m = s.split(":")[:2]
    return datetime.now().replace(hour=int(h), minute=int(m), second=0, microsecond=0)

def money(x):
    return f"${x:,.2f}"

def meter(a):
    run_start, now = pt(a.run_start), pt(a.now)
    if now < run_start:
        sys.exit("ERROR: now is before run start")
    run_end = pt(a.stop_time) if a.stop_time else None
    run_stop = min(now, run_end) if run_end else now
    run_h = (run_stop - run_start).total_seconds() / 3600
    stop_h = ((now - run_end).total_seconds() / 3600) if run_end and now > run_end else 0.0
    run_cost = run_h * a.rate
    stop_cost = stop_h * a.stopped_rate
    spent = run_cost + stop_cost
    floor = a.start_credit - a.cap                     # stop when credit <= floor
    headroom = a.cap - spent
    print(f"start credit            {money(a.start_credit)}")
    print(f"credit floor (hard)     {money(floor)}   (cap {money(a.cap)})")
    print(f"running time            {run_h*60:.1f} min at {a.rate}/hr = {money(run_cost)}")
    if stop_h:
        print(f"stopped time            {stop_h*60:.1f} min at {a.stopped_rate}/hr = {money(stop_cost)}")
    print(f"ELAPSED COST (math)     {money(spent)}")
    print(f"expected credit now     {money(a.start_credit - spent)}")
    print(f"HEADROOM left           {money(headroom)}")
    if a.current_credit is not None:
        real = a.start_credit - a.current_credit
        print(f"billing page credit     {money(a.current_credit)}  -> real spend {money(real)}")
        if real > spent + 0.10:
            print("WARNING: billing shows MORE spend than math (>$0.10). Stop now and tell Woz.")
        if a.current_credit <= floor + 1e-9:
            print("STOP NOW: credit at or below floor.")
        headroom = min(headroom, a.cap - real)
        print(f"HEADROOM (worst of both) {money(headroom)}")
    if run_end is None:
        # time at which spend would hit the cap, then back off for check interval + stop lag
        spent_if_running_now = spent
        mins_to_cap = max(0.0, (a.cap - spent_if_running_now) / a.rate * 60)
        cap_time = now + timedelta(minutes=mins_to_cap)
        margin = a.check_min + a.lag_min
        latest = cap_time - timedelta(minutes=margin)
        print(f"time spend hits cap     {cap_time:%H:%M:%S}  ({mins_to_cap:.1f} min from now)")
        print(f"LATEST SAFE STOP TIME   {latest:%H:%M:%S}  (cap time minus {a.check_min} min check + {a.lag_min} min stop lag)")
        if latest <= now:
            print("STOP NOW: no safe time left.")
        elif headroom <= 0:
            print("STOP NOW: cap reached.")
    else:
        print("box already stopped; remaining cost is the stopped rate only.")

def proven(a):
    t1, t2 = pt(a.t1), pt(a.t2)
    gap = (t2 - t1).total_seconds() / 60
    flat = abs(a.c1 - a.c2) < 0.005
    ok_gap = gap >= PROOF_GAP_MIN - 1e-9
    print(f"reads {a.c1:.2f} at {t1:%H:%M}, {a.c2:.2f} at {t2:%H:%M}; gap {gap:.1f} min; flat={flat}")
    if flat and ok_gap:
        print("STOP PROVEN (credit flat twice, >=3 min apart). Still confirm the instances page shows Stopped.")
        return 0
    if not ok_gap:
        print("NOT PROVEN: reads less than 3 minutes apart. Wait and read again.")
    elif a.c2 < a.c1:
        print("NOT PROVEN: credit still dropping. Box may still be running. Retry stop, recheck instances page.")
    else:
        print("NOT PROVEN: credit rose (top-up?). Do not count this read. Tell Woz.")
    return 1

def selftest(_=None):
    ns = argparse.Namespace(start_credit=9.00, run_start="2026-12-12T10:00", now="2026-12-12T10:35",
                            rate=RUN_RATE, stopped_rate=STOP_RATE, cap=CAP, check_min=CHECK_MIN,
                            lag_min=LAG_MIN, current_credit=None, stop_time=None)
    print("--- test 1: 35 min in, no billing read"); meter(ns)
    ns.current_credit = 8.66
    print("\n--- test 2: 35 min in, billing page says 8.66"); meter(ns)
    ns.now = "2026-12-12T13:30"; ns.current_credit = None
    print("\n--- test 3: 3h30m in (should be near the end)"); meter(ns)
    ns.now = "2026-12-12T11:00"; ns.stop_time = "2026-12-12T10:40"
    print("\n--- test 4: stopped at 10:40, now 11:00"); meter(ns)
    print("\n--- proof tests")
    for t1, c1, t2, c2 in [("10:40", 8.55, "10:43", 8.55), ("10:40", 8.55, "10:42", 8.55), ("10:40", 8.55, "10:43", 8.50)]:
        proven(argparse.Namespace(t1=t1, c1=c1, t2=t2, c2=c2)); print()
    # assertions
    ns = argparse.Namespace(start_credit=9.00, run_start="2026-12-12T10:00", now="2026-12-12T10:00",
                            rate=RUN_RATE, stopped_rate=STOP_RATE, cap=CAP, check_min=5, lag_min=3,
                            current_credit=None, stop_time=None)
    full_cap_min = CAP / RUN_RATE * 60
    assert abs(full_cap_min - 213.5) < 0.1, full_cap_min
    print(f"assert ok: $2.00 at $0.562/hr = {full_cap_min:.1f} min of running")

def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    m = sub.add_parser("meter")
    m.add_argument("--start-credit", type=float, required=True, help="credit read from billing page before start")
    m.add_argument("--run-start", required=True, help="time the box started running")
    m.add_argument("--now", required=True)
    m.add_argument("--rate", type=float, default=RUN_RATE)
    m.add_argument("--stopped-rate", type=float, default=STOP_RATE)
    m.add_argument("--cap", type=float, default=CAP)
    m.add_argument("--check-min", type=int, default=CHECK_MIN)
    m.add_argument("--lag-min", type=int, default=LAG_MIN)
    m.add_argument("--current-credit", type=float, help="credit just read from the billing page")
    m.add_argument("--stop-time", help="time you clicked stop (if stopped)")
    m.set_defaults(fn=meter)
    q = sub.add_parser("proven")
    q.add_argument("--t1", required=True); q.add_argument("--c1", type=float, required=True)
    q.add_argument("--t2", required=True); q.add_argument("--c2", type=float, required=True)
    q.set_defaults(fn=proven)
    s = sub.add_parser("selftest"); s.set_defaults(fn=selftest)
    a = p.parse_args()
    sys.exit(a.fn(a) or 0)

if __name__ == "__main__":
    main()
