from __future__ import annotations

import json
import os
from typing import Any

from fastapi import HTTPException

from app.aws_clients import get_lambda_client
from app.config import get_settings
from app.db import save_local_mock_snapshot


def _sync_lambda_env() -> None:
    """Ensure os.environ reflects pydantic Settings for in-process Lambda execution."""
    settings = get_settings()
    os.environ.setdefault("AWS_REGION", settings.aws_region)
    os.environ["DYNAMODB_TABLE_NAME"] = settings.dynamodb_table_name
    if settings.dynamodb_endpoint_url:
        os.environ["DYNAMODB_ENDPOINT_URL"] = settings.dynamodb_endpoint_url
    if settings.sns_endpoint_url:
        os.environ["SNS_ENDPOINT_URL"] = settings.sns_endpoint_url
    if settings.sns_topic_arn:
        os.environ["SNS_TOPIC_ARN"] = settings.sns_topic_arn
    if settings.use_local_aws_mock:
        os.environ["USE_LOCAL_AWS_MOCK"] = "true"
    if settings.aws_access_key_id:
        os.environ["AWS_ACCESS_KEY_ID"] = settings.aws_access_key_id
    if settings.aws_secret_access_key:
        os.environ["AWS_SECRET_ACCESS_KEY"] = settings.aws_secret_access_key


def invoke_inventory_lambda(
    operation: str,
    payload: dict[str, Any],
    raise_on_error: bool = True,
) -> tuple[int, dict[str, Any]]:
    """Invoke the Moor inventory AWS Lambda (via boto3 Lambda or in-process handler)."""
    settings = get_settings()
    event = {"operation": operation, "payload": payload}

    if settings.inventory_execution_mode == "aws_lambda":
        client = get_lambda_client()
        resp = client.invoke(
            FunctionName=settings.inventory_lambda_name,
            InvocationType="RequestResponse",
            Payload=json.dumps(event).encode("utf-8"),
        )
        raw_payload = resp["Payload"].read().decode("utf-8")
        result = json.loads(raw_payload)
        if resp.get("FunctionError"):
            raise HTTPException(
                status_code=502,
                detail=f"Inventory Lambda execution error: {result}",
            )
    else:
        _sync_lambda_env()
        from lambdas.inventory import handler

        result = handler(event, None)

    status_code = int(result.get("statusCode", 500))
    body = result.get("body") or {}
    if isinstance(body, str):
        body = json.loads(body)

    if status_code >= 400 and raise_on_error:
        detail = body.get("detail") or body.get("error") or "Inventory Lambda error"
        raise HTTPException(status_code=status_code, detail=detail)

    if status_code < 400 and (
        operation != "sweep_expired_claims" or int(body.get("expired_count", 0)) > 0
    ):
        save_local_mock_snapshot()

    return status_code, body
