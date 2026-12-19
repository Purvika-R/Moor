from __future__ import annotations

import time
import uuid
from typing import Any, Optional

from fastapi import APIRouter, HTTPException

from app.aws_clients import get_sns_client
from app.config import get_settings
from app.db import delete_entity, get_entity, put_entity, query_partition
from app.lambda_bridge import invoke_inventory_lambda
from app.models import (
    CentreCreate,
    CentreUpdate,
    ShelterCreate,
    ShelterStockAdjustRequest,
    ShelterUpdate,
    VolunteerCreate,
    VolunteerUpdate,
)

router = APIRouter(prefix="/api", tags=["entities"])


def _now_ms() -> int:
    return int(time.time() * 1000)


def _subscribe_volunteer_to_sns(contact: Optional[str], protocol: Optional[str]) -> Optional[str]:
    if not contact or not protocol:
        return None
    settings_item = get_entity("SETTINGS", "GLOBAL")
    topic_arn = (
        (settings_item or {}).get("sns_topic_arn")
        or get_settings().sns_topic_arn
    )
    sns = get_sns_client()
    if not topic_arn:
        resp = sns.create_topic(Name="moor-volunteer-alerts")
        topic_arn = resp.get("TopicArn")
        if topic_arn:
            current = settings_item or {"PK": "SETTINGS", "SK": "GLOBAL"}
            current["sns_topic_arn"] = topic_arn
            current["updated_at_ms"] = _now_ms()
            put_entity(current)
    if not topic_arn:
        return None
    sub_resp = sns.subscribe(TopicArn=topic_arn, Protocol=protocol, Endpoint=contact)
    return sub_resp.get("SubscriptionArn")


# --- Donation Centres ---


@router.get("/centres")
def list_centres() -> list[dict[str, Any]]:
    items = query_partition("CENTRE")
    items.sort(key=lambda x: x.get("name", "").lower())
    return items


@router.post("/centres", status_code=201)
def create_centre(payload: CentreCreate) -> dict[str, Any]:
    now_ms = _now_ms()
    centre_id = str(uuid.uuid4())
    item = {
        "PK": "CENTRE",
        "SK": centre_id,
        "id": centre_id,
        "name": payload.name.strip(),
        "location": payload.location.strip() if payload.location else None,
        "pier_code": payload.pier_code.strip() if payload.pier_code else None,
        "notes": payload.notes.strip() if payload.notes else None,
        "created_at_ms": now_ms,
        "updated_at_ms": now_ms,
    }
    return put_entity(item)


