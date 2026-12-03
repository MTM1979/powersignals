import { useEffect, useRef, useState } from "react";
import type { DailyPoint } from "../../data/performance";
import type { Unit } from "../../data/types";
import { formatPerformanceValue } from "../../data/performance";
import { cn } from "../../utils/cn";

interface PerformanceChartProps {
  points: DailyPoint[];
  unit: Unit;
  accent: string;
}

const WIDTH = 920;
const HEIGHT = 320;
const PAD = { top: 26, right: 18, bottom: 46, left: 64 };

export function PerformanceChart({ points, unit, accent }: PerformanceChartProps) {
  const [hovered, setHovered] = useState<number | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const active = hovered ?? points.length - 1;
  const activePoint = points[active];

  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    node.scrollLeft = node.scrollWidth - node.clientWidth;
  }, [points]);

  if (points.length === 0) {
    return <div className="chart-empty">No sample sessions available.</div>;
  }

  const values = points.map((point) => point.value);
  const maxValue = Math.max(0, ...values);
  const minValue = Math.min(0, ...values);
  const span = maxValue - minValue || 1;
  const yMax = maxValue + span * 0.12;
  const yMin = minValue - span * 0.12;
  const plotWidth = WIDTH - PAD.left - PAD.right;
  const plotHeight = HEIGHT - PAD.top - PAD.bottom;
  const y = (value: number) =>
    PAD.top + ((yMax - value) / (yMax - yMin)) * plotHeight;
  const barSlot = plotWidth / points.length;
  const barWidth = Math.max(3, Math.min(18, barSlot * 0.58));
  const ticks = Array.from({ length: 5 }, (_, index) => {
    const value = yMin + ((yMax - yMin) / 4) * index;
    return { value, y: y(value) };
  });

  return (
    <div className="chart-wrap">
      <div className="chart-readout" aria-live="polite">
        <span>{activePoint?.label ?? "Latest session"}</span>
        <strong
          className={cn(
            (activePoint?.value ?? 0) >= 0 ? "value-positive" : "value-negative",
          )}
        >
          {formatPerformanceValue(activePoint?.value ?? 0, unit)}
        </strong>
      </div>
      <div className="chart-scroll" ref={scrollRef}>
        <svg
          className="performance-chart"
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          role="img"
        aria-label={`Daily net result chart, ${points.length} sessions`}
      >
        <defs>
          <linearGradient id="bar-positive" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={accent} stopOpacity="0.95" />
            <stop offset="1" stopColor={accent} stopOpacity="0.45" />
          </linearGradient>
          <linearGradient id="bar-negative" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#fb7185" stopOpacity="0.45" />
            <stop offset="1" stopColor="#fb7185" stopOpacity="0.9" />
          </linearGradient>
        </defs>

        {ticks.map((tick) => (
          <g key={tick.y}>
            <line
              x1={PAD.left}
              x2={WIDTH - PAD.right}
              y1={tick.y}
              y2={tick.y}
              className="chart-gridline"
            />
            <text
              x={PAD.left - 12}
              y={tick.y + 4}
              textAnchor="end"
              className="chart-axis-label"
            >
              {formatPerformanceValue(tick.value, unit)}
            </text>
          </g>
        ))}

        <line
          x1={PAD.left}
          x2={WIDTH - PAD.right}
          y1={y(0)}
          y2={y(0)}
          className="chart-zero-line"
        />

        {points.map((point, index) => {
          const x = PAD.left + index * barSlot + (barSlot - barWidth) / 2;
          const zeroY = y(0);
          const valueY = y(point.value);
          const top = Math.min(zeroY, valueY);
          const height = Math.max(2, Math.abs(zeroY - valueY));
          const isActive = index === active;
          return (
            <g
              key={`${point.label}-${index}`}
              tabIndex={0}
              role="img"
              aria-label={`${point.label}: ${formatPerformanceValue(point.value, unit)}`}
              className={cn("chart-bar-group", isActive && "is-active")}
              onMouseEnter={() => setHovered(index)}
              onMouseLeave={() => setHovered(null)}
              onFocus={() => setHovered(index)}
              onBlur={() => setHovered(null)}
            >
              <rect
                x={x}
                y={top}
                width={barWidth}
                height={height}
                rx={Math.min(4, barWidth / 2)}
                fill={point.value >= 0 ? "url(#bar-positive)" : "url(#bar-negative)"}
                className="chart-bar"
                style={{ animationDelay: `${index * 12}ms` }}
              />
              <rect
                x={PAD.left + index * barSlot}
                y={PAD.top}
                width={barSlot}
                height={plotHeight}
                fill="transparent"
              />
              <title>{`${point.label}: ${formatPerformanceValue(point.value, unit)}`}</title>
            </g>
          );
        })}

        {[0, Math.floor((points.length - 1) / 2), points.length - 1].map(
          (index) => {
            const point = points[index];
            if (!point) return null;
            const x = PAD.left + index * barSlot + barSlot / 2;
            return (
              <text
                key={`x-${index}`}
                x={x}
                y={HEIGHT - 16}
                textAnchor="middle"
                className="chart-axis-label"
              >
                {point.label}
              </text>
            );
          },
        )}
        </svg>
      </div>
    </div>
  );
}
