interface BrandLogoProps {
  wordmark: string;
  primaryColor: string;
  accentColor: string;
  logoDataUrl?: string;
  compact?: boolean;
}

export function ZaazLogo({
  wordmark = 'ZaaZ',
  primaryColor = '#4338CA',
  accentColor = '#FACC15',
  logoDataUrl,
  compact = false,
}: Partial<BrandLogoProps>) {
  if (logoDataUrl) {
    return (
      <div className="flex items-center gap-2.5 select-none">
        <img
          src={logoDataUrl}
          alt={wordmark}
          className="h-8 max-w-[140px] object-contain shrink-0"
        />
        {!compact && (
          <span
            className="text-lg font-bold tracking-tight whitespace-nowrap truncate max-w-[130px]"
            style={{ color: primaryColor }}
          >
            {wordmark}
          </span>
        )}
      </div>
    );
  }

  const monogram = wordmark.trim().charAt(0).toUpperCase() || 'M';

  return (
    <div className="flex items-center gap-2.5 select-none">
      <svg
        width="30"
        height="30"
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <path
          d="M18 2L31.8564 10V26L18 34L4.14359 26V10L18 2Z"
          fill={accentColor}
        />
        <text
          x="18"
          y="23"
          textAnchor="middle"
          fill={primaryColor}
          fontSize="15"
          fontWeight="800"
          fontFamily="Plus Jakarta Sans, sans-serif"
        >
          {monogram}
        </text>
      </svg>
      {!compact && (
        <span
          className="text-xl font-bold tracking-tight whitespace-nowrap truncate max-w-[150px]"
          style={{ color: primaryColor }}
        >
          {wordmark}
        </span>
      )}
    </div>
  );
}
