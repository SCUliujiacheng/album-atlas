import test from 'node:test';
import assert from 'node:assert/strict';
import { fileQueue, filingTarget, matchLibrary, reviewPage, scopeCounts } from '../src/library-queue.js';

const refs = ['City', 'Forest'].map(path => ({path, id: path}));
const loose = Array.from({length:64}, (_,n) => ({id:String(n), name:'source-'+n, path:'DCIM/Camera/'}));
function fixture(options={}) {
  const writes = [], deferred = [], reads = [], events = [];
  let position = 0, stop = false, page = [];
  const request = async (action, payload) => {
    events.push(action);
    if (action === 'prepare' || action === 'next') {
      const offset = position;
      page = loose.slice(offset,offset+30);
      position += page.length;
      options.actions?.push({action,payload});
      const runId=options.switchRun && offset ? 'changed' : options.runId;
      return {offset, refs, loose:page, total:loose.length,runId};
    }
    if (action === 'apply') {
      options.actions?.push({action,payload});
      assert.ok(payload.items.every(row=>page.some(p=>p.id===row.id)));
      if (options.fail && writes.length) throw Error('space');
      const ids = payload.items.map(item=>item.id).filter(id=>id!=='8');
      writes.push(ids);
      if (options.stopSaving) stop = true;
      return {applied:ids.length, ids, moved:[]};
    }
    if (action === 'defer') { deferred.push(...payload.ids); return {}; }
    throw Error(action);
  };
  const read = async ({id}) => {
    reads.push(id);
    if (options.stopAt === id) stop = true;
    if (id === '11') throw Error('unreadable');
    if (id === options.errorAt) throw Error('preview');
    return { vector:id==='City' ? [1,0] : Number(id)%5===0 ? [1,1] : [0,1], thumb:'jpeg'};
  };
  const run = (opts = {}) => fileQueue({request, read, continuous:true, progress(){},saving(){},stopped:()=>stop, ...opts});
  return {run, reads, writes, deferred, events};
}

test('only continuous automatic copies carry the native run id, never a move, preview or single batch',async()=>{
  for(const opts of [{},{move:true},{preview:true},{continuous:false}]){
    const actions=[];
    await fixture({actions,runId:'same'}).run(opts);
    const grouped=!Object.keys(opts).length;
    assert.equal(actions[0].payload.continuous,grouped);
    const applied=actions.filter(x=>x.action==='apply');
    if(opts.preview)assert.equal(applied.length,0);
    else assert.ok(applied.length>0);
    for(const a of applied)assert.equal(a.payload.runId,grouped?'same':undefined);
  }
  const first=fixture({runId:'same',switchRun:true});
  await assert.rejects(first.run(),/runStale/);
  assert.equal(first.writes.length,1);
});

test('64 inputs are each accounted for once, including unreadable photos, ties and move conflicts', async () => {
  const f=fixture();
  const result=await f.run();
  assert.deepEqual([result.processed,result.applied,result.pages,result.more],[64,49,3,0]);
  assert.equal(result.results.length,4);
  assert.equal(f.reads.length,66);
  assert.ok(f.deferred.includes('11') && f.deferred.includes('8'));
  assert.deepEqual([...f.writes.flat(),...f.deferred].sort(),loose.map(x=>x.id).sort());
  assert.deepEqual(f.events, ['prepare','apply','defer','next','apply','defer','next','apply','defer']);
});

test('preview in continuous and move mode never writes, defers, or advances without an explicit request', async () => {
  const f = fixture();
  const first = await f.run({ preview:true, move:true });
  assert.deepEqual(f.events,['prepare']);
  assert.deepEqual([first.results.length,first.offset,first.more,first.total],[30,0,34,64]);
  assert.ok(first.results.every(r => !r.target && !r.applied));
  assert.equal(first.results[1].choice,'Forest');
  assert.equal(first.results[0].choice,'');
  assert.equal(first.results[0].alternative,'Forest');
  assert.equal(first.results[11].choice,'');
  const second = await f.run({ preview:true, next:true, previousExamples:first.examples });
  assert.equal(second.offset,30);
  assert.equal(f.reads.length,62);
  const fresh = fixture();
  await fresh.run({preview:true, previousExamples:first.examples});
  assert.equal(fresh.reads.length,32);
  assert.deepEqual(f.events,['prepare','next']);
  await assert.rejects(f.run({review:true}), /scope/);
  assert.deepEqual(f.writes,[]);
});

test('only strong matches pass the phone gate and rejection by the original classifier always wins', () => {
  const edge = {albumId:'City', nearest:0.65, margin:0.12};
  assert.equal(filingTarget(edge),'City');
  for (const match of [{...edge,nearest:0.64},{...edge,margin:0.11}]) {
    assert.equal(filingTarget(match),null);
    assert.equal(filingTarget(match,true),'City');
  }
  assert.equal(filingTarget({...edge,albumId:null}),null);
  assert.equal(filingTarget({...edge,nearest:NaN}),null);
  assert.equal(filingTarget({...edge,nearest:0.57},true),null);
});

