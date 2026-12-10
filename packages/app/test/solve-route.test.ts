import { describe, expect, it } from 'vitest';
import { leaveSolveRoute } from '../src/hooks/useSolveRoute.js';

describe('closing a solve route', () => {
  it('removes the solve hash in place instead of navigating to another history entry', () => {
    const actions: unknown[][] = [];
    const fakeHistory = {
      state: { solvePage: true },
      back: () => { throw new Error('closing the solve must not navigate browser history'); },
      replaceState: (...args: unknown[]) => actions.push(args),
    };
    leaveSolveRoute(fakeHistory as never, { pathname: '/timer/', search: '?theme=dark' } as Location);
    expect(actions).toEqual([[null, '', '/timer/?theme=dark']]);
  });
});
