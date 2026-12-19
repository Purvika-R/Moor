from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor


def _setup_harbour(client, batch_qty: int = 5):
    client.put("/api/settings", json={"harbour_name": "Test Bay", "reservation_expiry_seconds": 60})
    cat = client.post("/api/categories", json={"name": "Blankets"}).json()
    size = client.post("/api/sizes", json={"name": "Twin"}).json()
    centre = client.post("/api/centres", json={"name": "Pier A"}).json()
    shelter = client.post("/api/shelters", json={"name": "Berth A", "thresholds": {}, "stock": {}}).json()
    v1 = client.post("/api/volunteers", json={"name": "Volunteer One"}).json()
    v2 = client.post("/api/volunteers", json={"name": "Volunteer Two"}).json()
    batch = client.post(
        "/api/batches",
        json={
            "centre_id": centre["id"],
            "category_id": cat["id"],
            "size_id": size["id"],
            "boat_name": "SS Snowdrift",
            "quantity": batch_qty,
        },
    ).json()
    return batch, shelter, v1, v2


def test_concurrent_race_only_one_volunteer_succeeds(client):
    batch, shelter, v1, v2 = _setup_harbour(client, batch_qty=5)

    def attempt_claim(volunteer_id: str, key: str):
        return client.post(
            "/api/claims",
            json={
                "batch_id": batch["id"],
                "shelter_id": shelter["id"],
                "volunteer_id": volunteer_id,
                "quantity": 5,
                "idempotency_key": key,
            },
        )

    with ThreadPoolExecutor(max_workers=2) as pool:
        f1 = pool.submit(attempt_claim, v1["id"], "race-key-1")
        f2 = pool.submit(attempt_claim, v2["id"], "race-key-2")
        r1 = f1.result()
        r2 = f2.result()

    statuses = sorted([r1.status_code, r2.status_code])
    assert statuses == [201, 409]

    loser = r1 if r1.status_code == 409 else r2
    assert "already moored" in loser.json()["detail"].lower()

    batches = client.get("/api/batches").json()
    assert batches[0]["available_qty"] == 0
    assert batches[0]["reserved_qty"] == 5

    claims = client.get("/api/claims").json()
    assert len(claims) == 1


def test_idempotency_key_prevents_double_reservation(client):
    batch, shelter, v1, _ = _setup_harbour(client, batch_qty=10)
    payload = {
        "batch_id": batch["id"],
        "shelter_id": shelter["id"],
        "volunteer_id": v1["id"],
        "quantity": 4,
        "idempotency_key": "idem-abc-123",
    }

    first = client.post("/api/claims", json=payload)
    assert first.status_code == 201
    assert first.json()["idempotent_replay"] is False
    claim_id = first.json()["claim"]["id"]

    retry = client.post("/api/claims", json=payload)
    assert retry.status_code == 200
    assert retry.json()["idempotent_replay"] is True
    assert retry.json()["claim"]["id"] == claim_id

    # Stock must only be deducted once (10 - 4 = 6)
    b = client.get("/api/batches").json()[0]
    assert b["available_qty"] == 6
    assert b["reserved_qty"] == 4

    # Reusing the same idempotency key with a different quantity must fail with 409
    mismatch = client.post(
        "/api/claims",
        json={**payload, "quantity": 5},
    )
    assert mismatch.status_code == 409
