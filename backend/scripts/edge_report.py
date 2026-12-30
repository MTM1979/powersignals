"""Render the compact edge-study JSON as markdown tables.

Usage (from backend/):
    python scripts/edge_report.py edge_summary_compact.json > report.md
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

STRATEGY_LABELS = {
    "ema_trend": "EMA trend following",
    "momentum_breakout": "Momentum breakout",
    "trend_pullback": "Trend pullback",
    "support_resistance_reversal": "S/R reversal",
    "gold_silver_specialist": "Gold/silver specialist",
    "forex_specialist": "Forex specialist",
}


def _fmt(value: object, digits: int = 3) -> str:
    if value is None:
        return "n/a"
    if isinstance(value, float):
        return f"{value:.{digits}f}"
    return str(value)


def _cell(summary: dict[str, object], key: str, digits: int = 3) -> str:
    return _fmt(summary.get(key), digits)


def verdict_table(compact: dict[str, object]) -> str:
    lines = [
        "## Pooled verdicts (four instruments)",
        "",
        "| Strategy | Dev gross avgR | Dev net avgR | Holdout gross avgR | Holdout net avgR | Holdout net trades | 95% CI (net) | Random p (net) | Verdict |",
        "| --- | ---: | ---: | ---: | ---: | ---: | --- | ---: | --- |",
    ]
    for name, label in STRATEGY_LABELS.items():
        pooled = compact["pooled"][name]
        dev_gross = pooled["dev"]["gross"]
        dev_net = pooled["dev"]["net"]
        hold_gross = pooled["holdout"]["gross"]
        hold_net = pooled["holdout"]["net"]
        ci = f"{_fmt(hold_net.get('ciLow'))} to {_fmt(hold_net.get('ciHigh'))}"
        verdict = compact["verdicts"][name]["verdict"]
        lines.append(
            "| "
            + " | ".join(
                [
                    label,
                    _cell(dev_gross, "avgR"),
                    _cell(dev_net, "avgR"),
                    _cell(hold_gross, "avgR"),
                    _cell(hold_net, "avgR"),
                    _cell(hold_net, "trades", 0),
                    ci,
                    _cell(hold_net, "randomP"),
                    verdict,
                ]
            )
            + " |"
        )
    return "\n".join(lines)


def instrument_table(compact: dict[str, object]) -> str:
    lines = [
        "## Holdout net results by instrument",
        "",
        "| Strategy | Instrument | Trades | Win rate | Avg R | Total R | PF | Max DD (R) | 95% CI | Random p |",
        "| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | ---: |",
    ]
    for name, label in STRATEGY_LABELS.items():
        for key in compact["instruments"]:
            summary = compact["instruments"][key]["strategies"][name]["holdout"]["net"]["summary"]
            ci = f"{_fmt(summary.get('ciLow'))} to {_fmt(summary.get('ciHigh'))}"
            lines.append(
                "| "
                + " | ".join(
                    [
                        label,
                        key,
                        _cell(summary, "trades", 0),
                        _cell(summary, "winRate"),
                        _cell(summary, "avgR"),
                        _cell(summary, "totalR"),
                        _cell(summary, "profitFactor"),
                        _cell(summary, "maxDrawdownR"),
                        ci,
                        _cell(summary, "randomP"),
                    ]
                )
                + " |"
            )
    return "\n".join(lines)


def per_instrument_verdicts(compact: dict[str, object]) -> str:
    lines = [
        "## Instrument diagnostics (holdout net vs random entries)",
        "",
        "Per-instrument results are diagnostic only; the pre-registered primary test is pooled.",
        "",
        "| Strategy | Instrument | Holdout net avgR | Random p | Trades |",
        "| --- | --- | ---: | ---: | ---: |",
    ]
    for name, label in STRATEGY_LABELS.items():
        for key in compact["instruments"]:
            summary = compact["instruments"][key]["strategies"][name]["holdout"]["net"]["summary"]
            lines.append(
                f"| {label} | {key} | {_cell(summary, 'avgR')} | "
                f"{_cell(summary, 'randomP')} | {_cell(summary, 'trades', 0)} |"
            )
    return "\n".join(lines)


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit("usage: edge_report.py <edge_summary_compact.json>")
    compact = json.loads(Path(sys.argv[1]).read_text())
    print(verdict_table(compact))
    print()
    print(instrument_table(compact))
    print()
    print(per_instrument_verdicts(compact))


if __name__ == "__main__":
    main()
