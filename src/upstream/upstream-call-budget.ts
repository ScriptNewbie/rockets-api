import { AsyncLocalStorage } from 'node:async_hooks';
import { BadRequestException, HttpStatus } from '@nestjs/common';

export const UPSTREAM_CALL_LIMIT_EXCEEDED = 'UPSTREAM_CALL_LIMIT_EXCEEDED';

/**
 * Per-request accounting of real RocketLaunch.Live calls.
 *
 * GraphQL static complexity cannot know how long embedded lists are, how many nested
 * collections a list expands into, or how many backfill pages a cold launch-ID lookup
 * needs, so this runtime budget bounds the actual upstream fan-out of one request.
 * Identical calls within the request are served once and only charged once.
 */
export class UpstreamCallBudget {
  private used = 0;
  private readonly memo = new Map<string, Promise<unknown>>();

  constructor(readonly max: number) {}

  get callsMade(): number {
    return this.used;
  }

  /** Returns the in-flight/settled result for an identical call, or runs and charges a new one. */
  dedupe<T>(key: string, call: () => Promise<T>): Promise<T> {
    const existing = this.memo.get(key);
    if (existing) {
      return existing as Promise<T>;
    }
    try {
      this.consume();
    } catch (error) {
      return Promise.reject(error);
    }
    const promise = call();
    this.memo.set(key, promise);
    // Do not cache failures: a later identical call may legitimately retry.
    promise.catch(() => {
      if (this.memo.get(key) === promise) {
        this.memo.delete(key);
      }
    });
    return promise;
  }

  private consume(): void {
    if (this.used >= this.max) {
      throw new BadRequestException({
        statusCode: HttpStatus.BAD_REQUEST,
        code: UPSTREAM_CALL_LIMIT_EXCEEDED,
        message: `This query needs more than ${this.max} RocketLaunch.Live calls. Request fewer items or fewer nested fields.`,
      });
    }
    this.used += 1;
  }
}

const storage = new AsyncLocalStorage<UpstreamCallBudget>();

/** Runs `fn` (and everything it triggers asynchronously) under a fresh upstream call budget. */
export function runWithUpstreamCallBudget<T>(max: number, fn: () => T): T {
  return storage.run(new UpstreamCallBudget(max), fn);
}

/** The budget of the current request, if one applies (GraphQL only). */
export function currentUpstreamCallBudget(): UpstreamCallBudget | undefined {
  return storage.getStore();
}
