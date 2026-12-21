import { describe, expect, it } from "vitest";
import { draftKey, eraseAt, layoutExercise, PAGE_HEIGHT, PAGE_WIDTH, pagePoint, parseDraft, renderPage } from "./drawing";

describe("notebook drawing", () => {
  it("maps the same page position across rotations and clamps edges", () => {
    const portrait = { left: 10, top: 20, width: 600, height: 800 } as DOMRect;
    const smaller = { left: 0, top: 0, width: 300, height: 400 } as DOMRect;
    expect(pagePoint(310, 420, portrait)).toEqual(pagePoint(150, 200, smaller));
    expect(pagePoint(-20, 2000, portrait)).toEqual({ x: 0, y: PAGE_HEIGHT });
  });

  it("isolates drafts and preserves handwritten points including dots", () => {
    expect(draftKey("a", "b:c")).not.toBe(draftKey("a:b", "c"));
    const strokes = [[{ x: 0, y: 0 }], [{ x: PAGE_WIDTH, y: PAGE_HEIGHT }, { x: 50, y: 30 }]];
    expect(parseDraft(JSON.stringify(strokes))).toEqual(strokes);
    expect(() => parseDraft('[[(null)]]')).toThrow();
    expect(() => parseDraft('[[{"x":-1,"y":0}]]')).toThrow();
  });

  it("erases strokes when touching a segment while preserving other writing", () => {
    const strokes = [[{ x: 10, y: 10 }, { x: 110, y: 10 }], [{ x: 100, y: 100 }]];
    expect(eraseAt(strokes, { x: 60, y: 15 })).toEqual([strokes[1]]);
    expect(eraseAt(strokes, { x: 100, y: 100 })).toEqual([strokes[0]]);
  });

  it("renders opaque background and single-point marks", () => {
    const calls: string[] = [];
    const context = { fillRect: () => calls.push("background"), beginPath: () => {}, arc: () => calls.push("dot"), fill: () => {}, moveTo: () => {}, lineTo: () => {}, stroke: () => {} } as unknown as CanvasRenderingContext2D;
    renderPage(context, [[{ x: 1, y: 2 }]]);
    expect(calls).toEqual(["background", "dot"]);
  });

  it("wraps the exercise and draws it above existing handwriting in the exported page", () => {
    const measure = (text: string) => Array.from(text).length * 32;
    const exercise = "Find f(4) when f(x) = 2x + 3. " + "x".repeat(80);
    const layout = layoutExercise(exercise, measure);
    expect(layout.lines.length).toBeGreaterThan(1);
    expect(layout.lines.every((line) => measure(line) <= PAGE_WIDTH - 128)).toBe(true);
    expect(layout.lines.join(" ").replace(/ /g, "")).toBe(exercise.replace(/ /g, ""));
    const calls: unknown[][] = [];
    const context = {
      fillRect: (...args: number[]) => calls.push(["background", ...args]),
      fillText: (...args: [string, number, number]) => calls.push(["text", ...args]),
      beginPath: () => {}, arc: (x: number, y: number) => calls.push(["dot", x, y]), fill: () => {},
    } as unknown as CanvasRenderingContext2D;
    renderPage(context, [[{ x: 10, y: 20 }]], layout);
    expect(calls[0]).toEqual(["background", 0, 0, PAGE_WIDTH, PAGE_HEIGHT + layout.height]);
    expect(calls.filter(([kind]) => kind === "text").map(([, line]) => line)).toEqual(layout.lines);
    expect(calls.at(-1)).toEqual(["dot", 10, 20 + layout.height]);
    expect(layoutExercise("", measure)).toEqual({ lines: [], height: 0 });
  });
});
