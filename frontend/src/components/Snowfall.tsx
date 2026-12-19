import { useMemo } from 'react';

interface Flake {
  id: number;
  leftPct: number;
  sizePx: number;
  opacity: number;
  durationSec: number;
  delaySec: number;
  swayPx: number;
}

export function Snowfall() {
  const flakes = useMemo<Flake[]>(() => {
    // Deterministic subtle drift so snowfall is calm and low-opacity
    return Array.from({ length: 34 }, (_, i) => {
      const seedA = ((i * 73 + 19) % 100) / 100;
      const seedB = ((i * 41 + 7) % 100) / 100;
      const seedC = ((i * 29 + 53) % 100) / 100;
      return {
        id: i,
        leftPct: 2 + ((i * 97) % 96),
        sizePx: 2.5 + seedA * 3.2,
        opacity: 0.24 + seedB * 0.26,
        durationSec: 18 + seedC * 16,
        delaySec: -(seedA * 32),
        swayPx: (i % 2 === 0 ? 1 : -1) * (10 + seedB * 18),
      };
    });
  }, []);

  return (
    <div className="snowfall-layer" aria-hidden="true">
      {flakes.map((flake) => (
        <span
          key={flake.id}
          className="snowflake"
          style={
            {
              left: `${flake.leftPct}%`,
              width: `${flake.sizePx}px`,
              height: `${flake.sizePx}px`,
              opacity: flake.opacity,
              animationDuration: `${flake.durationSec}s`,
              animationDelay: `${flake.delaySec}s`,
              '--sway': `${flake.swayPx}px`,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}
