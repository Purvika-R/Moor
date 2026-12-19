from functools import lru_cache
from typing import Optional

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Infrastructure settings loaded from environment variables.

    Contains no domain defaults (no centres, shelters, categories, sizes,
    thresholds, or reservation expiry durations).
    """

    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    aws_region: str = "us-east-1"
    aws_access_key_id: Optional[str] = None
    aws_secret_access_key: Optional[str] = None

    dynamodb_table_name: str = "moor_data"
    dynamodb_endpoint_url: Optional[str] = None
    sns_endpoint_url: Optional[str] = None
    lambda_endpoint_url: Optional[str] = None

    inventory_execution_mode: str = "local"  # "local" | "aws_lambda"
    inventory_lambda_name: str = "moor-inventory-lambda"

    sns_topic_arn: Optional[str] = None
    use_local_aws_mock: bool = False
    expiry_sweep_interval_seconds: int = 5
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"


@lru_cache
def get_settings() -> Settings:
    return Settings()
