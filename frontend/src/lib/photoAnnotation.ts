// Geometri murni untuk anotasi foto (mudah diuji tanpa canvas/DOM).

export type Point = { x: number; y: number };
export type Rect = { x: number; y: number; w: number; h: number };

/** Normalisasi dua titik (klik–geser ke segala arah) menjadi rect positif. */
export function normalizeRect(start: Point, end: Point): Rect {
  return {
    x: Math.min(start.x, end.x),
    y: Math.min(start.y, end.y),
    w: Math.abs(end.x - start.x),
    h: Math.abs(end.y - start.y),
  };
}

/** Tiga titik segitiga kepala panah di ujung (x2,y2) mengikuti arah garis. */
export function arrowHeadPoints(x1: number, y1: number, x2: number, y2: number, head = 12): Point[] {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  return [
    { x: x2, y: y2 },
    { x: x2 - head * Math.cos(angle - Math.PI / 6), y: y2 - head * Math.sin(angle - Math.PI / 6) },
    { x: x2 - head * Math.cos(angle + Math.PI / 6), y: y2 - head * Math.sin(angle + Math.PI / 6) },
  ];
}
