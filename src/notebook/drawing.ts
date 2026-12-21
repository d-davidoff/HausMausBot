export type Point = { x: number; y: number };
export type Stroke = Point[];
export const PAGE_WIDTH = 1200;
export const PAGE_HEIGHT = 1600;
export const EXERCISE_FONT = "32px sans-serif";
const EXERCISE_MARGIN = 64;
const EXERCISE_LINE_HEIGHT = 44;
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

export type ExerciseLayout = { lines: string[]; height: number };

export function layoutExercise(exercise: string, measure: (text: string) => number): ExerciseLayout {
  if (!exercise.trim()) return { lines: [], height: 0 };
  const maxWidth = PAGE_WIDTH - EXERCISE_MARGIN * 2;
  const lines: string[] = [];
  for (const paragraph of exercise.split(/\r\n|\r|\n/)) {
    let line = "";
    for (const word of paragraph.trim().split(/\s+/).filter(Boolean)) {
      const joined = line ? `${line} ${word}` : word;
      if (measure(joined) <= maxWidth) { line = joined; continue; }
      if (line) { lines.push(line); line = ""; }
      for (const character of word) {
        if (line && measure(line + character) > maxWidth) { lines.push(line); line = ""; }
        line += character;
      }
    }
    lines.push(line);
  }
  return { lines, height: EXERCISE_MARGIN + lines.length * EXERCISE_LINE_HEIGHT + 32 };
}

export function renderPage(context: CanvasRenderingContext2D, strokes: Stroke[], exercise: ExerciseLayout = { lines: [], height: 0 }): void {
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, PAGE_WIDTH, PAGE_HEIGHT + exercise.height);
  context.strokeStyle = "#171717";
  context.fillStyle = "#171717";
  if (exercise.lines.length) {
    context.font = EXERCISE_FONT;
    exercise.lines.forEach((line, index) => context.fillText(line, EXERCISE_MARGIN, EXERCISE_MARGIN + index * EXERCISE_LINE_HEIGHT));
  }
  context.lineWidth = 4;
  context.lineCap = "round";
  context.lineJoin = "round";
  for (const stroke of strokes) {
    const first = stroke[0]!;
    if (stroke.length === 1) {
      context.beginPath();
      context.arc(first.x, first.y + exercise.height, 2, 0, Math.PI * 2);
      context.fill();
      continue;
    }
    context.beginPath();
    context.moveTo(first.x, first.y + exercise.height);
    for (const point of stroke.slice(1)) context.lineTo(point.x, point.y + exercise.height);
    context.stroke();
  }
}
