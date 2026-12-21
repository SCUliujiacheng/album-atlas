import { classify } from './ml.js';
import { prepareDual } from './dual.js';

export function scopeCounts(albums, roles) {
  let pending = 0, review = 0, kept = 0, targets = 0;
  for (const album of albums) {
    if (roles[album.path] === 'target' && album.writable) targets++;
    if (roles[album.path] !== 'source') continue;
    review += album.review || 0;
    kept += album.kept || 0;
    pending += album.count - (album.review || 0) - (album.kept || 0);
  }
  return { pending, review, kept, targets };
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

// Filing changes MediaStore immediately. Require a close individual example as
// well as the album-level gate. Weaker candidates are for display only.
export function filingTarget(match, suggestOnly = false) {
  if (!match.albumId || !(match.nearest >= (suggestOnly ? 0.58 : 0.65)) ||
      !(match.margin >= (suggestOnly ? 0.10 : 0.12))) return null;
  return match.albumId;
}

export async function matchLibrary(plan, read, progress, cache = new Map()) {
  const training = new Map(), results = [];
  const readPhoto = item => read(item, !!plan.dual);
  let done = 0;
  const total = plan.refs.length + plan.loose.length;
  for (const item of plan.refs) {
    progress(++done, total);
    if (!cache.has(item.id)) cache.set(item.id, await readPhoto(item));
    if (!training.has(item.path)) training.set(item.path, { id: item.path, vectors: [], thumbs: [] });
    const { vector, thumb } = cache.get(item.id);
    training.get(item.path).vectors.push(vector);
    training.get(item.path).thumbs.push(thumb);
  }
  const albums = [...training.values()];
  const dual = plan.dual && prepareDual(albums.map(a => ({ id: a.id, samples: a.vectors })));
  for (const item of plan.loose) {
    progress(++done, total);
    const decoded = await readLoose(item, readPhoto);
    if (!decoded) { results.push({ ...item, unreadable: true, target: null }); continue; }
    const result = dual ? dual(decoded.vector) : classify(decoded.vector, albums);
    const target = dual ? result.auto : filingTarget(result);
    const candidate = dual ? result.candidate : filingTarget(result, true);
    const closeCall = !!result.runnerUpId && result.margin < 0.12;
    results.push({ ...item, thumb: decoded.thumb, target, suggestion: result.suggestionId,
      strength: target ? 'strong' : candidate ? 'similar' : 'weak',
      alternative: closeCall ? result.runnerUpId : null,
      alternativeExample: closeCall ? training.get(result.runnerUpId)?.thumbs[result.runnerUpSampleIndex] ?? null : null,
      example: training.get(result.suggestionId)?.thumbs[result.sampleIndex] });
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
export async function fileQueue({ request, read, roles, move, continuous, next, progress, stopped, saving, preview = false, review = false, previousExamples }) {
  if (review && !preview) throw new Error('scope');
  // Only an explicit next page of this native plan may reuse the reference
  // images. A fresh scan can have different images at the same MediaStore IDs.
  const cache = preview && next && previousExamples ? previousExamples : new Map();
  const grouped = !!continuous && !move && !review && !preview;
  let plan = next ? await request('next') : await request('prepare', { roles, review, continuous: grouped });
  const runId = grouped ? plan.runId : null;
  let applied = 0, moved = 0, processed = 0, pages = 0, last;
  const interrupt = () => { if (stopped()) throw new Error('stopped'); };
  try {
    do {
      if (grouped && plan.runId !== runId) throw new Error('runStale');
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
      const more = plan.total - plan.offset - results.length;
      if (preview) {
        // Choices only live in the current page. No writes, deferrals, or
        // implicit continuation into a second page, even in continuous mode.
        for (const row of results) {
          row.choice = row.target || '';
          row.target = null;
        }
        return { results, more, refs: plan.refs, offset: plan.offset, total: plan.total, examples: cache };
      }
      const items = results.filter(r => r.target).map(({ id, target }) => ({ id, target }));
      if (items.length) {
        saving();
        const batch = await request('apply', { items, move, ...(runId ? { runId } : {}) });
        applied += batch.applied;
        moved += batch.moved.length;
        const filed = new Set(batch.ids);
        const movedIds = new Set(batch.moved);
        for (const r of results) {
          r.applied = filed.has(r.id);
          r.moved = movedIds.has(r.id);
          if (r.target && !r.applied) { r.target = null; r.conflict = true; }
        }
      }
      const ids = results.filter(r => !r.applied).map(r => r.id);
      if (ids.length) await request('defer', { ids });
      processed += results.length;
      pages++;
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
