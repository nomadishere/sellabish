# What each test is allowed to cost (one page)

Rate running $0.562/hr = $0.0094/min. Stopped about $0.028/hr. Total cap for the whole Wave 5 test: $2.00 (213 min of running, minus safety margin). Allowances below add up to $1.65, leaving about $0.35 spare for startup lag and billing delay. Test times are an estimate of what the tests need; the dollar allowance is the hard line.

| # | Test | Max minutes running | Max cost | Stop early if |
|---|------|--------------------|----------|---------------|
| 0 | Start and prove it is running (five-minute rule) | 5 | $0.05 | not clearly running at 5 min: stop, recheck |
| 1 | Box health: connect, GPU visible, disk, ports | 10 | $0.10 | any check fails twice |
| 2 | Software setup / load model | 30 | $0.30 | download stalls over 10 min with no progress |
| 3 | Main Wave 5 functional test | 60 | $0.55 | first clear pass or clear fail, whichever comes first |
| 4 | Repeat / second run to confirm the result | 30 | $0.30 | same result as run 1 |
| 5 | Collect outputs and logs off the box | 15 | $0.15 | files copied and checked |
| 6 | Stop and proof (two flat reads 3 min apart) | 6 | $0.06 | proven |
| 7 | Spare for billing lag and surprises | n/a | $0.35 | do not plan on using it |
| | TOTAL planned | about 156 | $1.65 plus $0.35 spare = $2.00 | |

Hard rules for every row
- A test that reaches its dollar allowance stops there, even if unfinished. Stop the box, report, and ask Woz before spending more.
- Whole-test floor: credit <= START CREDIT - 2.00 means stop immediately.
- Time stopped between tests costs about $0.028/hr, about $0.0005 per minute. Prefer stopping the box between tests if the gap is over 15 minutes.
- If any step is not covered by this table, it costs $0 until Woz says yes.
- Destroy is never in any row. It needs Woz's yes.

Note: the test rows are a proposed split, since the exact Wave 5 test list was not given. Adjust rows 1 to 5 to the real tests, keeping the total at or under $1.65 planned.
