// Worker client: FIFO of pending parses, with timeout and reset.
// Pure of DOM so it can be tested with a fake Worker and fake timers.

const fail = (message) => ({ ok: false, reason: "error", message });

/**
 * @param makeWorker () => Worker-like {postMessage, terminate, onmessage, onerror, onmessageerror}
 * @param opts {timeoutMs=60000, setTimer=setTimeout, clearTimer=clearTimeout}
 * @returns {{parse(buf: ArrayBuffer, extra?: object): Promise<object>, reset(msg?: string): void}}
 *   extra: more message fields for the worker (e.g. {preferTag}).
 *   parse never rejects: failures resolve to {ok:false, reason:"error", message}.
 */
export function createParseClient(makeWorker, opts = {}) {
  const timeoutMs = opts.timeoutMs ?? 60000;
  const setTimer = opts.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = opts.clearTimer ?? ((h) => clearTimeout(h));
  let worker = null;
  let pending = []; // [{resolve, timer}] in send order; the worker replies in order

  function reset(msg) {
    const w = worker, old = pending;
    worker = null;
    pending = [];
    if (w) {
      w.onmessage = w.onerror = w.onmessageerror = null; // late replies are ignored
      w.terminate();
    }
    for (const p of old) { clearTimer(p.timer); p.resolve(fail(msg)); }
  }

  function get() {
    if (worker) return worker;
    const w = makeWorker();
    w.onmessage = (e) => {
      const p = pending.shift();
      if (!p) return;
      clearTimer(p.timer);
      p.resolve(e.data);
    };
    w.onerror = (e) => {
      e?.preventDefault?.();
      reset(`The parser stopped: ${e?.message || "worker error"} (out of memory?)`);
    };
    w.onmessageerror = () => reset("The parser's reply could not be read.");
    worker = w;
    return w;
  }

  function parse(buf, extra = {}) {
    return new Promise((resolve) => {
      let w;
      try {
        w = get();
      } catch (e) {
        resolve(fail(`Could not start the parser: ${e?.message ?? e}`));
        return;
      }
      const entry = { resolve, timer: null };
      entry.timer = setTimer(
        () => reset(`Reading the save timed out after ${Math.round(timeoutMs / 1000)} s; the parser was restarted.`),
        timeoutMs,
      );
      pending.push(entry);
      try {
        w.postMessage({ ...extra, bytes: buf }, [buf]);
      } catch (e) {
        reset(`Could not send the save to the parser: ${e?.message ?? e}`);
      }
    });
  }

  return { parse, reset };
}

/** Latest-wins guard for overlapping loads: only the newest token is current. */
export function latestWins() {
  let n = 0;
  return { next: () => ++n, isLatest: (t) => t === n };
}
