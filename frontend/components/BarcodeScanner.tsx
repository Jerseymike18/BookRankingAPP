"use client";

/**
 * SCAN BARCODE — a button that opens a sheet with the camera, reads the book's barcode and
 * hands back its title and author. Used by Add a Book and Predict, only to save typing.
 *
 * The picture never leaves the phone: frames are read in the page (lib/ean13.ts) and
 * dropped, and only the ISBN goes out (lib/isbn.ts). The camera runs only while the sheet
 * is looking for a barcode. The number can always be typed instead.
 */

import { useCallback, useEffect, useId, useRef, useState } from "react";
import BottomSheet from "@/components/BottomSheet";
import Glyph from "@/components/Glyph";
import { decodeImage } from "@/lib/ean13";
import { lookupIsbn, toIsbn13, type IsbnBook } from "@/lib/isbn";

const EVERY_MS = 120;
/** Widest slice of the frame read at once: full detail, without slowing an older phone. */
const MAX_PX = 1280;

const NOT_ISBN = "That’s a shop barcode, not the book’s. Look for the one starting 978 or 979, sometimes inside the front cover.";

function cameraProblem(e: unknown): string {
  const name = e instanceof Error ? e.name : "";
  if (name === "NotAllowedError") return "The camera is blocked for this site. Allow it in your browser’s settings, or type the number instead.";
  if (name === "NotFoundError") return "No camera found. Type the number instead.";
  return "The camera couldn’t start. Type the number instead.";
}

/** The live camera view. Calls `onCode` when the same barcode is read twice in a row. Both
 *  callbacks must be stable: a new one restarts the camera. */
function Camera({ onCode, onProblem }: { onCode: (code: string) => void; onProblem: (text: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    let live = true;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let last: string | null = null;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });

    const look = () => {
      if (!live) return;
      const v = videoRef.current;
      if (v && ctx && v.videoWidth > 0) {
        // The middle of what is on screen (a 4:3 window onto the frame), pixel for pixel.
        const w = Math.min(v.videoWidth, Math.round((v.videoHeight * 4) / 3), MAX_PX);
        const h = Math.min(v.videoHeight, Math.round((w * 3) / 4));
        if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
        ctx.drawImage(v, (v.videoWidth - w) / 2, (v.videoHeight - h) / 2, w, h, 0, 0, w, h);
        const code = decodeImage(ctx.getImageData(0, 0, w, h));
        if (code) {
          if (code === last) { last = null; onCode(code); } else last = code;
        }
      }
      timer = setTimeout(look, EVERY_MS);
    };

    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("unsupported");
        const s = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: "environment" }, width: { ideal: 2560 }, height: { ideal: 1440 } },
        });
        // Closed while the permission question was up: let the camera go again.
        if (!live || !videoRef.current) { s.getTracks().forEach((t) => t.stop()); return; }
        stream = s;
        videoRef.current.srcObject = s;
        await videoRef.current.play();
        look();
      } catch (e) {
        if (live) onProblem(cameraProblem(e));
      }
    })();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [onCode, onProblem]);

  return (
    <div className="relative w-full max-w-md mx-auto overflow-hidden rounded-xl" style={{ aspectRatio: "4 / 3", background: "var(--color-surface-2)" }}>
      <video ref={videoRef} muted playsInline className="absolute inset-0 w-full h-full object-cover" aria-label="Camera view" />
      <div aria-hidden="true" className="absolute inset-x-[12%] inset-y-[30%] rounded-lg" style={{ border: "2px solid var(--color-on-forest)" }} />
    </div>
  );
}

function ScannerSheet({ onFound, onClose }: { onFound: (book: IsbnBook) => void; onClose: () => void }) {
  const [blocked, setBlocked] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [finding, setFinding] = useState(false);
  const [typed, setTyped] = useState("");
  // Once there is a number the camera goes off, and after a miss it stays off until asked
  // for: it would only read the same book again.
  const [paused, setPaused] = useState(false);
  const inputId = useId();
  const open = useRef(true);
  useEffect(() => { open.current = true; return () => { open.current = false; }; }, []);

  const find = useCallback(async (isbn: string) => {
    setPaused(true);
    setFinding(true);
    setMessage(null);
    let problem: string;
    try {
      const book = await lookupIsbn(isbn);
      if (!open.current) return;
      if (book) { onFound(book); return; }
      problem = `No book found for ${isbn}. Type its title instead.`;
    } catch {
      problem = "Couldn’t reach the book catalogue. Check your connection and try again.";
    }
    if (!open.current) return;
    setTyped(isbn);
    setMessage(problem);
    setFinding(false);
  }, [onFound]);

  const onCode = useCallback((code: string) => {
    const isbn = toIsbn13(code);
    if (isbn) void find(isbn); else setMessage((m) => m ?? NOT_ISBN);
  }, [find]);

  const scanAgain = () => { setPaused(false); setMessage(null); setTyped(""); };
  const showCamera = !blocked && !paused;
  const submit = () => {
    const isbn = toIsbn13(typed);
    if (isbn) void find(isbn); else setMessage("That isn’t a full ISBN. It has 13 digits (10 on older books).");
  };

  return (
    <BottomSheet label="Scan a barcode" onClose={onClose}>
      <h2 className="font-display text-xl font-bold mb-3" style={{ color: "var(--color-ink)" }}>Scan a barcode</h2>
      {showCamera && (
        <>
          <Camera onCode={onCode} onProblem={setBlocked} />
          <p className="text-sm mt-2" style={{ color: "var(--color-muted)" }}>Hold the barcode on the back cover inside the frame.</p>
        </>
      )}
      <p className="text-sm mt-2" role="status" style={{ color: "var(--color-ink)" }}>
        {finding ? "Finding the book…" : message ?? blocked}
      </p>
      {paused && !finding && !blocked && (
        <button type="button" onClick={scanAgain} className="btn-quiet mt-3 px-3 py-1.5 rounded-lg text-sm font-semibold" style={{ color: "var(--color-sage)" }}>
          Scan again
        </button>
      )}
      <form className="mt-4" onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); if (!finding) submit(); }}>
        <label htmlFor={inputId} className="block text-sm font-semibold mb-1" style={{ color: "var(--color-ink)" }}>Or type the number under it</label>
        <div className="flex gap-2">
          <input
            id={inputId}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            inputMode="numeric"
            autoComplete="off"
            placeholder="978…"
            className="flex-1 min-w-0 px-3 py-2 rounded-lg text-base border focus:outline-none focus:ring-2"
            style={{ background: "var(--color-surface)", borderColor: "var(--color-rule)", color: "var(--color-ink)" }}
          />
          <button type="submit" disabled={finding || !typed.trim()} className="btn-quiet px-4 py-2 rounded-lg text-sm font-semibold shrink-0 disabled:opacity-50" style={{ color: "var(--color-sage)" }}>
            Find
          </button>
        </div>
      </form>
    </BottomSheet>
  );
}

export default function ScanBarcodeButton({ onFound, className = "" }: { onFound: (book: IsbnBook) => void; className?: string }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const found = useCallback((book: IsbnBook) => { setOpen(false); onFound(book); }, [onFound]);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`btn-quiet inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-semibold ${className}`}
        style={{ color: "var(--color-sage)" }}
      >
        <Glyph name="barcode" size={16} strokeWidth={2} />
        Scan barcode
      </button>
      {open && <ScannerSheet onFound={found} onClose={close} />}
    </>
  );
}
