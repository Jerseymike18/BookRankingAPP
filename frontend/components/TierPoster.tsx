"use client";

import { useState } from "react";
import type { TierItem } from "./TierLadder";
import { tierSpineClass } from "@/lib/tier-tint";

// Use the sorted, selected cohort directly. Never fetch jackets or upload the image.
export default function TierPoster({ tiers, items, shelf, year }: {
  tiers: string[];
  items: Record<string, TierItem[]>;
  shelf: string;
  year: string;
}) {
  const [failed, setFailed] = useState(false);
  function save() {
    setFailed(false);
    const rows = tiers.filter(t => items[t]?.length);
    const canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 320 + rows.length * 150;
    const ctx = canvas.getContext("2d");
    if (!ctx) return setFailed(true);
    const css = getComputedStyle(document.documentElement);
    const color = (name: string) => css.getPropertyValue("--color-" + name).trim();
    const ink = color("ink");
    const paper = color("ground");
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = color("forest");
    ctx.fillRect(0, 0, canvas.width, 218);
    ctx.fillStyle = color("on-accent");
    ctx.font = "bold 25px sans-serif";
    ctx.fillText("THE READING LEDGER     /     TIER HIGHLIGHTS", 60, 72);
    ctx.font = "bold 60px Georgia, serif";
    ctx.fillText(`${shelf} · ${year === "all" ? "All years" : year}`, 60, 157);
    rows.forEach((tier, i) => {
      const y = 254 + i * 150;
      ctx.fillStyle = css.getPropertyValue(`--circle-hi-${tierSpineClass(tier)}`).trim() || ink;
      ctx.beginPath();
      ctx.roundRect(60, y, 104, 104, 20);
      ctx.fill();
      ctx.textAlign = "center";
      ctx.fillStyle = color("on-accent");
      ctx.font = "bold 48px Georgia, serif";
      ctx.fillText(tier, 112, y + 68);
      ctx.textAlign = "left";
      ctx.fillStyle = ink;
      ctx.font = "bold 36px Georgia, serif";
      const best = items[tier][0];
      const chars = Array.from(best.label);
      while (chars.length && ctx.measureText(chars.join("") + "…").width > 670) chars.pop();
      const title = chars.join("");
      ctx.fillText(title === best.label ? title : title + "…", 198, y + 43);
      ctx.font = "25px sans-serif";
      ctx.fillText(best.author ?? "", 198, y + 86, 670);
      ctx.textAlign = "right";
      ctx.font = "bold 32px sans-serif";
      ctx.fillText(String(items[tier].length), 1020, y + 58);
      ctx.textAlign = "left";
      ctx.fillStyle = color("rule");
      ctx.fillRect(60, y + 126, 960, 2);
    });
    ctx.fillStyle = ink;
    ctx.font = "24px sans-serif";
    ctx.fillText("Top title and book count in each tier", 60, canvas.height - 38);
    canvas.toBlob(blob => {
      if (!blob) return setFailed(true);
      const link = document.createElement("a");
      link.download = `tier-highlights-${shelf}-${year}.png`;
      link.href = URL.createObjectURL(blob);
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    });
  }
  return (
    <>
      <button className="text-sm font-semibold text-(--color-sage) min-h-11" type="button" onClick={save}>
        Save tier highlights (PNG)
      </button>
      {failed && <span role="alert">Couldn’t create the image. Try again.</span>}
    </>
  );
}
