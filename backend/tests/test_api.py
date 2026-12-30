from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from powersignals_engine.api import create_app
from powersignals_engine.config import load_settings

from conftest import make_signal


@pytest.fixture(scope="module")
def client(tmp_path_factory):
    settings = load_settings(
        {
            "POWERSIGNALS_DATA_MODE": "simulated",
            "POWERSIGNALS_DB_PATH": str(tmp_path_factory.mktemp("api") / "api.db"),
            "POWERSIGNALS_INSTRUMENTS": "EUR/USD",
            "POWERSIGNALS_HISTORY_COUNT": "260",
        }
    )
    app = create_app(settings, start_background=False, bootstrap=True)
    with TestClient(app) as test_client:
        yield test_client


def test_health_and_status(client: TestClient) -> None:
    health = client.get("/health")
    assert health.status_code == 200
    payload = health.json()
    assert payload["ok"] is True
    assert payload["feedMode"] == "simulated"
    assert payload["candles"] > 0
    assert payload["session"]

    status = client.get("/api/v1/engine").json()
    assert status["policy"]["liveExecution"] is False
    assert status["policy"]["liveSignalPublishing"] is False
    assert status["policy"]["volumeFabricated"] is False
    assert status["timeframes"] == ["1m", "5m", "15m", "30m", "1h", "4h", "1d"]
    assert status["storage"]["database"].endswith("api.db")


def test_market_analysis_and_instruments(client: TestClient) -> None:
    overview = client.get("/api/v1/market/overview", params={"market": "forex"}).json()
    assert len(overview["instruments"]) == 1
    assert overview["instruments"][0]["key"] == "EUR/USD"
    assert overview["instruments"][0]["volumeAvailable"] is False

    analysis = client.get("/api/v1/analysis/EUR/USD")
    assert analysis.status_code == 200
    payload = analysis.json()
    assert payload["analysis"]["timeframes"]["15m"]["candles"] > 0
    assert payload["newsFilter"]["available"] is False

    missing = client.get("/api/v1/analysis/UNKNOWN")
    assert missing.status_code == 404

    instruments = client.get("/api/v1/instruments").json()
    assert instruments["provider"] == "simulated"
    assert any(row["key"] == "EUR/USD" for row in instruments["instruments"])

    providers = client.get("/api/v1/providers").json()
    assert providers["active"]["provider"] == "simulated"
    assert providers["research"]["notVerified"]
    assert providers["twelveDataConfigured"] is False


def test_signals_feed_and_notifications(client: TestClient) -> None:
    feed = client.get("/api/v1/signals", params={"format": "feed"}).json()
    assert feed["feedMode"] == "simulated"
    assert "signals" in feed
    assert "not a win probability" in feed["disclaimer"]

    listed = client.get("/api/v1/signals", params={"limit": 10}).json()
    assert len(listed["signals"]) <= 10

    bad_market = client.get("/api/v1/signals", params={"market": "bonds"})
    assert bad_market.status_code == 400

    notifications = client.get("/api/v1/notifications").json()
    assert isinstance(notifications["notifications"], list)

    sessions = client.get("/api/v1/sessions").json()
    assert sessions["newsFilter"]["available"] is False


def test_cancel_unknown_signal(client: TestClient) -> None:
    response = client.post(
        "/api/v1/signals/PS-MISSING/cancel", json={"reason": "test"}
    )
    assert response.status_code == 404


def test_cancel_is_terminal_and_conflicts_on_repeat(client: TestClient) -> None:
    engine = client.app.state.engine
    signal = make_signal(signal_id="PS-CANCEL000001")
    engine.repository.save_signal(signal)

    first = client.post(
        "/api/v1/signals/PS-CANCEL000001/cancel", json={"reason": "operator test"}
    )
    assert first.status_code == 200
    assert first.json()["engine"]["lifecycleState"] == "CANCELLED"

    second = client.post(
        "/api/v1/signals/PS-CANCEL000001/cancel", json={"reason": "repeat"}
    )
    assert second.status_code == 409


def test_backtest_endpoint_is_historical(client: TestClient) -> None:
    response = client.post(
        "/api/v1/backtests",
        json={
            "instrument": "EUR/USD",
            "bars": 220,
            "max_hold_bars": 16,
            "walk_forward": 0.7,
            "min_confidence": 65,
        },
    )
    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["id"].startswith("bt-")
    assert payload["mode"] == "historical"
    assert payload["noLookAhead"] is True
    assert payload["profitableClaim"] is False
    stored = client.get(f"/api/v1/backtests/{payload['id']}")
    assert stored.status_code == 200
    assert stored.json()["result"]["mode"] == "historical"

    invalid = client.post(
        "/api/v1/backtests", json={"instrument": "EUR/USD", "bars": 10}
    )
    assert invalid.status_code == 422


def test_websocket_stream_ready(client: TestClient) -> None:
    with client.websocket_connect("/api/v1/ws?channels=engine") as websocket:
        message = websocket.receive_json()
        assert message["type"] == "stream.ready"
        assert message["feedMode"] == "simulated"
