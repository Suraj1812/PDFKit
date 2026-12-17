import type { Box, Matrix, Point } from "./model";

export function transformPoint(
  [a, b, c, d, e, f]: Matrix,
  { x, y }: Point,
): Point {
  return { x: a * x + c * y + e, y: b * x + d * y + f };
}

export function inverse([a, b, c, d, e, f]: Matrix): Matrix {
  const determinant = a * d - b * c;
  if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-12) {
    throw new Error("This object has a singular coordinate transform.");
  }
  return [
    d / determinant,
    -b / determinant,
    -c / determinant,
    a / determinant,
    (c * f - d * e) / determinant,
    (b * e - a * f) / determinant,
  ];
}

export function boxFromPoints(points: Point[]): Box {
  const xs = points.map(({ x }) => x);
  const ys = points.map(({ y }) => y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

export function boundsOfBoxes(boxes: Box[]) {
  return boxFromPoints(
    boxes.flatMap(({ x, y, width, height }) => [
      { x, y },
      { x: x + width, y: y + height },
    ]),
  );
}

export function containsBox(outer: Box, inner: Box) {
  return (
    inner.x >= outer.x - 0.01 &&
    inner.y >= outer.y - 0.01 &&
    inner.x + inner.width <= outer.x + outer.width + 0.01 &&
    inner.y + inner.height <= outer.y + outer.height + 0.01
  );
}

export function transformBox(
  matrix: Matrix,
  { x, y, width, height }: Box,
): Box {
  return boxFromPoints(
    [
      { x, y },
      { x: x + width, y },
      { x, y: y + height },
      { x: x + width, y: y + height },
    ].map((point) => transformPoint(matrix, point)),
  );
}

export function cssPointer(
  target: HTMLElement,
  clientX: number,
  clientY: number,
): Point {
  const rect = target.getBoundingClientRect();
  return { x: clientX - rect.left, y: clientY - rect.top };
}

export function objectTransform(
  matrix: Matrix,
  center: Point,
  delta: Point,
  scale: number,
  rotation: number,
): Matrix {
  const radians = (rotation * Math.PI) / 180;
  const a = scale * Math.cos(radians);
  const b = scale * Math.sin(radians);
  const [m0, m1, m2, m3, x, y] = matrix;
  const local = transformPoint(
    [a, b, -b, a, center.x + delta.x, center.y + delta.y],
    { x: x - center.x, y: y - center.y },
  );
  return [
    a * m0 - b * m1,
    b * m0 + a * m1,
    a * m2 - b * m3,
    b * m2 + a * m3,
    local.x,
    local.y,
  ];
}
