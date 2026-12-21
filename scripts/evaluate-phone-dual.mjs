// node scripts/evaluate-phone-dual.mjs descriptors.json calibration|test [report.json]
// Use '-' for stdin. Only the requested queries and shared references are scored.
import { readFile, writeFile } from 'node:fs/promises';
import { prepareDual } from '../src/dual.js';

const args = process.argv.slice(2);
const mixed = args.at(-1) === '--mixed';
const expanded = args.at(-1) === '--expanded';
if (mixed || expanded) args.pop();
const [input, split, output, ...extra] = args;
const usage = 'Usage: node scripts/evaluate-phone-dual.mjs descriptors.json|- calibration|test [report.json] [--mixed|--expanded]';
if (input === '--help') {
  console.log(usage);
  process.exit(0);
}
if (!input || !['calibration', 'test'].includes(split) || extra.length) {
  console.error(usage);
  process.exit(2);
}

function requireCondition(ok, message) {
  if (!ok) throw new Error(message);
}

function descriptor(value) {
  const { scene, patch, semantic } = value ?? {};
  for (const [vector, dim] of [[scene, 384], [patch, 384], [semantic, 512]]) {
    requireCondition(Array.isArray(vector) && vector.length === dim && vector.every(Number.isFinite)
      && Math.abs(vector.reduce((s, x) => s + x * x, 0) - 1) < 0.0001, 'Invalid normalized descriptor');
  }
  // Strip even unexpected metadata from input rather than passing the row through.
  return { scene, patch, semantic };
}

function counts(records, key) {
  const filed = records.filter(row => row[key] !== null);
  const correct = filed.filter(row => row[key] === row.expected).length;
  const unseenFiled = filed.filter(row => !row.known).length;
  const knownReview = records.filter(row => row.known && row[key] === null).length;
  return {
    filed: filed.length, correct, incorrect: filed.length - correct,
    knownWrong: filed.length - correct - unseenFiled, unseenFiled,
    review: records.length - filed.length, knownReview,
    unknownReview: records.length - filed.length - knownReview,
  };
}

function evaluate(data, position = -1, keep = 4, baseline = false) {
  requireCondition(data?.format === 'album-atlas-phone-dual-v1' && Array.isArray(data.rows),
    'Expected output of extract-phone-descriptors.py');
  const albums = new Map(), queries = [];
  for (const row of data.rows) {
    requireCondition(Number.isSafeInteger(row?.group) && row.group >= 0 && typeof row.known === 'boolean'
      && ['reference', 'test', 'calibration'].includes(row.split), 'Malformed row');
    if (row.split === 'reference') {
      requireCondition(row.known, 'Unknown category used as a reference');
      if (!albums.has(row.group)) albums.set(row.group, { id: 'album-' + (albums.size + 1), samples: [] });
      albums.get(row.group).samples.push(descriptor(row.descriptor));
    } else if (row.split === split) queries.push(row);
  }
  requireCondition(queries.length, 'No queries in requested split');
  const references = [...albums.values()];
  const size = expanded ? 16 : 4;
  requireCondition(references.length === 4 && references.every(a => a.samples.length === size),
    'Expected four phone albums with ' + size + ' examples each');
  if (baseline) for (const album of references) album.samples = album.samples.filter((_, i) => i % 5 === 0);
  if (position >= 0) references[position].samples = references[position].samples.slice(0, keep);
  const ids = new Set(references.map(a => a.id));
  const predict = prepareDual(references);
  const records = queries.map((query, index) => {
    const { auto, candidate, suggestionId } = predict(descriptor(query.descriptor));
    requireCondition([auto, candidate].every(id => id === null || ids.has(id)) && ids.has(suggestionId),
      'Unexpected scoring result');
    const expected = albums.get(query.group)?.id ?? null;
    requireCondition(query.known === (expected !== null), 'Inconsistent known/unknown annotation');
    return { index, known: query.known, expected, auto, candidate, suggestionId };
  });
  const known = records.filter(row => row.known);
  const summary = {
    split,
    referencePhotos: references.reduce((total, a) => total + a.samples.length, 0),
    knownPhotos: known.length, unknownPhotos: records.length - known.length,
    nearestCorrectKnown: known.filter(row => row.suggestionId === row.expected).length,
    auto: counts(records, 'auto'), candidate: counts(records, 'candidate'),
  };
  return { summary, records };
}

// Reuse the same queries, changing only the reference count of one destination.
// Report each trial independently so repeats are not presented as new photos.
function evaluateMixed(data) {
  const trials = [];
  for (const keep of [1, 2]) {
    for (let index = 0; index < 4; index++) {
      const { summary } = evaluate(data, index, keep);
      trials.push({ position:index + 1, keep, ...summary });
    }
  }
  return { summary:trials };
}

// Use the exact same queries and the nested four-anchor sample for comparison.
function evaluateExpanded(data) {
  const original = evaluate(data, -1, 4, true);
  const current = evaluate(data);
  return { summary: { original:original.summary, expanded:current.summary },
    records: current.records.map((row, i) => ({ ...row, originalAuto:original.records[i].auto })) };
}

try {
  let text = '';
  if (input === '-') {
    process.stdin.setEncoding('utf8');
    for await (const chunk of process.stdin) text += chunk;
  } else text = await readFile(input, 'utf8');
  const report = (mixed ? evaluateMixed : expanded ? evaluateExpanded : evaluate)(JSON.parse(text));
  if (output) await writeFile(output, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify(report.summary, null, 2));
} catch (error) {
  // Avoid exposing arbitrary local paths or fragments of the input JSON in errors.
  console.error(error instanceof SyntaxError ? 'Invalid descriptor JSON'
    : error.code ? 'Local file error: ' + error.code : error.message);
  process.exitCode = 1;
}
