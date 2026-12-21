"""Build six offline, disjoint phone trials from a previously prepared scene corpus.

Run prepare-scene-eval.py for the base, phone and phone trials 1 through 4 in
one directory first. This tool only reads those six manifests, their JPEGs and
the pinned local ZIP. Do not commit the resulting photos or the source ZIP.

    python scripts/prepare-scene-blind.py SCENE_DIR NEW_OUTPUT_DIR
    python scripts/prepare-scene-blind.py SCENE_DIR NEW_OUTPUT_DIR --verify
"""
import argparse
import hashlib
import json
import os
import random
import re
import tempfile
import zipfile
from collections import Counter
from pathlib import Path, PurePosixPath


ARCHIVE_SHA = 'e6157352dd9aeb055519be6afe1744bd20be9b2270bcb987f9dd06afb787f460'
PRIOR_SET_SHA = '162ed252584b66ec69564c384d80430ef4b454b2840746f83aba2e079cb162b8'
PRIOR = {'manifest': 200, 'phone': 400, **{f'phone-{i}': 208 for i in range(1, 5)}}
KNOWN = ('coast', 'forest', 'insidecity', 'mountain')
UNSEEN = ('highway', 'opencountry', 'street', 'tallbuilding')
SEED = 'photos-helper-scene-blind18-v1/'
TRIALS = [(f'phone-{i}', KNOWN, UNSEEN) for i in range(5, 9)] + [
    (f'swap-{i}', UNSEEN, KNOWN) for i in (1, 2)
]
# Insidecity has just 56 unused unique photos. It needs (4+8)*4 + 4*2.
REFERENCES, KNOWN_TEST, UNKNOWN_TEST = 4, 8, 4


def require(condition, message):
    if not condition:
        raise ValueError(message)


def file_sha(path):
    digest = hashlib.sha256()
    with path.open('rb') as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b''):
            digest.update(chunk)
    return digest.hexdigest()


def sha(data):
    return hashlib.sha256(data).hexdigest()


def set_sha(hashes):
    return sha(('\n'.join(sorted(set(hashes))) + '\n').encode('ascii'))


def json_bytes(value):
    return (json.dumps(value, indent=2) + '\n').encode('utf-8')


def sums(by_path):
    return ''.join(f'{digest}  {path}\n' for path, digest in sorted(by_path.items())).encode('ascii')


def index_zip(archive):
    names, hashes, folded = {}, {}, set()
    for member in archive.infolist():
        if not member.filename.lower().endswith('.jpg'):
            continue
        name = PurePosixPath(member.filename).name
        require(re.fullmatch(r'[a-zA-Z0-9_.-]+\.jpg', name, re.I), f'Invalid JPEG name: {name}')
        path = 'images/' + name
        require(path.casefold() not in folded, f'Duplicate ZIP output path: {path}')
        folded.add(path.casefold())
        names[path] = member
        hashes[path] = sha(archive.read(member))
    return names, hashes


def read_prior(directory, hashes):
    prior = {}
    for stem, count in PRIOR.items():
        rows = json.loads((directory / (stem + '.json')).read_text(encoding='utf-8'))
        require(isinstance(rows, list) and len(rows) == count, f'Invalid trial size: {stem}')
        for row in rows:
            path = row['path']
            require(path in hashes and path not in prior, f'Missing or repeated prior path: {path}')
            digest = file_sha(directory / path)
            require(digest == hashes[path], f'Prior JPEG differs from source: {path}')
            prior[path] = digest
    require(len(prior) == len(set(prior.values())) == 1432, 'Expected 1432 unique prior images')
    require(set_sha(prior.values()) == PRIOR_SET_SHA, 'Unexpected prior content set')
    return prior


