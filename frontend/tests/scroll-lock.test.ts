import { expect, it } from "vitest";
import { lockScroll } from "@/lib/scroll-lock";

it("frees the page once every stacked sheet is gone, whichever closes first", () => {
  for (const order of [[0, 1], [1, 0]]) {
    const page = { overflow: "auto" };
    const sheets = [lockScroll(page), lockScroll(page)];
    expect(page.overflow).toBe("hidden");
    sheets[order[0]]();
    sheets[order[0]]();   // releasing twice counts once
    expect(page.overflow).toBe("hidden");
    sheets[order[1]]();
    expect(page.overflow).toBe("auto");
  }
});
