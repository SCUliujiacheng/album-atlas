import { classify } from './ml.js';

export function scopeCounts(albums, roles) {
  let pending = 0, review = 0, targets = 0;
  for (const album of albums) {
    if (roles[album.path] === 'target' && album.writable) targets++;
    if (roles[album.path] !== 'source') continue;
    review += album.review || 0;
    pending += album.count - (album.review || 0);
  }
  return { pending, review, targets };
}

// Decode errors are per-photo. A failing model, stale library, missing permission
// or incomplete reference set must never silently change how other photos rank.
async function readLoose(item, read) {
  try { return await read(item); }
  catch (error) {
    if (error.message !== 'unreadable') throw error;
    return null;
  }
}

export async function matchLibrary(plan, read, progress, cache = new Map()) {
  const training = new Map(), results = [];
  let done = 0;
  const total = plan.refs.length + plan.loose.length;
  for (const item of plan.refs) {
    progress(++done, total);
    if (!cache.has(item.id)) cache.set(item.id, (await read(item)).vector);
    if (!training.has(item.path)) training.set(item.path, { id: item.path, vectors: [] });
    training.get(item.path).vectors.push(cache.get(item.id));
  }
  for (const item of plan.loose) {
    progress(++done, total);
    const decoded = await readLoose(item, read);
    if (!decoded) { results.push({ ...item, unreadable: true, target: null }); continue; }
    const result = classify(decoded.vector, [...training.values()]);
    results.push({ ...item, thumb: decoded.thumb, target: result.albumId, suggestion: result.suggestionId });
  }
  return results;
}

export async function reviewPage(plan, thumbnail) {
  const results = [];
  for (const item of plan.loose) {
    const photo = await readLoose(item, thumbnail);
    results.push({ ...item, thumb: photo?.thumb, unreadable: !photo, target: null });
  }
  return results;
}

// Each commit is a separate, durable backup. Stop before the next write,
// or finish the already-started write and persist its outstanding reviews.
export async function fileQueue({ request, read, roles, move, continuous, next, progress, stopped, saving }) {
  const cache = new Map();
  let plan = next ? await request('next') : await request('prepare', { roles });
  let applied = 0, moved = 0, processed = 0, pages = 0, last;
  const interrupt = () => { if (stopped()) throw new Error('stopped'); };
  try {
    do {
      let results;
      try {
        results = await matchLibrary(plan, read, (n, total) => {
          interrupt();
          progress(n, total, plan);
        }, cache);
        interrupt();
      } catch (error) {
        if (error.message !== 'stopped' || !last) throw error;
        // Native previews now point at the interrupted page. Discard older actions.
        last = { ...last, results: [] };
        break;
      }
      const items = results.filter(r => r.target).map(({ id, target }) => ({ id, target }));
      if (items.length) {
        saving();
        const batch = await request('apply', { items, move });
        applied += batch.applied;
        moved += batch.moved.length;
        const filed = new Set(batch.ids);
        for (const r of results) {
          r.applied = filed.has(r.id);
          if (r.target && !r.applied) { r.target = null; r.conflict = true; }
        }
      }
      const ids = results.filter(r => !r.applied).map(r => r.id);
      if (ids.length) await request('defer', { ids });
      processed += results.length;
      pages++;
      const more = plan.total - plan.offset - results.length;
      last = { results, more, refs: plan.refs };
      if (!continuous || !more || stopped()) break;
      plan = await request('next');
    } while (true);
  } catch (error) {
    if (pages) error.completed = { pages, processed, applied };
    throw error;
  }
  return { ...last, processed, pages, applied, moved, stopped: stopped() };
}
