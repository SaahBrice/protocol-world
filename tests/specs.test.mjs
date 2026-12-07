// Every live link of every system builds a timeline and a result in every scenario.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SPECS } from '../js/protocols/index.js';
import { SYSTEMS } from '../js/systems.js';

test('every live link in the project systems has a spec', () => {
  for (const [name, sys] of Object.entries(SYSTEMS)) {
    for (const l of sys.links.filter((x) => x.live)) assert.ok(SPECS[l.id], `${name}: ${l.id} has no spec`);
  }
});

test('every spec builds every scenario and finishes with a result', () => {
  for (const [id, spec] of Object.entries(SPECS)) {
    for (const sc of spec.scenarios) {
      const tl = spec.make({ ...sc.options });
      tl.opts ??= { ...sc.options };
      assert.ok(tl.duration > 0 && tl.steps.length > 0, `${id}/${sc.id}: empty timeline`);
      const r = spec.result(tl);
      assert.ok(r && (r.big || r.bad), `${id}/${sc.id}: no result`);
    }
  }
});