test('comparison thumbnail belongs to the nearest example of the winning album', async () => {
  const plan={refs:[{id:'1',path:'Lake'},{id:'2',path:'Lake'},{id:'3',path:'Hill'}],loose:[{id:'4'}]};
  const vectors=[[0.5,0.6,0],[1,0,0],[0,0,1],[1,0,0]];
  const [row]=await matchLibrary(plan,async item=>({vector:vectors[+item.id-1],thumb:'photo-'+item.id}),()=>{});
  assert.equal(row.target,'Lake');
  assert.equal(row.example,'photo-2');
  assert.equal(row.strength,'strong');
  assert.equal(row.alternative,null);
  assert.equal(row.alternativeExample,null);
});

test('basic close calls reuse cached thumbnails from separate albums and never guess a missing example', async () => {
  const refs = [
    { id: 'lake', path: 'Lake', vector: [1, 0] },
    { id: 'invalid', path: 'Hill', vector: [0, 0] },
    { id: 'hill', path: 'Hill', vector: [0, 1] },
  ];
  const page = { refs, loose: [{ id: 'both', vector: [1, 1] }] };
  const cache = new Map(), calls = [];
  const read = async ({ id, vector }) => {
    calls.push(id);
    return { vector, thumb: id + '.jpg' };
  };
  const [tie] = await matchLibrary(page, read, () => {}, cache);
  assert.deepEqual([tie.suggestion, tie.example, tie.alternative, tie.alternativeExample],
    ['Lake', 'lake.jpg', 'Hill', 'hill.jpg']);
  assert.equal(tie.target, null);
  assert.equal(tie.strength, 'weak');
  delete cache.get('hill').thumb;
  const [missing] = await matchLibrary(page, read, () => {}, cache);
  assert.deepEqual(missing, { ...tie, alternativeExample: null });
  const [single] = await matchLibrary({ ...page, refs: refs.slice(0, 2) }, read, () => {}, cache);
  assert.equal(single.alternative, null);
  assert.equal(single.alternativeExample, null);
  assert.deepEqual(calls, ['lake', 'invalid', 'hill', 'both', 'both', 'both']);
});

test('stop at the last inference cancels the whole uncommitted page', async () => {
  const f=fixture({stopAt:'29'});
  await assert.rejects(f.run(), /stopped/);
  assert.deepEqual(f.events,['prepare']);
});

test('stop during a write or subsequent inference preserves earlier durable results', async () => {
  for (const opts of [{stopSaving:true},{stopAt:'39'}]) {
    const f=fixture(opts);
    const result=await f.run();
    assert.equal(result.stopped,true);
    assert.equal(result.processed,30);
    assert.equal(result.more,34);
    assert.equal(f.writes.length,1);
    assert.equal(f.deferred.length + f.writes[0].length,30);
    if (opts.stopAt) assert.deepEqual(result.results,[]);
  }
});

test('a model or storage failure does not classify the rest as deferred or issue more writes', async () => {
  for (const opts of [{errorAt:'34'}, {fail:true}]) {
    const f=fixture(opts);
    await assert.rejects(f.run(), error => {
      assert.match(error.message,/preview|space/);
      assert.deepEqual(error.completed,{pages:1,processed:30,applied:22});
      return true;
    });
    assert.equal(f.writes.length,1);
    assert.equal(f.deferred.length + f.writes[0].length,30);
    assert.equal(f.events.filter(x=>x==='next').length,1);
  }
});

test('unreadable reference stops classification, weak or unreadable sources remain reviewable', async () => {
  await assert.rejects(matchLibrary({refs,loose},async()=>{throw Error('unreadable');},()=>{}), /unreadable/);
  const review=await reviewPage({loose},async ({id})=>{
    if (id==='11') throw Error('unreadable');
    return {thumb:id};
  });
  assert.equal(review[11].unreadable,true);
  assert.ok(review.every(r=>r.target===null));
  assert.equal(review[12].thumb,'12');
  await assert.rejects(reviewPage({loose},async()=>{throw Error('stale');}), /stale/);
});

test('pending and deferred counts respect the selected scope and have disjoint totals',()=>{
  const albums=[{path:'Camera',count:36,review:10},{path:'Download',count:22,review:7},{path:'Forest',count:5,writable:true}];
  assert.deepEqual(scopeCounts(albums,{Camera:'source',Download:'ignore',Forest:'target'}),{pending:26,review:10,kept:0,targets:1});
  assert.deepEqual(scopeCounts(albums,{Camera:'source',Download:'source',Forest:'target'}),{pending:41,review:17,kept:0,targets:1});
});

test('reviewed photos count separately and only in selected sources', () => {
  const albums=[{path:'A',count:9,review:2,kept:4},{path:'B',count:7,kept:7,writable:true}];
  assert.deepEqual(scopeCounts(albums,{A:'source',B:'target'}),{pending:3,review:2,kept:4,targets:1});
  assert.deepEqual(scopeCounts(albums,{A:'ignore',B:'source'}),{pending:0,review:0,kept:7,targets:0});
});
