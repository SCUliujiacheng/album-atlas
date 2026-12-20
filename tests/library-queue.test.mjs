import test from 'node:test';
import assert from 'node:assert/strict';
import { fileQueue, matchLibrary, reviewPage, scopeCounts } from '../src/library-queue.js';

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
      return {offset, refs, loose:page, total:loose.length};
    }
    if (action === 'apply') {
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
  const run = () => fileQueue({request, read, continuous:true, progress(){},saving(){},stopped:()=>stop});
  return {run, reads, writes, deferred, events};
}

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
  assert.deepEqual(scopeCounts(albums,{Camera:'source',Download:'ignore',Forest:'target'}),{pending:26,review:10,targets:1});
  assert.deepEqual(scopeCounts(albums,{Camera:'source',Download:'source',Forest:'target'}),{pending:41,review:17,targets:1});
});
