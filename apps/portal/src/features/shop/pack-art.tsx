import type { ReactNode } from 'react';

/**
 * A drawn pack for products with no photo: its shape follows the dosage form
 * (carton, bottle, tube, dropper, vial, inhaler, sachet), its colours the
 * category, and it carries the product's name and strength. Pure SVG, so it is
 * sharp at any size and costs nothing to load.
 */
type Shape = 'carton' | 'bottle' | 'tube' | 'dropper' | 'vial' | 'inhaler' | 'sachet' | 'kit';

function shapeOf(form: string): Shape {
  const f = form.toLowerCase();
  if (/syrup|suspension|liquid|lotion|solution|mixture|elixir/.test(f)) return 'bottle';
  if (/cream|ointment|gel/.test(f)) return 'tube';
  if (/drop/.test(f)) return 'dropper';
  if (/inject|vial|ampoule/.test(f)) return 'vial';
  if (/inhal/.test(f)) return 'inhaler';
  if (/powder|sachet|granule/.test(f)) return 'sachet';
  if (/device|strip|kit|roll|bandage|plaster/.test(f)) return 'kit';
  return 'carton';
}

const PALETTES: [bg: string, accent: string, deep: string][] = [
  ['#fdecec', '#e05561', '#8f2633'],
  ['#e8f2fd', '#3b82c4', '#1d4f80'],
  ['#efeafd', '#7c5cd6', '#4a3291'],
  ['#fdf3e1', '#e09a2d', '#8a5a10'],
  ['#e3f6ee', '#2f9e6f', '#17603f'],
  ['#e6f6f7', '#1f9aa5', '#0f5c63'],
  ['#fbe9f3', '#c2508f', '#7a2556'],
];

const paletteOf = (category: string) =>
  PALETTES[[...category].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % PALETTES.length]!;

/** Up to two lines of about `width` characters; anything longer ends with an ellipsis. */
function lines(text: string, width: number): string[] {
  const out: string[] = [];
  let cur = '';
  for (const w of text.split(/\s+/)) {
    const next = cur ? `${cur} ${w}` : w;
    if (next.length <= width || !cur) cur = next;
    else {
      out.push(cur);
      cur = w;
    }
  }
  if (cur) out.push(cur);
  const cut = (l: string) => (l.length > width ? `${l.slice(0, width - 1)}…` : l);
  if (out.length <= 2) return out.map(cut);
  return [cut(out[0]!), `${out[1]!.slice(0, width - 1)}…`];
}

