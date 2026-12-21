// Separate on-device album ranking from the stricter decision to write a file.
// All inputs are embeddings. Names, IDs, timestamps and other queries carry no evidence.
function unit(values, length) {
  if (!Array.isArray(values) || values.length !== length) throw new Error('preview');
  let norm = 0;
  for (const v of values) {
    if (!Number.isFinite(v)) throw new Error('preview');
    norm += v * v;
  }
  if (!(norm > 1e-12) || !Number.isFinite(norm)) throw new Error('preview');
  const scale = 1 / Math.sqrt(norm);
  return Float32Array.from(values, x => x * scale);
}

function normalize(photo) {
  return {
    patch: unit(photo?.patch, 384),
    scene: unit(photo?.scene, 384),
    semantic: unit(photo?.semantic, 512),
  };
}

function dot(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}

function compare(a, b) {
  const patch = dot(a.patch, b.patch), scene = dot(a.scene, b.scene);
  return { patch, scene, semantic: dot(a.semantic, b.semantic), mixed: .75 * patch + .25 * scene };
}

const views = ['patch', 'scene', 'semantic', 'mixed'];
function profile({ id, samples }) {
  const examples = samples.map(normalize);
  const pairs = examples.flatMap((a, i) => examples.slice(i + 1).map(b => compare(a, b)));
  const stats = {};
  for (const key of views) {
    const within = pairs.length ? pairs.reduce((s, p) => s + p[key], 0) / pairs.length : 0;
    // Length of the mean vector from the off-diagonal Gram matrix entries.
    const length = Math.sqrt(Math.max(1e-12, (1 + (examples.length - 1) * within) / examples.length));
    stats[key] = { within, length };
  }
  const repeated = pairs.some(pair => pair.patch > .985 && pair.semantic > .985);
  return { id, examples, stats, repeated };
}

function rank(query, album) {
  const matches = album.examples.map((sample, index) => ({ ...compare(query, sample), index }));
  const row = { id: album.id, repeated: album.repeated, count: matches.length };
  for (const key of views) {
    const { length, within } = album.stats[key];
    matches.sort((a, b) => b[key] - a[key]);
    const cent = matches.reduce((s, m) => s + m[key], 0) / (matches.length * length);
    // A single example still competes with other albums, including as a
    // near-copy veto. Its score never supplies a second independent example.
    const second = matches[1]?.[key] ?? 0;
    const score = matches.length === 1 ? matches[0][key] : .375 * (matches[0][key] + second) + .25 * cent;
    row[key] = { cent, within, second, score };
  }
  row.sampleIndex = matches[0].index; // mixed is last
  row.closeCopy = matches.some(m => m.patch > .985 && m.semantic > .985);
  return row;
}

function evidence(key, best, others) {
  const scores = others.map(r => r[key].score);
  return { ...best[key], margin: best[key].score - Math.max(...scores),
    background: scores.reduce((a, b) => a + b, 0) / scores.length };
}

// Rounded linear calibration on development examples only (docs/model-evaluation.md).
// This is an evidence score, never a probability. A strong single view cannot
// overrule a disagreement about the best album or a missing second example.
function confidence(p, t, c) {
  return .4 * p.cent + .2 * p.second + .3 * p.margin - .19 * p.within - .15 * p.background
    + .075 * t.cent - .09 * t.within + .27 * t.background
    + .36 * c.cent + .23 * c.second + .26 * c.margin + .04 * c.background;
}

function scorer(albums, threshold) {
  const profiles = albums.map(profile);
  return query => {
    const [best, ...others] = profiles.map(a => rank(query, a)).sort((a, b) => b.mixed.score - a.mixed.score);
    const [p, t, c] = views.slice(0, 3).map(key => evidence(key, best, others));
    const score = confidence(p, t, c);
    const agrees = p.margin > .09 && c.margin > .005 && p.second >= .25 && c.second > .48;
    const contested = others.some(row => row.closeCopy);
    // Bursts and duplicate files cannot corroborate each other.
    const auto = best.count >= 2 && agrees && !contested && !best.repeated && score >= threshold ? best.id : null;
    const candidate = !contested && p.margin > .03 && c.margin > 0 && score >= .75 ? best.id : null;
    return { auto, candidate, suggestionId: best.id, runnerUpId: others[0].id,
      sampleIndex: best.sampleIndex, runnerUpSampleIndex: others[0].sampleIndex,
      margin: best.mixed.score - others[0].mixed.score };
  };
}

export function prepareDual(albums) {
  if (albums.length < 2 || new Set(albums.map(a => a.id)).size !== albums.length ||
      albums.some(a => !a.id || !Array.isArray(a.samples) || !a.samples.length) ||
      albums.filter(a => a.samples.length >= 3).length < 2) throw new Error('scope');
  if (albums.every(a => a.samples.length <= 4)) {
    const threshold = albums.length < 4 || albums.some(a => a.samples.length < 4) ? .92 : .88;
    const decide = scorer(albums, threshold);
    return photo => decide(normalize(photo));
  }
  if (albums.length < 4 || albums.length > 6 || !albums.every(a => a.samples.length === 16)) {
    throw new Error('scope');
  }
  // The pooled model ranks the thumbnails and vetoes duplicate evidence.
  // Each smaller panel sees one example from each quarter of the timeline,
  // with no shared reference. Panel 0 uses positions 0, 5, 10, 15.
  const pooled = scorer(albums, .94);
  const slots = [0, 1, 2, 3];
  const panels = slots.map(i => scorer(albums.map(({id, samples}) => ({
    id, samples: slots.map(j => samples[4 * j + (i + j) % 4]),
  })), .88));
  return photo => {
    const query = normalize(photo);
    const result = pooled(query);
    if (!result.auto) return result;
    const votes = panels.map(fn => fn(query));
    const agreed = votes.filter(v => v.suggestionId === result.auto).length;
    const strong = votes.filter(v => v.auto === result.auto).length;
    if (agreed < 3 || strong < 2 || votes.some(v => v.auto && v.auto !== result.auto)) {
      result.auto = null;
    }
    return result;
  };
}
