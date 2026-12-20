from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor


def _setup(client, crate_qty: int = 12):
    client.put("/api/settings", json={"harbour_name": "Moor Test", "reservation_expiry_seconds": 60})
    blanket = client.post("/api/categories", json={"name": "Blanket", "unit": "blankets"}).json()
    adult = client.post("/api/sizes", json={"name": "Adult", "label": "Adult", "sort_order": 1}).json()
    centre = client.post("/api/centres", json={"name": "Storeroom A"}).json()
    shelter = client.post(
        "/api/shelters",
        json={
            "name": "Haven Room",
            "thresholds": {f"{blanket['id']}::{adult['id']}": 10},
            "stock": {f"{blanket['id']}::{adult['id']}": 2},
        },
    ).json()
    v1 = client.post("/api/volunteers", json={"name": "Maya"}).json()
    v2 = client.post("/api/volunteers", json={"name": "Noah"}).json()
    crate = client.post(
        "/api/batches",
        json={
            "centre_id": centre["id"],
            "category_id": blanket["id"],
            "size_id": adult["id"],
            "boat_name": "Crate 1",
            "quantity": crate_qty,
        },
    ).json()
    return blanket, adult, centre, shelter, v1, v2, crate


def _assert_conserved(client, expected_donated: int):
    report = client.get("/api/reports").json()
    totals = report["totals"]
    assert totals["donated"] == expected_donated
    assert totals["donated"] == totals["remaining"] + totals["reserved"] + totals["distributed"]
    assert totals["conserved"] is True
    for row in report["by_crate"]:
        assert row["donated"] == row["remaining"] + row["reserved"] + row["distributed"]
        assert row["conserved"] is True
    return report


def test_strict_six_stage_delivery_lifecycle_and_timestamps(client):
    blanket, adult, _, shelter, v1, _, crate = _setup(client, crate_qty=12)

    claim = client.post(
        "/api/claims",
        json={
            "batch_id": crate["id"],
            "shelter_id": shelter["id"],
            "volunteer_id": v1["id"],
            "quantity": 6,
            "idempotency_key": "stage-seq-1",
        },
    ).json()["claim"]
    assert claim["status"] == "pending"
    assert len(claim["stage_history"]) == 1
    assert claim["stage_history"][0]["stage"] == "pending"

    # Cannot skip stages
    assert client.post(f"/api/claims/{claim['id']}/transition", json={"action": "pick_up"}).status_code == 409
    assert client.post(f"/api/claims/{claim['id']}/transition", json={"action": "in_transit"}).status_code == 409
    assert client.post(f"/api/claims/{claim['id']}/transition", json={"action": "deliver"}).status_code == 409

    # Pending -> Assigned
    r_assigned = client.post(f"/api/claims/{claim['id']}/transition", json={"action": "assign"})
    assert r_assigned.status_code == 200
    c_assigned = r_assigned.json()["claim"]
    assert c_assigned["status"] == "assigned"
    assert c_assigned["assigned_at_ms"] is not None
    rep = _assert_conserved(client, 12)
    assert rep["totals"]["reserved"] == 6
    assert rep["totals"]["remaining"] == 6

    # Cannot skip from Assigned directly to In Transit or Delivered
    assert client.post(f"/api/claims/{claim['id']}/transition", json={"action": "in_transit"}).status_code == 409
    assert client.post(f"/api/claims/{claim['id']}/transition", json={"action": "deliver"}).status_code == 409

    # Assigned -> Picked Up
    r_picked = client.post(f"/api/claims/{claim['id']}/transition", json={"action": "pick_up"})
    assert r_picked.status_code == 200
    c_picked = r_picked.json()["claim"]
    assert c_picked["status"] == "picked_up"
    assert c_picked["picked_up_at_ms"] is not None
    rep = _assert_conserved(client, 12)
    assert rep["totals"]["reserved"] == 6

    # Cannot skip from Picked Up directly to Delivered
    assert client.post(f"/api/claims/{claim['id']}/transition", json={"action": "deliver"}).status_code == 409

    # Picked Up -> In Transit
    r_transit = client.post(f"/api/claims/{claim['id']}/transition", json={"action": "in_transit"})
    assert r_transit.status_code == 200
    c_transit = r_transit.json()["claim"]
    assert c_transit["status"] == "in_transit"
    assert c_transit["in_transit_at_ms"] is not None
    rep = _assert_conserved(client, 12)
    assert rep["totals"]["reserved"] == 6
    assert rep["totals"]["distributed"] == 0

    # In Transit -> Delivered
    r_delivered = client.post(f"/api/claims/{claim['id']}/transition", json={"action": "deliver"})
    assert r_delivered.status_code == 200
    c_delivered = r_delivered.json()["claim"]
    assert c_delivered["status"] == "delivered"
    assert c_delivered["delivered_at_ms"] is not None
    stages = [entry["stage"] for entry in c_delivered["stage_history"]]
    assert stages == ["pending", "assigned", "picked_up", "in_transit", "delivered"]

    # Totals conserved & stock moved without creating or losing items
    rep = _assert_conserved(client, 12)
    assert rep["totals"]["remaining"] == 6
    assert rep["totals"]["reserved"] == 0
    assert rep["totals"]["distributed"] == 6

    updated_shelter = client.get("/api/shelters").json()[0]
    assert updated_shelter["stock"][f"{blanket['id']}::{adult['id']}"] == 8

    # Delivered is terminal
    assert client.post(f"/api/claims/{claim['id']}/transition", json={"action": "cancel"}).status_code == 409


