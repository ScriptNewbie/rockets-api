import { HttpException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import {
  currentUpstreamCallBudget,
  runWithUpstreamCallBudget,
  UpstreamCallBudget,
} from './upstream-call-budget.js';

describe('UpstreamCallBudget', () => {
  it('charges distinct calls, serves identical calls once, and rejects past the cap', async () => {
    const budget = new UpstreamCallBudget(2);
    const call = vi.fn(async (n: number) => n);

    await expect(budget.dedupe('a', () => call(1))).resolves.toBe(1);
    await expect(budget.dedupe('a', () => call(1))).resolves.toBe(1);
    await expect(budget.dedupe('b', () => call(2))).resolves.toBe(2);
    expect(call).toHaveBeenCalledTimes(2);
    expect(budget.callsMade).toBe(2);

    let thrown: unknown;
    try {
      await budget.dedupe('c', () => call(3));
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(HttpException);
    expect((thrown as HttpException).getResponse()).toMatchObject({
      code: 'UPSTREAM_CALL_LIMIT_EXCEEDED',
    });
    expect(call).toHaveBeenCalledTimes(2);
  });

  it('does not cache failed calls', async () => {
    const budget = new UpstreamCallBudget(5);
    const call = vi
      .fn()
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce('ok');

    await expect(budget.dedupe('a', call)).rejects.toThrow('boom');
    await expect(budget.dedupe('a', call)).resolves.toBe('ok');
  });

  it('scopes the budget to the async context it was opened in', async () => {
    expect(currentUpstreamCallBudget()).toBeUndefined();
    await runWithUpstreamCallBudget(7, async () => {
      await Promise.resolve();
      expect(currentUpstreamCallBudget()?.max).toBe(7);
    });
    expect(currentUpstreamCallBudget()).toBeUndefined();
  });
});
