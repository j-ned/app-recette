export const QUALITY_STEPS = [0.82, 0.72, 0.6] as const;

export function fitWithin(
  width: number,
  height: number,
  maxEdge: number,
): { readonly width: number; readonly height: number } {
  const longest = Math.max(width, height);
  if (longest <= maxEdge) return { width, height };
  const scaled = (side: number): number =>
    side === longest ? maxEdge : Math.max(1, Math.round((side * maxEdge) / longest));
  return { width: scaled(width), height: scaled(height) };
}

export function centerSquare(
  width: number,
  height: number,
): { readonly x: number; readonly y: number; readonly size: number } {
  const size = Math.min(width, height);
  return { x: Math.floor((width - size) / 2), y: Math.floor((height - size) / 2), size };
}
