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

function expandedAlbums() {
  return [1, 2, 3, 4].map(id => ({
    id: 'album-' + id, samples: Array.from({ length: 16 }, (_, i) => photo(id, i + 1)),
  }));
}

test('expanded panels use original sample indices and require every reference', async () => {
  const expanded = expandedAlbums();
  const decide = prepareDual(expanded);
  const query = photo(3, 13);
  assert.equal(decide(query).sampleIndex, 12);
  assert.equal(decide(query).auto, 'album-3');
  assert.equal(decide(photo(7)).auto, null);
  assert.equal(decide({ ...query, semantic: photo(1, 13).semantic }).auto, null);
  assert.throws(() => prepareDual(expanded.slice(1)), /scope/);
  const full = expanded.flatMap(a => a.samples.map((sample, i) => ({
    id:a.id + ':' + i, path:a.id, sample,
  })));
  const wide = { ...plan, refs:full, loose:[{ ...loose[0], sample:query }] };
  const cache = new Map();
  let reads = 0;
  const get = (...args) => { reads++; return read(...args); };
  const result = await matchLibrary(wide, get, noop, cache);
  assert.equal(result[0].example, 'album-3:12');
  assert.equal(result[0].target, 'album-3');
  await matchLibrary(wide, get, noop, cache);
  assert.equal(reads, 64 + 2);
  await assert.rejects(matchLibrary({ ...wide, refs:full.slice(0,-1) }, read, noop), /scope/);
  expanded[0].samples[15] = query;
  assert.equal(prepareDual(expanded)(query).auto, null);
  expanded[0].samples[15] = null;
  assert.throws(() => prepareDual(expanded), /preview/);
});

test('one matching quarter, duplicated references and opposed panels cannot file', () => {
  const anchors = [0, 5, 10, 15];
  const expanded = expandedAlbums();
  const query = photo(3, 1);
  const middle = expanded[2].samples;
  const first = expanded[0].samples;
  // All of the evidence in favor of album 3 comes from a single panel.
  for (let i = 0; i < 16; i++) if (!anchors.includes(i)) middle[i] = photo(7, i+1);
  let result = prepareDual(expanded)(query);
  assert.equal(result.suggestionId, 'album-3');
  assert.equal(result.auto, null);
  for (let i = 0; i < 16; i++) middle[i] = photo(3, i+1);
  middle[7] = middle[1];
  assert.equal(prepareDual(expanded)(query).auto, null);
  middle[7] = photo(3, 8);
  // One of the four interleaved panels confidently favors another album.
  for (const i of [1, 6, 11, 12]) {
    first[i] = photo(3, i+24);
    middle[i] = photo(1, i+24);
  }
  assert.equal(prepareDual(expanded)(query).auto, null);
});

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

test('dual close calls reuse each album’s nearest mixed-view thumbnail, never just the semantic match', async () => {
  const a = { id: 'A', samples: [photo(1, 1), photo(1, 2), photo(1, 3)] };
  const b = { id: 'B', samples: [photo(1, 3), photo(1, 1), photo(1, 2)] };
  // The last sample wins on the mixed view despite being last on semantics.
  b.samples[2].patch[14] = .15;
  b.samples[2].semantic = photo(2).semantic;
  const query = photo(1, 2);
  const decision = prepareDual([b, a])(query);
  assert.equal(decision.auto, null);
  assert.equal(decision.candidate, null);
  assert.equal(decision.suggestionId, 'A');
  assert.equal(decision.sampleIndex, 1);
  assert.equal(decision.runnerUpId, 'B');
  assert.equal(decision.runnerUpSampleIndex, 2);
  assert.ok(Math.abs(decision.margin - .0029553765202319227) < 1e-12);
  const examples = [b, a].flatMap(({id, samples}) => samples.map((sample, i) => ({
    id: id + i, path: id, sample,
  })));
  const page = { dual: true, refs: examples, loose: [{id: 'q', sample: query}] };
  const seen = [];
  const [row] = await matchLibrary(page, (item, dual) => {
    seen.push(item.id);
    return read(item, dual);
  }, noop);
  assert.deepEqual(seen, ['B0', 'B1', 'B2', 'A0', 'A1', 'A2', 'q']);
  assert.deepEqual([row.suggestion, row.example, row.alternative, row.alternativeExample], ['A', 'A1', 'B', 'B2']);
  assert.equal(row.strength, 'weak');
  assert.equal(row.target, null);
});

test('a tie, a duplicate sample or a near-copy in a competing album blocks automatic writes', () => {
  const [a, b] = albums;
  assert.equal(prepareDual([a, { ...a, id: 'tie' }])(photo(1)).auto, null);
  const duplicate = { ...a, samples: [a.samples[0], ...a.samples.slice(0, 3)] };
  assert.equal(prepareDual([duplicate, b])(photo(1)).auto, null);
  const competing = { ...b, samples: [photo(1), ...b.samples.slice(1)] };
  assert.equal(prepareDual([a, competing])(photo(1)).auto, null);
});

test('sparse albums compete without inventing corroboration or displacing a known lone example', () => {
  const [a, b, c, d] = albums;
  const one = { ...c, samples: c.samples.slice(0,1) };
  const two = { ...d, samples: d.samples.slice(0,2) };
  const small = prepareDual([a,b,one,two]);
  const lone = small(one.samples[0]);
  assert.equal(lone.auto, null);
  assert.equal(lone.suggestionId, one.id);
  assert.equal(lone.sampleIndex, 0);
  assert.equal(small(two.samples[0]).auto, two.id);
  assert.equal(small(a.samples[2]).auto, a.id);
  assert.equal(small({...a.samples[2],semantic:one.samples[0].semantic}).auto, null);
  const duplicatePair = { ...two, samples: [two.samples[0],two.samples[0]] };
  assert.equal(prepareDual([a,b,duplicatePair])(two.samples[0]).auto,null);
  const competing = { ...one, samples: [a.samples[0]] };
  assert.equal(prepareDual([a,b,competing])(a.samples[0]).auto,null);
  assert.equal(prepareDual([two,one,b,a])(a.samples[2]).auto,a.id);
  assert.throws(()=>prepareDual([one,two,a]),/scope/);
  assert.throws(()=>prepareDual([a,b,{id:'empty',samples:[]}]),/scope/);
});

test('a sparse reference remains required, and manual review still sees small destinations', async () => {
  const one = refs.filter(r=>r.path==='album-1')[0];
  const mixed = { ...plan, refs:refs.filter(r=>r.path!=='album-1'||r===one) };
  const result = await matchLibrary(mixed,read,noop);
  assert.deepEqual(result.map(r=>r.target),['album-3',null,null]);
  assert.equal(result[2].suggestion,'album-1');
  assert.equal(result[2].example,one.id);
  await assert.rejects(matchLibrary(mixed,async (r,d)=>{
    if(r===one) throw Error('unreadable');
    return read(r,d);
  },noop), /unreadable/);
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
