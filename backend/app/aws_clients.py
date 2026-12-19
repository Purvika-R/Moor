from __future__ import annotations

from typing import Any, Optional

import boto3
from botocore.config import Config

from app.config import get_settings

_mock_instance: Any = None


def start_local_mock_if_enabled() -> None:
    """Start an in-process moto AWS mock when USE_LOCAL_AWS_MOCK=true."""
    global _mock_instance
    settings = get_settings()
    if settings.use_local_aws_mock and _mock_instance is None:
        from moto import mock_aws

        _mock_instance = mock_aws()
        _mock_instance.start()


def stop_local_mock_if_running() -> None:
    global _mock_instance
    if _mock_instance is not None:
        _mock_instance.stop()
        _mock_instance = None


def _client_kwargs(endpoint_url: Optional[str]) -> dict[str, Any]:
    settings = get_settings()
    kwargs: dict[str, Any] = {
        "region_name": settings.aws_region,
        "config": Config(retries={"max_attempts": 3, "mode": "standard"}),
    }
    if endpoint_url:
        kwargs["endpoint_url"] = endpoint_url
    if settings.aws_access_key_id and settings.aws_secret_access_key:
        kwargs["aws_access_key_id"] = settings.aws_access_key_id
        kwargs["aws_secret_access_key"] = settings.aws_secret_access_key
    elif settings.use_local_aws_mock or endpoint_url:
        kwargs["aws_access_key_id"] = "test"
        kwargs["aws_secret_access_key"] = "test"
    return kwargs


def get_dynamodb_client():
    settings = get_settings()
    return boto3.client("dynamodb", **_client_kwargs(settings.dynamodb_endpoint_url))


def get_dynamodb_resource():
    settings = get_settings()
    return boto3.resource("dynamodb", **_client_kwargs(settings.dynamodb_endpoint_url))


def get_sns_client():
    settings = get_settings()
    return boto3.client("sns", **_client_kwargs(settings.sns_endpoint_url))


def get_lambda_client():
    settings = get_settings()
    return boto3.client("lambda", **_client_kwargs(settings.lambda_endpoint_url))
