// Ephemeral, opt-in diagnostics. No prompt, title, score or account data.
type Trace = { run: string; candidate: number; start: number; next: number };
const signals = new WeakMap<AbortSignal, Trace>();
const cards = new WeakMap<object, Trace>();
const shown = new WeakSet<Trace>();

function mark(t: Trace, stage: string) {
  performance.mark("ledger." + stage, { detail: {
    run: t.run, candidate: t.candidate, ms: Math.round(performance.now() - t.start),
  } });
}

function bind(parent: AbortSignal, trace: Trace) {
  const child = AbortSignal.any([parent]);
  signals.set(child, trace);
  return child;
}

export function beginTrace(signal: AbortSignal, kind: string, action: string) {
  try {
    if (sessionStorage.getItem("ledger.timing") !== "1" || !AbortSignal.any) return signal;
    const t = {run: crypto.randomUUID(), candidate: 0, start: performance.now(), next: 0};
    mark(t, kind + "." + action);
    return bind(signal, t);
  } catch { return signal; }
}

export function candidateSignal(parent: AbortSignal) {
  const t = signals.get(parent);
  return t ? bind(parent, {...t, candidate: ++t.next}) : parent;
}

export function traceHeader(signal?: AbortSignal | null) {
  const t = signal && signals.get(signal);
  return t && t.run + "/" + t.candidate;
}

export async function measured<T>(signal: AbortSignal, stage: string, work: () => Promise<T>) {
  const t = signals.get(signal);
  if (!t) return work();
  mark(t, stage + ".start");
  try {
    const result = await work();
    mark(t, stage + ".ok");
    return result;
  } catch (e) {
    mark(t, stage + (signal.aborted ? ".cancelled" : ".error"));
    throw e;
  }
}

export function trackCard(signal: AbortSignal, components: object) {
  const t = signals.get(signal);
  if (t) cards.set(components, t);
}

export function watchScore(node: HTMLElement | null | undefined, components: object) {
  const t = cards.get(components);
  if (!node || !t || shown.has(t)) return;
  let frame = 0;
  const check = () => {
    if (shown.has(t)) return;
    if (!document.hidden && node.getClientRects().length && node.innerText.trim().length > 0
        && (node.checkVisibility?.({opacityProperty: true}) ?? true)) {
      shown.add(t);
      mark(t, "score.visible");
    } else if (performance.now() - t.start < 300000) frame = requestAnimationFrame(check);
  };
  frame = requestAnimationFrame(check);
  return () => cancelAnimationFrame(frame);
}
