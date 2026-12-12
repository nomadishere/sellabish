# Wave 5 capped box test: spend meter checklist

Box: Vast instance 65373985, 1x RTX 4090. Running $0.562/hr. Stopped about $0.028/hr.
Cap: $2.00 total spend. Hard floor: credit <= START CREDIT - 2.00 means stop now.
Billing: https://cloud.vast.ai/billing/   Instances: https://cloud.vast.ai/instances/
Meter: `python3 -I /tmp/w4/w5/budget_math.py meter --start-credit X --run-start T --now T --current-credit Y`

NEVER click Destroy. Destroy needs Woz's yes. Stop is always allowed.
Use one clock for every time written down (phone or Mac clock, local time).

## A. Before starting (box is OFF)
1. Open billing page. READ: credit balance. WRITE: START CREDIT = ____ (about $9.00, but use what the page says, not this file). WRITE the time.
2. Compute floor = START CREDIT - 2.00. WRITE: FLOOR = ____.
3. Open instances page. READ: instance 65373985 shows Stopped/Exited. If it shows running already, go to section D now.
4. READ the price shown on the instance row. If running rate is not about $0.562/hr, STOP and tell Woz before starting. Rerun the meter with the real rate.
5. Run `budget_math.py meter` with --now equal to --run-start to print the latest safe stop time. WRITE: LATEST SAFE STOP = ____ (about 3h25m after start).
6. Confirm the tests planned fit the table in ALLOWED_COSTS.md. If the plan is bigger, ask Woz first.

## B. Start
7. Click Start on instance 65373985 only. WRITE: START CLICK TIME = ____.
8. Start the five-minute clock now.

## C. While running (every 5 minutes, no skipping)
9. Every 5 min: open billing. READ: credit. WRITE time + credit in the log below.
10. Run the meter with --current-credit. READ: real spend, headroom, latest safe stop time.
11. READ the instances page: status. Is it clearly Running (green, ssh/port info live)?
12. Five-minute rule: if at START CLICK + 5 min the box is NOT clearly running (still Loading, Starting, Created, error, or unclear), go to section D (stop), then recheck billing and instances. Do not wait longer and do not retry start more than once after a proven stop.
13. Stop conditions, any one means go to D immediately:
    - credit <= FLOOR
    - meter says headroom under $0.25 (about 26 min of running left)
    - current time is at or past LATEST SAFE STOP
    - billing spend is more than $0.10 over the math
    - a billing check is missed or late by more than 5 min (stop first, then check)
    - the box is not clearly running at 5 min (step 12)
    - the test's own allowance in ALLOWED_COSTS.md is used up
    - anything unexpected: new charges, other instances, a page asking to pay or destroy

## D. Stop
14. Click Stop (not Destroy) on instance 65373985. WRITE: STOP CLICK TIME = ____.
15. READ instances page: status should change to Stopped/Exited. If not, click Stop once more. If still not after 2 minutes, tell Woz right away with a screenshot.
16. "Stop means proven": READ billing credit (reading 1, time + credit). Wait at least 3 minutes. READ credit again (reading 2).
    Run `budget_math.py proven --t1 .. --c1 .. --t2 .. --c2 ..`.
    PROVEN only if credit is flat across both reads, 3+ minutes apart, and instances page shows Stopped.
    If credit still drops: not proven. Click Stop again, recheck instances, repeat the pair of reads. Tell Woz if it fails twice.
17. Optional second proof 10 to 15 minutes later: credit should drop only about $0.005 (stopped rate). Shown to the cent it may look flat.

## E. Report to Woz (after every run, and at once on any stop condition)
- START CREDIT, FLOOR, and the page times they were read
- Start click time, time the box was clearly running (or "never clearly running at 5 min")
- Which test ran, and what it cost against its allowance
- Last billing reading (time, credit), and real spend versus the meter's math
- Stop click time, the two proof readings (time + credit), instances page status
- Whether any stop condition fired, and which
- Total spend so far against the $2.00 cap, and credit left
- Confirmation: nothing destroyed. Any surprise or doubt stated plainly.
Never write "stopped" or "safe" without the two flat readings.

## Log (fill in)
| time | credit | spend (start - credit) | status on instances page | meter headroom |
|------|--------|------------------------|--------------------------|----------------|
|      |        |                        |                          |                |
