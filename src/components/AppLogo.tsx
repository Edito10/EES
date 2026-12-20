interface AppLogoProps {
  showName?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

export function AppLogo({ showName = true, size = 'md' }: AppLogoProps) {
  const boxSize =
    size === 'sm'
      ? 'w-9 h-9 rounded-lg'
      : size === 'lg'
        ? 'w-14 h-14 rounded-xl'
        : 'w-10 h-10 rounded-lg';

  const svgSize = size === 'sm' ? 28 : size === 'lg' ? 42 : 32;

  return (
    <span className="inline-flex items-center gap-2.5 shrink-0 whitespace-nowrap">
      <span
        className={`${boxSize} relative flex items-center justify-center shrink-0 overflow-hidden border border-violet-400/45 bg-gradient-to-br from-[#2B1554] via-[#130C24] to-[#07060C] shadow-[inset_0_1px_0_rgba(221,214,254,0.28),0_6px_18px_-6px_rgba(124,58,237,0.75)]`}
        aria-hidden="true"
      >
        <svg
          width={svgSize}
          height={svgSize}
          viewBox="0 0 40 40"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <linearGradient id="ees-grad" x1="4" y1="6" x2="36" y2="34" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="52%" stopColor="#DDD6FE" />
              <stop offset="100%" stopColor="#A78BFA" />
            </linearGradient>
          </defs>
          {/* Subtle top-right ascending scale accent */}
          <path
            d="M7 31H33"
            stroke="rgba(167,139,250,0.4)"
            strokeWidth="1.2"
            strokeLinecap="round"
          />
          <text
            x="20"
            y="24.5"
            textAnchor="middle"
            fill="url(#ees-grad)"
            fontFamily="Fraunces, Georgia, serif"
            fontWeight="700"
            fontSize="14.5"
            letterSpacing="0.5"
          >
            EES
          </text>
        </svg>
      </span>
      {showName && (
        <span className="font-display text-xl font-semibold tracking-tight display-purple-gradient">
          EDWARDS ESCALE
        </span>
      )}
    </span>
  );
}
