"""FastAPI surface for market data, analysis, signals, streams and backtests.

The server binds to localhost by default. It exposes no broker account, order,
credential or execution endpoint. Interactive API docs are available at /docs.
"""

from __future__ import annotations

import asyncio
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import Annotated, Any, Literal

from fastapi import (
    FastAPI,
    Header,
    HTTPException,
    Query,
    Request,
    WebSocket,
    WebSocketDisconnect,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field

from .backtest import BacktestRequest, Backtester
from .config import Settings, load_settings
from .engine import Engine
from .instruments import get_instrument
from .models import Market, iso
from .provider_research import PROVIDER_RESEARCH
from .providers import MarketDataProvider
from .sessions import current_sessions
from .stream import BrokerLimitError


class BacktestPayload(BaseModel):
    instrument: str = Field(min_length=3, max_length=24)
    bars: int = Field(default=400, ge=220, le=1200)
    max_hold_bars: int = Field(default=96, ge=4, le=1000)
    walk_forward: float = Field(default=0.7, ge=0.5, le=0.9)
    baseline_interval: int = Field(default=20, ge=5, le=200)
    min_confidence: int = Field(default=65, ge=0, le=100)


class CancelPayload(BaseModel):
    reason: str = Field(default="Signal cancelled by the operator.", max_length=240)


def _parse_market(value: str | None) -> Market | None:
    if value is None or value == "":
        return None
    try:
        return Market.parse(value)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


def _parse_channels(value: str | None) -> list[str]:
    if not value:
        return ["signals", "engine"]
    return [item.strip() for item in value.split(",") if item.strip()]


def _parse_last_event_id(value: str | None) -> int | None:
    if value is None or value == "":
        return None
    try:
        return int(value)
    except ValueError:
        return None


def create_app(
    settings: Settings | None = None,
    *,
    provider: MarketDataProvider | None = None,
    start_background: bool = True,
    bootstrap: bool = True,
) -> FastAPI:
    resolved = settings or load_settings()
    engine = Engine(resolved, provider=provider)
    backtest_semaphore = asyncio.Semaphore(1)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.startup_error = None
        try:
            if start_background:
                await engine.start()
            else:
                await engine.provider.start()
                if bootstrap:
                    await engine.bootstrap()
                    engine.started_successfully = True
        except Exception as exc:  # the HTTP surface must still explain the failure
            app.state.startup_error = str(exc)
            engine.last_provider_error = str(exc)
        yield
        await engine.stop()

    app = FastAPI(
        title="Powersignals Engine",
        version=resolved.version,
        description=(
            "Local market-data, technical-analysis, signal-lifecycle and backtesting "
            "service. Informational only; no broker execution."
        ),
        lifespan=lifespan,
    )
    app.state.engine = engine
    app.state.settings = resolved
    app.state.startup_error = None
    app.state.backtest_semaphore = backtest_semaphore

    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(resolved.cors_origins),
        allow_origin_regex=r"^chrome-extension://[a-p]{32}$",
        allow_credentials=False,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["Content-Type", "Last-Event-ID"],
        expose_headers=["Content-Type"],
        max_age=600,
    )

    @app.get("/")
    def root() -> dict[str, Any]:
        return {
            "service": "powersignals-engine",
            "version": resolved.version,
            "docs": "/docs",
            "health": "/health",
            "policy": "Informational market analysis only. No broker connection or order execution.",
        }

    @app.get("/health")
    def health() -> dict[str, Any]:
        status = engine.status_payload()
        return {
            "ok": app.state.startup_error is None,
            "startupError": app.state.startup_error,
            "version": status["version"],
            "provider": status["provider"],
            "feedMode": status["feedMode"],
            "running": status["running"],
            "lastAnalysisAt": status["lastAnalysisAt"],
            "database": status["storage"]["database"],
            "signals": status["storage"]["signals"],
            "candles": status["storage"]["candles"],
            "stream": status["stream"],
            "session": status["session"]["label"],
        }

    @app.get("/api/v1/engine")
    def engine_status() -> dict[str, Any]:
        payload = engine.status_payload()
        payload["startupError"] = app.state.startup_error
        return payload

    @app.get("/api/v1/instruments")
    def instruments() -> dict[str, Any]:
        return {
            "provider": engine.provider.name,
            "feedMode": engine.provider.status.feed_mode.value,
            "instruments": engine.instruments_payload(),
        }

    @app.get("/api/v1/providers")
    def providers() -> dict[str, Any]:
        return {
            "active": engine.provider.status_payload(),
            "research": PROVIDER_RESEARCH,
            "twelveDataConfigured": bool(resolved.twelve_data_api_key),
        }

    @app.get("/api/v1/market/overview")
    def market_overview(market: str | None = None) -> dict[str, Any]:
        parsed = _parse_market(market)
        return engine.market_overview(parsed)

    @app.get("/api/v1/analysis/{instrument:path}")
    def analysis(instrument: str) -> dict[str, Any]:
        try:
            return engine.analysis_payload(instrument)
        except ValueError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.get("/api/v1/sessions")
    def sessions() -> dict[str, Any]:
        return current_sessions().to_dict()

    @app.get("/api/v1/signals")
    def signals(
        market: str | None = None,
        active: bool = False,
        limit: int = Query(default=200, ge=1, le=1000),
        response_format: Literal["list", "feed"] = Query(default="list", alias="format"),
    ):
        parsed = _parse_market(market)
        if response_format == "feed":
            payload = engine.feed_payload(parsed, limit=limit)
            return JSONResponse(payload, headers={"Cache-Control": "no-store"})
        return {
            "signals": engine.signals_payload(
                market=parsed, active_only=active, limit=limit
            )
        }

    @app.get("/api/v1/signals/{signal_id}")
    def signal_detail(signal_id: str) -> dict[str, Any]:
        signal = engine.repository.get_signal(signal_id)
        if signal is None:
            raise HTTPException(status_code=404, detail="Signal not found.")
        return signal.to_frontend()

    @app.post("/api/v1/signals/{signal_id}/cancel")
    async def cancel_signal(signal_id: str, payload: CancelPayload) -> dict[str, Any]:
        existing = engine.repository.get_signal(signal_id)
        if existing is None:
            raise HTTPException(status_code=404, detail="Signal not found.")
        if existing.lifecycle_state.terminal:
            raise HTTPException(
                status_code=409,
                detail="The signal is already terminal and cannot be cancelled.",
            )
        updated = await engine.cancel_signal(signal_id, reason=payload.reason)
        if updated is None:
            raise HTTPException(status_code=404, detail="Signal not found.")
        return updated.to_frontend()

    @app.get("/api/v1/notifications")
    def notifications(limit: int = Query(default=50, ge=1, le=500)) -> dict[str, Any]:
        return {"notifications": engine.notifications_payload(limit)}

    @app.post("/api/v1/backtests")
    async def create_backtest(payload: BacktestPayload):
        try:
            instrument = get_instrument(payload.instrument)
            request = BacktestRequest(
                instrument=instrument.key,
                bars=payload.bars,
                max_hold_bars=payload.max_hold_bars,
                walk_forward=payload.walk_forward,
                baseline_interval=payload.baseline_interval,
                min_confidence=payload.min_confidence,
            ).validate()
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        if app.state.backtest_semaphore.locked():
            raise HTTPException(
                status_code=429,
                detail="A backtest is already running. Retry after it completes.",
            )
        async with app.state.backtest_semaphore:
            try:
                series = await engine.series_for_backtest(
                    instrument, bars=request.bars
                )
            except Exception as exc:
                raise HTTPException(
                    status_code=502,
                    detail=f"Backtest history could not be loaded: {exc}",
                ) from exc
            backtester = Backtester(
                instrument,
                request,
                spread_ticks=resolved.spread_ticks,
                slippage_ticks=resolved.slippage_ticks,
                stop_atr=resolved.stop_atr,
                min_stop_ticks=resolved.min_stop_ticks,
            )
            try:
                result = await asyncio.to_thread(backtester.run, series)
            except ValueError as exc:
                raise HTTPException(status_code=422, detail=str(exc)) from exc
            backtest_id = f"bt-{uuid.uuid4().hex[:12]}"
            result["id"] = backtest_id
            engine.repository.save_backtest(
                backtest_id,
                {
                    "instrument": instrument.key,
                    "bars": request.bars,
                    "walkForward": request.walk_forward,
                    "maxHoldBars": request.max_hold_bars,
                },
                result,
            )
        return result

    @app.get("/api/v1/backtests/{backtest_id}")
    def get_backtest(backtest_id: str) -> dict[str, Any]:
        result = engine.repository.get_backtest(backtest_id)
        if result is None:
            raise HTTPException(status_code=404, detail="Backtest not found.")
        return result

    @app.get("/api/v1/stream")
    async def stream(
        request: Request,
        channels: str | None = None,
        last_event_id: str | None = Query(default=None, alias="lastEventId"),
        header_last_event_id: str | None = Header(default=None, alias="Last-Event-ID"),
    ):
        parsed = _parse_channels(channels)
        last_id = _parse_last_event_id(header_last_event_id or last_event_id)
        if engine.broker.clients >= engine.broker.max_clients:
            raise HTTPException(
                status_code=503,
                detail="The stream client limit is reached. Retry shortly.",
            )

        async def event_generator():
            try:
                yield "retry: 3000\n: connected\n\n"
                async for event in engine.broker.stream(
                    parsed, last_id, heartbeat_seconds=15.0
                ):
                    if await request.is_disconnected():
                        break
                    if event is None:
                        yield ": ping\n\n"
                    else:
                        yield event.to_sse()
            except BrokerLimitError:
                return
            except asyncio.CancelledError:
                raise

        return StreamingResponse(
            event_generator(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache, no-store",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            },
        )

    @app.websocket("/api/v1/ws")
    async def websocket_stream(websocket: WebSocket) -> None:
        channels = _parse_channels(websocket.query_params.get("channels"))
        last_id = _parse_last_event_id(websocket.query_params.get("lastEventId"))
        await websocket.accept()
        try:
            await websocket.send_json(
                {
                    "type": "stream.ready",
                    "channels": channels,
                    "at": iso(datetime.now(timezone.utc)),
                    "feedMode": engine.provider.status.feed_mode.value,
                    "policy": "Informational only. No execution.",
                }
            )
            async for event in engine.broker.stream(
                channels, last_id, heartbeat_seconds=15.0
            ):
                if event is None:
                    await websocket.send_json(
                        {"type": "heartbeat", "at": iso(datetime.now(timezone.utc))}
                    )
                else:
                    await websocket.send_text(event.to_ws())
        except BrokerLimitError:
            await websocket.close(code=1013, reason="Stream client limit reached.")
        except WebSocketDisconnect:
            return
        except RuntimeError:
            return

    return app
