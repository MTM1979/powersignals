"""Signal generation, persistence, lifecycle and distribution orchestration.

The engine keeps analysis, publication, broker connectivity and execution
separate. It never connects to a broker account and never places an order.
Only closed candles can produce or resolve a signal.
"""

from __future__ import annotations

import asyncio
import hashlib
from collections import defaultdict
from datetime import datetime, timedelta
from typing import Any

from . import lifecycle
from .aggregation import AggregationSet
from .analysis import MarketAnalysis, analyze_market
from .config import Settings
from .instruments import BY_KEY, get_instrument, instruments_for_market
from .models import (
    Candle,
    CandleState,
    FeedMode,
    Instrument,
    LifecycleEvent,
    LifecycleState,
    Market,
    RiskPlan,
    ScoreResult,
    Signal,
    StrategyDecision,
    Tick,
    Timeframe,
    ensure_utc,
    iso,
    utc_now,
)
from .notifications import NotificationService
from .providers import MarketDataProvider, create_provider
from .risk import build_risk_plan
from .scoring import score_decision
from .sessions import (
    current_sessions,
    is_market_open,
    session_quality,
)
from .storage import Repository
from .stream import EventBroker

REQUIRED_TIMEFRAMES = (
    Timeframe.H4,
    Timeframe.H1,
    Timeframe.M15,
    Timeframe.M5,
    Timeframe.M1,
)
ALL_TIMEFRAMES = (
    Timeframe.M1,
    Timeframe.M5,
    Timeframe.M15,
    Timeframe.M30,
    Timeframe.H1,
    Timeframe.H4,
    Timeframe.D1,
)
MIN_WARMUP = 220


def _stable_signal_id(
    instrument: Instrument,
    decision: StrategyDecision,
    published_candle_at: datetime,
    entry: float,
) -> str:
    digest = hashlib.sha1(
        "|".join(
            [
                instrument.key,
                decision.strategy,
                decision.direction.value,
                published_candle_at.isoformat(),
                f"{entry:.10f}",
            ]
        ).encode("utf-8")
    ).hexdigest()[:12].upper()
    return f"PS-{digest}"


def _parse_market(value: Market | str | None) -> Market | None:
    if value is None or value == "":
        return None
    if isinstance(value, Market):
        return value
    return Market.parse(str(value))


def _combined_mode(signals: list[Signal], fallback: FeedMode) -> str:
    modes = {signal.mode.value for signal in signals}
    if len(modes) == 1:
        return next(iter(modes))
    if not modes:
        return fallback.value
    # Mixed signal modes cannot be represented by one feed label. Prefer the
    # provider's own mode rather than mislabelling the whole feed as demo.
    return fallback.value


class EngineError(RuntimeError):
    pass


