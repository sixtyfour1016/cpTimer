import { describe, expect, it } from 'vitest';
import { resolve, viewFromPath } from '../src/hooks/useViewRoute.js';

describe('MVP routes', () => {
  it('keeps the timer as the only shipped top-level view', () => {
    expect(viewFromPath('/', '/')).toBe('timer');
    expect(viewFromPath('/trainer', '/')).toBeNull();
    expect(viewFromPath('/insights', '/')).toBeNull();
    expect(viewFromPath('/themes', '/')).toBeNull();
  });

  it('redirects legacy feature links home while preserving an open solve hash', () => {
    expect(resolve('/trainer', '#solve/abc', '/')).toEqual({ view: 'timer', replace: '/#solve/abc' });
    expect(resolve('/', '#themes', '/')).toEqual({ view: 'timer', replace: '/' });
  });
});
