import { expect, it } from "vitest";
import { jacketDesign, largeCover, volumeLabel } from "@/lib/jacket";

it("keeps a series coordinated across volumes and spelling whitespace", () => {
  expect(jacketDesign("Jade Legacy", "Fonda Lee", " Green Bone Saga ")).toBe(
    jacketDesign("Jade City", "Fonda Lee", "green  bone saga"));
  expect(jacketDesign("Dune", "Frank Herbert", "  ")).toBe(jacketDesign("Dune", "Frank Herbert"));
});
it("labels volumes without inventing missing or fractional positions", () => {
  expect([null, 3, "14", 49, 1.5, "Prelude"].map(volumeLabel)).toEqual(["", "III", "XIV", "XLIX", "1.5", "Prelude"]);
});
it("only upgrades known Open Library cover URLs", () => {
  expect(largeCover("https://covers.openlibrary.org/b/id/1-M.jpg")).toBe("https://covers.openlibrary.org/b/id/1-L.jpg?default=false");
  expect(largeCover("https://example.org/b/id/1-M.jpg")).toBeNull();
  expect(largeCover("https://covers.openlibrary.org/b/id/1-M.jpg?other")).toBeNull();
});
