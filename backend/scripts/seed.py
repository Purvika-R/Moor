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

        # 2. Supply Types
        blankets = client.post(
            "/api/categories",
            json={
                "name": "Blanket",
                "unit": "blankets",
                "description": "Warm winter blankets for shelter rooms",
            },
        ).raise_for_status().json()

        jackets = client.post(
            "/api/categories",
            json={
                "name": "Jacket",
                "unit": "jackets",
                "description": "Insulated winter jackets",
            },
        ).raise_for_status().json()

        # 3. Sizes
        sizes: dict[str, dict] = {}
        for idx, (name, label) in enumerate(
            [
                ("Adult", "Adult"),
                ("Child", "Child"),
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

        # 4. Donation Centres (Storerooms)
        north_pier = client.post(
            "/api/centres",
            json={
                "name": "North Pier Depot",
                "location": "Warehouse 4",
                "pier_code": "ROOM-N1",
                "notes": "Primary sorting storeroom for jackets",
            },
        ).raise_for_status().json()

        east_wharf = client.post(
            "/api/centres",
            json={
                "name": "East Wharf Annex",
                "location": "Old Slipway Road",
                "pier_code": "ROOM-E2",
                "notes": "Blanket intake storeroom",
            },
        ).raise_for_status().json()

        # 5. Shelters with requested quantities by supply type and size
        st_nicholas = client.post(
            "/api/shelters",
            json={
                "name": "St. Nicholas Haven",
                "location": "South Wing Room 1",
                "berth_code": "ROOM-01",
                "capacity": 85,
                "thresholds": {
                    f"{jackets['id']}::{sizes['Adult']['id']}": 16,
                    f"{blankets['id']}::{sizes['Adult']['id']}": 24,
                    f"{blankets['id']}::{sizes['Child']['id']}": 10,
                },
                "stock": {
                    f"{jackets['id']}::{sizes['Adult']['id']}": 4,
                    f"{blankets['id']}::{sizes['Adult']['id']}": 14,
                    f"{blankets['id']}::{sizes['Child']['id']}": 4,
                },
            },
        ).raise_for_status().json()

        lantern_house = client.post(
            "/api/shelters",
            json={
                "name": "Lantern House",
                "location": "South Wing Room 2",
                "berth_code": "ROOM-02",
                "capacity": 60,
                "thresholds": {
                    f"{jackets['id']}::{sizes['Child']['id']}": 12,
                    f"{blankets['id']}::{sizes['Adult']['id']}": 15,
                },
                "stock": {
                    f"{jackets['id']}::{sizes['Child']['id']}": 12,
                    f"{blankets['id']}::{sizes['Adult']['id']}": 15,
                },
            },
        ).raise_for_status().json()

        # 6. Volunteers
        maren = client.post(
            "/api/volunteers",
            json={
                "name": "Maren Solberg",
                "call_sign": "VOL-01",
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
                "call_sign": "VOL-02",
                "contact": "tomas.lindqvist@example.org",
                "sns_protocol": "email",
                "subscribe_sns": True,
                "active": True,
            },
        ).raise_for_status().json()

        # 7. Stock Crates in storerooms
        b1 = client.post(
            "/api/batches",
            json={
                "centre_id": north_pier["id"],
                "category_id": jackets["id"],
                "size_id": sizes["Adult"]["id"],
                "boat_name": "Crate A1",
                "item_label": "Adult winter jackets",
                "quantity": 12,
            },
        ).raise_for_status().json()

        b2 = client.post(
            "/api/batches",
            json={
                "centre_id": north_pier["id"],
                "category_id": jackets["id"],
                "size_id": sizes["Child"]["id"],
                "boat_name": "Crate A2",
                "item_label": "Child winter jackets",
                "quantity": 8,
            },
        ).raise_for_status().json()

        b3 = client.post(
            "/api/batches",
            json={
                "centre_id": east_wharf["id"],
                "category_id": blankets["id"],
                "size_id": sizes["Adult"]["id"],
                "boat_name": "Crate B1",
                "item_label": "Adult blankets",
                "quantity": 20,
            },
        ).raise_for_status().json()

        # 8. One active pending claim (with idempotency key)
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
            f"Seeded Moor at {base}: "
            f"2 supply types (Blanket, Jacket), {len(sizes)} sizes (Adult, Child), 2 storerooms, 2 shelters, "
            f"2 volunteers ({maren['name']}, {tomas['name']}), "
            f"3 crates ({b1['boat_name']}, {b2['boat_name']}, {b3['boat_name']}), "
            f"and 1 initial claim (to {st_nicholas['name']}; {lantern_house['name']} is fully stocked)."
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
