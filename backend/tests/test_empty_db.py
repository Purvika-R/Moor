from __future__ import annotations


def test_empty_database_runs_without_hardcoded_data(client):
    harbour = client.get("/api/harbour")
    assert harbour.status_code == 200
    data = harbour.json()

    assert data["settings"]["configured"] is False
    assert data["settings"]["reservation_expiry_seconds"] is None
    assert data["categories"] == []
    assert data["sizes"] == []
    assert data["centres"] == []
    assert data["shelters"] == []
    assert data["volunteers"] == []
    assert data["batches"] == []
    assert data["claims"] == []
    assert data["alerts"] == []


def test_full_runtime_crud_for_all_entities(client):
    # Settings CRUD
    res = client.put(
        "/api/settings",
        json={"harbour_name": "Frost Quay", "reservation_expiry_seconds": 30},
    )
    assert res.status_code == 200
    assert res.json()["reservation_expiry_seconds"] == 30

    # Category CRUD
    cat = client.post("/api/categories", json={"name": "Parkas", "unit": "coats"}).json()
    assert client.put(f"/api/categories/{cat['id']}", json={"name": "Winter Parkas"}).json()["name"] == "Winter Parkas"

    # Size CRUD
    size = client.post("/api/sizes", json={"name": "XL", "label": "Extra Large", "sort_order": 1}).json()
    assert client.put(f"/api/sizes/{size['id']}", json={"label": "Oversized"}).json()["label"] == "Oversized"

    # Centre CRUD
    centre = client.post("/api/centres", json={"name": "West Jetty", "pier_code": "P1"}).json()
    assert client.put(f"/api/centres/{centre['id']}", json={"pier_code": "P2"}).json()["pier_code"] == "P2"

    # Shelter CRUD
    shelter = client.post(
        "/api/shelters",
        json={
            "name": "Harbour Refuge",
            "berth_code": "B1",
            "capacity": 40,
            "thresholds": {f"{cat['id']}::{size['id']}": 5},
            "stock": {f"{cat['id']}::{size['id']}": 6},
        },
    ).json()
    assert shelter["name"] == "Harbour Refuge"
    assert client.put(f"/api/shelters/{shelter['id']}", json={"capacity": 50}).json()["capacity"] == 50

    # Volunteer CRUD
    vol = client.post("/api/volunteers", json={"name": "Aria Vance", "call_sign": "GULL-1"}).json()
    assert client.put(f"/api/volunteers/{vol['id']}", json={"call_sign": "GULL-2"}).json()["call_sign"] == "GULL-2"

    # Batch CRUD
    batch = client.post(
        "/api/batches",
        json={
            "centre_id": centre["id"],
            "category_id": cat["id"],
            "size_id": size["id"],
            "boat_name": "MV Borealis",
            "quantity": 10,
        },
    ).json()
    assert batch["available_qty"] == 10
    updated_batch = client.put(f"/api/batches/{batch['id']}", json={"total_qty": 14}).json()
    assert updated_batch["available_qty"] == 14

    # Delete all entities cleanly
    assert client.delete(f"/api/batches/{batch['id']}").status_code == 200
    assert client.delete(f"/api/volunteers/{vol['id']}").status_code == 200
    assert client.delete(f"/api/shelters/{shelter['id']}").status_code == 200
    assert client.delete(f"/api/centres/{centre['id']}").status_code == 200
    assert client.delete(f"/api/sizes/{size['id']}").status_code == 200
    assert client.delete(f"/api/categories/{cat['id']}").status_code == 200
    assert client.delete("/api/settings").status_code == 200
    assert client.get("/api/settings").json()["configured"] is False
