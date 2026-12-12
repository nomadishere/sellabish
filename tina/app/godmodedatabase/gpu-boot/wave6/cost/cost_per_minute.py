#!/usr/bin/env python3
"""Dollars per spoken minute. Usage: cost_per_minute.py [--price 0.562] [--rtf 1.0] [--duty 1.0]
rtf = seconds of video per second of compute. duty = fraction of rented time doing work."""
import argparse
def per_min(price_hr, rtf=1.0, duty=1.0):
    return price_hr / 60.0 / (rtf * duty)   # $ per minute of output video
ap = argparse.ArgumentParser()
ap.add_argument("--price", type=float, default=0.562)
ap.add_argument("--rtf", type=float, default=1.0)
ap.add_argument("--duty", type=float, default=1.0)
a = ap.parse_args()
print(f"RTX 4090 @ ${a.price}/hr, rtf={a.rtf}, duty={a.duty}: ${per_min(a.price,a.rtf,a.duty):.4f} per spoken minute")
print("\nSensitivity, 4090 $0.562/hr:")
print(f"{'rtf':>5} {'duty':>5} {'$/min':>8}")
for r in (0.5, 1.0, 2.0):
    for d in (1.0, 0.5, 0.25):
        print(f"{r:>5} {d:>5} {per_min(0.562,r,d):>8.4f}")
print("\nHYPOTHETICAL card prices - NOT QUOTES, illustrative only (rtf/duty from args):")
print(f"{'card (hypothetical)':<24}{'$/hr':>7}{'$/min':>9}")
for n, p in (("Card A (hyp.)", 0.30), ("Card B (hyp.)", 0.80), ("Card C (hyp.)", 1.50), ("Card D (hyp.)", 2.50)):
    print(f"{n:<24}{p:>7.2f}{per_min(p,a.rtf,a.duty):>9.4f}")
