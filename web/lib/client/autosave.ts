export type SaveState = 'saved' | 'unsaved' | 'saving' | 'retrying' | 'offline' | 'conflict' | 'signed-out' | 'rejected';
export type SaveFailure = 'network' | 'server' | 'conflict' | 'signed-out' | 'rejected';
/** Resolves when the server has the change; otherwise says what went wrong. */
export type Save<P> = (patch: P) => Promise<{ok: true} | {ok: false; why: SaveFailure}>;

type Options<P> = {
  save: Save<P>;
  merge: (older: P, newer: P) => P;
  onState: (state: SaveState) => void;
  /** Keeps unsaved text on this device. Called with null once the server has everything. */
  remember: (patch: P | null) => void;
  delay?: number;
};

const RETRY = [2_000, 5_000, 15_000, 30_000];

/**
 * Sends edits one at a time after a pause in typing. An edit leaves the queue
 * only after the server confirms it, so "saved" is never claimed early.
 */
export class Autosaver<P> {
  private waiting: P | null = null;
  private sending: P | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running: Promise<boolean> | null = null;
  private failures = 0;
  private stopped = false;
  state: SaveState = 'saved';

  constructor(private readonly options: Options<P>) {}

  /** Everything the server does not have yet. */
  get unsaved(): P | null {
    if (this.sending === null) return this.waiting;
    return this.waiting === null ? this.sending : this.options.merge(this.sending, this.waiting);
  }

  queue(patch: P) {
    this.waiting = this.waiting === null ? patch : this.options.merge(this.waiting, patch);
    this.options.remember(this.unsaved);
    // After a conflict or a sign-out, a person has to decide first.
    if (this.state === 'conflict' || this.state === 'signed-out') return;
    if (!this.sending) this.show('unsaved');
    this.failures = 0;
    this.schedule(this.options.delay ?? 1_000);
  }

  /** Holds edits found on this device that no longer match the server, until someone decides. */
  hold(patch: P) {
    this.waiting = patch;
    this.show('conflict');
  }

  /** Saves now. False means something still has not reached the server. */
  async flush(everything = true): Promise<boolean> {
    clearTimeout(this.timer);
    if (this.running) await this.running;
    if (this.waiting === null) return this.state === 'saved';
    this.running = this.send().finally(() => { this.running = null; });
    const ok = await this.running;
    return ok && everything && this.waiting !== null ? this.flush() : ok;
  }

  /** Drops unsaved edits, for when the person picks the server's version. */
  discard() {
    clearTimeout(this.timer);
    this.waiting = null;
    this.options.remember(null);
    this.show('saved');
  }

  /** Tries again after a conflict or a new sign-in, with the same edits. */
  resume(): Promise<boolean> {
    this.show('unsaved');
    this.failures = 0;
    return this.flush();
  }

  /** React may mount a component twice, so stopping has to be reversible. */
  start() { this.stopped = false; }
  stop() { this.stopped = true; clearTimeout(this.timer); }

  private schedule(ms: number) {
    clearTimeout(this.timer);
    if (!this.stopped) this.timer = setTimeout(() => void this.flush(false), ms);
  }
  private show(state: SaveState) { this.state = state; this.options.onState(state); }

  private async send(): Promise<boolean> {
    this.sending = this.waiting;
    this.waiting = null;
    this.show('saving');
    const result = await this.options.save(this.sending!).catch(() => ({ok: false as const, why: 'network' as const}));
    if (result.ok) {
      this.sending = null;
      this.failures = 0;
      this.options.remember(this.waiting);
      this.show(this.waiting === null ? 'saved' : 'unsaved');
      return true;
    }
    this.waiting = this.unsaved;
    this.sending = null;
    this.options.remember(this.waiting);
    if (result.why === 'network' || result.why === 'server') {
      this.show(result.why === 'network' && globalThis.navigator?.onLine === false ? 'offline' : 'retrying');
      this.schedule(RETRY[Math.min(this.failures++, RETRY.length - 1)]);
    } else {
      this.show(result.why);
    }
    return false;
  }
}
