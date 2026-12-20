"""Fetch an external scene sample for local evaluation. No photos are published."""
import argparse
import hashlib
import json
import shutil
import urllib.request
import zipfile
from pathlib import Path

SOURCE = 'https://people.csail.mit.edu/torralba/code/spatialenvelope/spatial_envelope_256x256_static_8outdoorcategories.zip'
KNOWN = ('coast', 'forest', 'insidecity', 'mountain')
UNSEEN = ('highway', 'opencountry')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=Path)
    parser.add_argument('--phone', action='store_true', help='Build a separate four-example stress test with visually similar unknown classes')
    parser.add_argument('--trial', type=int, choices=range(1, 5), help='Use fresh references and queries for phone replication')
    args = parser.parse_args()
    if args.trial and not args.phone:
        parser.error('--trial requires --phone')
    out = args.directory
    out.mkdir(exist_ok=True, parents=True)
    archive = out / 'spatial-envelope.zip'
    if not archive.exists():
        pending = archive.with_suffix('.part')
        with urllib.request.urlopen(SOURCE, timeout=90) as response, pending.open('wb') as target:
            shutil.copyfileobj(response, target)
        pending.replace(archive)
    checksum = hashlib.sha256()
    with archive.open('rb') as source:
        for block in iter(lambda: source.read(1024 * 1024), b''):
            checksum.update(block)
    if checksum.hexdigest() != 'e6157352dd9aeb055519be6afe1744bd20be9b2270bcb987f9dd06afb787f460':
        raise ValueError('Unexpected archive checksum')
    rows, digests = [], set()
    with zipfile.ZipFile(archive) as zipped:
        # A few different names (even across labels) contain identical bytes.
        # Keep all original positions stable, replacing only repeats from the
        # unused tail, never from another trial's reference or query slots.
        hashes = {}
        if args.trial:
            for item in zipped.namelist():
                if item.lower().endswith('.jpg'):
                    hashes[item] = hashlib.sha256(zipped.read(item)).digest()
            from collections import Counter
            counts = Counter(hashes.values())
        for category in KNOWN + UNSEEN + (('street', 'tallbuilding') if args.phone else ()):
            candidates = [p for p in zipped.namelist() if Path(p).name.lower().startswith(category + '_') and p.lower().endswith('.jpg')]
            candidates.sort(key=lambda p: hashlib.sha256(('album-atlas-scene-v1/' + Path(p).name).encode()).digest())
            splits = [('reference', 8), ('calibration', 12), ('test', 20)] if category in KNOWN else [('calibration', 8), ('test', 12)]
            index = 0
            if args.phone:
                # Skip the entire original sample, including its references.
                index = 40 if category in KNOWN else 20
                splits = ([('reference', 4), ('calibration', 32), ('test', 32)] if category in KNOWN
                          else [('calibration', 16), ('test', 16)])
                if args.trial:
                    index += sum(n for _, n in splits)
                    splits = [('reference', 4), ('test', 32)] if category in KNOWN else [('test', 16)]
                    end = index + 4 * sum(n for _, n in splits)
                    spare = iter(p for p in candidates[end:] if counts[hashes[p]] == 1)
                    for pos in range(index, end):
                        if counts[hashes[candidates[pos]]] > 1:
                            candidates[pos] = next(spare)
                    index += (args.trial - 1) * sum(n for _, n in splits)
            for split, count in splits:
                if len(candidates) < index + count:
                    raise ValueError(f'Too few files in {category}: {len(candidates)}')
                for item in candidates[index:index + count]:
                    name = Path(item).name
                    target = out / 'images' / name
                    target.parent.mkdir(exist_ok=True)
                    data = zipped.read(item)
                    digest = hashlib.sha256(data).digest()
                    if digest in digests:
                        raise ValueError(f'Duplicate file: {name}')
                    digests.add(digest)
                    target.write_bytes(data)
                    rows.append({'path': 'images/' + name, 'label': category, 'split': split, 'known': category in KNOWN})
                index += count
    suffix = f'-{args.trial}' if args.trial else ''
    manifest = out / (f'phone{suffix}.json' if args.phone else 'manifest.json')
    manifest.write_text(json.dumps(rows, indent=2), encoding='utf-8')
    print(f'{len(rows)} image records in {manifest}')


if __name__ == '__main__':
    main()
