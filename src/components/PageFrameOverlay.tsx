import type { PageFrameConfig } from '../types/photobook';

interface PageFrameOverlayProps {
  frame: PageFrameConfig | null | undefined;
  widthMm: number;
  heightMm: number;
  scalePxPerMm: number;
}

export function PageFrameOverlay({
  frame,
  widthMm,
  heightMm,
  scalePxPerMm,
}: PageFrameOverlayProps) {
  if (!frame || frame.style === 'none' || frame.widthMm <= 0) return null;

  const wPx = widthMm * scalePxPerMm;
  const hPx = heightMm * scalePxPerMm;
  const insetPx = Math.max(0, frame.insetMm * scalePxPerMm);
  const strokePx = Math.max(0.75, frame.widthMm * scalePxPerMm);
  const radiusPx = Math.max(0, (frame.radiusMm ?? 0) * scalePxPerMm);
  const color = frame.color || '#111315';

  if (frame.style === 'thick-mat') {
    const bandPx = Math.max(1.5, frame.widthMm * scalePxPerMm);
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          zIndex: 80,
          border: `${bandPx}px solid ${color}`,
          borderRadius: radiusPx || undefined,
          boxSizing: 'border-box',
        }}
      />
    );
  }

  const innerW = Math.max(2, wPx - insetPx * 2);
  const innerH = Math.max(2, hPx - insetPx * 2);

  if (frame.style === 'single') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute"
        style={{
          zIndex: 80,
          left: insetPx,
          top: insetPx,
          width: innerW,
          height: innerH,
          border: `${strokePx}px solid ${color}`,
          borderRadius: radiusPx || undefined,
          boxSizing: 'border-box',
        }}
      />
    );
  }

  if (frame.style === 'dashed') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute"
        style={{
          zIndex: 80,
          left: insetPx,
          top: insetPx,
          width: innerW,
          height: innerH,
          border: `${strokePx}px dashed ${color}`,
          borderRadius: radiusPx || undefined,
          boxSizing: 'border-box',
        }}
      />
    );
  }

  if (frame.style === 'double') {
    const gapPx = Math.max(2, 1.8 * scalePxPerMm);
    const outerW = Math.max(2, innerW);
    const outerH = Math.max(2, innerH);
    const secW = Math.max(2, outerW - gapPx * 2);
    const secH = Math.max(2, outerH - gapPx * 2);
    return (
      <div aria-hidden="true" className="pointer-events-none absolute inset-0" style={{ zIndex: 80 }}>
        <div
          style={{
            position: 'absolute',
            left: insetPx,
            top: insetPx,
            width: outerW,
            height: outerH,
            border: `${strokePx}px solid ${color}`,
            borderRadius: radiusPx || undefined,
            boxSizing: 'border-box',
          }}
        />
        <div
          style={{
            position: 'absolute',
            left: insetPx + gapPx,
            top: insetPx + gapPx,
            width: secW,
            height: secH,
            border: `${Math.max(0.5, strokePx * 0.65)}px solid ${color}`,
            borderRadius: radiusPx ? Math.max(0, radiusPx - gapPx * 0.5) : undefined,
            boxSizing: 'border-box',
          }}
        />
      </div>
    );
  }

  if (frame.style === 'corners') {
    const arm = Math.max(6, Math.min(innerW, innerH) * 0.085, 10 * scalePxPerMm);
    const line = Math.max(1, strokePx);
    return (
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        width={wPx}
        height={hPx}
        viewBox={`0 0 ${wPx} ${hPx}`}
        style={{ zIndex: 80 }}
      >
        <path
          d={`M ${insetPx} ${insetPx + arm} V ${insetPx} H ${insetPx + arm}
              M ${wPx - insetPx - arm} ${insetPx} H ${wPx - insetPx} V ${insetPx + arm}
              M ${insetPx} ${hPx - insetPx - arm} V ${hPx - insetPx} H ${insetPx + arm}
              M ${wPx - insetPx - arm} ${hPx - insetPx} H ${wPx - insetPx} V ${hPx - insetPx - arm}`}
          fill="none"
          stroke={color}
          strokeWidth={line}
          strokeLinecap="square"
        />
      </svg>
    );
  }

  // ornate
  const gapPx = Math.max(2, 1.5 * scalePxPerMm);
  const sq = Math.max(3, 2.6 * scalePxPerMm);
  const x0 = insetPx;
  const y0 = insetPx;
  const x1 = wPx - insetPx;
  const y1 = hPx - insetPx;
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute inset-0"
      width={wPx}
      height={hPx}
      viewBox={`0 0 ${wPx} ${hPx}`}
      style={{ zIndex: 80 }}
    >
      <rect
        x={x0}
        y={y0}
        width={Math.max(2, x1 - x0)}
        height={Math.max(2, y1 - y0)}
        rx={radiusPx}
        fill="none"
        stroke={color}
        strokeWidth={strokePx}
      />
      <rect
        x={x0 + gapPx}
        y={y0 + gapPx}
        width={Math.max(2, x1 - x0 - gapPx * 2)}
        height={Math.max(2, y1 - y0 - gapPx * 2)}
        rx={Math.max(0, radiusPx - gapPx * 0.5)}
        fill="none"
        stroke={color}
        strokeWidth={Math.max(0.5, strokePx * 0.55)}
      />
      {[
        [x0, y0],
        [x1 - sq, y0],
        [x0, y1 - sq],
        [x1 - sq, y1 - sq],
      ].map(([cx, cy], i) => (
        <rect
          key={i}
          x={cx}
          y={cy}
          width={sq}
          height={sq}
          fill={color}
        />
      ))}
    </svg>
  );
}

