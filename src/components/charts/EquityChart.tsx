import { useId } from "react";
import type { EquityPoint } from "../../data/performance";

interface EquityChartProps {
  points: EquityPoint[];
  accent: string;
}

export function EquityChart({ points, accent }: EquityChartProps) {
  const gradientId = useId().replace(/:/g, "");
  if (points.length < 2) {
    return <div className="chart-empty">Not enough sample sessions.</div>;
  }

  const width = 640;
  const height = 280;
  const pad = { top: 20, right: 18, bottom: 34, left: 18 };
  const values = points.map((point) => point.value);
  const min = Math.min(...values, 0);
  const max = Math.max(...values, 1);
  const span = max - min || 1;
  const x = (index: number) =>
    pad.left + (index / (points.length - 1)) * (width - pad.left - pad.right);
  const y = (value: number) =>
    pad.top + ((max - value) / span) * (height - pad.top - pad.bottom);

  const line = points
    .map((point, index) => `${x(index).toFixed(1)},${y(point.value).toFixed(1)}`)
    .join(" ");
  const area = `M${pad.left},${height - pad.bottom} L${line.replaceAll(" ", " L")} L${width - pad.right},${height - pad.bottom} Z`;
  const last = points.at(-1);
  const first = points[0];

  return (
    <div className="chart-scroll">
      <svg
        className="equity-chart"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Cumulative sample result over ${points.length} sessions`}
      >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={accent} stopOpacity="0.3" />
          <stop offset="1" stopColor={accent} stopOpacity="0" />
        </linearGradient>
      </defs>
      {[0, 1, 2, 3].map((index) => {
        const lineY = pad.top + (index / 3) * (height - pad.top - pad.bottom);
        return (
          <line
            key={index}
            x1={pad.left}
            x2={width - pad.right}
            y1={lineY}
            y2={lineY}
            className="chart-gridline"
          />
        );
      })}
      <path d={area} fill={`url(#${gradientId})`} />
      <polyline
        points={line}
        fill="none"
        stroke={accent}
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {last && (
        <>
          <circle cx={x(points.length - 1)} cy={y(last.value)} r="4.5" fill={accent} />
          <circle
            cx={x(points.length - 1)}
            cy={y(last.value)}
            r="9"
            fill={accent}
            opacity="0.16"
          />
        </>
      )}
      {first && (
        <text x={pad.left} y={height - 10} className="chart-axis-label">
          {first.date.toLocaleDateString("en-GB", {
            day: "numeric",
            month: "short",
            timeZone: "UTC",
          })}
        </text>
      )}
      {last && (
        <text
          x={width - pad.right}
          y={height - 10}
          textAnchor="end"
          className="chart-axis-label"
        >
          {last.date.toLocaleDateString("en-GB", {
            day: "numeric",
            month: "short",
            timeZone: "UTC",
          })}
        </text>
      )}
      </svg>
    </div>
  );
}
