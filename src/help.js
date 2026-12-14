// When to open the game-folder help card after the picker rejects with AbortError (pure; unit-tested).
// A plain Cancel and Chrome's "can't open this folder" refusal look the same, so: open the card when
// the abort comes quickly after the click, or when it is the second abort in a row.
export const HELP_FAST_MS = 1500;

export function createAbortPolicy(now = () => Date.now()) {
  let t0 = 0, previousAbort = false;
  return {
    start() { t0 = now(); },
    succeeded() { previousAbort = false; },
    /** An AbortError arrived → open the card? */
    aborted() {
      const open = now() - t0 <= HELP_FAST_MS || previousAbort;
      previousAbort = !open;
      return open;
    },
  };
}
