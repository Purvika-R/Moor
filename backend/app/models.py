from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field, field_validator


class RuntimeSettingsUpdate(BaseModel):
    harbour_name: Optional[str] = Field(default=None, max_length=120)
    reservation_expiry_seconds: Optional[int] = Field(default=None, gt=0)
    sns_topic_arn: Optional[str] = Field(default=None, max_length=512)


class CategoryCreate(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    unit: Optional[str] = Field(default=None, max_length=40)
    description: Optional[str] = Field(default=None, max_length=240)


class CategoryUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=80)
    unit: Optional[str] = Field(default=None, max_length=40)
    description: Optional[str] = Field(default=None, max_length=240)


class SizeCreate(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    label: Optional[str] = Field(default=None, max_length=80)
    sort_order: Optional[int] = None


class SizeUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=40)
    label: Optional[str] = Field(default=None, max_length=80)
    sort_order: Optional[int] = None


class CentreCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    location: Optional[str] = Field(default=None, max_length=160)
    pier_code: Optional[str] = Field(default=None, max_length=24)
    notes: Optional[str] = Field(default=None, max_length=300)


class CentreUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    location: Optional[str] = Field(default=None, max_length=160)
    pier_code: Optional[str] = Field(default=None, max_length=24)
    notes: Optional[str] = Field(default=None, max_length=300)


def _validate_non_negative_map(val: dict[str, int]) -> dict[str, int]:
    for key, count in val.items():
        if "::" not in key:
            raise ValueError(f"Map key '{key}' must follow '<category_id>::<size_id>' format")
        if count < 0:
            raise ValueError(f"Value for '{key}' cannot be negative")
    return val


class ShelterCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    location: Optional[str] = Field(default=None, max_length=160)
    berth_code: Optional[str] = Field(default=None, max_length=24)
    capacity: Optional[int] = Field(default=None, ge=0)
    thresholds: dict[str, int] = Field(default_factory=dict)
    stock: dict[str, int] = Field(default_factory=dict)

    @field_validator("thresholds", "stock")
    @classmethod
    def check_maps(cls, v: dict[str, int]) -> dict[str, int]:
        return _validate_non_negative_map(v)


class ShelterUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    location: Optional[str] = Field(default=None, max_length=160)
    berth_code: Optional[str] = Field(default=None, max_length=24)
    capacity: Optional[int] = Field(default=None, ge=0)
    thresholds: Optional[dict[str, int]] = None
    stock: Optional[dict[str, int]] = None

    @field_validator("thresholds", "stock")
    @classmethod
    def check_maps(cls, v: Optional[dict[str, int]]) -> Optional[dict[str, int]]:
        if v is None:
            return v
        return _validate_non_negative_map(v)


class ShelterStockAdjustRequest(BaseModel):
    category_id: str = Field(min_length=1)
    size_id: str = Field(min_length=1)
    delta: int
    reason: Optional[str] = Field(default=None, max_length=200)


class VolunteerCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    call_sign: Optional[str] = Field(default=None, max_length=40)
    contact: Optional[str] = Field(default=None, max_length=160)
    sns_protocol: Optional[str] = Field(default=None, max_length=20)
    subscribe_sns: bool = False
    active: bool = True


class VolunteerUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    call_sign: Optional[str] = Field(default=None, max_length=40)
    contact: Optional[str] = Field(default=None, max_length=160)
    sns_protocol: Optional[str] = Field(default=None, max_length=20)
    subscribe_sns: Optional[bool] = None
    active: Optional[bool] = None


class BatchCreate(BaseModel):
    centre_id: str = Field(min_length=1)
    category_id: str = Field(min_length=1)
    size_id: str = Field(min_length=1)
    boat_name: str = Field(min_length=1, max_length=100)
    item_label: Optional[str] = Field(default=None, max_length=160)
    quantity: int = Field(gt=0)


class BatchUpdate(BaseModel):
    boat_name: Optional[str] = Field(default=None, min_length=1, max_length=100)
    item_label: Optional[str] = Field(default=None, max_length=160)
    centre_id: Optional[str] = Field(default=None, min_length=1)
    category_id: Optional[str] = Field(default=None, min_length=1)
    size_id: Optional[str] = Field(default=None, min_length=1)
    total_qty: Optional[int] = Field(default=None, ge=0)


class ClaimCreate(BaseModel):
    batch_id: str = Field(min_length=1)
    shelter_id: str = Field(min_length=1)
    volunteer_id: str = Field(min_length=1)
    quantity: int = Field(gt=0)
    idempotency_key: str = Field(min_length=1, max_length=256)
    expiry_seconds: Optional[int] = Field(default=None, gt=0)


ClaimStage = Literal["pending", "assigned", "picked_up", "in_transit", "delivered", "cancelled"]
ClaimAction = Literal["assign", "pick_up", "depart", "in_transit", "deliver", "cancel"]


class ClaimTransitionRequest(BaseModel):
    action: Optional[ClaimAction] = None
    status: Optional[ClaimStage] = None
