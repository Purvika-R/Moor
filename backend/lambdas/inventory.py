from __future__ import annotations

import hashlib
import json
import os
import time
import uuid
from decimal import Decimal
from typing import Any, Optional

import boto3
from boto3.dynamodb.conditions import Key
from botocore.config import Config
from botocore.exceptions import ClientError


def _to_python(obj: Any) -> Any:
    if isinstance(obj, list):
        return [_to_python(x) for x in obj]
    if isinstance(obj, dict):
        return {k: _to_python(v) for k, v in obj.items()}
    if isinstance(obj, Decimal):
        return int(obj) if obj % 1 == 0 else float(obj)
    return obj


def _to_ddb_attr(value: Any) -> dict[str, Any]:
    """Serialize a Python value into low-level DynamoDB AttributeValue JSON."""
    if value is None:
        return {"NULL": True}
    if isinstance(value, bool):
        return {"BOOL": value}
    if isinstance(value, (int, float, Decimal)):
        return {"N": str(value)}
    if isinstance(value, str):
        return {"S": value}
    if isinstance(value, list):
        return {"L": [_to_ddb_attr(v) for v in value]}
    if isinstance(value, dict):
        return {"M": {k: _to_ddb_attr(v) for k, v in value.items() if v is not None}}
    raise TypeError(f"Unsupported DynamoDB type: {type(value)}")


def _client_kwargs(endpoint_env: str) -> dict[str, Any]:
    region = os.environ.get("AWS_REGION", "us-east-1")
    endpoint = os.environ.get(endpoint_env) or None
    kwargs: dict[str, Any] = {
        "region_name": region,
        "config": Config(retries={"max_attempts": 3, "mode": "standard"}),
    }
    if endpoint:
        kwargs["endpoint_url"] = endpoint
    ak = os.environ.get("AWS_ACCESS_KEY_ID")
    sk = os.environ.get("AWS_SECRET_ACCESS_KEY")
    if ak and sk:
        kwargs["aws_access_key_id"] = ak
        kwargs["aws_secret_access_key"] = sk
    elif endpoint or os.environ.get("USE_LOCAL_AWS_MOCK", "").lower() == "true":
        kwargs["aws_access_key_id"] = "test"
        kwargs["aws_secret_access_key"] = "test"
    return kwargs


def _ddb_client():
    return boto3.client("dynamodb", **_client_kwargs("DYNAMODB_ENDPOINT_URL"))


def _ddb_resource():
    return boto3.resource("dynamodb", **_client_kwargs("DYNAMODB_ENDPOINT_URL"))


def _sns_client():
    return boto3.client("sns", **_client_kwargs("SNS_ENDPOINT_URL"))


def _table_name() -> str:
    return os.environ.get("DYNAMODB_TABLE_NAME", "moor_data")


def _now_ms() -> int:
    return int(time.time() * 1000)


def _get_item(table, pk: str, sk: str) -> Optional[dict[str, Any]]:
    resp = table.get_item(Key={"PK": pk, "SK": sk}, ConsistentRead=True)
    item = resp.get("Item")
    return _to_python(item) if item else None


def _response(status_code: int, body: dict[str, Any]) -> dict[str, Any]:
    return {"statusCode": status_code, "body": body}


