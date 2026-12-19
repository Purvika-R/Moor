from __future__ import annotations

import time


def _setup_harbour(client, expiry_seconds: int = 1, qty: int = 8):
    client.put(
        "/api/settings",
        json={"harbour_name": "Icebreaker Dock", "reservation_expiry_seconds": expiry_seconds},
    )
    cat = client.post("/api/categories", json={"name": "Jackets"}).json()
    size = client.post("/api/sizes", json={"name": "M"}).json()
    centre = client.post("/api/centres", json={"name": "North Dock"}).json()
    shelter = client.post("/api/shelters", json={"name": "Quay South", "thresholds": {}, "stock": {}}).json()
    vol = client.post("/api/volunteers", json={"name": "Soren"}).json()
    batch = client.post(
        "/api/batches",
        json={
            "centre_id": centre["id"],
            "category_id": cat["id"],
            "size_id": size["id"],
            "boat_name": "Kestrel",
            "quantity": qty,
        },
    ).json()
    return cat, size, batch, shelter, vol


def test_expired_reservation_returns_stock_to_dock(client):
    _, _, batch, shelter, vol = _setup_harbour(client, expiry_seconds=1, qty=8)

    res = client.post(
        "/api/claims",
        json={
            "batch_id": batch["id"],
            "shelter_id": shelter["id"],
            "volunteer_id": vol["id"],
            "quantity": 5,
            "idempotency_key": "expire-test-1",
        },
    )
    assert res.status_code == 201
    claim_id = res.json()["claim"]["id"]
    assert client.get("/api/batches").json()[0]["available_qty"] == 3

    time.sleep(1.25)

    # Querying batches or sweeping triggers automatic return of expired stock
    batches = client.get("/api/batches").json()
    assert batches[0]["available_qty"] == 8
    assert batches[0]["reserved_qty"] == 0

    claims = client.get("/api/claims").json()
    assert claims[0]["id"] == claim_id
    assert claims[0]["status"] == "cancelled"
    assert claims[0]["cancel_reason"] == "expired"
    assert claims[0]["is_expired"] is True


def test_cancel_and_delivery_lifecycle(client):
    cat, size, batch, shelter, vol = _setup_harbour(client, expiry_seconds=60, qty=10)

    # 1. Claim 4 -> cancel from reserved -> stock returns
    c1 = client.post(
        "/api/claims",
        json={
            "batch_id": batch["id"],
            "shelter_id": shelter["id"],
            "volunteer_id": vol["id"],
            "quantity": 4,
            "idempotency_key": "cancel-res-1",
        },
    ).json()["claim"]
    cancelled = client.post(f"/api/claims/{c1['id']}/transition", json={"action": "cancel"}).json()["claim"]
    assert cancelled["status"] == "cancelled"
    assert client.get("/api/batches").json()[0]["available_qty"] == 10

    # 2. Claim 6 -> depart (in_transit) -> cancel -> stock returns
    c2 = client.post(
        "/api/claims",
        json={
            "batch_id": batch["id"],
            "shelter_id": shelter["id"],
            "volunteer_id": vol["id"],
            "quantity": 6,
            "idempotency_key": "cancel-transit-2",
        },
    ).json()["claim"]
    in_transit = client.post(f"/api/claims/{c2['id']}/transition", json={"action": "depart"}).json()["claim"]
    assert in_transit["status"] == "in_transit"
    assert client.get("/api/batches").json()[0]["in_transit_qty"] == 6

    cancelled2 = client.post(f"/api/claims/{c2['id']}/transition", json={"action": "cancel"}).json()["claim"]
    assert cancelled2["status"] == "cancelled"
    assert client.get("/api/batches").json()[0]["available_qty"] == 10
    assert client.get("/api/batches").json()[0]["in_transit_qty"] == 0

    # 3. Claim 7 -> depart -> deliver -> shelter stock increases
    c3 = client.post(
        "/api/claims",
        json={
            "batch_id": batch["id"],
            "shelter_id": shelter["id"],
            "volunteer_id": vol["id"],
            "quantity": 7,
            "idempotency_key": "deliver-3",
        },
    ).json()["claim"]
    assert client.post(f"/api/claims/{c3['id']}/transition", json={"action": "depart"}).json()["claim"]["status"] == "in_transit"
    delivered = client.post(f"/api/claims/{c3['id']}/transition", json={"action": "deliver"}).json()["claim"]
    assert delivered["status"] == "delivered"

    b_final = client.get("/api/batches").json()[0]
    assert b_final["available_qty"] == 3
    assert b_final["delivered_qty"] == 7

    s_final = client.get("/api/shelters").json()[0]
    assert s_final["stock"][f"{cat['id']}::{size['id']}"] == 7
