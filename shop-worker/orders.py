#!/usr/bin/env python3
"""List Flower Grid orders on Slant 3D and where each one is in production.

    python3 orders.py            # all recent orders
    python3 orders.py --all      # include the old estimate/test drafts

Asks for your Slant API key (not saved or printed).
Status goes roughly: PAID -> QUEUED -> PRINTING -> ITEMS_ON_SHELF -> POST_PROCESSING
-> AWAITING_SHIPMENT -> SHIPPED -> DELIVERED. DRAFT means never sent to print.
"""
import getpass
import json
import os
import sys
import urllib.error
import urllib.request

API = "https://slant3dapi.com/v2/api"
PLATFORM = "254332f4-efe7-4e2d-af8e-fa1322f33843"


def get(key, path):
    req = urllib.request.Request(API + path, headers={"Authorization": "Bearer " + key})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        sys.exit(f"Slant said {e.code}: {e.read().decode(errors='replace')[:200]}")


def main():
    key = os.environ.get("SLANT_API_KEY") or getpass.getpass("Slant API key (sl-...): ").strip()
    show_all = "--all" in sys.argv
    orders = get(key, f"/orders?platformId={PLATFORM}&limit=100").get("data") or []
    shown = 0
    for o in orders:
        if o["status"] == "DRAFT" and not show_all:
            continue
        shown += 1
        addr = (o.get("customer") or {}).get("details", {}).get("address", {})
        f = o.get("fulfillment") or {}
        tracking = ", ".join(f.get("trackingNumbers") or []) or f.get("trackingNumber") or ""
        print(f"{o['publicId']}  {o['status']:<18} ordered {o['createdAt'][:10]}"
              f"  to {addr.get('name', '?')}, {addr.get('city', '?')} {addr.get('state', '')}"
              f"  (print ${o.get('printingCost')}, ship ${o.get('deliveryCost')})")
        if o.get("arriveByDate"):
            print(f"    arrive by {o['arriveByDate'][:10]}")
        if f:
            print(f"    shipping: {f.get('status', '?')} via {f.get('deliveryMethod', '?')}"
                  + (f"  tracking {tracking}  https://tools.usps.com/go/TrackConfirmAction?tLabels={tracking.split(',')[0]}" if tracking else ""))
    if not shown:
        print("No orders sent to print yet." + ("" if show_all else " (Run with --all to include drafts.)"))


if __name__ == "__main__":
    main()
