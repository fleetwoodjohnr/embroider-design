import { it, expect } from 'vitest';
import { EmbPattern } from '../../src/pattern/emb-pattern.js';
import { getFormat, writePattern } from '../../src/formats/format-registry.js';
it('retains the internal VP3 travel move instead of sewing across a gap', () => {
  const pattern = new EmbPattern();
  pattern.stitchTo(0, 0).stitchTo(10, 0).jumpTo(40, 0).stitchTo(40, 0).stitchTo(50, 0);
  const restored = getFormat('vp3').read(writePattern(pattern, 'vp3', { center: false }));
  expect(restored.stitches.some((s) => s.command === 'JUMP' && s.x === 40)).toBe(true);
});