def test_cancel_from_each_active_stage_restores_exact_stock_and_conservation(client):
    _, _, _, shelter, v1, _, crate = _setup(client, crate_qty=10)

    def make_claim(key: str, qty: int):
        return client.post(
            "/api/claims",
            json={
                "batch_id": crate["id"],
                "shelter_id": shelter["id"],
                "volunteer_id": v1["id"],
                "quantity": qty,
                "idempotency_key": key,
            },
        ).json()["claim"]

    # Cancel from pending
    c1 = make_claim("cancel-pending", 3)
    assert client.post(f"/api/claims/{c1['id']}/transition", json={"action": "cancel"}).status_code == 200
    assert _assert_conserved(client, 10)["totals"]["remaining"] == 10

    # Cancel from assigned
    c2 = make_claim("cancel-assigned", 4)
    assert client.post(f"/api/claims/{c2['id']}/transition", json={"action": "assign"}).status_code == 200
    assert client.post(f"/api/claims/{c2['id']}/transition", json={"action": "cancel"}).status_code == 200
    assert _assert_conserved(client, 10)["totals"]["remaining"] == 10

    # Cancel from picked_up
    c3 = make_claim("cancel-picked-up", 5)
    assert client.post(f"/api/claims/{c3['id']}/transition", json={"action": "assign"}).status_code == 200
    assert client.post(f"/api/claims/{c3['id']}/transition", json={"action": "pick_up"}).status_code == 200
    cancelled = client.post(f"/api/claims/{c3['id']}/transition", json={"action": "cancel"}).json()["claim"]
    assert cancelled["status"] == "cancelled"
    assert cancelled["cancelled_at_ms"] is not None
    assert _assert_conserved(client, 10)["totals"]["remaining"] == 10


def test_race_loser_reports_already_held_and_remaining_count(client):
    _, _, _, shelter, v1, v2, crate = _setup(client, crate_qty=5)

    def attempt(vol_id: str, key: str):
        return client.post(
            "/api/claims",
            json={
                "batch_id": crate["id"],
                "shelter_id": shelter["id"],
                "volunteer_id": vol_id,
                "quantity": 4,
                "idempotency_key": key,
            },
        )

    with ThreadPoolExecutor(max_workers=2) as pool:
        f1 = pool.submit(attempt, v1["id"], "race-rem-1")
        f2 = pool.submit(attempt, v2["id"], "race-rem-2")
        r1, r2 = f1.result(), f2.result()

    assert sorted([r1.status_code, r2.status_code]) == [201, 409]
    loser = (r1 if r1.status_code == 409 else r2).json()
    assert "already held" in loser["detail"].lower()
    assert loser["remaining_qty"] == 1
    _assert_conserved(client, 5)


def test_new_supply_type_and_size_can_be_created_and_used_in_shelter_request(client):
    client.put("/api/settings", json={"harbour_name": "Dynamic Test", "reservation_expiry_seconds": 60})

    # Create brand-new supply type and size through API without any code change
    new_type = client.post("/api/categories", json={"name": "Thermal Quilt", "unit": "quilts"}).json()
    new_size = client.post("/api/sizes", json={"name": "Youth XL", "label": "Youth Extra Large"}).json()
    req_key = f"{new_type['id']}::{new_size['id']}"

    centre = client.post("/api/centres", json={"name": "East Storeroom"}).json()
    shelter = client.post(
        "/api/shelters",
        json={
            "name": "Pine Room",
            "thresholds": {req_key: 6},
            "stock": {req_key: 2},
        },
    ).json()
    assert shelter["thresholds"][req_key] == 6
    assert shelter["stock"][req_key] == 2

    vol = client.post("/api/volunteers", json={"name": "Elena"}).json()
    crate = client.post(
        "/api/batches",
        json={
            "centre_id": centre["id"],
            "category_id": new_type["id"],
            "size_id": new_size["id"],
            "boat_name": "Quilt Crate",
            "quantity": 6,
        },
    ).json()

    claim = client.post(
        "/api/claims",
        json={
            "batch_id": crate["id"],
            "shelter_id": shelter["id"],
            "volunteer_id": vol["id"],
            "quantity": 4,
            "idempotency_key": "dyn-claim-1",
        },
    ).json()["claim"]
    client.post(f"/api/claims/{claim['id']}/transition", json={"action": "assign"})
    client.post(f"/api/claims/{claim['id']}/transition", json={"action": "pick_up"})
    client.post(f"/api/claims/{claim['id']}/transition", json={"action": "in_transit"})
    client.post(f"/api/claims/{claim['id']}/transition", json={"action": "deliver"})

    updated_shelter = client.get("/api/shelters").json()[0]
    assert updated_shelter["stock"][req_key] == 6
    _assert_conserved(client, 6)
