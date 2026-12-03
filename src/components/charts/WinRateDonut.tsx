interface WinRateDonutProps {
  rate: number;
  accent: string;
  label?: string;
}

export function WinRateDonut({ rate, accent, label = "Wins vs losses" }: WinRateDonutProps) {
  return (
    <svg
      className="win-rate-donut"
      viewBox="0 0 180 180"
      role="img"
      aria-label={`${label}: ${rate}%`}
    >
      <circle
        cx="90"
        cy="90"
        r="66"
        fill="none"
        stroke="rgba(148, 163, 184, 0.13)"
        strokeWidth="14"
      />
      <circle
        cx="90"
        cy="90"
        r="66"
        fill="none"
        stroke={accent}
        strokeWidth="14"
        strokeLinecap="round"
        pathLength="100"
        strokeDasharray={`${rate} ${100 - rate}`}
        strokeDashoffset="25"
        className="donut-progress"
      />
      <text x="90" y="88" textAnchor="middle" className="donut-value">
        {rate}%
      </text>
      <text x="90" y="108" textAnchor="middle" className="donut-label">
        win rate
      </text>
    </svg>
  );
}