@router.put("/centres/{centre_id}")
def update_centre(centre_id: str, payload: CentreUpdate) -> dict[str, Any]:
    existing = get_entity("CENTRE", centre_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Donation centre not found")
    updates = payload.model_dump(exclude_unset=True)
    for k, v in updates.items():
        if v is None:
            existing.pop(k, None)
        else:
            existing[k] = v.strip() if isinstance(v, str) else v
    existing["updated_at_ms"] = _now_ms()
    return put_entity(existing)


@router.delete("/centres/{centre_id}")
def delete_centre(centre_id: str) -> dict[str, Any]:
    if not delete_entity("CENTRE", centre_id):
        raise HTTPException(status_code=404, detail="Donation centre not found")
    return {"deleted": True, "id": centre_id}


# --- Shelters (Berths) ---


@router.get("/shelters")
def list_shelters() -> list[dict[str, Any]]:
    items = query_partition("SHELTER")
    items.sort(key=lambda x: x.get("name", "").lower())
    return items


@router.post("/shelters", status_code=201)
def create_shelter(payload: ShelterCreate) -> dict[str, Any]:
    now_ms = _now_ms()
    shelter_id = str(uuid.uuid4())
    item = {
        "PK": "SHELTER",
        "SK": shelter_id,
        "id": shelter_id,
        "name": payload.name.strip(),
        "location": payload.location.strip() if payload.location else None,
        "berth_code": payload.berth_code.strip() if payload.berth_code else None,
        "capacity": payload.capacity,
        "thresholds": payload.thresholds,
        "stock": payload.stock,
        "created_at_ms": now_ms,
        "updated_at_ms": now_ms,
    }
    saved = put_entity(item)
    _, body = invoke_inventory_lambda("check_shelter_thresholds", {"shelter_id": shelter_id})
    saved["alerts_triggered"] = body.get("alerts_triggered", [])
    return saved


@router.put("/shelters/{shelter_id}")
def update_shelter(shelter_id: str, payload: ShelterUpdate) -> dict[str, Any]:
    existing = get_entity("SHELTER", shelter_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Shelter not found")
    updates = payload.model_dump(exclude_unset=True)
    for k, v in updates.items():
        if v is None:
            existing.pop(k, None)
        else:
            existing[k] = v.strip() if isinstance(v, str) else v
    existing.setdefault("thresholds", {})
    existing.setdefault("stock", {})
    existing["updated_at_ms"] = _now_ms()
    saved = put_entity(existing)
    _, body = invoke_inventory_lambda("check_shelter_thresholds", {"shelter_id": shelter_id})
    saved["alerts_triggered"] = body.get("alerts_triggered", [])
    return saved


@router.delete("/shelters/{shelter_id}")
def delete_shelter(shelter_id: str) -> dict[str, Any]:
    if not delete_entity("SHELTER", shelter_id):
        raise HTTPException(status_code=404, detail="Shelter not found")
    return {"deleted": True, "id": shelter_id}


@router.post("/shelters/{shelter_id}/stock")
def adjust_shelter_stock(shelter_id: str, payload: ShelterStockAdjustRequest) -> dict[str, Any]:
    _, body = invoke_inventory_lambda(
        "adjust_shelter_stock",
        {
            "shelter_id": shelter_id,
            "category_id": payload.category_id,
            "size_id": payload.size_id,
            "delta": payload.delta,
            "reason": payload.reason,
        },
    )
    return body


# --- Volunteers ---


@router.get("/volunteers")
def list_volunteers() -> list[dict[str, Any]]:
    items = query_partition("VOLUNTEER")
    items.sort(key=lambda x: x.get("name", "").lower())
    return items


@router.post("/volunteers", status_code=201)
def create_volunteer(payload: VolunteerCreate) -> dict[str, Any]:
    now_ms = _now_ms()
    vol_id = str(uuid.uuid4())
    sub_arn: Optional[str] = None
    if payload.subscribe_sns:
        if not payload.contact or not payload.sns_protocol:
            raise HTTPException(
                status_code=422,
                detail="contact and sns_protocol are required when subscribe_sns is true",
            )
        sub_arn = _subscribe_volunteer_to_sns(payload.contact.strip(), payload.sns_protocol.strip())

    item = {
        "PK": "VOLUNTEER",
        "SK": vol_id,
        "id": vol_id,
        "name": payload.name.strip(),
        "call_sign": payload.call_sign.strip() if payload.call_sign else None,
        "contact": payload.contact.strip() if payload.contact else None,
        "sns_protocol": payload.sns_protocol.strip() if payload.sns_protocol else None,
        "sns_subscription_arn": sub_arn,
        "active": payload.active,
        "created_at_ms": now_ms,
        "updated_at_ms": now_ms,
    }
    return put_entity(item)


@router.put("/volunteers/{volunteer_id}")
def update_volunteer(volunteer_id: str, payload: VolunteerUpdate) -> dict[str, Any]:
    existing = get_entity("VOLUNTEER", volunteer_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Volunteer not found")
    updates = payload.model_dump(exclude_unset=True)
    should_subscribe = updates.pop("subscribe_sns", False)
    for k, v in updates.items():
        if v is None:
            existing.pop(k, None)
        else:
            existing[k] = v.strip() if isinstance(v, str) else v

    if should_subscribe:
        contact = existing.get("contact")
        protocol = existing.get("sns_protocol")
        if not contact or not protocol:
            raise HTTPException(
                status_code=422,
                detail="contact and sns_protocol are required to subscribe to SNS",
            )
        existing["sns_subscription_arn"] = _subscribe_volunteer_to_sns(contact, protocol)

    existing["updated_at_ms"] = _now_ms()
    return put_entity(existing)


@router.delete("/volunteers/{volunteer_id}")
def delete_volunteer(volunteer_id: str) -> dict[str, Any]:
    if not delete_entity("VOLUNTEER", volunteer_id):
        raise HTTPException(status_code=404, detail="Volunteer not found")
    return {"deleted": True, "id": volunteer_id}
