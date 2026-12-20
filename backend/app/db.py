from __future__ import annotations

import json
import os
import threading
from decimal import Decimal
from pathlib import Path
from typing import Any, Optional

from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError

from app.aws_clients import get_dynamodb_client, get_dynamodb_resource
from app.config import get_settings

_LOCAL_MOCK_DATA_FILE = Path(__file__).resolve().parents[1] / "data" / "local_mock_db.json"
_SNAPSHOT_LOCK = threading.Lock()


def _local_mock_persistence_enabled() -> bool:
    settings = get_settings()
    return bool(settings.use_local_aws_mock and not settings.dynamodb_endpoint_url)


def save_local_mock_snapshot() -> None:
    """Persist the in-memory mock DynamoDB table to backend/data/local_mock_db.json."""
    if not _local_mock_persistence_enabled():
        return
    with _SNAPSHOT_LOCK:
        table = get_table()
        items: list[dict[str, Any]] = []
        kwargs: dict[str, Any] = {}
        while True:
            resp = table.scan(**kwargs)
            items.extend(resp.get("Items", []))
            last_key = resp.get("LastEvaluatedKey")
            if not last_key:
                break
            kwargs["ExclusiveStartKey"] = last_key

        payload = {
            "table_name": get_settings().dynamodb_table_name,
            "items": [to_python(item) for item in items],
        }
        _LOCAL_MOCK_DATA_FILE.parent.mkdir(parents=True, exist_ok=True)
        tmp_path = _LOCAL_MOCK_DATA_FILE.with_suffix(".tmp")
        tmp_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
        os.replace(tmp_path, _LOCAL_MOCK_DATA_FILE)


def load_local_mock_snapshot() -> int:
    """Restore mock DynamoDB items from backend/data/local_mock_db.json if present."""
    if not _local_mock_persistence_enabled():
        return 0
    if not _LOCAL_MOCK_DATA_FILE.exists():
        return 0
    try:
        raw = json.loads(_LOCAL_MOCK_DATA_FILE.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return 0
    items = raw.get("items") if isinstance(raw, dict) else None
    if not isinstance(items, list):
        return 0

    table = get_table()
    loaded = 0
    with _SNAPSHOT_LOCK:
        with table.batch_writer() as batch:
            for item in items:
                if isinstance(item, dict) and "PK" in item and "SK" in item:
                    batch.put_item(Item=to_dynamodb(item))
                    loaded += 1
    return loaded


def to_python(obj: Any) -> Any:
    """Recursively convert DynamoDB Decimals to int or float."""
    if isinstance(obj, list):
        return [to_python(x) for x in obj]
    if isinstance(obj, dict):
        return {k: to_python(v) for k, v in obj.items()}
    if isinstance(obj, Decimal):
        if obj % 1 == 0:
            return int(obj)
        return float(obj)
    return obj


def to_dynamodb(obj: Any) -> Any:
    """Recursively convert floats to Decimal for DynamoDB compatibility."""
    if isinstance(obj, list):
        return [to_dynamodb(x) for x in obj]
    if isinstance(obj, dict):
        return {k: to_dynamodb(v) for k, v in obj.items() if v is not None}
    if isinstance(obj, float):
        return Decimal(str(obj))
    return obj


def get_table():
    settings = get_settings()
    return get_dynamodb_resource().Table(settings.dynamodb_table_name)


def ensure_table_exists() -> None:
    """Create the single DynamoDB table with GSI1 if it does not already exist."""
    settings = get_settings()
    client = get_dynamodb_client()
    table_name = settings.dynamodb_table_name

    try:
        client.describe_table(TableName=table_name)
        return
    except ClientError as exc:
        code = exc.response.get("Error", {}).get("Code")
        if code != "ResourceNotFoundException":
            raise

    client.create_table(
        TableName=table_name,
        KeySchema=[
            {"AttributeName": "PK", "KeyType": "HASH"},
            {"AttributeName": "SK", "KeyType": "RANGE"},
        ],
        AttributeDefinitions=[
            {"AttributeName": "PK", "AttributeType": "S"},
            {"AttributeName": "SK", "AttributeType": "S"},
            {"AttributeName": "GSI1PK", "AttributeType": "S"},
            {"AttributeName": "GSI1SK", "AttributeType": "S"},
        ],
        GlobalSecondaryIndexes=[
            {
                "IndexName": "GSI1",
                "KeySchema": [
                    {"AttributeName": "GSI1PK", "KeyType": "HASH"},
                    {"AttributeName": "GSI1SK", "KeyType": "RANGE"},
                ],
                "Projection": {"ProjectionType": "ALL"},
            }
        ],
        BillingMode="PAY_PER_REQUEST",
    )
    waiter = client.get_waiter("table_exists")
    waiter.wait(TableName=table_name)


def query_partition(pk: str) -> list[dict[str, Any]]:
    table = get_table()
    items: list[dict[str, Any]] = []
    kwargs: dict[str, Any] = {"KeyConditionExpression": Key("PK").eq(pk)}
    while True:
        resp = table.query(**kwargs)
        items.extend(resp.get("Items", []))
        last_key = resp.get("LastEvaluatedKey")
        if not last_key:
            break
        kwargs["ExclusiveStartKey"] = last_key
    return [to_python(item) for item in items]


def query_gsi1(gsi1_pk: str, sk_prefix: Optional[str] = None) -> list[dict[str, Any]]:
    table = get_table()
    items: list[dict[str, Any]] = []
    cond = Key("GSI1PK").eq(gsi1_pk)
    if sk_prefix is not None:
        cond = cond & Key("GSI1SK").begins_with(sk_prefix)
    kwargs: dict[str, Any] = {
        "IndexName": "GSI1",
        "KeyConditionExpression": cond,
    }
    while True:
        resp = table.query(**kwargs)
        items.extend(resp.get("Items", []))
        last_key = resp.get("LastEvaluatedKey")
        if not last_key:
            break
        kwargs["ExclusiveStartKey"] = last_key
    return [to_python(item) for item in items]


def get_entity(pk: str, sk: str) -> Optional[dict[str, Any]]:
    table = get_table()
    resp = table.get_item(Key={"PK": pk, "SK": sk}, ConsistentRead=True)
    item = resp.get("Item")
    return to_python(item) if item else None


def put_entity(item: dict[str, Any]) -> dict[str, Any]:
    table = get_table()
    clean = to_dynamodb(item)
    table.put_item(Item=clean)
    save_local_mock_snapshot()
    return to_python(clean)


def delete_entity(pk: str, sk: str) -> bool:
    table = get_table()
    try:
        table.delete_item(
            Key={"PK": pk, "SK": sk},
            ConditionExpression="attribute_exists(PK)",
        )
        save_local_mock_snapshot()
        return True
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
            return False
        raise
