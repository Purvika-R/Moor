from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.aws_clients import start_local_mock_if_enabled, stop_local_mock_if_running
from app.config import get_settings
from app.db import ensure_table_exists, load_local_mock_snapshot, save_local_mock_snapshot
from app.expiry_worker import expiry_sweep_loop
from app.lambda_bridge import _sync_lambda_env
from app.routers.config_router import router as config_router
from app.routers.entities_router import router as entities_router
from app.routers.inventory_router import router as inventory_router


@asynccontextmanager
async def lifespan(_app: FastAPI):
    start_local_mock_if_enabled()
    _sync_lambda_env()
    ensure_table_exists()
    load_local_mock_snapshot()

    stop_event = asyncio.Event()
    worker_task = asyncio.create_task(expiry_sweep_loop(stop_event))
    try:
        yield
    finally:
        stop_event.set()
        await worker_task
        save_local_mock_snapshot()
        stop_local_mock_if_running()


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="Moor — Winter Donation Harbour API",
        version="1.0.0",
        lifespan=lifespan,
    )

    origins = [o.strip() for o in settings.cors_origins.split(",") if o.strip()]
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins or ["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(config_router)
    app.include_router(entities_router)
    app.include_router(inventory_router)

    @app.get("/api/health")
    def health() -> dict[str, str]:
        return {
            "status": "ok",
            "table": settings.dynamodb_table_name,
            "execution_mode": settings.inventory_execution_mode,
        }

    return app


app = create_app()
