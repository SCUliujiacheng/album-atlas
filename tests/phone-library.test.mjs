import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultRole, matchLibrary } from '../src/library.js';

test('camera, screenshots and download locations default to sources, with a conservative fallback', () => {
  for (const path of ['DCIM/Camera/', 'Pictures/Screenshots/', 'DCIM/屏幕截图/', 'Download/', 'Pictures/相机/']) {
    assert.equal(defaultRole({path, writable: true}), 'source');
  }
  assert.equal(defaultRole({path: 'Pictures/Camera trips/', writable: true}), 'target');
  assert.equal(defaultRole({path: 'Pictures/Photos Helper 1797743513779/', writable: true}), 'ignore');
  assert.equal(defaultRole({path: 'Android/media/test/', writable: false}), 'ignore');
});

test('phone auto-filing uses only the existing album examples, never trains on its own output', async () => {
  const refs = [{path:'Pictures/City/',id:'1'}, {path:'Pictures/Coast/',id:'2'}];
  const loose = ['3','4','5','6'].map(id => ({id, path:'DCIM/Camera/'}));
  const vectors = [[1,0,0],[0,1,0],[1,0,0],[1,1,0],[0,0,1],[0,1,0]];
  const seen = [];
  const matches = await matchLibrary({refs,loose},
    async item => ({vector:vectors[Number(item.id)-1], thumb:'sample-' + item.id}),
    (n,total) => seen.push([n,total]));
  assert.deepEqual(matches.map(r => r.target), ['Pictures/City/',null,null,'Pictures/Coast/']);
  assert.deepEqual(matches.map(r => r.id), ['3','4','5','6']);
  assert.deepEqual(seen.at(-1), [6,6]);
});

test('failed inference aborts a batch instead of filing against incomplete references', async () => {
  await assert.rejects(matchLibrary({refs:[{id:1}],loose:[{id:2}]},
    async () => { throw new Error('unreadable'); }, () => {}), /unreadable/);
});