class Engine:
    def __init__(
        self,
        settings: Settings,
        *,
        repository: Repository | None = None,
        provider: MarketDataProvider | None = None,
        broker: EventBroker | None = None,
    ) -> None:
        self.settings = settings
        self.started_at = utc_now()
        self.repository = repository or Repository(settings.database_path)
        self.repository.initialize()
        self.provider = provider or create_provider(settings)
        self.broker = broker or EventBroker(
            replay_size=settings.stream_replay_size,
            queue_size=settings.stream_queue_size,
            max_clients=settings.max_stream_clients,
        )
        self.notifications = NotificationService(self.repository, self.broker)
        self.instruments = self._select_instruments()
        self.series: dict[str, dict[Timeframe, list[Candle]]] = defaultdict(dict)
        self.analyses: dict[str, MarketAnalysis] = {}
        self.latest_decisions: dict[str, list[StrategyDecision]] = {}
        self.latest_scores: dict[str, ScoreResult] = {}
        self.latest_rejections: dict[str, str] = {}
        self.last_analysis_at: datetime | None = None
        self.last_analysis_started: datetime | None = None
        self.last_provider_error: str | None = None
        self.running = False
        self.started_successfully = False
        self._tasks: list[asyncio.Task[None]] = []
        self._analysis_lock = asyncio.Lock()
        self._refresh_semaphore = asyncio.Semaphore(max(1, settings.history_concurrency))
        self._aggregators = {
            instrument.key: AggregationSet(
                instrument.key,
                (Timeframe.M1,),
                source=self.provider.name,
            )
            for instrument in self.instruments
        }
        self._aggregator_by_symbol = {
            instrument.provider_symbol: aggregator
            for instrument, aggregator in (
                (instrument, self._aggregators[instrument.key])
                for instrument in self.instruments
            )
        }
        self._aggregator_by_symbol.update(
            {instrument.key: self._aggregators[instrument.key] for instrument in self.instruments}
        )
        self._last_tick_at: dict[str, datetime] = {}
        self._last_market_publish: dict[str, float] = {}
        self._last_status_fingerprint = ""
        self._last_status_publish = 0.0
        self._analysis_failures = 0
        self._provider_interruption_notified = False

    # ------------------------------------------------------------------ startup
    def _select_instruments(self) -> list[Instrument]:
        allowed = set(self.settings.allowed_instruments)
        items = [item for item in BY_KEY.values() if item.enabled]
        if allowed:
            unknown = sorted(allowed - {item.key for item in items})
            if unknown:
                raise EngineError(
                    "POWERSIGNALS_INSTRUMENTS contains unknown keys: "
                    + ", ".join(unknown)
                )
            items = [item for item in items if item.key in allowed]
        if self.provider.name == "twelvedata":
            from .providers.twelvedata import TwelveDataProvider

            mapping = TwelveDataProvider(api_key="mapping-only")
            items = [
                item for item in items if mapping.provider_symbol(item) is not None
            ]
        return items

    async def start(self) -> None:
        if self.running:
            return
        await self.provider.start()
        if (
            self.settings.data_mode == "live"
            and self.provider.status.feed_mode is not FeedMode.LIVE
        ):
            await self.provider.stop()
            raise EngineError(
                "POWERSIGNALS_DATA_MODE=live requires a provider whose real-time "
                "status is verified. The selected provider is labelled "
                f"{self.provider.status.feed_mode.value}."
            )
        await self.bootstrap()
        # Bootstrap performs the first live history fetch, which synchronizes
        # the market clock. Reset the start time after that sync so startedAt
        # and uptime use Deriv-aligned time rather than the pre-sync host time.
        self.started_at = utc_now()
        self.running = True
        self.started_successfully = True
        self._tasks = [
            asyncio.create_task(self._refresh_loop(), name="powersignals-refresh"),
            asyncio.create_task(self._stale_loop(), name="powersignals-stale"),
        ]
        if self.provider.supports_ticks():
            self._tasks.append(
                asyncio.create_task(self._tick_loop(), name="powersignals-ticks")
            )
        await self._publish_status(force=True)
        await self.broker.publish(
            "engine",
            "engine.started",
            self.status_payload(),
            dedupe_key="engine:started",
        )

    async def stop(self) -> None:
        self.running = False
        for task in self._tasks:
            task.cancel()
        if self._tasks:
            await asyncio.gather(*self._tasks, return_exceptions=True)
        self._tasks.clear()
        await self.provider.stop()
        await self.broker.close()
        self.repository.close()

    async def bootstrap(self) -> None:
        """Fetch a full closed-candle history, then analyze each instrument."""

        async def load(instrument: Instrument) -> None:
            for timeframe in ALL_TIMEFRAMES:
                try:
                    await self._refresh_series(instrument, timeframe)
                except Exception as exc:  # provider errors are reported per instrument
                    self.last_provider_error = f"{instrument.key} {timeframe.value}: {exc}"
            self._load_series_from_repository(instrument)
            if self._has_required_series(instrument.key):
                await self.run_analysis(instrument, publish=True)

        await asyncio.gather(*(load(instrument) for instrument in self.instruments))
        await self.process_lifecycle()
        self.last_analysis_at = utc_now()

    # --------------------------------------------------------------- data access
    def _load_series_from_repository(self, instrument: Instrument) -> None:
        count = max(MIN_WARMUP, self.settings.history_count)
        for timeframe in ALL_TIMEFRAMES:
            candles = self.repository.get_candles(instrument.key, timeframe, count)
            self.series[instrument.key][timeframe] = [
                candle for candle in candles if candle.is_closed
            ]

    def _has_required_series(self, key: str) -> bool:
        return all(
            len(self.series.get(key, {}).get(timeframe, [])) >= 30
            for timeframe in REQUIRED_TIMEFRAMES
        )

    async def _refresh_series(
        self, instrument: Instrument, timeframe: Timeframe
    ) -> list[Candle]:
        async with self._refresh_semaphore:
            candles = await self.provider.fetch_candles(
                instrument, timeframe, max(MIN_WARMUP, self.settings.history_count)
            )
        self.repository.upsert_candles(candles)
        loaded = self.repository.get_candles(
            instrument.key, timeframe, max(MIN_WARMUP, self.settings.history_count)
        )
        self.series[instrument.key][timeframe] = [
            candle for candle in loaded if candle.is_closed
        ]
        return loaded

    async def _refresh_and_analyze(
        self,
        instrument: Instrument,
        *,
        now: datetime | None = None,
        full: bool = False,
    ) -> Signal | None:
        timeframes = ALL_TIMEFRAMES if full else (Timeframe.M1, Timeframe.M5, Timeframe.M15)
        for timeframe in timeframes:
            try:
                await self._refresh_series(instrument, timeframe)
            except Exception as exc:
                self.last_provider_error = f"{instrument.key} {timeframe.value}: {exc}"
        if not self._has_required_series(instrument.key):
            self._load_series_from_repository(instrument)
        # Timestamp the analysis when fetching finishes. Using the cycle start
        # would backdate a signal published after a slow provider response and
        # let a stale clock mark it as future-dated.
        at = ensure_utc(now) if now is not None else utc_now()
        return await self.run_analysis(instrument, now=at, publish=True)

    # ------------------------------------------------------------------ analysis
    async def run_analysis(
        self,
        instrument: Instrument,
        *,
        now: datetime | None = None,
        publish: bool = True,
    ) -> Signal | None:
        async with self._analysis_lock:
            at = ensure_utc(now or utc_now())
            self.last_analysis_started = at
            series = {
                timeframe: self.series.get(instrument.key, {}).get(timeframe, [])
                for timeframe in REQUIRED_TIMEFRAMES
            }
            if not all(len(items) >= 30 for items in series.values()):
                self.latest_rejections[instrument.key] = (
                    "Insufficient closed-candle history across H4/H1/M15/M5/M1."
                )
                return None
            analysis = analyze_market(instrument, series, required=REQUIRED_TIMEFRAMES)
            if analysis is None:
                self.latest_rejections[instrument.key] = "Multi-timeframe analysis unavailable."
                return None
            self.analyses[instrument.key] = analysis
            from .strategies import evaluate_strategies

            decisions = evaluate_strategies(instrument, analysis)
            self.latest_decisions[instrument.key] = decisions
            if not decisions:
                self.latest_rejections[instrument.key] = "No strategy produced a setup."
                await self._publish_market(instrument)
                return None

            quality, quality_note = session_quality(instrument, at)
            scored: list[tuple[StrategyDecision, ScoreResult]] = []
            for decision in decisions:
                result = score_decision(
                    analysis,
                    decision,
                    quality,
                    minimum_confidence=self.settings.min_confidence,
                )
                scored.append((decision, result))
            scored.sort(key=lambda item: item[1].confidence, reverse=True)
            best_decision, best_score = scored[0]
            self.latest_scores[instrument.key] = best_score
            await self._publish_market(instrument)

            if not publish:
                return None
            frame = analysis.series[Timeframe.M15]
            age_seconds = max(0.0, (at - frame.last_close_time).total_seconds())
            max_age = max(self.settings.stale_seconds, int(Timeframe.M15.seconds * 1.5))
            if age_seconds > max_age:
                self.latest_rejections[instrument.key] = (
                    f"Latest closed M15 candle is {age_seconds:.0f}s old; stale data is rejected."
                )
                return None
            if not is_market_open(instrument, at):
                self.latest_rejections[instrument.key] = "Market session is closed."
                return None
            if frame.atr is None or frame.atr <= 0:
                self.latest_rejections[instrument.key] = "ATR is unavailable; risk cannot be sized."
                return None

            publishable = [
                (decision, result)
                for decision, result in scored
                if result.publishable and result.direction is decision.direction
            ]
            if not publishable:
                reason = best_score.explanation
                if not best_score.publishable:
                    reason = (
                        f"Best setup scored {best_score.confidence}/100 "
                        f"({best_score.band.label}); no trade."
                    )
                self.latest_rejections[instrument.key] = reason
                return None

            chosen_decision, chosen_score = publishable[0]
            if self.repository.has_active(instrument.key):
                self.latest_rejections[instrument.key] = (
                    "An active or partially resolved signal already exists for this instrument."
                )
                return None
            active_in_market = self.repository.list_signals(
                market=instrument.market, limit=100, active_only=True
            )
            if len(active_in_market) >= self.settings.max_signals_per_market:
                self.latest_rejections[instrument.key] = (
                    f"Market already has {len(active_in_market)} active signals "
                    f"(configured maximum {self.settings.max_signals_per_market})."
                )
                return None

            risk = build_risk_plan(
                instrument,
                chosen_decision.direction,
                frame.last_close,
                frame.atr,
                stop_atr=self.settings.stop_atr,
                min_stop_ticks=self.settings.min_stop_ticks,
                spread_ticks=self.settings.spread_ticks,
            )
            if not risk.valid:
                self.latest_rejections[instrument.key] = (
                    "Risk geometry rejected: " + " ".join(risk.reasons)
                )
                return None

            signal = self._build_signal(
                instrument,
                analysis,
                chosen_decision,
                chosen_score,
                risk,
                at=at,
                session_note=quality_note,
            )
            return await self._save_new_signal(signal)

    def _build_signal(
        self,
        instrument: Instrument,
        analysis: MarketAnalysis,
        decision: StrategyDecision,
        score: ScoreResult,
        risk: RiskPlan,
        *,
        at: datetime,
        session_note: str,
    ) -> Signal:
        frame = analysis.series[Timeframe.M15]
        published_candle_at = frame.last_close_time
        signal_id = _stable_signal_id(instrument, decision, published_candle_at, risk.entry)
        note = (
            f"{decision.note} Confidence {score.confidence}/100 "
            f"({score.band.label}) is a setup score, not a win probability. "
            f"Data {frame.timeframe.value} closed at {iso(published_candle_at)}."
        )[:600]
        evidence = tuple(
            list(decision.evidence)
            + [f"Session: {session_note}.", f"Risk: {risk.cost_note}"]
        )[:12]
        return Signal(
            id=signal_id,
            instrument_key=instrument.key,
            market=instrument.market,
            symbol=instrument.key,
            direction=decision.direction,
            timeframe=Timeframe.M15,
            strategy=decision.strategy,
            strategy_label=decision.label,
            entry=risk.entry,
            stop_loss=risk.stop_loss,
            targets=risk.targets,
            precision=instrument.precision,
            confidence=score.confidence,
            confidence_band=score.band,
            lifecycle_state=LifecycleState.NEW,
            mode=self.provider.status.feed_mode,
            source=self.provider.name,
            session=session_note,
            note=note,
            published_at=at,
            published_candle_at=published_candle_at,
            data_at=published_candle_at,
            expires_at=at + timedelta(hours=self.settings.signal_max_age_hours),
            risk_reward=risk.risk_reward,
            spread_cost=risk.spread_cost,
            atr=risk.atr,
            candle_state=CandleState.HIGHER_TIMEFRAME_CONFIRMED,
            stale=False,
            score=score,
            evidence=evidence,
            overrides=decision.overrides,
            events=[],
            updated_at=at,
        )

    async def _save_new_signal(self, signal: Signal) -> Signal | None:
        if self.repository.signal_exists(signal.id):
            self.latest_rejections[signal.instrument_key] = (
                "An identical signal already exists for this closed candle."
            )
            return None
        events = lifecycle.activation_events(signal, at=signal.published_at)
        lifecycle.apply_events(signal, events)
        self.repository.save_signal(signal, events)
        self.latest_rejections.pop(signal.instrument_key, None)
        payload = signal.to_frontend()
        await self.broker.publish(
            "signals",
            "signal.created",
            {"signal": payload, "summary": signal.to_summary()},
            dedupe_key=f"signal-created:{signal.id}",
        )
        await self.broker.publish(
            "signals",
            "signal.updated",
            {"signal": payload, "summary": signal.to_summary()},
            dedupe_key=f"signal-updated:{signal.id}:{signal.lifecycle_state.value}",
        )
        await self.notifications.signal_created(signal)
        await self.notifications.lifecycle(
            signal, LifecycleState.ACTIVE, "Signal validated and active."
        )
        await self._publish_market(get_instrument(signal.instrument_key))
        return signal

    # ---------------------------------------------------------------- lifecycle
    async def process_lifecycle(
        self,
        *,
        now: datetime | None = None,
        instrument_key: str | None = None,
    ) -> list[Signal]:
        at = ensure_utc(now or utc_now())
        active = self.repository.active_signals(instrument_key)
        updated: list[Signal] = []
        for signal in active:
            if lifecycle.is_future_dated(signal, at=at):
                event = lifecycle.retire_future_dated(signal, at=at)
                if event is not None:
                    lifecycle.apply_events(signal, [event])
                    self.repository.append_events(signal, [event])
                    updated.append(signal)
                    await self._publish_signal_events(signal, [event])
                continue
            new_events = []
            processed = max(
                (
                    event.candle_time
                    for event in signal.events
                    if event.candle_time is not None
                ),
                default=signal.published_candle_at - timedelta(microseconds=1),
            )
            candles = self.repository.get_candles(
                signal.symbol, Timeframe.M1, limit=2000
            )
            for candle in candles:
                if not candle.is_closed:
                    continue
                if candle.open_time <= processed:
                    continue
                if candle.close_time <= signal.published_at:
                    continue
                events = lifecycle.evaluate_candle(signal, candle, now=at)
                if not events:
                    continue
                lifecycle.apply_events(signal, events)
                new_events.extend(events)
                processed = candle.open_time
                if signal.lifecycle_state.terminal:
                    break
            if not new_events and signal.expires_at and at >= signal.expires_at:
                event = lifecycle.expire(
                    signal, at=at, reason="Signal expired without reaching its final target or stop."
                )
                if event is not None:
                    lifecycle.apply_events(signal, [event])
                    new_events.append(event)
            if not new_events:
                continue
            self.repository.append_events(signal, new_events)
            updated.append(signal)
            await self._publish_signal_events(signal, new_events)
        return updated

    async def _publish_signal_events(
        self, signal: Signal, new_events: list[LifecycleEvent]
    ) -> None:
        payload = signal.to_frontend()
        await self.broker.publish(
            "signals",
            "signal.updated",
            {"signal": payload, "summary": signal.to_summary()},
            dedupe_key=f"signal-updated:{signal.id}:{signal.lifecycle_state.value}",
        )
        for event in new_events:
            await self.broker.publish(
                "lifecycle",
                "signal.lifecycle",
                event.to_dict(),
                dedupe_key=(
                    f"lifecycle:{signal.id}:{event.to_state.value}:{iso(event.event_at)}"
                ),
            )
            if event.to_state not in (
                LifecycleState.NEW,
                LifecycleState.VALIDATING,
            ):
                await self.notifications.lifecycle(
                    signal, event.to_state, event.reason
                )

    async def cancel_signal(
        self, signal_id: str, *, reason: str = "Signal cancelled by the operator."
    ) -> Signal | None:
        signal = self.repository.get_signal(signal_id)
        if signal is None:
            return None
        event = lifecycle.cancel(signal, reason=reason)
        if event is None:
            return signal
        lifecycle.apply_events(signal, [event])
        self.repository.append_events(signal, [event])
        await self.broker.publish(
            "signals",
            "signal.updated",
            {"signal": signal.to_frontend(), "summary": signal.to_summary()},
            dedupe_key=f"signal-updated:{signal.id}:{signal.lifecycle_state.value}",
        )
        await self.notifications.lifecycle(signal, LifecycleState.CANCELLED, reason)
        return signal

    # --------------------------------------------------------------------- ticks
    async def _tick_loop(self) -> None:
        try:
            async for tick in self.provider.stream_ticks(self.instruments):
                if not self.running:
                    break
                await self.handle_tick(tick)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            self.last_provider_error = f"Tick stream stopped: {exc}"
            await self._publish_status(force=True)

    async def handle_tick(self, tick: Tick) -> list[Candle]:
        instrument = BY_KEY.get(tick.symbol)
        aggregator = None
        if instrument is None:
            aggregator = self._aggregator_by_symbol.get(tick.symbol)
            if aggregator is not None:
                key = aggregator.symbol
                instrument = BY_KEY.get(key)
        else:
            aggregator = self._aggregators.get(instrument.key)
        if instrument is None or aggregator is None:
            return []
        normalized = (
            tick
            if tick.symbol == instrument.key
            else Tick(
                symbol=instrument.key,
                epoch=tick.epoch,
                quote=tick.quote,
                source=tick.source,
            )
        )
        try:
            closed = aggregator.ingest(normalized)
        except ValueError:
            return []
        self._last_tick_at[instrument.key] = tick.epoch
        self.provider.status.last_tick_at = tick.epoch
        self.provider.status.stale = False
        await self._publish_market(instrument)
        if closed:
            self.repository.upsert_candles(closed)
            await self.process_lifecycle(
                now=max(candle.close_time for candle in closed),
                instrument_key=instrument.key,
            )
            if any(
                int(candle.close_time.timestamp()) % Timeframe.M15.seconds == 0
                for candle in closed
            ):
                await self._refresh_and_analyze(instrument)
        return closed

    # -------------------------------------------------------------------- loops
    async def _refresh_loop(self) -> None:
        interval = max(30, min(300, self.settings.analysis_interval_seconds))
        while self.running:
            try:
                await self.refresh_due()
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                self.last_provider_error = f"Refresh cycle failed: {exc}"
                await self._publish_status(force=True)
            await asyncio.sleep(interval)

    async def refresh_due(self, *, now: datetime | None = None) -> list[Signal]:
        def clock() -> datetime:
            return ensure_utc(now) if now is not None else utc_now()

        active = self.repository.active_signals()
        active_keys = {signal.instrument_key for signal in active}
        published: list[Signal] = []
        for instrument in self.instruments:
            current = clock()
            latest_m15 = self.repository.latest_candle(instrument.key, Timeframe.M15)
            # The latest closed M15 candle is only due for a refresh once the
            # next bucket has closed. Comparing with close_time alone re-fetched
            # every series on every cycle for 15 minutes after each close.
            m15_due = latest_m15 is None or current >= (
                latest_m15.close_time
                + Timeframe.M15.delta
                + timedelta(seconds=2)
            )
            market_open = is_market_open(instrument, current)
            tick_healthy = self.provider.supports_ticks() and any(
                (current - tick_at).total_seconds()
                <= max(120, self.settings.stale_seconds)
                for tick_at in self._last_tick_at.values()
            )
            needs_m1 = instrument.key in active_keys and not tick_healthy
            if (market_open or latest_m15 is None) and m15_due:
                signal = await self._refresh_and_analyze(instrument, now=now)
                if signal is not None:
                    published.append(signal)
            elif needs_m1:
                try:
                    await self._refresh_series(instrument, Timeframe.M1)
                except Exception as exc:
                    self.last_provider_error = f"{instrument.key} 1m: {exc}"
                await self.process_lifecycle(
                    now=clock(), instrument_key=instrument.key
                )
            if not market_open:
                continue
            # Refresh slower frames only when their next bucket is due.
            for timeframe in (Timeframe.H1, Timeframe.H4, Timeframe.D1):
                latest = self.repository.latest_candle(instrument.key, timeframe)
                due = latest is None or clock() >= (
                    latest.close_time + timeframe.delta + timedelta(seconds=2)
                )
                if due:
                    try:
                        await self._refresh_series(instrument, timeframe)
                    except Exception as exc:
                        self.last_provider_error = f"{instrument.key} {timeframe.value}: {exc}"
        await self.process_lifecycle(now=clock())
        self.last_analysis_at = clock()
        await self._publish_status()
        return published

    async def _stale_loop(self) -> None:
        while self.running:
            try:
                await asyncio.sleep(30)
                await self._check_staleness()
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                self.last_provider_error = f"Staleness monitor failed: {exc}"

    async def _check_staleness(self) -> None:
        now = utc_now()
        last_tick = self.provider.status.last_tick_at
        if self.provider.supports_ticks() and last_tick is not None:
            age = (now - last_tick).total_seconds()
            stale = age > max(90, self.settings.stale_seconds)
            self.provider.status.stale = stale
            if stale and not self._provider_interruption_notified:
                self._provider_interruption_notified = True
                await self.notifications.data_interruption(
                    self.provider.name,
                    f"No market tick received for {age:.0f}s. Signals depending on live data are stale.",
                )
            elif not stale and self._provider_interruption_notified:
                self._provider_interruption_notified = False
                await self.broker.publish(
                    "engine",
                    "provider.recovered",
                    self.provider.status_payload(),
                    dedupe_key="provider:recovered",
                )
        await self._publish_status()

    # --------------------------------------------------------------- projections
    async def _publish_market(self, instrument: Instrument) -> None:
        now = utc_now().timestamp()
        last = self._last_market_publish.get(instrument.key, 0.0)
        if now - last < 2.0:
            return
        self._last_market_publish[instrument.key] = now
        await self.broker.publish(
            "market",
            "market.quote",
            self.market_row(instrument),
            dedupe_key=f"market:{instrument.key}",
        )

    def _latest_price(self, instrument: Instrument) -> tuple[float | None, datetime | None]:
        aggregator = self._aggregators.get(instrument.key)
        snapshots = aggregator.snapshots() if aggregator else []
        snapshot = snapshots[0] if snapshots else None
        if snapshot is not None:
            return snapshot.close, snapshot.open_time
        for timeframe in (Timeframe.M1, Timeframe.M5, Timeframe.M15, Timeframe.H1):
            candles = self.series.get(instrument.key, {}).get(timeframe, [])
            if candles:
                return candles[-1].close, candles[-1].close_time
        return None, None

    def market_row(self, instrument: Instrument) -> dict[str, Any]:
        analysis = self.analyses.get(instrument.key)
        score = self.latest_scores.get(instrument.key)
        price, price_at = self._latest_price(instrument)
        daily = self.series.get(instrument.key, {}).get(Timeframe.D1, [])
        change = None
        if len(daily) >= 2 and daily[-2].close:
            change = (daily[-1].close - daily[-2].close) / daily[-2].close * 100.0
        frame = analysis.series.get(Timeframe.M15) if analysis else None
        last_tick = self._last_tick_at.get(instrument.key)
        stale_after = max(90, self.settings.stale_seconds)
        stale = (
            price_at is None
            or (utc_now() - price_at).total_seconds() > stale_after * 3
        )
        if last_tick is not None:
            stale = (utc_now() - last_tick).total_seconds() > stale_after
        sessions = current_sessions()
        return {
            "key": instrument.key,
            "displayName": instrument.display_name,
            "market": instrument.market.value,
            "marketLabel": instrument.market.label,
            "kind": instrument.kind,
            "provider": self.provider.name,
            "providerSymbol": instrument.provider_symbol,
            "feedMode": self.provider.status.feed_mode.value,
            "feedLabel": self.provider.status.feed_mode.label,
            "price": price,
            "precision": instrument.precision,
            "priceAt": iso(price_at),
            "dayChangePct": round(change, 4) if change is not None else None,
            "trend": round(frame.trend, 3) if frame else None,
            "trendLabel": frame.trend_label if frame else "unavailable",
            "bias": analysis.bias.value if analysis and analysis.bias else None,
            "confidence": score.confidence if score else None,
            "confidenceBand": score.band.value if score else None,
            "confidenceLabel": score.band.label if score else None,
            "atr": frame.atr if frame else None,
            "volatility": round(frame.volatility, 3) if frame else None,
            "session": sessions.label,
            "instrumentSessionOpen": is_market_open(instrument),
            "stale": stale,
            "closedCandleAt": iso(frame.last_close_time) if frame else None,
            "volumeAvailable": bool(frame and frame.volume_available),
            "newsFilterAvailable": False,
            "rejection": self.latest_rejections.get(instrument.key),
        }

    def market_overview(self, market: Market | str | None = None) -> dict[str, Any]:
        parsed = _parse_market(market)
        items = (
            [item for item in self.instruments if item.market is parsed]
            if parsed is not None
            else self.instruments
        )
        rows = [self.market_row(item) for item in items]
        sessions = current_sessions()
        return {
            "generatedAt": iso(utc_now()),
            "provider": self.provider.name,
            "feedMode": self.provider.status.feed_mode.value,
            "feedLabel": self.provider.status.feed_mode.label,
            "stale": sum(1 for row in rows if row["stale"]),
            "instruments": rows,
            "sessions": sessions.to_dict(),
            "volumeNote": (
                "The selected provider does not supply traded volume; volume indicators are unavailable."
                if not any(row["volumeAvailable"] for row in rows)
                else "Volume availability differs by instrument."
            ),
        }

    def analysis_payload(self, instrument_key: str) -> dict[str, Any]:
        instrument = get_instrument(instrument_key)
        analysis = self.analyses.get(instrument.key)
        decisions = self.latest_decisions.get(instrument.key, [])
        score = self.latest_scores.get(instrument.key)
        signals = self.repository.list_signals(
            market=instrument.market, symbol=instrument.key, limit=200, with_events=True
        )
        own = signals
        return {
            "instrument": instrument.to_dict(),
            "market": self.provider.name,
            "feedMode": self.provider.status.feed_mode.value,
            "feedLabel": self.provider.status.feed_mode.label,
            "session": current_sessions().to_dict(),
            "analysis": analysis.to_dict() if analysis else None,
            "decisions": [
                {
                    "strategy": decision.strategy,
                    "label": decision.label,
                    "direction": decision.direction.value,
                    "setupScore": round(decision.setup_score, 4),
                    "note": decision.note,
                    "evidence": list(decision.evidence),
                    "overrides": list(decision.overrides),
                }
                for decision in decisions
            ],
            "score": score.to_dict() if score else None,
            "rejection": self.latest_rejections.get(instrument.key),
            "signals": [signal.to_summary() for signal in own[:20]],
            "newsFilter": {
                "available": False,
                "reason": "No verified economic-calendar provider is configured.",
            },
        }

    def status_payload(self) -> dict[str, Any]:
        stats = self.repository.stats()
        sessions = current_sessions()
        return {
            "version": self.settings.version,
            "startedAt": iso(self.started_at),
            "uptimeSeconds": max(0, int((utc_now() - self.started_at).total_seconds())),
            "running": self.running,
            "startedSuccessfully": self.started_successfully,
            "provider": self.provider.name,
            "providerStatus": self.provider.status_payload(),
            "dataMode": self.settings.data_mode,
            "feedMode": self.provider.status.feed_mode.value,
            "feedLabel": self.provider.status.feed_mode.label,
            "instruments": len(self.instruments),
            "timeframes": [timeframe.value for timeframe in ALL_TIMEFRAMES],
            "analysisTimeframes": [timeframe.value for timeframe in REQUIRED_TIMEFRAMES],
            "lastAnalysisAt": iso(self.last_analysis_at),
            "lastProviderError": self.last_provider_error,
            "analysisFailures": self._analysis_failures,
            "session": sessions.to_dict(),
            "stream": self.broker.stats(),
            "storage": stats,
            "notificationsSkipped": self.notifications.skipped,
            "policy": {
                "liveExecution": False,
                "brokerConnection": False,
                "confidenceIsProbability": False,
                "volumeFabricated": False,
                "newsFilterAvailable": False,
            },
        }

    async def _publish_status(self, *, force: bool = False) -> None:
        payload = self.status_payload()
        fingerprint = "|".join(
            str(payload[key])
            for key in ("running", "feedMode", "lastAnalysisAt", "lastProviderError")
        ) + "|" + str(payload["providerStatus"].get("state")) + "|" + str(
            payload["providerStatus"].get("stale")
        )
        now = utc_now().timestamp()
        if not force and fingerprint == self._last_status_fingerprint and now - self._last_status_publish < 30:
            return
        self._last_status_fingerprint = fingerprint
        self._last_status_publish = now
        await self.broker.publish("engine", "engine.status", payload)

    # --------------------------------------------------------------- feed output
    def feed_payload(self, market: Market | str | None = None, limit: int = 250) -> dict[str, Any]:
        parsed = _parse_market(market)
        signals = self.repository.list_signals(
            market=parsed, limit=max(1, min(1000, limit))
        )
        return {
            "signals": [signal.to_frontend() for signal in signals],
            "mode": _combined_mode(signals, self.provider.status.feed_mode),
            "source": f"{self.provider.name}-engine",
            "generatedAt": iso(utc_now()),
            "feedMode": self.provider.status.feed_mode.value,
            "feedLabel": self.provider.status.feed_mode.label,
            "volumeAvailable": False,
            "disclaimer": (
                "Signals are deterministic technical setups, not recommendations. "
                "Confidence is not a win probability. No order is placed."
            ),
        }

    def signals_payload(
        self,
        *,
        market: Market | str | None = None,
        active_only: bool = False,
        limit: int = 200,
    ) -> list[dict[str, Any]]:
        parsed = _parse_market(market)
        signals = self.repository.list_signals(
            market=parsed, limit=max(1, min(1000, limit)), active_only=active_only
        )
        return [signal.to_summary() for signal in signals]

    def notifications_payload(self, limit: int = 50) -> list[dict[str, Any]]:
        return self.repository.list_notifications(limit)

    async def series_for_backtest(
        self, instrument: Instrument, *, bars: int = 400
    ) -> dict[Timeframe, list[Candle]]:
        """Fetch enough history for one bounded backtest.

        This deliberately does not analyze or publish a live signal. The
        backtester receives historical candles only and labels its own output
        historical.
        """

        # ``bars`` counts M15 candles. Every other timeframe must cover the same
        # wall-clock span plus its own indicator warm-up, or faster frames run
        # out and most of the window is skipped as insufficient history.
        span = bars * Timeframe.M15.seconds
        counts = {
            timeframe: max(MIN_WARMUP, min(5000, -(-span // timeframe.seconds) + 320))
            for timeframe in ALL_TIMEFRAMES
        }
        for timeframe in ALL_TIMEFRAMES:
            async with self._refresh_semaphore:
                candles = await self.provider.fetch_candles(
                    instrument, timeframe, counts[timeframe]
                )
            self.repository.upsert_candles(candles)
        result: dict[Timeframe, list[Candle]] = {}
        for timeframe in ALL_TIMEFRAMES:
            result[timeframe] = [
                candle
                for candle in self.repository.get_candles(
                    instrument.key, timeframe, counts[timeframe]
                )
                if candle.is_closed
            ]
        return result

    def instruments_payload(self) -> list[dict[str, Any]]:
        from .providers.twelvedata import TwelveDataProvider

        twelve = TwelveDataProvider(api_key="mapping-only")
        rows = []
        for instrument in instruments_for_market():
            data = instrument.to_dict()
            active_symbol = instrument.provider_symbol
            supported = True
            if self.provider.name == "twelvedata":
                active_symbol = twelve.provider_symbol(instrument) or ""
                supported = bool(active_symbol)
            data.update(
                {
                    "activeProviderSymbol": active_symbol,
                    "providerSupported": supported,
                    "feedMode": self.provider.status.feed_mode.value,
                }
            )
            rows.append(data)
        return rows


def engine_warmup() -> int:
    return MIN_WARMUP
