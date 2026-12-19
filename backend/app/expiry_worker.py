from __future__ import annotations

import asyncio
import logging

from app.config import get_settings
from app.lambda_bridge import invoke_inventory_lambda

logger = logging.getLogger("moor.expiry_worker")


async def expiry_sweep_loop(stop_event: asyncio.Event) -> None:
    """Periodically invoke the inventory Lambda to return expired reservations to dock."""
    settings = get_settings()
    interval = max(1, settings.expiry_sweep_interval_seconds)
    while not stop_event.is_set():
        try:
            await asyncio.to_thread(invoke_inventory_lambda, "sweep_expired_claims", {})
        except Exception as exc:  # pragma: no cover - defensive logging
            logger.warning("Expiry sweep failed: %s", exc)
        try:
            await asyncio.wait_for(stop_event.wait(), timeout=interval)
        except asyncio.TimeoutError:
            continue
