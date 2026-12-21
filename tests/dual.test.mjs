import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareDual } from '../src/dual.js';
import { fileQueue, matchLibrary } from '../src/library-queue.js';

function photo(index, variation = 0) {
  function channel(n) {
    const result = Array(n).fill(0);
    result[index] = 1;
    if (variation) result[8 + variation] = .4;
    return result;
  }
  return { scene: channel(384), patch: channel(384), semantic: channel(512) };
}
const albums = [1, 2, 3, 4].map(id => ({
  id: 'album-' + id,
  samples: [1, 2, 3, 4].map(j => photo(id, j)),
}));
const refs = albums.flatMap(a => a.samples.map((sample, i) => ({
  id: a.id + ':' + i, path: a.id, sample,
})));
const loose = [photo(3, 2), photo(6), photo(1)].map((sample, i) =>
  ({ id: String(i), name: 'album-4', path: 'source/', sample }));
const plan = { refs, loose, dual: true, offset: 0, total: 3 };
const read = async ({ id, sample }, dual) => {
  assert.equal(dual, true);
  return { vector: sample, thumb: id };
};
const noop = () => {};

test('two independent views, example index and order invariance', () => {
  const decide = prepareDual(albums);
  const hit = decide(photo(3, 2));
  assert.equal(hit.auto, 'album-3');
  assert.equal(hit.sampleIndex, 1);
  assert.equal(prepareDual([...albums].reverse())(photo(3, 2)).auto, hit.auto);
  assert.equal(decide(photo(6)).auto, null);
  assert.equal(decide({ ...photo(3), semantic: photo(1).semantic }).auto, null);
  assert.equal(prepareDual(albums.slice(0, 2).map(a => ({ ...a, samples: a.samples.slice(0, 3) })))(photo(1)).auto, 'album-1');
});

test('a tie, a duplicate sample or a near-copy in a competing album blocks automatic writes', () => {
  const [a, b] = albums;
  assert.equal(prepareDual([a, { ...a, id: 'tie' }])(photo(1)).auto, null);
  const duplicate = { ...a, samples: [a.samples[0], ...a.samples.slice(0, 3)] };
  assert.equal(prepareDual([duplicate, b])(photo(1)).auto, null);
  const competing = { ...b, samples: [photo(1), ...b.samples.slice(1)] };
  assert.equal(prepareDual([a, competing])(photo(1)).auto, null);
});

test('missing references or damaged embeddings stop the entire page', async () => {
  assert.throws(() => prepareDual(albums.slice(0, 1)), /scope/);
  assert.throws(() => prepareDual([albums[0], albums[0]]), /scope/);
  assert.throws(() => prepareDual([albums[0], { id: 'x', samples: [photo(2)] }]), /scope/);
  const choose = prepareDual(albums);
  for (const bad of [null, [], Array(384).fill(NaN), Array(384).fill(0)]) {
    assert.throws(() => choose({ ...photo(1), patch: bad }), /preview/);
  }
  const events = [];
  await assert.rejects(fileQueue({
    request: async action => { events.push(action); return plan; },
    read: (p, dual) => p.id === '2' ? { vector: null } : read(p, dual),
    progress: noop, saving: noop, stopped: () => false,
  }), /preview/);
  assert.deepEqual(events, ['prepare']);
});

test('dual routes send only strong matches for backup, defer the rest, and never file in preview', async () => {
  const results = await matchLibrary(plan, read, noop);
  assert.deepEqual(results.map(r => r.target), ['album-3', null, 'album-1']);
  assert.equal(results[0].example, 'album-3:1');
  const events = [];
  const request = async (action, payload) => {
    events.push(action);
    if (action === 'prepare') return plan;
    if (action === 'apply') {
      assert.deepEqual(payload.items, [{ id: '0', target: 'album-3' }, { id: '2', target: 'album-1' }]);
      return { applied: 2, ids: ['0', '2'], moved: [] };
    }
    assert.deepEqual(payload.ids, ['1']);
  };
  const options = { request, read, progress: noop, saving: noop, stopped: () => false };
  const preview = await fileQueue({ ...options, preview: true });
  assert.deepEqual(preview.results.map(r => r.choice), ['album-3', '', 'album-1']);
  assert.deepEqual(events, ['prepare']);
  const run = await fileQueue(options);
  assert.equal(run.applied, 2);
  assert.deepEqual(events, ['prepare', 'prepare', 'apply', 'defer']);
});