export function PackArt({
  name,
  strength,
  dosageForm,
  category,
  className,
}: {
  name: string;
  strength: string | null;
  dosageForm: string;
  category: string;
  className?: string;
}) {
  const [bg, accent, deep] = paletteOf(category);
  const shape = shapeOf(dosageForm);
  // The label shows the name without the strength (that has its own line).
  const title = strength && name.endsWith(strength) ? name.slice(0, -strength.length).trim() : name;
  const label = (x: number, y: number, width: number, chars: number, size = 13): ReactNode => (
    <g fontFamily="Inter, system-ui, sans-serif" textAnchor="middle">
      {lines(title, chars).map((l, i) => (
        <text key={i} x={x + width / 2} y={y + i * (size + 3)} fontSize={size} fontWeight={700} fill={deep}>
          {l}
        </text>
      ))}
      {strength && (
        <text
          x={x + width / 2}
          y={y + Math.min(lines(title, chars).length, 2) * (size + 3) + 2}
          fontSize={size - 2}
          fill={accent}
        >
          {strength}
        </text>
      )}
    </g>
  );

  return (
    <svg viewBox="0 0 200 200" className={className} role="img" aria-label={`${name}, ${dosageForm}`}>
      <rect width="200" height="200" fill={bg} />
      <ellipse cx="100" cy="178" rx="62" ry="7" fill={deep} opacity="0.08" />
      {shape === 'carton' && (
        <g>
          <path d="M42 62 L58 46 L170 46 L154 62 Z" fill="#fff" opacity="0.7" />
          <path d="M154 62 L170 46 L170 160 L154 176 Z" fill={accent} opacity="0.35" />
          <rect x="42" y="62" width="112" height="114" rx="4" fill="#fff" />
          <rect x="42" y="62" width="112" height="16" fill={accent} />
          <rect x="42" y="156" width="112" height="6" fill={accent} opacity="0.5" />
          <g fill={accent} opacity="0.25">
            {[0, 1, 2, 3].map((i) => (
              <circle key={i} cx={62 + i * 24} cy="140" r="6" />
            ))}
          </g>
          {label(42, 100, 112, 14)}
        </g>
      )}
      {shape === 'bottle' && (
        <g>
          <rect x="82" y="30" width="36" height="18" rx="3" fill={deep} />
          <rect x="88" y="46" width="24" height="12" fill="#fff" opacity="0.8" />
          <path
            d="M64 70 Q64 58 80 58 L120 58 Q136 58 136 70 L136 168 Q136 176 128 176 L72 176 Q64 176 64 168 Z"
            fill={accent}
            opacity="0.85"
          />
          <rect x="70" y="92" width="60" height="62" rx="4" fill="#fff" />
          {label(70, 112, 60, 9, 11)}
        </g>
      )}
      {shape === 'tube' && (
        <g transform="rotate(-20 100 110)">
          <rect x="84" y="28" width="32" height="20" rx="4" fill={deep} />
          <path d="M80 48 L120 48 L134 160 L66 160 Z" fill="#fff" />
          <rect x="62" y="160" width="76" height="12" rx="2" fill={accent} />
          <path d="M80 48 L120 48 L122 64 L78 64 Z" fill={accent} />
          {label(72, 96, 56, 9, 11)}
        </g>
      )}
      {shape === 'dropper' && (
        <g>
          <path d="M92 26 L108 26 L106 52 L94 52 Z" fill={deep} />
          <rect x="84" y="52" width="32" height="16" rx="3" fill={deep} />
          <rect x="70" y="68" width="60" height="108" rx="10" fill={accent} opacity="0.85" />
          <rect x="76" y="92" width="48" height="60" rx="4" fill="#fff" />
          {label(76, 112, 48, 7, 10)}
        </g>
      )}
      {shape === 'vial' && (
        <g>
          <rect x="84" y="36" width="32" height="14" rx="2" fill={deep} />
          <rect x="88" y="50" width="24" height="10" fill="#fff" opacity="0.8" />
          <rect x="74" y="60" width="52" height="116" rx="8" fill="#fff" stroke={accent} strokeWidth="3" />
          <rect x="74" y="120" width="52" height="56" rx="8" fill={accent} opacity="0.25" />
          {label(74, 92, 52, 7, 10)}
        </g>
      )}
      {shape === 'inhaler' && (
        <g>
          <rect x="74" y="30" width="44" height="92" rx="12" fill={accent} opacity="0.85" />
          <path d="M70 118 L130 118 L130 150 Q130 168 112 168 L70 168 Z" fill={deep} />
          <rect x="80" y="50" width="32" height="54" rx="4" fill="#fff" />
          {label(80, 70, 32, 6, 9)}
        </g>
      )}
      {shape === 'sachet' && (
        <g>
          <path d="M50 44 L150 44 L150 176 L50 176 Z" fill="#fff" />
          <path d="M50 44 L150 44 L150 58 L50 58 Z" fill={accent} />
          <path d="M50 162 L150 162 L150 176 L50 176 Z" fill={accent} opacity="0.5" />
          <path
            d="M50 44 l5 -5 l5 5 l5 -5 l5 5 l5 -5 l5 5 l5 -5 l5 5 l5 -5 l5 5 l5 -5 l5 5 l5 -5 l5 5 l5 -5 l5 5 l5 -5 l5 5 l5 -5 l5 5"
            fill="none"
            stroke={accent}
            strokeWidth="2"
          />
          {label(50, 100, 100, 13)}
        </g>
      )}
      {shape === 'kit' && (
        <g>
          <rect x="40" y="60" width="120" height="112" rx="10" fill="#fff" />
          <rect x="40" y="60" width="120" height="20" rx="10" fill={accent} />
          <rect x="88" y="44" width="24" height="18" rx="4" fill="none" stroke={deep} strokeWidth="5" />
          <path d="M94 92 h12 v10 h10 v12 h-10 v10 h-12 v-10 h-10 v-12 h10 Z" fill={accent} opacity="0.35" />
          {label(40, 146, 120, 15, 12)}
        </g>
      )}
    </svg>
  );
}
