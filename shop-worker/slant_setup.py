#!/usr/bin/env python3
"""Look up the Slant 3D IDs the shop worker needs, and what one Flower Grid costs you.

    python3 slant_setup.py

Asks for your Slant API key (it is not saved or printed), then lists:
  - your platforms           -> SLANT_PLATFORM_ID  (creates "noahtaylor.co" if you have none)
  - your uploaded STL files  -> SLANT_FILE_ID
  - white filaments          -> SLANT_FILAMENT_ID
  - the print cost of the Flower Grid file, so you can set PRICE_CENTS with a margin
"""
import getpass
import json
import os
import sys
import urllib.error
import urllib.request

API = "https://slant3dapi.com/v2/api"


def call(key, method, path, body=None):
    req = urllib.request.Request(
        API + path,
        method=method,
        data=json.dumps(body).encode() if body is not None else None,
        headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        msg = e.read().decode(errors="replace")[:300]
        sys.exit(f"Slant {method} {path} failed ({e.code}): {msg}")


def pick(label, rows, show):
    print(f"\n{label}")
    if not rows:
        print("  (none)")
        return None
    for i, r in enumerate(rows, 1):
        print(f"  {i}. {show(r)}")
    if len(rows) == 1:
        return rows[0]
    choice = input(f"  Which one? [1-{len(rows)}, blank to skip] ").strip()
    return rows[int(choice) - 1] if choice.isdigit() and 1 <= int(choice) <= len(rows) else None


def main():
    key = os.environ.get("SLANT_API_KEY") or getpass.getpass("Slant API key (sl-...): ").strip()

    platforms = call(key, "GET", "/platforms").get("data") or []
    if not platforms and input("\nNo platforms yet. Create one for noahtaylor.co? [y/N] ").lower() == "y":
        created = call(key, "POST", "/platforms", {"name": "noahtaylor.co", "url": "https://noahtaylor.co"})
        platforms = [created["data"]]
    platform = pick("Platforms", platforms, lambda p: f"{p['name']}  {p['id']}")

    files = call(key, "GET", "/files?limit=100").get("data") or []
    stl = pick("STL files", files, lambda f: f"{f['name']}  {f['publicFileServiceId']}")

    fils = call(key, "GET", "/filaments?color=white").get("data") or []
    fils = [f for f in fils if f.get("available", True)]
    fil = pick("White filaments", fils, lambda f: f"{f['name']} ({f['profile']}, {f['color']})  {f['publicId']}")

    if stl:
        body = {"options": {"filamentId": fil["publicId"]}} if fil else {}
        est = call(key, "POST", f"/files/{stl['publicFileServiceId']}/estimate", body).get("data") or {}
        print(f"\nPrint cost for one {stl['name']}: ${est.get('total', 0):.2f}"
              f"  (print time about {est.get('estimatedPrintTime', '?')})")
        print("Slant also charges shipping per order; set SHIPPING_CENTS to cover it.")

    print("\nPaste these into the Cloudflare worker's variables:")
    print(f"  SLANT_PLATFORM_ID = {platform['id'] if platform else '<missing>'}")
    print(f"  SLANT_FILE_ID     = {stl['publicFileServiceId'] if stl else '<missing>'}")
    print(f"  SLANT_FILAMENT_ID = {fil['publicId'] if fil else '(blank = Slant default, PLA black)'}")


if __name__ == "__main__":
    main()
