export type Point = { x: number; y: number };
export type Stroke = Point[];
export const PAGE_WIDTH = 1200;
export const PAGE_HEIGHT = 1600;
const ERASER_RADIUS = 18;

export function pagePoint(clientX: number, clientY: number, rect: DOMRect): Point {
  return {
    x: Math.max(0, Math.min(PAGE_WIDTH, (clientX - rect.left) * PAGE_WIDTH / rect.width)),
    y: Math.max(0, Math.min(PAGE_HEIGHT, (clientY - rect.top) * PAGE_HEIGHT / rect.height)),
  };
}

function segmentDistance(point: Point, start: Point, end: Point): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / length)) : 0;
  return Math.hypot(point.x - start.x - t * dx, point.y - start.y - t * dy);
}

export function eraseAt(strokes: Stroke[], point: Point): Stroke[] {
  return strokes.filter((stroke) => !stroke.some((p, index) =>
    segmentDistance(point, stroke[Math.max(0, index - 1)]!, p) <= ERASER_RADIUS));
}

export function parseDraft(value: string | null): Stroke[] {
  if (!value) return [];
  const data: unknown = JSON.parse(value);
  if (!Array.isArray(data) || data.length > 10000 || !data.every((stroke: unknown) =>
    Array.isArray(stroke) && stroke.length > 0 && stroke.length <= 10000 && stroke.every((point: unknown) => {
      if (!point || typeof point !== "object") return false;
      const { x, y } = point as Point;
      return Number.isFinite(x) && Number.isFinite(y) && x >= 0 && x <= PAGE_WIDTH && y >= 0 && y <= PAGE_HEIGHT;
    }))) throw new Error("Invalid notebook draft");
  return data as Stroke[];
}

export function draftKey(memberId: string, exerciseId: string): string {
  return `notebook-draft:${JSON.stringify([memberId, exerciseId])}`;
}

export function renderPage(context: CanvasRenderingContext2D, strokes: Stroke[]): void {
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, PAGE_WIDTH, PAGE_HEIGHT);
  context.strokeStyle = "#171717";
  context.fillStyle = "#171717";
  context.lineWidth = 4;
  context.lineCap = "round";
  context.lineJoin = "round";
  for (const stroke of strokes) {
    const first = stroke[0]!;
    if (stroke.length === 1) {
      context.beginPath();
      context.arc(first.x, first.y, 2, 0, Math.PI * 2);
      context.fill();
      continue;
    }
    context.beginPath();
    context.moveTo(first.x, first.y);
    for (const point of stroke.slice(1)) context.lineTo(point.x, point.y);
    context.stroke();
  }
}
