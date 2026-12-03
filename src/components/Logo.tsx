import { useId } from "react";
import { Link } from "react-router-dom";

export function Logo({ compact = false }: { compact?: boolean }) {
  const gradientId = `ps-mark-${useId().replaceAll(":", "")}`;

  return (
    <Link
      to="/signals/forex"
      className="brand"
      aria-label="Powersignals — go to the forex signal board"
    >
      <span className="brand-mark" aria-hidden="true">
        <svg viewBox="0 0 40 40" role="presentation">
          <defs>
            <linearGradient id={gradientId} x1="6" y1="6" x2="34" y2="34">
              <stop offset="0" stopColor="var(--accent, #5eead4)" />
              <stop offset="1" stopColor="#fbbf24" />
            </linearGradient>
          </defs>
          <rect x="1" y="1" width="38" height="38" rx="12" fill="url(#ps-mark)" />
          <path
            d="M12 27.5V12.5h7.2c4.4 0 7.3 2.4 7.3 6.2 0 4-3 6.5-7.5 6.5h-3.1v2.3H12Z"
            fill="#07101f"
          />
          <path
            d="M18.4 20.4h2.6c1.6 0 2.7-.7 2.7-2.1 0-1.3-1.1-2-2.7-2h-2.6v4.1Z"
            fill={`url(#${gradientId})`}
          />
          <circle cx="29.5" cy="27.5" r="2.5" fill="#07101f" />
        </svg>
      </span>
      {!compact && (
        <span className="brand-word">
          Power<span>signals</span>
        </span>
      )}
    </Link>
  );
}