def plan(hashes, prior):
    excluded = set(prior.values())
    frequency = Counter(hashes.values())
    pool = {label: [] for label in KNOWN + UNSEEN}
    for path, digest in hashes.items():
        if digest in excluded or frequency[digest] != 1:
            continue
        name = PurePosixPath(path).name
        label = name.split('_', 1)[0].lower()
        rank = sha((SEED + name).encode('utf-8'))
        pool[label].append((rank, path))
    remaining = {label: len(values) for label, values in pool.items()}
    for values in pool.values():
        values.sort(reverse=True)

    files, chosen, trials = {}, {}, {}
    for stem, known, unknown in TRIALS:
        rows = []
        for label in known + unknown:
            splits = [('reference', REFERENCES), ('test', KNOWN_TEST)] if label in known else [('test', UNKNOWN_TEST)]
            for split, count in splits:
                require(len(pool[label]) >= count, f'Insufficient fresh images for {stem}: {label}')
                for _ in range(count):
                    _, path = pool[label].pop()
                    require(path not in chosen and path not in prior, f'Path reused: {path}')
                    chosen[path] = hashes[path]
                    rows.append({'path': path, 'label': label, 'split': split, 'known': label in known})
        filename = stem + '.json'
        files[filename] = json_bytes(rows)
        trials[filename] = {'known': known, 'unknown': unknown, 'count': len(rows), 'sha256': sha(files[filename])}

    unique = set(chosen.values())
    require(len(chosen) == len(unique) == 384, 'Incorrect sample count or repeated image bytes')
    require(not unique.intersection(excluded), 'Prior image reused')
    files['checks/prior.sha256'] = sums(prior)
    files['checks/selected.sha256'] = sums(chosen)
    files['checks/provenance.json'] = json_bytes({
        'archive_sha256': ARCHIVE_SHA, 'archive_jpegs': len(hashes), 'archive_unique': len(frequency),
        'seed': SEED, 'order': 'SHA256(UTF-8(seed + basename)), ascending within label, then path',
        'prior_manifests': PRIOR, 'prior_unique': len(excluded),
        'archive_paths_matching_prior': sum(d in excluded for d in hashes.values()),
        'fresh_pool_by_label': remaining, 'prior_set_sha256': PRIOR_SET_SHA,
        'selected_set_sha256': set_sha(unique),
        'set_hash_rule': 'SHA256 of sorted unique lowercase hex digests with LF after every line',
        'selected': len(chosen), 'selected_unique': len(unique),
        'prior_intersection': len(unique.intersection(excluded)),
        'per_known_class': {'reference': REFERENCES, 'test': KNOWN_TEST},
        'per_unknown_class': {'test': UNKNOWN_TEST}, 'trials': trials,
    })
    return files, chosen


