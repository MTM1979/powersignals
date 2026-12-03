import { useId } from "react";

interface SparklineProps {
  values: number[];
  accent: string;
  label: string;
  height?: number;
}

export function Sparkline({ values, accent, label, height = 72 }: SparklineProps) {
  const gradientId = useId().replace(/:/g, "");
  const width = 280;
  if (values.length < 2) {
    return <div className="sparkline-empty" style={{ height }} aria-hidden="true" />;
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const points = values.map((value, index) => {
    const x = (index / (values.length - 1)) * width;
    const y = height - ((value - min) / range) * (height - 12) - 6;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const line = points.join(" ");
  const area = `M0,${height} L${line.replaceAll(" ", " L")} L${width},${height} Z`;

  return (
    <svg
      className="sparkline"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={label}
      preserveAspectRatio="none"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={accent} stopOpacity="0.35" />
          <stop offset="1" stopColor={accent} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${gradientId})`} />
      <polyline
        points={line}
        fill="none"
        stroke={accent}
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle
        cx={width}
        cy={points.at(-1)?.split(",")[1]}
        r="3.5"
        fill={accent}
      />
    </svg>
  );
}
