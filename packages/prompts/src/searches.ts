// Runs the searches a state asks for: remembers results, and stops requests that are no longer needed.
import { setTimeout as sleep } from 'node:timers/promises';
import { messageOf } from './chars.ts';
import { toItem, type Item } from './kinds.ts';
import { fieldOf, receive, typed, valuesOf, wanted, type State } from './state.ts';

const PAUSE_MS = 120; // after a key, before searching for what is typed
const SLOW_MS = 150;

type Listener = { onFound: (query: string, found: Item[] | { error: string }) => void; onSlow: () => void };

export class Searches {
  #listener: Listener;
  #cache = new Map<string, Item[]>();
  #requests = new Map<string, AbortController>();
  #slowTimer: NodeJS.Timeout | undefined;

  constructor(listener: Listener) {
    this.#listener = listener;
  }

  /** Start the searches this state needs, and stop the others. Returns the state with the results that are already here. */
  sync(s: State): State {
    const next = this.#fromCache(s);
    const queries = wanted(next);
    for (const query of this.#requests.keys()) if (!queries.includes(query)) this.#stop(query);
    for (const query of queries) if (!this.#requests.has(query)) void this.#search(next, query);
    if (this.#requests.size) {
      this.#slowTimer ??= setTimeout(this.#listener.onSlow, SLOW_MS);
      return next;
    }
    this.#stopTimer();
    return next.slow ? { ...next, slow: false } : next;
  }

  stop() {
    this.#stopTimer();
    for (const query of this.#requests.keys()) this.#stop(query);
  }

  /** Results may depend on earlier answers, so none of them are good for the next field. */
  forget() {
    this.stop();
    this.#cache.clear();
  }

  #fromCache(s: State): State {
    const query = wanted(s).find((q) => this.#cache.has(q));
    return query === undefined ? s : this.#fromCache(receive(s, query, this.#cache.get(query)!));
  }

  #stop(query: string) {
    this.#requests.get(query)?.abort();
    this.#requests.delete(query);
  }

  #stopTimer() {
    clearTimeout(this.#slowTimer);
    this.#slowTimer = undefined;
  }

  async #search(s: State, query: string) {
    const request = new AbortController();
    const { signal } = request;
    this.#requests.set(query, request);
    const found = await find(s, query, signal);
    if (signal.aborted) return;
    this.#requests.delete(query);
    if (Array.isArray(found)) this.#cache.set(query, found);
    this.#listener.onFound(query, found);
  }
}

async function find(s: State, query: string, signal: AbortSignal): Promise<Item[] | { error: string }> {
  try {
    if (query && query === typed(s)) await sleep(PAUSE_MS, undefined, { signal });
    return (await fieldOf(s).find!(query, { signal, answers: valuesOf(s) })).map(toItem);
  } catch (error) {
    return { error: messageOf(error) };
  }
}
