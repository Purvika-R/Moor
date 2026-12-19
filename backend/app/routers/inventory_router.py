from __future__ import annotations

import time
from typing import Any

from fastapi import APIRouter, Response

from app.db import query_partition
from app.lambda_bridge import invoke_inventory_lambda
from app.models import BatchCreate, BatchUpdate, ClaimCreate, ClaimTransitionRequest
from app.routers.config_router import get_runtime_settings, list_categories, list_sizes
from app.routers.entities_router import list_centres, list_shelters, list_volunteers

router = APIRouter(prefix="/api", tags=["inventory"])


# --- Stock Batches (Boats) ---


@router.get("/batches")
def list_batches() -> list[dict[str, Any]]:
    invoke_inventory_lambda("sweep_expired_claims", {})
    items = query_partition("BATCH")
    items.sort(key=lambda x: x.get("created_at_ms", 0), reverse=True)
    return items


@router.post("/batches", status_code=201)
def create_batch(payload: BatchCreate) -> dict[str, Any]:
    _, body = invoke_inventory_lambda("create_batch", payload.model_dump())
    return body["batch"]


@router.put("/batches/{batch_id}")
def update_batch(batch_id: str, payload: BatchUpdate) -> dict[str, Any]:
    data = payload.model_dump(exclude_unset=True)
    data["batch_id"] = batch_id
    _, body = invoke_inventory_lambda("update_batch", data)
    return body["batch"]


@router.delete("/batches/{batch_id}")
def delete_batch(batch_id: str) -> dict[str, Any]:
    _, body = invoke_inventory_lambda("delete_batch", {"batch_id": batch_id})
    return body


# --- Claims & Deliveries (Mooring Ropes) ---


@router.get("/claims")
def list_claims() -> list[dict[str, Any]]:
    invoke_inventory_lambda("sweep_expired_claims", {})
    items = query_partition("CLAIM")
    items.sort(key=lambda x: x.get("created_at_ms", 0), reverse=True)
    return items


@router.post("/claims", status_code=201)
def create_claim(payload: ClaimCreate, response: Response) -> dict[str, Any]:
    status_code, body = invoke_inventory_lambda("create_claim", payload.model_dump())
    response.status_code = status_code
    return body


@router.post("/claims/{claim_id}/transition")
def transition_claim(claim_id: str, payload: ClaimTransitionRequest) -> dict[str, Any]:
    _, body = invoke_inventory_lambda(
        "transition_claim",
        {"claim_id": claim_id, "action": payload.action},
    )
    return body


@router.post("/claims/sweep-expired")
def sweep_expired() -> dict[str, Any]:
    _, body = invoke_inventory_lambda("sweep_expired_claims", {})
    return body


# --- SNS Low-Stock Alerts ---


@router.get("/alerts")
def list_alerts() -> list[dict[str, Any]]:
    items = query_partition("ALERT")
    items.sort(key=lambda x: x.get("created_at_ms", 0), reverse=True)
    return items


# --- Unified Harbour Snapshot ---


@router.get("/harbour")
def get_harbour_snapshot() -> dict[str, Any]:
    sweep_res = invoke_inventory_lambda("sweep_expired_claims", {})[1]
    batches = query_partition("BATCH")
    batches.sort(key=lambda x: x.get("created_at_ms", 0), reverse=True)
    claims = query_partition("CLAIM")
    claims.sort(key=lambda x: x.get("created_at_ms", 0), reverse=True)
    alerts = query_partition("ALERT")
    alerts.sort(key=lambda x: x.get("created_at_ms", 0), reverse=True)

    return {
        "settings": get_runtime_settings(),
        "categories": list_categories(),
        "sizes": list_sizes(),
        "centres": list_centres(),
        "shelters": list_shelters(),
        "volunteers": list_volunteers(),
        "batches": batches,
        "claims": claims,
        "alerts": alerts,
        "expired_swept": sweep_res.get("expired_count", 0),
        "server_time_ms": int(time.time() * 1000),
    }