interface PhotoCornerOrnamentsProps {
  color: string;
  sizePx: number;
}

export function PhotoCornerOrnaments({ color, sizePx }: PhotoCornerOrnamentsProps) {
  const s = Math.max(5, Math.min(18, sizePx));
  return (
    <>
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute left-0 top-0 z-10"
        width={s}
        height={s}
        viewBox="0 0 16 16"
      >
        <path d="M0 0 H16 L0 16 Z" fill={color} opacity="0.9" />
      </svg>
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute right-0 top-0 z-10"
        width={s}
        height={s}
        viewBox="0 0 16 16"
      >
        <path d="M0 0 H16 V16 Z" fill={color} opacity="0.9" />
      </svg>
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 left-0 z-10"
        width={s}
        height={s}
        viewBox="0 0 16 16"
      >
        <path d="M0 0 L16 16 H0 Z" fill={color} opacity="0.9" />
      </svg>
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 right-0 z-10"
        width={s}
        height={s}
        viewBox="0 0 16 16"
      >
        <path d="M16 0 V16 H0 Z" fill={color} opacity="0.9" />
      </svg>
    </>
  );
}

interface WashiTapeStripProps {
  color: string;
  widthPx: number;
}

export function WashiTapeStrip({ color, widthPx }: WashiTapeStripProps) {
  const tw = Math.max(18, Math.min(72, widthPx * 0.34));
  const th = Math.max(6, tw * 0.3);
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute left-1/2 z-20 -translate-x-1/2"
      style={{
        top: -th * 0.45,
        width: tw,
        height: th,
        backgroundColor: color,
        opacity: 0.72,
        transform: 'translateX(-50%) rotate(-1.5deg)',
        clipPath:
          'polygon(2% 0%, 97% 2%, 100% 24%, 98% 48%, 100% 74%, 97% 100%, 3% 98%, 0% 72%, 2% 46%, 0% 22%)',
        boxShadow: '0 1px 2px rgba(17,19,21,0.12)',
      }}
    />
  );
}

interface PostageStampBorderProps {
  pageBgColor: string;
  widthPx: number;
  heightPx: number;
  scalePxPerMm: number;
}

export function PostageStampBorder({
  pageBgColor,
  widthPx,
  heightPx,
  scalePxPerMm,
}: PostageStampBorderProps) {
  const r = Math.max(1.8, 1.55 * scalePxPerMm);
  const step = Math.max(r * 2.7, 4.4 * scalePxPerMm);
  const cols = Math.max(3, Math.floor(widthPx / step));
  const rows = Math.max(3, Math.floor(heightPx / step));
  const dots: Array<[number, number]> = [];
  for (let i = 0; i <= cols; i++) {
    const cx = (i / cols) * widthPx;
    dots.push([cx, 0]);
    dots.push([cx, heightPx]);
  }
  for (let j = 1; j < rows; j++) {
    const cy = (j / rows) * heightPx;
    dots.push([0, cy]);
    dots.push([widthPx, cy]);
  }
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-10 overflow-visible"
      width={widthPx}
      height={heightPx}
      viewBox={`0 0 ${widthPx} ${heightPx}`}
    >
      {dots.map(([cx, cy], idx) => (
        <circle key={idx} cx={cx} cy={cy} r={r} fill={pageBgColor} />
      ))}
    </svg>
  );
}

