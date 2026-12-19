from __future__ import annotations

import time
import uuid
from typing import Any

from fastapi import APIRouter, HTTPException

from app.db import delete_entity, get_entity, put_entity, query_partition
from app.models import (
    CategoryCreate,
    CategoryUpdate,
    RuntimeSettingsUpdate,
    SizeCreate,
    SizeUpdate,
)

router = APIRouter(prefix="/api", tags=["configuration"])


def _now_ms() -> int:
    return int(time.time() * 1000)


# --- Runtime Settings (expiry time, SNS topic, harbour name) ---


@router.get("/settings")
def get_runtime_settings() -> dict[str, Any]:
    item = get_entity("SETTINGS", "GLOBAL")
    if not item:
        return {
            "configured": False,
            "harbour_name": None,
            "reservation_expiry_seconds": None,
            "sns_topic_arn": None,
        }
    return {
        "configured": True,
        "harbour_name": item.get("harbour_name"),
        "reservation_expiry_seconds": item.get("reservation_expiry_seconds"),
        "sns_topic_arn": item.get("sns_topic_arn"),
        "updated_at_ms": item.get("updated_at_ms"),
    }


@router.put("/settings")
def update_runtime_settings(payload: RuntimeSettingsUpdate) -> dict[str, Any]:
    existing = get_entity("SETTINGS", "GLOBAL") or {"PK": "SETTINGS", "SK": "GLOBAL"}
    data = payload.model_dump(exclude_unset=True)
    for k, v in data.items():
        if v is None:
            existing.pop(k, None)
        else:
            existing[k] = v
    existing["updated_at_ms"] = _now_ms()
    saved = put_entity(existing)
    return {
        "configured": True,
        "harbour_name": saved.get("harbour_name"),
        "reservation_expiry_seconds": saved.get("reservation_expiry_seconds"),
        "sns_topic_arn": saved.get("sns_topic_arn"),
        "updated_at_ms": saved.get("updated_at_ms"),
    }


@router.delete("/settings")
def delete_runtime_settings() -> dict[str, Any]:
    deleted = delete_entity("SETTINGS", "GLOBAL")
    return {"deleted": deleted}


# --- Categories ---


@router.get("/categories")
def list_categories() -> list[dict[str, Any]]:
    items = query_partition("CATEGORY")
    items.sort(key=lambda x: x.get("name", "").lower())
    return items


@router.post("/categories", status_code=201)
def create_category(payload: CategoryCreate) -> dict[str, Any]:
    now_ms = _now_ms()
    cat_id = str(uuid.uuid4())
    item = {
        "PK": "CATEGORY",
        "SK": cat_id,
        "id": cat_id,
        "name": payload.name.strip(),
        "unit": payload.unit.strip() if payload.unit else None,
        "description": payload.description.strip() if payload.description else None,
        "created_at_ms": now_ms,
        "updated_at_ms": now_ms,
    }
    return put_entity(item)


@router.put("/categories/{category_id}")
def update_category(category_id: str, payload: CategoryUpdate) -> dict[str, Any]:
    existing = get_entity("CATEGORY", category_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Category not found")
    updates = payload.model_dump(exclude_unset=True)
    for k, v in updates.items():
        if v is None:
            existing.pop(k, None)
        else:
            existing[k] = v.strip() if isinstance(v, str) else v
    existing["updated_at_ms"] = _now_ms()
    return put_entity(existing)


@router.delete("/categories/{category_id}")
def delete_category(category_id: str) -> dict[str, Any]:
    if not delete_entity("CATEGORY", category_id):
        raise HTTPException(status_code=404, detail="Category not found")
    return {"deleted": True, "id": category_id}


# --- Sizes ---


@router.get("/sizes")
def list_sizes() -> list[dict[str, Any]]:
    items = query_partition("SIZE")
    items.sort(key=lambda x: (x.get("sort_order") if x.get("sort_order") is not None else 10**9, x.get("name", "").lower()))
    return items


@router.post("/sizes", status_code=201)
def create_size(payload: SizeCreate) -> dict[str, Any]:
    now_ms = _now_ms()
    size_id = str(uuid.uuid4())
    item = {
        "PK": "SIZE",
        "SK": size_id,
        "id": size_id,
        "name": payload.name.strip(),
        "label": payload.label.strip() if payload.label else None,
        "sort_order": payload.sort_order,
        "created_at_ms": now_ms,
        "updated_at_ms": now_ms,
    }
    return put_entity(item)


@router.put("/sizes/{size_id}")
def update_size(size_id: str, payload: SizeUpdate) -> dict[str, Any]:
    existing = get_entity("SIZE", size_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Size not found")
    updates = payload.model_dump(exclude_unset=True)
    for k, v in updates.items():
        if v is None:
            existing.pop(k, None)
        else:
            existing[k] = v.strip() if isinstance(v, str) else v
    existing["updated_at_ms"] = _now_ms()
    return put_entity(existing)


@router.delete("/sizes/{size_id}")
def delete_size(size_id: str) -> dict[str, Any]:
    if not delete_entity("SIZE", size_id):
        raise HTTPException(status_code=404, detail="Size not found")
    return {"deleted": True, "id": size_id}
