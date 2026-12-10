import { icons } from "lucide-react";
import { describe, expect, it } from "vitest";
import { DEFAULT_LUCIDE_ICON, LUCIDE_ICON_NAMES, lucideIcon, lucideIconName } from "./lucide-icons.ts";

describe("Lucide icons", () => {
  it("uses the icons supplied by the installed Lucide library", () => {
    expect(LUCIDE_ICON_NAMES).toEqual(Object.keys(icons));
    expect(lucideIcon("Telescope")).toBe(icons.Telescope);
  });

  it("safely resolves invalid and unknown names", () => {
    for (const value of ["telescope", "BookA, Atom", "constructor", null, undefined]) {
      expect(lucideIconName(value)).toBe(DEFAULT_LUCIDE_ICON);
      expect(lucideIcon(value)).toBe(icons.BookOpen);
    }

  });
});
