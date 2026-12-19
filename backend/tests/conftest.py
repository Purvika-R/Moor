from __future__ import annotations

import os
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from moto import mock_aws

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.config import get_settings
from app.main import create_app


@pytest.fixture()
def client(monkeypatch):
    monkeypatch.setenv("AWS_REGION", "us-east-1")
    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "test")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "test")
    monkeypatch.setenv("DYNAMODB_TABLE_NAME", "moor_test_table")
    monkeypatch.setenv("INVENTORY_EXECUTION_MODE", "local")
    monkeypatch.setenv("USE_LOCAL_AWS_MOCK", "false")
    monkeypatch.setenv("EXPIRY_SWEEP_INTERVAL_SECONDS", "60")
    monkeypatch.delenv("DYNAMODB_ENDPOINT_URL", raising=False)
    monkeypatch.delenv("SNS_ENDPOINT_URL", raising=False)
    monkeypatch.delenv("SNS_TOPIC_ARN", raising=False)

    get_settings.cache_clear()
    with mock_aws():
        app = create_app()
        with TestClient(app) as tc:
            yield tc
    get_settings.cache_clear()
