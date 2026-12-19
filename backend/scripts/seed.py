"""Standalone seed script for Moor.

Populates sample winter harbour data (settings, categories, sizes, donation
centres, shelters with need thresholds, volunteers, stock batches/boats, and
one sample claim) through the Moor REST API so zero data is hardcoded in the
application itself.

Usage:
    python scripts/seed.py
    python scripts/seed.py --api-url http://127.0.0.1:8000
"""

from __future__ import annotations

import argparse
import sys
import uuid

import httpx


def seed(api_url: str) -> None:
    base = api_url.rstrip("/")
    with httpx.Client(base_url=base, timeout=15.0) as client:
        health = client.get("/api/health")
        health.raise_for_status()

        # 1. Runtime settings (reservation expiry time, harbour name)
        client.put(
            "/api/settings",
            json={
                "harbour_name": "Northhaven Winter Quay",
                "reservation_expiry_seconds": 45,
            },
        ).raise_for_status()

        # 2. Categories
        blankets = client.post(
            "/api/categories",
            json={
                "name": "Wool Blankets",
                "unit": "bales",
                "description": "Heavy thermal wool & fleece winter blankets",
            },
        ).raise_for_status().json()

        jackets = client.post(
            "/api/categories",
            json={
                "name": "Winter Jackets",
                "unit": "coats",
                "description": "Insulated waterproof parkas and winter coats",
            },
        ).raise_for_status().json()

        # 3. Sizes
        sizes: dict[str, dict] = {}
        for idx, (name, label) in enumerate(
            [
                ("S", "Small"),
                ("M", "Medium"),
                ("L", "Large"),
                ("XL", "Extra Large"),
                ("Twin", "Twin / Single Bed"),
            ],
            start=1,
        ):
            sizes[name] = (
                client.post(
                    "/api/sizes",
                    json={"name": name, "label": label, "sort_order": idx},
                )
                .raise_for_status()
                .json()
            )

        # 4. Donation Centres (Docks)
        north_pier = client.post(
            "/api/centres",
            json={
                "name": "North Pier Depot",
                "location": "Harbourfront Warehouse 4",
                "pier_code": "PIER-N1",
                "notes": "Primary sorting dock for outerwear",
            },
        ).raise_for_status().json()

        east_wharf = client.post(
            "/api/centres",
            json={
                "name": "East Wharf Annex",
                "location": "Old Slipway Road",
                "pier_code": "PIER-E2",
                "notes": "Bedding and thermal wool intake",
            },
        ).raise_for_status().json()

        # 5. Shelters (Berths) with configurable need thresholds & current stock
        st_nicholas = client.post(
            "/api/shelters",
            json={
                "name": "St. Nicholas Haven",
                "location": "South Quay Berth 1",
                "berth_code": "BERTH-01",
                "capacity": 85,
                "thresholds": {
                    f"{jackets['id']}::{sizes['L']['id']}": 16,
                    f"{blankets['id']}::{sizes['Twin']['id']}": 24,
                },
                "stock": {
                    f"{jackets['id']}::{sizes['L']['id']}": 4,
                    f"{blankets['id']}::{sizes['Twin']['id']}": 14,
                },
            },
        ).raise_for_status().json()

        lantern_house = client.post(
            "/api/shelters",
            json={
                "name": "Lantern House Quay",
                "location": "South Quay Berth 2",
                "berth_code": "BERTH-02",
                "capacity": 60,
                "thresholds": {
                    f"{jackets['id']}::{sizes['M']['id']}": 12,
                    f"{blankets['id']}::{sizes['Twin']['id']}": 15,
                },
                "stock": {
                    f"{jackets['id']}::{sizes['M']['id']}": 10,
                    f"{blankets['id']}::{sizes['Twin']['id']}": 16,
                },
            },
        ).raise_for_status().json()

        # 6. Volunteers
        maren = client.post(
            "/api/volunteers",
            json={
                "name": "Maren Solberg",
                "call_sign": "SKIFF-04",
                "contact": "maren.solberg@example.org",
                "sns_protocol": "email",
                "subscribe_sns": True,
                "active": True,
            },
        ).raise_for_status().json()

        tomas = client.post(
            "/api/volunteers",
            json={
                "name": "Tomas Lindqvist",
                "call_sign": "BARGE-09",
                "contact": "tomas.lindqvist@example.org",
                "sns_protocol": "email",
                "subscribe_sns": True,
                "active": True,
            },
        ).raise_for_status().json()

        # 7. Stock Batches (Boats docked at collection centres)
        b1 = client.post(
            "/api/batches",
            json={
                "centre_id": north_pier["id"],
                "category_id": jackets["id"],
                "size_id": sizes["L"]["id"],
                "boat_name": "MV Frostbite",
                "item_label": "Waterproof Alpine Parkas",
                "quantity": 12,
            },
        ).raise_for_status().json()

        b2 = client.post(
            "/api/batches",
            json={
                "centre_id": north_pier["id"],
                "category_id": jackets["id"],
                "size_id": sizes["M"]["id"],
                "boat_name": "SS Northwind",
                "item_label": "Fleece-Lined Shells",
                "quantity": 8,
            },
        ).raise_for_status().json()

        b3 = client.post(
            "/api/batches",
            json={
                "centre_id": east_wharf["id"],
                "category_id": blankets["id"],
                "size_id": sizes["Twin"]["id"],
                "boat_name": "Kestrel Barge",
                "item_label": "Heavy Merino Blankets",
                "quantity": 20,
            },
        ).raise_for_status().json()

        # 8. One active moored claim (with idempotency key)
        client.post(
            "/api/claims",
            json={
                "batch_id": b3["id"],
                "shelter_id": st_nicholas["id"],
                "volunteer_id": maren["id"],
                "quantity": 8,
                "idempotency_key": f"seed-claim-{uuid.uuid4()}",
            },
        ).raise_for_status()

        print(
            f"Seeded Moor harbour at {base}: "
            f"2 categories, {len(sizes)} sizes, 2 centres, 2 shelters, "
            f"2 volunteers ({maren['name']}, {tomas['name']}), "
            f"3 boats ({b1['boat_name']}, {b2['boat_name']}, {b3['boat_name']}), "
            f"and 1 initial mooring claim (to {lantern_house['name']} & {st_nicholas['name']})."
        )


def main() -> int:
    parser = argparse.ArgumentParser(description="Seed sample winter harbour data into Moor")
    parser.add_argument(
        "--api-url",
        default="http://127.0.0.1:8000",
        help="Running Moor FastAPI base URL (default: http://127.0.0.1:8000)",
    )
    args = parser.parse_args()
    try:
        seed(args.api_url)
        return 0
    except Exception as exc:
        print(f"Seed failed: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
