from __future__ import annotations

from decimal import Decimal
from typing import Any, Optional

from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError

from app.aws_clients import get_dynamodb_client, get_dynamodb_resource
from app.config import get_settings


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
    return to_python(clean)


def delete_entity(pk: str, sk: str) -> bool:
    table = get_table()
    try:
        table.delete_item(
            Key={"PK": pk, "SK": sk},
            ConditionExpression="attribute_exists(PK)",
        )
        return True
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
            return False
        raise