def _request_hash(payload: dict[str, Any]) -> str:
    canonical = json.dumps(
        {
            "batch_id": payload["batch_id"],
            "shelter_id": payload["shelter_id"],
            "volunteer_id": payload["volunteer_id"],
            "quantity": int(payload["quantity"]),
        },
        sort_keys=True,
        separators=(",", ":"),
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _resolve_sns_topic_arn(table) -> Optional[str]:
    settings_item = _get_item(table, "SETTINGS", "GLOBAL")
    if settings_item and settings_item.get("sns_topic_arn"):
        return settings_item["sns_topic_arn"]
    env_arn = os.environ.get("SNS_TOPIC_ARN")
    if env_arn:
        return env_arn
    # Auto-create topic in local/mock or AWS when not yet set, and persist to SETTINGS
    try:
        sns = _sns_client()
        resp = sns.create_topic(Name="moor-volunteer-alerts")
        arn = resp.get("TopicArn")
        if arn:
            table.update_item(
                Key={"PK": "SETTINGS", "SK": "GLOBAL"},
                UpdateExpression="SET sns_topic_arn = if_not_exists(sns_topic_arn, :arn), updated_at_ms = :now",
                ExpressionAttributeValues={":arn": arn, ":now": _now_ms()},
            )
        return arn
    except Exception:
        return None


def _publish_low_stock_alerts(
    table,
    shelter: dict[str, Any],
    only_key: Optional[str] = None,
) -> list[dict[str, Any]]:
    thresholds: dict[str, int] = shelter.get("thresholds") or {}
    stock: dict[str, int] = shelter.get("stock") or {}
    if not thresholds:
        return []

    keys_to_check = [only_key] if only_key else list(thresholds.keys())
    alerts_sent: list[dict[str, Any]] = []
    topic_arn: Optional[str] = None

    for key in keys_to_check:
        if key not in thresholds:
            continue
        threshold = int(thresholds[key])
        if threshold <= 0:
            continue
        current = int(stock.get(key, 0))
        if current >= threshold:
            continue

        cat_id, size_id = key.split("::", 1)
        cat_item = _get_item(table, "CATEGORY", cat_id)
        size_item = _get_item(table, "SIZE", size_id)
        cat_name = cat_item["name"] if cat_item else cat_id
        size_name = size_item["name"] if size_item else size_id

        if topic_arn is None:
            topic_arn = _resolve_sns_topic_arn(table)

        sns_message_id: Optional[str] = None
        publish_status = "logged_no_topic"
        subject = f"Moor Low-Stock Beacon: {shelter['name']} ({cat_name} / {size_name})"
        message_payload = {
            "event": "SHELTER_LOW_STOCK",
            "shelter_id": shelter["id"],
            "shelter_name": shelter["name"],
            "berth_code": shelter.get("berth_code"),
            "category_id": cat_id,
            "category_name": cat_name,
            "size_id": size_id,
            "size_name": size_name,
            "current_stock": current,
            "threshold": threshold,
            "deficit": threshold - current,
            "timestamp_ms": _now_ms(),
        }

        if topic_arn:
            try:
                sns = _sns_client()
                sns_resp = sns.publish(
                    TopicArn=topic_arn,
                    Subject=subject[:100],
                    Message=json.dumps(message_payload),
                    MessageAttributes={
                        "shelter_id": {"DataType": "String", "StringValue": shelter["id"]},
                        "category_id": {"DataType": "String", "StringValue": cat_id},
                        "size_id": {"DataType": "String", "StringValue": size_id},
                    },
                )
                sns_message_id = sns_resp.get("MessageId")
                publish_status = "published"
            except Exception as exc:
                publish_status = f"sns_error: {exc}"

        alert_id = str(uuid.uuid4())
        now_ms = _now_ms()
        alert_item = {
            "PK": "ALERT",
            "SK": f"{now_ms:015d}#{alert_id}",
            "id": alert_id,
            "shelter_id": shelter["id"],
            "shelter_name": shelter["name"],
            "category_id": cat_id,
            "category_name": cat_name,
            "size_id": size_id,
            "size_name": size_name,
            "current_stock": current,
            "threshold": threshold,
            "deficit": threshold - current,
            "sns_topic_arn": topic_arn,
            "sns_message_id": sns_message_id,
            "status": publish_status,
            "created_at_ms": now_ms,
        }
        table.put_item(Item={k: v for k, v in alert_item.items() if v is not None})
        alerts_sent.append(_to_python(alert_item))

    return alerts_sent


def _expire_claim_tx(ddb_client, table_name: str, claim: dict[str, Any], now_ms: int) -> bool:
    claim_id = claim["id"]
    batch_id = claim["batch_id"]
    qty = int(claim["quantity"])
    current_status = claim.get("status", "pending")
    if current_status not in ("pending", "reserved"):
        return False
    history_entry = {"M": {"stage": {"S": "cancelled"}, "timestamp_ms": {"N": str(now_ms)}, "reason": {"S": "expired"}}}

    try:
        ddb_client.transact_write_items(
            TransactItems=[
                {
                    "Update": {
                        "TableName": table_name,
                        "Key": {"PK": {"S": "CLAIM"}, "SK": {"S": claim_id}},
                        "ConditionExpression": "attribute_exists(PK) AND #st = :expected_st AND expires_at_ms <= :now",
                        "UpdateExpression": (
                            "SET #st = :cancelled, GSI1PK = :gsi_cancelled, "
                            "cancel_reason = :expired, is_expired = :true, "
                            "cancelled_at_ms = :now, updated_at_ms = :now, "
                            "stage_history = list_append(if_not_exists(stage_history, :empty_list), :entry)"
                        ),
                        "ExpressionAttributeNames": {"#st": "status"},
                        "ExpressionAttributeValues": {
                            ":expected_st": {"S": current_status},
                            ":cancelled": {"S": "cancelled"},
                            ":gsi_cancelled": {"S": "CLAIM_STATUS#cancelled"},
                            ":expired": {"S": "expired"},
                            ":true": {"BOOL": True},
                            ":now": {"N": str(now_ms)},
                            ":empty_list": {"L": []},
                            ":entry": {"L": [history_entry]},
                        },
                    }
                },
                {
                    "Update": {
                        "TableName": table_name,
                        "Key": {"PK": {"S": "BATCH"}, "SK": {"S": batch_id}},
                        "ConditionExpression": "attribute_exists(PK) AND reserved_qty >= :qty",
                        "UpdateExpression": (
                            "SET reserved_qty = reserved_qty - :qty, "
                            "available_qty = available_qty + :qty, "
                            "updated_at_ms = :now"
                        ),
                        "ExpressionAttributeValues": {
                            ":qty": {"N": str(qty)},
                            ":now": {"N": str(now_ms)},
                        },
                    }
                },
            ]
        )
        return True
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") == "TransactionCanceledException":
            return False
        raise


def sweep_expired_claims(payload: dict[str, Any]) -> dict[str, Any]:
    table_name = _table_name()
    table = _ddb_resource().Table(table_name)
    ddb_client = _ddb_client()
    now_ms = int(payload.get("now_ms") or _now_ms())
    filter_batch_id = payload.get("batch_id")

    expired_ids: list[str] = []
    # Query GSI1 for pending and legacy reserved claims whose expires_at_ms <= now_ms
    upper_sk = f"{now_ms:015d}~"
    for gsi_pk in ("CLAIM_STATUS#pending", "CLAIM_STATUS#reserved"):
        kwargs: dict[str, Any] = {
            "IndexName": "GSI1",
            "KeyConditionExpression": Key("GSI1PK").eq(gsi_pk) & Key("GSI1SK").lte(upper_sk),
        }

        while True:
            resp = table.query(**kwargs)
            for raw_claim in resp.get("Items", []):
                claim = _to_python(raw_claim)
                if filter_batch_id and claim.get("batch_id") != filter_batch_id:
                    continue
                if int(claim.get("expires_at_ms", 0)) <= now_ms:
                    if _expire_claim_tx(ddb_client, table_name, claim, now_ms):
                        expired_ids.append(claim["id"])
            last_key = resp.get("LastEvaluatedKey")
            if not last_key:
                break
            kwargs["ExclusiveStartKey"] = last_key

    return _response(200, {"expired_count": len(expired_ids), "expired_claim_ids": expired_ids})


def create_batch(payload: dict[str, Any]) -> dict[str, Any]:
    table_name = _table_name()
    table = _ddb_resource().Table(table_name)

    centre = _get_item(table, "CENTRE", payload["centre_id"])
    if not centre:
        return _response(404, {"detail": "Donation centre not found"})
    category = _get_item(table, "CATEGORY", payload["category_id"])
    if not category:
        return _response(404, {"detail": "Category not found"})
    size = _get_item(table, "SIZE", payload["size_id"])
    if not size:
        return _response(404, {"detail": "Size not found"})

    qty = int(payload["quantity"])
    if qty <= 0:
        return _response(422, {"detail": "Quantity must be greater than zero"})

    now_ms = _now_ms()
    batch_id = str(uuid.uuid4())
    item = {
        "PK": "BATCH",
        "SK": batch_id,
        "id": batch_id,
        "centre_id": payload["centre_id"],
        "category_id": payload["category_id"],
        "size_id": payload["size_id"],
        "boat_name": payload["boat_name"],
        "item_label": payload.get("item_label"),
        "total_qty": qty,
        "available_qty": qty,
        "reserved_qty": 0,
        "in_transit_qty": 0,
        "delivered_qty": 0,
        "created_at_ms": now_ms,
        "updated_at_ms": now_ms,
    }
    clean = {k: v for k, v in item.items() if v is not None}
    table.put_item(Item=clean)
    return _response(201, {"batch": _to_python(clean)})


def update_batch(payload: dict[str, Any]) -> dict[str, Any]:
    table_name = _table_name()
    table = _ddb_resource().Table(table_name)
    batch_id = payload["batch_id"]
    existing = _get_item(table, "BATCH", batch_id)
    if not existing:
        return _response(404, {"detail": "Stock batch not found"})

    if payload.get("centre_id") and not _get_item(table, "CENTRE", payload["centre_id"]):
        return _response(404, {"detail": "Donation centre not found"})
    if payload.get("category_id") and not _get_item(table, "CATEGORY", payload["category_id"]):
        return _response(404, {"detail": "Category not found"})
    if payload.get("size_id") and not _get_item(table, "SIZE", payload["size_id"]):
        return _response(404, {"detail": "Size not found"})

    now_ms = _now_ms()
    set_parts = ["updated_at_ms = :now"]
    expr_values: dict[str, Any] = {":now": now_ms}
    expr_names: dict[str, str] = {}

    for field in ("boat_name", "item_label", "centre_id", "category_id", "size_id"):
        if field in payload and payload[field] is not None:
            set_parts.append(f"#{field} = :{field}")
            expr_names[f"#{field}"] = field
            expr_values[f":{field}"] = payload[field]

    condition_expr = "attribute_exists(PK)"
    if payload.get("total_qty") is not None:
        new_total = int(payload["total_qty"])
        committed = (
            int(existing.get("reserved_qty", 0))
            + int(existing.get("in_transit_qty", 0))
            + int(existing.get("delivered_qty", 0))
        )
        if new_total < committed:
            return _response(
                409,
                {
                    "detail": (
                        f"Cannot reduce total quantity to {new_total}; "
                        f"{committed} units are already reserved, in transit, or delivered."
                    )
                },
            )
        new_avail = new_total - committed
        set_parts.append("total_qty = :new_total")
        set_parts.append("available_qty = :new_avail")
        expr_values[":new_total"] = new_total
        expr_values[":new_avail"] = new_avail
        expr_values[":expected_reserved"] = int(existing.get("reserved_qty", 0))
        expr_values[":expected_transit"] = int(existing.get("in_transit_qty", 0))
        expr_values[":expected_delivered"] = int(existing.get("delivered_qty", 0))
        condition_expr = (
            "attribute_exists(PK) AND reserved_qty = :expected_reserved "
            "AND in_transit_qty = :expected_transit AND delivered_qty = :expected_delivered"
        )

    update_kwargs: dict[str, Any] = {
        "Key": {"PK": "BATCH", "SK": batch_id},
        "UpdateExpression": "SET " + ", ".join(set_parts),
        "ConditionExpression": condition_expr,
        "ExpressionAttributeValues": expr_values,
        "ReturnValues": "ALL_NEW",
    }
    if expr_names:
        update_kwargs["ExpressionAttributeNames"] = expr_names

    try:
        resp = table.update_item(**update_kwargs)
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
            return _response(409, {"detail": "Batch inventory changed concurrently; retry update"})
        raise

    return _response(200, {"batch": _to_python(resp["Attributes"])})


def delete_batch(payload: dict[str, Any]) -> dict[str, Any]:
    table_name = _table_name()
    table = _ddb_resource().Table(table_name)
    batch_id = payload["batch_id"]

    try:
        table.delete_item(
            Key={"PK": "BATCH", "SK": batch_id},
            ConditionExpression="attribute_exists(PK) AND reserved_qty = :zero AND in_transit_qty = :zero",
            ExpressionAttributeValues={":zero": 0},
        )
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
            existing = _get_item(table, "BATCH", batch_id)
            if not existing:
                return _response(404, {"detail": "Stock batch not found"})
            return _response(
                409,
                {"detail": "Cannot delete boat while stock is reserved or in transit"},
            )
        raise

    return _response(200, {"deleted": True, "batch_id": batch_id})


def create_claim(payload: dict[str, Any]) -> dict[str, Any]:
    table_name = _table_name()
    table = _ddb_resource().Table(table_name)
    ddb_client = _ddb_client()

    idempotency_key = str(payload["idempotency_key"]).strip()
    if not idempotency_key:
        return _response(422, {"detail": "idempotency_key is required"})

    qty = int(payload["quantity"])
    if qty <= 0:
        return _response(422, {"detail": "Claim quantity must be greater than zero"})

    req_hash = _request_hash(payload)

    # 1. Fast idempotency check
    existing_idem = _get_item(table, "IDEMPOTENCY", idempotency_key)
    if existing_idem:
        if existing_idem.get("request_hash") != req_hash:
            return _response(
                409,
                {"detail": "Idempotency key already used with different claim parameters"},
            )
        existing_claim = _get_item(table, "CLAIM", existing_idem["claim_id"])
        if existing_claim:
            return _response(200, {"claim": existing_claim, "idempotent_replay": True})

    # 2. Reclaim any expired reservations on this batch before evaluating available stock
    sweep_expired_claims({"batch_id": payload["batch_id"]})

    # 3. Resolve expiry duration strictly from DynamoDB settings (or explicit request override)
    expiry_seconds = payload.get("expiry_seconds")
    if expiry_seconds is None:
        settings_item = _get_item(table, "SETTINGS", "GLOBAL")
        if settings_item and settings_item.get("reservation_expiry_seconds") is not None:
            expiry_seconds = int(settings_item["reservation_expiry_seconds"])

    if expiry_seconds is None or int(expiry_seconds) <= 0:
        return _response(
            422,
            {
                "detail": (
                    "Reservation expiry time is not configured. "
                    "Configure reservation_expiry_seconds in Settings first."
                )
            },
        )

    # 4. Validate batch, shelter, and volunteer exist
    batch = _get_item(table, "BATCH", payload["batch_id"])
    if not batch:
        return _response(404, {"detail": "Stock batch (boat) not found"})
    shelter = _get_item(table, "SHELTER", payload["shelter_id"])
    if not shelter:
        return _response(404, {"detail": "Shelter (berth) not found"})
    volunteer = _get_item(table, "VOLUNTEER", payload["volunteer_id"])
    if not volunteer:
        return _response(404, {"detail": "Volunteer not found"})
    if not volunteer.get("active", True):
        return _response(409, {"detail": "Volunteer is marked inactive"})

    now_ms = _now_ms()
    expires_at_ms = now_ms + int(expiry_seconds) * 1000
    claim_id = str(uuid.uuid4())

    claim_item = {
        "PK": "CLAIM",
        "SK": claim_id,
        "GSI1PK": "CLAIM_STATUS#pending",
        "GSI1SK": f"{expires_at_ms:015d}#{claim_id}",
        "id": claim_id,
        "batch_id": batch["id"],
        "centre_id": batch["centre_id"],
        "shelter_id": shelter["id"],
        "volunteer_id": volunteer["id"],
        "category_id": batch["category_id"],
        "size_id": batch["size_id"],
        "quantity": qty,
        "status": "pending",
        "idempotency_key": idempotency_key,
        "is_expired": False,
        "stage_history": [{"stage": "pending", "timestamp_ms": now_ms}],
        "created_at_ms": now_ms,
        "expires_at_ms": expires_at_ms,
        "updated_at_ms": now_ms,
    }

    idem_item = {
        "PK": "IDEMPOTENCY",
        "SK": idempotency_key,
        "idempotency_key": idempotency_key,
        "claim_id": claim_id,
        "request_hash": req_hash,
        "created_at_ms": now_ms,
    }

    try:
        ddb_client.transact_write_items(
            TransactItems=[
                {
                    "Put": {
                        "TableName": table_name,
                        "Item": {k: _to_ddb_attr(v) for k, v in idem_item.items()},
                        "ConditionExpression": "attribute_not_exists(PK)",
                    }
                },
                {
                    "Update": {
                        "TableName": table_name,
                        "Key": {"PK": {"S": "BATCH"}, "SK": {"S": batch["id"]}},
                        "ConditionExpression": "attribute_exists(PK) AND available_qty >= :qty",
                        "UpdateExpression": (
                            "SET available_qty = available_qty - :qty, "
                            "reserved_qty = reserved_qty + :qty, "
                            "updated_at_ms = :now"
                        ),
                        "ExpressionAttributeValues": {
                            ":qty": {"N": str(qty)},
                            ":now": {"N": str(now_ms)},
                        },
                    }
                },
                {
                    "Put": {
                        "TableName": table_name,
                        "Item": {k: _to_ddb_attr(v) for k, v in claim_item.items()},
                        "ConditionExpression": "attribute_not_exists(PK)",
                    }
                },
            ]
        )
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") != "TransactionCanceledException":
            raise
        reasons = exc.response.get("CancellationReasons", [])
        # Reason 0 = IDEMPOTENCY lock collision
        if len(reasons) > 0 and reasons[0].get("Code") == "ConditionalCheckFailed":
            existing_idem = _get_item(table, "IDEMPOTENCY", idempotency_key)
            if existing_idem:
                if existing_idem.get("request_hash") != req_hash:
                    return _response(
                        409,
                        {"detail": "Idempotency key already used with different claim parameters"},
                    )
                existing_claim = _get_item(table, "CLAIM", existing_idem["claim_id"])
                if existing_claim:
                    return _response(200, {"claim": existing_claim, "idempotent_replay": True})
        # Reason 1 = BATCH available_qty insufficient
        fresh_batch = _get_item(table, "BATCH", batch["id"])
        remaining_qty = int(fresh_batch.get("available_qty", 0)) if fresh_batch else 0
        return _response(
            409,
            {
                "error": "Already held",
                "detail": f"Already held — already moored; {remaining_qty} remaining on this crate",
                "remaining_qty": remaining_qty,
            },
        )

    return _response(201, {"claim": claim_item, "idempotent_replay": False})


def transition_claim(payload: dict[str, Any]) -> dict[str, Any]:
    table_name = _table_name()
    table = _ddb_resource().Table(table_name)
    ddb_client = _ddb_client()

    claim_id = payload["claim_id"]
    action = payload.get("action")
    target_status = payload.get("status")
    now_ms = _now_ms()

    if not action and not target_status:
        return _response(422, {"detail": "Either 'action' or 'status' is required"})

    claim = _get_item(table, "CLAIM", claim_id)
    if not claim:
        return _response(404, {"detail": "Claim not found"})

    current_status = claim["status"]
    qty = int(claim["quantity"])
    batch_id = claim["batch_id"]
    shelter_id = claim["shelter_id"]

    # Map action <-> target status
    action_to_status = {
        "assign": "assigned",
        "pick_up": "picked_up",
        "in_transit": "in_transit",
        "depart": "in_transit",
        "deliver": "delivered",
        "cancel": "cancelled",
    }
    if target_status is None:
        if action not in action_to_status:
            return _response(400, {"detail": f"Unknown transition action: {action}"})
        target_status = action_to_status[action]

    # If claim is pending/reserved and already past expiry, auto-expire it immediately
    if current_status in ("pending", "reserved") and now_ms > int(claim["expires_at_ms"]):
        _expire_claim_tx(ddb_client, table_name, claim, now_ms)
        if target_status != "cancelled":
            return _response(
                409,
                {"detail": "Reservation expired — claim released and stock returned to crate"},
            )
        updated_claim = _get_item(table, "CLAIM", claim_id)
        return _response(200, {"claim": updated_claim})

    def _history_entry(stage: str, reason: Optional[str] = None) -> dict[str, Any]:
        m: dict[str, Any] = {
            "stage": {"S": stage},
            "timestamp_ms": {"N": str(now_ms)},
        }
        if reason:
            m["reason"] = {"S": reason}
        return {"M": m}

    # Strict stage progression: pending -> assigned -> picked_up -> in_transit -> delivered
    # (plus legacy `action == "depart"` shortcut for backward compatibility with existing tests)
    strict_next = {
        "pending": "assigned",
        "reserved": "assigned",
        "assigned": "picked_up",
        "picked_up": "in_transit",
        "in_transit": "delivered",
    }
    active_cancellable = ("pending", "reserved", "assigned", "picked_up", "in_transit")

    if target_status == "cancelled":
        if current_status not in active_cancellable:
            return _response(
                409,
                {"detail": f"Cannot cancel claim in status '{current_status}'"},
            )
        batch_source_field = "in_transit_qty" if current_status == "in_transit" else "reserved_qty"
        try:
            ddb_client.transact_write_items(
                TransactItems=[
                    {
                        "Update": {
                            "TableName": table_name,
                            "Key": {"PK": {"S": "CLAIM"}, "SK": {"S": claim_id}},
                            "ConditionExpression": "attribute_exists(PK) AND #st = :expected_st",
                            "UpdateExpression": (
                                "SET #st = :cancelled, GSI1PK = :gsi, "
                                "cancel_reason = :reason, cancelled_at_ms = :now, updated_at_ms = :now, "
                                "stage_history = list_append(if_not_exists(stage_history, :empty_list), :entry)"
                            ),
                            "ExpressionAttributeNames": {"#st": "status"},
                            "ExpressionAttributeValues": {
                                ":expected_st": {"S": current_status},
                                ":cancelled": {"S": "cancelled"},
                                ":gsi": {"S": "CLAIM_STATUS#cancelled"},
                                ":reason": {"S": "volunteer_cancelled"},
                                ":now": {"N": str(now_ms)},
                                ":empty_list": {"L": []},
                                ":entry": {"L": [_history_entry("cancelled", "volunteer_cancelled")]},
                            },
                        }
                    },
                    {
                        "Update": {
                            "TableName": table_name,
                            "Key": {"PK": {"S": "BATCH"}, "SK": {"S": batch_id}},
                            "ConditionExpression": f"attribute_exists(PK) AND {batch_source_field} >= :qty",
                            "UpdateExpression": (
                                f"SET {batch_source_field} = {batch_source_field} - :qty, "
                                "available_qty = available_qty + :qty, "
                                "updated_at_ms = :now"
                            ),
                            "ExpressionAttributeValues": {
                                ":qty": {"N": str(qty)},
                                ":now": {"N": str(now_ms)},
                            },
                        }
                    },
                ]
            )
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") == "TransactionCanceledException":
                return _response(409, {"detail": "Could not cancel claim; status changed concurrently"})
            raise

    elif target_status in ("assigned", "picked_up"):
        expected_next = strict_next.get(current_status)
        if expected_next != target_status:
            return _response(
                409,
                {
                    "detail": (
                        f"Invalid stage transition from '{current_status}' to '{target_status}'; "
                        f"next valid stage is '{expected_next or 'none'}'"
                    )
                },
            )
        ts_field = "assigned_at_ms" if target_status == "assigned" else "picked_up_at_ms"
        try:
            ddb_client.transact_write_items(
                TransactItems=[
                    {
                        "Update": {
                            "TableName": table_name,
                            "Key": {"PK": {"S": "CLAIM"}, "SK": {"S": claim_id}},
                            "ConditionExpression": "attribute_exists(PK) AND #st = :expected_st",
                            "UpdateExpression": (
                                f"SET #st = :target_st, GSI1PK = :gsi, "
                                f"{ts_field} = :now, updated_at_ms = :now, "
                                "stage_history = list_append(if_not_exists(stage_history, :empty_list), :entry)"
                            ),
                            "ExpressionAttributeNames": {"#st": "status"},
                            "ExpressionAttributeValues": {
                                ":expected_st": {"S": current_status},
                                ":target_st": {"S": target_status},
                                ":gsi": {"S": f"CLAIM_STATUS#{target_status}"},
                                ":now": {"N": str(now_ms)},
                                ":empty_list": {"L": []},
                                ":entry": {"L": [_history_entry(target_status)]},
                            },
                        }
                    }
                ]
            )
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") == "TransactionCanceledException":
                return _response(409, {"detail": "Claim status changed concurrently; retry"})
            raise

    elif target_status == "in_transit":
        is_legacy_depart = action == "depart"
        allowed_sources = ("pending", "reserved", "picked_up") if is_legacy_depart else ("picked_up",)
        if current_status not in allowed_sources:
            expected_next = strict_next.get(current_status)
            return _response(
                409,
                {
                    "detail": (
                        f"Invalid stage transition from '{current_status}' to 'in_transit'; "
                        f"next valid stage is '{expected_next or 'none'}'"
                    )
                },
            )
        claim_cond = (
            "attribute_exists(PK) AND #st = :expected_st AND expires_at_ms >= :now"
            if current_status in ("pending", "reserved")
            else "attribute_exists(PK) AND #st = :expected_st"
        )
        try:
            ddb_client.transact_write_items(
                TransactItems=[
                    {
                        "Update": {
                            "TableName": table_name,
                            "Key": {"PK": {"S": "CLAIM"}, "SK": {"S": claim_id}},
                            "ConditionExpression": claim_cond,
                            "UpdateExpression": (
                                "SET #st = :in_transit, GSI1PK = :gsi, "
                                "in_transit_at_ms = :now, departed_at_ms = :now, updated_at_ms = :now, "
                                "stage_history = list_append(if_not_exists(stage_history, :empty_list), :entry)"
                            ),
                            "ExpressionAttributeNames": {"#st": "status"},
                            "ExpressionAttributeValues": {
                                ":expected_st": {"S": current_status},
                                ":in_transit": {"S": "in_transit"},
                                ":gsi": {"S": "CLAIM_STATUS#in_transit"},
                                ":now": {"N": str(now_ms)},
                                ":empty_list": {"L": []},
                                ":entry": {"L": [_history_entry("in_transit")]},
                            },
                        }
                    },
                    {
                        "Update": {
                            "TableName": table_name,
                            "Key": {"PK": {"S": "BATCH"}, "SK": {"S": batch_id}},
                            "ConditionExpression": "attribute_exists(PK) AND reserved_qty >= :qty",
                            "UpdateExpression": (
                                "SET reserved_qty = reserved_qty - :qty, "
                                "in_transit_qty = in_transit_qty + :qty, "
                                "updated_at_ms = :now"
                            ),
                            "ExpressionAttributeValues": {
                                ":qty": {"N": str(qty)},
                                ":now": {"N": str(now_ms)},
                            },
                        }
                    },
                ]
            )
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") == "TransactionCanceledException":
                return _response(409, {"detail": "Reservation expired or status changed concurrently"})
            raise

    elif target_status == "delivered":
        if current_status != "in_transit":
            expected_next = strict_next.get(current_status)
            return _response(
                409,
                {
                    "detail": (
                        f"Invalid stage transition from '{current_status}' to 'delivered'; "
                        f"next valid stage is '{expected_next or 'none'}'"
                    )
                },
            )

        stock_key = f"{claim['category_id']}::{claim['size_id']}"

        # Ensure shelter stock map exists before incrementing nested key
        shelter = _get_item(table, "SHELTER", shelter_id)
        if not shelter:
            return _response(404, {"detail": "Destination shelter not found"})
        if "stock" not in shelter or shelter["stock"] is None:
            table.update_item(
                Key={"PK": "SHELTER", "SK": shelter_id},
                UpdateExpression="SET stock = if_not_exists(stock, :empty)",
                ExpressionAttributeValues={":empty": {}},
            )

        try:
            ddb_client.transact_write_items(
                TransactItems=[
                    {
                        "Update": {
                            "TableName": table_name,
                            "Key": {"PK": {"S": "CLAIM"}, "SK": {"S": claim_id}},
                            "ConditionExpression": "attribute_exists(PK) AND #st = :expected_st",
                            "UpdateExpression": (
                                "SET #st = :delivered, GSI1PK = :gsi, "
                                "delivered_at_ms = :now, updated_at_ms = :now, "
                                "stage_history = list_append(if_not_exists(stage_history, :empty_list), :entry)"
                            ),
                            "ExpressionAttributeNames": {"#st": "status"},
                            "ExpressionAttributeValues": {
                                ":expected_st": {"S": current_status},
                                ":delivered": {"S": "delivered"},
                                ":gsi": {"S": "CLAIM_STATUS#delivered"},
                                ":now": {"N": str(now_ms)},
                                ":empty_list": {"L": []},
                                ":entry": {"L": [_history_entry("delivered")]},
                            },
                        }
                    },
                    {
                        "Update": {
                            "TableName": table_name,
                            "Key": {"PK": {"S": "BATCH"}, "SK": {"S": batch_id}},
                            "ConditionExpression": "attribute_exists(PK) AND in_transit_qty >= :qty",
                            "UpdateExpression": (
                                "SET in_transit_qty = in_transit_qty - :qty, "
                                "delivered_qty = delivered_qty + :qty, "
                                "updated_at_ms = :now"
                            ),
                            "ExpressionAttributeValues": {
                                ":qty": {"N": str(qty)},
                                ":now": {"N": str(now_ms)},
                            },
                        }
                    },
                    {
                        "Update": {
                            "TableName": table_name,
                            "Key": {"PK": {"S": "SHELTER"}, "SK": {"S": shelter_id}},
                            "ConditionExpression": "attribute_exists(PK)",
                            "UpdateExpression": (
                                "SET stock.#skey = if_not_exists(stock.#skey, :zero) + :qty, "
                                "updated_at_ms = :now"
                            ),
                            "ExpressionAttributeNames": {"#skey": stock_key},
                            "ExpressionAttributeValues": {
                                ":zero": {"N": "0"},
                                ":qty": {"N": str(qty)},
                                ":now": {"N": str(now_ms)},
                            },
                        }
                    },
                ]
            )
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") == "TransactionCanceledException":
                return _response(409, {"detail": "Could not deliver claim; status changed or expired"})
            raise
    else:
        return _response(400, {"detail": f"Unknown transition target status: {target_status}"})

    updated_claim = _get_item(table, "CLAIM", claim_id)
    return _response(200, {"claim": updated_claim})


def adjust_shelter_stock(payload: dict[str, Any]) -> dict[str, Any]:
    table = _ddb_resource().Table(_table_name())
    shelter_id = payload["shelter_id"]
    cat_id = payload["category_id"]
    size_id = payload["size_id"]
    delta = int(payload["delta"])

    shelter = _get_item(table, "SHELTER", shelter_id)
    if not shelter:
        return _response(404, {"detail": "Shelter not found"})

    stock_key = f"{cat_id}::{size_id}"
    stock = shelter.get("stock") or {}
    current = int(stock.get(stock_key, 0))
    if current + delta < 0:
        return _response(
            400,
            {"detail": f"Cannot reduce stock by {abs(delta)}; current stock is {current}"},
        )

    if "stock" not in shelter or shelter["stock"] is None:
        table.update_item(
            Key={"PK": "SHELTER", "SK": shelter_id},
            UpdateExpression="SET stock = if_not_exists(stock, :empty)",
            ExpressionAttributeValues={":empty": {}},
        )

    now_ms = _now_ms()
    if delta < 0:
        abs_delta = abs(delta)
        try:
            resp = table.update_item(
                Key={"PK": "SHELTER", "SK": shelter_id},
                ConditionExpression="attribute_exists(PK) AND stock.#skey >= :abs_delta",
                UpdateExpression="SET stock.#skey = stock.#skey - :abs_delta, updated_at_ms = :now",
                ExpressionAttributeNames={"#skey": stock_key},
                ExpressionAttributeValues={":abs_delta": abs_delta, ":now": now_ms},
                ReturnValues="ALL_NEW",
            )
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
                return _response(409, {"detail": "Shelter stock changed concurrently; retry adjustment"})
            raise
    else:
        resp = table.update_item(
            Key={"PK": "SHELTER", "SK": shelter_id},
            ConditionExpression="attribute_exists(PK)",
            UpdateExpression="SET stock.#skey = if_not_exists(stock.#skey, :zero) + :delta, updated_at_ms = :now",
            ExpressionAttributeNames={"#skey": stock_key},
            ExpressionAttributeValues={":zero": 0, ":delta": delta, ":now": now_ms},
            ReturnValues="ALL_NEW",
        )

    updated_shelter = _to_python(resp["Attributes"])
    alerts = _publish_low_stock_alerts(table, updated_shelter, only_key=stock_key)
    return _response(200, {"shelter": updated_shelter, "alerts_triggered": alerts})


def check_shelter_thresholds(payload: dict[str, Any]) -> dict[str, Any]:
    table = _ddb_resource().Table(_table_name())
    shelter_id = payload["shelter_id"]
    shelter = _get_item(table, "SHELTER", shelter_id)
    if not shelter:
        return _response(404, {"detail": "Shelter not found"})
    alerts = _publish_low_stock_alerts(table, shelter)
    return _response(200, {"shelter": shelter, "alerts_triggered": alerts})


_OPERATIONS = {
    "create_batch": create_batch,
    "update_batch": update_batch,
    "delete_batch": delete_batch,
    "create_claim": create_claim,
    "transition_claim": transition_claim,
    "sweep_expired_claims": sweep_expired_claims,
    "adjust_shelter_stock": adjust_shelter_stock,
    "check_shelter_thresholds": check_shelter_thresholds,
}


def handler(event: dict[str, Any], context: Any = None) -> dict[str, Any]:
    """AWS Lambda entrypoint for Moor inventory operations and scheduled expiry sweeps."""
    # Support EventBridge scheduled rule trigger directly
    if event.get("source") == "aws.events" or event.get("detail-type") == "Scheduled Event":
        return sweep_expired_claims({})

    operation = event.get("operation")
    payload = event.get("payload") or {}
    fn = _OPERATIONS.get(operation)
    if fn is None:
        return _response(400, {"detail": f"Unsupported inventory operation: {operation}"})
    return fn(payload)
