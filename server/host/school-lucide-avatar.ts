import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Resvg as ResvgClass } from "@resvg/resvg-js";
import { lucideIcon } from "../../shared/lucide-icons.ts";
import { nativeRequire } from "../data/engine.ts";

export function renderLucideAvatar(icon: unknown): Buffer {
  const mark = renderToStaticMarkup(createElement(lucideIcon(icon), { size: 128, color: "#283645", strokeWidth: 1.75 }));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" rx="56" fill="#edf2f7"/>${mark.replace("<svg ", '<svg x="64" y="64" ')}</svg>`;
  const Resvg: typeof ResvgClass = (nativeRequire()("@resvg/resvg-js") as { Resvg: typeof ResvgClass }).Resvg;
  return Buffer.from(new Resvg(svg, { font: { loadSystemFonts: false } }).render().asPng());
}