def expanded_plan(directory, hashes, prior):
    """Nest the four original anchors in positions 0, 5, 10, 15 of sixteen.

    The first four trials reuse the original queries and share 64 references.
    The other two use new references and new queries, excluding prior images
    by byte content even if the archive contains a second copy under another name.
    """
    _, additional = plan(hashes, prior)
    excluded = set(prior.values()) | set(additional.values())
    frequency = Counter(hashes.values())
    seed = 'ph-balanced-example-21/'
    pool = {key: [] for key in KNOWN + UNSEEN}
    for path, digest in hashes.items():
        if digest in excluded or frequency[digest] != 1:
            continue
        category = PurePosixPath(path).name.split('_', 1)[0].lower()
        pool[category].append((sha((seed + path).encode('ascii')), path))
    for values in pool.values():
        values.sort(reverse=True)
    files, chosen, fresh = {}, {}, set()

    def save(n, rows):
        paths = {r['path'] for r in rows}
        require(len(rows) == len(paths) == 256, f'Invalid trial {n}')
        require(sum(r['split'] == 'reference' for r in rows) == 64, 'Reference count')
        require(sum(not r['known'] for r in rows) == 64, 'Unknown count')
        files[f'trial-{n}.json'] = json_bytes(rows)
        chosen.update((path, hashes[path]) for path in paths)

    original = [json.loads((directory / f'phone-{n}.json').read_bytes()) for n in range(1, 5)]
    for i, trial in enumerate(original):
        rows = []
        for label in KNOWN:
            refs = [[r for r in group if r['label'] == label and r['split'] == 'reference']
                    for group in original]
            require(all(len(group) == 4 for group in refs), 'Unexpected reference split')
            rows.extend(refs[(i + j % 4 - j // 4) % 4][j // 4] for j in range(16))
        rows.extend(r for r in trial if r['split'] == 'test')
        save(i + 1, rows)

    for n in (5, 6):
        rows = []
        for label, count in ([(label, 48) for label in UNSEEN] +
                             [('coast', 24), ('mountain', 32), ('forest', 8)]):
            require(len(pool[label]) >= count, f'Insufficient fresh images for {label}')
            for i in range(count):
                _, path = pool[label].pop()
                known = label in UNSEEN
                fresh.add(hashes[path])
                rows.append(dict(path=path, label=label, split='reference' if known and i < 16 else 'test',
                                 known=known))
        random.Random(127 + n).shuffle(rows)
        save(n, rows)
    require(len(fresh) == 512 and not fresh.intersection(excluded), 'Invalid new split')
    require(len(chosen) == len(set(chosen.values())) == 1344, 'Image reuse outside intended references')
    files['checks/selected.sha256'] = sums(chosen)
    files['checks/provenance.json'] = json_bytes({
        'archive_sha256': ARCHIVE_SHA, 'new_seed': seed, 'new_set_sha256': set_sha(fresh),
        'prior_set_sha256': set_sha(excluded), 'new_unique': len(fresh), 'prior_unique': len(excluded),
        'reused_references': 64, 'reused_queries': 768, 'new_references': 128, 'new_queries': 384,
        'manifests': {name: sha(data) for name, data in files.items() if name.endswith('.json')},
    })
    return files, chosen


def verify(out, files, chosen):
    for path, data in files.items():
        require((out / path).read_bytes() == data, f'Metadata mismatch: {path}')
    images = {(p.relative_to(out)).as_posix() for p in (out / 'images').iterdir()}
    require(images == set(chosen), 'Missing or extra image files')
    for path, digest in chosen.items():
        require(file_sha(out / path) == digest, f'Output JPEG mismatch: {path}')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('scene_dir', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--expanded', action='store_true', help='Prepare four paired and two new 16-example trials')
    parser.add_argument('--verify', action='store_true', help='Rebuild the plan in memory and check existing output')
    args = parser.parse_args()
    out = args.output
    if not args.verify and os.path.lexists(out):
        parser.error('Output already exists. Use --verify or choose a new directory.')
    source = args.scene_dir / 'spatial-envelope.zip'
    require(file_sha(source) == ARCHIVE_SHA, 'Unexpected source archive')
    with zipfile.ZipFile(source) as archive:
        members, hashes = index_zip(archive)
        prior = read_prior(args.scene_dir, hashes)
        files, chosen = expanded_plan(args.scene_dir, hashes, prior) if args.expanded else plan(hashes, prior)
        if args.verify:
            verify(out, files, chosen)
        else:
            out.parent.mkdir(parents=True, exist_ok=True)
            with tempfile.TemporaryDirectory(dir=out.parent, prefix='.blind18-') as temp:
                stage = Path(temp) / 'data'
                (stage / 'images').mkdir(parents=True)
                (stage / 'checks').mkdir()
                for path in chosen:
                    with (stage / path).open('xb') as dst:
                        dst.write(archive.read(members[path]))
                for path, data in files.items():
                    with (stage / path).open('xb') as dst:
                        dst.write(data)
                verify(stage, files, chosen)
                require(not os.path.lexists(out), 'Output appeared during preparation')
                stage.rename(out)
    if args.expanded:
        print('Verified 4 paired trials with shared references and 2 new trials with 512 fresh images.')
    else:
        print(f'Verified {len(TRIALS)} manifests, {len(chosen)} unique JPEGs, zero overlap with {len(prior)} prior JPEGs.')
    print(out / 'checks' / 'provenance.json')


if __name__ == '__main__':
    main()
