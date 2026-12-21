"""Extract Android-style descriptors offline from one prepared phone manifest.

Uses the local pinned AAR model assets (no downloading). The two bilinear
center crops follow PhotoEncoder's geometry. Pillow decoding/resizing and
desktop ONNX Runtime can differ slightly from Android Bitmap and its runtime.
Output contains embeddings; keep it local. No image path or label is exported.
"""
import argparse
import hashlib
import json
import math
import os
import re
import runpy
import sys
import warnings
from pathlib import Path

import numpy as np
import onnxruntime as ort
from PIL import Image, ImageOps, __version__ as pillow_version


# Reuse the Android downloader's names and hashes, without calling its main().
android = runpy.run_path(str(Path(__file__).with_name("prepare-android-model.py")))
FORMAT = "album-atlas-phone-dual-v1"
SIDE = 224
DINO = (256, (0.485, 0.456, 0.406), (0.229, 0.224, 0.225))
CLIP = (224, (0.48145466, 0.4578275, 0.40821073), (0.26862954, 0.26130258, 0.27577711))


def load_rows(manifest):
    raw = manifest.read_bytes()
    rows = json.loads(raw)
    if not isinstance(rows, list) or not rows:
        raise ValueError("Expected an array of prepared scenes")
    root = manifest.resolve().parent
    samples, groups, seen, names = [], {}, set(), set()
    for index, row in enumerate(rows, 1):
        if not isinstance(row, dict) or not isinstance(row.get("path"), str):
            raise ValueError(f"Invalid row {index}")
        path = row["path"]
        if not re.fullmatch(r"images/[a-z0-9_.-]+\.jpg", path, re.I | re.ASCII):
            raise ValueError(f"Invalid image path at row {index}")
        file = root / path
        if file.resolve(strict=True) != file or not file.is_file():
            raise ValueError(f"Invalid image file at row {index}")
        digest = hashlib.sha256(file.read_bytes()).digest()
        if digest in seen or path.casefold() in names:
            raise ValueError(f"Image reused at row {index}")
        seen.add(digest)
        names.add(path.casefold())
        label, split, known = row.get("label"), row.get("split"), row.get("known")
        if not isinstance(label, str) or not label or not isinstance(known, bool):
            raise ValueError(f"Invalid category at row {index}")
        if split not in ("reference", "calibration", "test") or (split == "reference" and not known):
            raise ValueError(f"Invalid split at row {index}")
        group = groups.setdefault(label, len(groups))
        samples.append((file, digest, {"group": group, "known": known, "split": split}))
    return samples, hashlib.sha256(raw).hexdigest()


def tensor(image, geometry):
    side, mean, std = geometry
    square = ImageOps.fit(image, (side, side), method=Image.Resampling.BILINEAR)
    margin = (side - SIDE) // 2
    if margin:
        square = square.crop((margin, margin, margin + SIDE, margin + SIDE))
    pixels = np.asarray(square, dtype=np.float32) / np.float32(255)
    values = (pixels - np.array(mean, np.float32)) / np.array(std, np.float32)
    return values.transpose(2, 0, 1)[None].copy()


def unit(vector):
    values = vector.astype(np.float64)
    length2 = float(np.sum(values * values))
    if not math.isfinite(length2) or length2 < 1e-12:
        raise ValueError("Invalid embedding")
    # The Android bridge rounds normalized values with Math.round at six decimals.
    scaled = values * (1 / math.sqrt(length2)) * 1_000_000
    return (np.floor(scaled + 0.5) / 1_000_000).tolist()


def extract(file, digest, sessions):
    from io import BytesIO

    raw = file.read_bytes()
    if hashlib.sha256(raw).digest() != digest:
        raise ValueError("Source changed while preparing the dataset")
    with Image.open(BytesIO(raw), formats=["JPEG"]) as source:
        image = source.convert("RGB")
    tokens = sessions["dino"].run(["last_hidden_state"], {"pixel_values": tensor(image, DINO)})[0]
    semantic = sessions["clip"].run(["image_embeds"], {"pixel_values": tensor(image, CLIP)})[0]
    if tokens.shape != (1, 257, 384) or semantic.shape != (1, 512):
        raise ValueError("Unexpected ONNX outputs")
    pooled = np.zeros(384, dtype=np.float32)
    for patch in tokens[0, 1:]:
        pooled += patch
    return {"scene": unit(tokens[0, 0]), "patch": unit(pooled), "semantic": unit(semantic[0])}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path, help="phone.json or one separate trial manifest")
    parser.add_argument("output", nargs="?", default="-", help="New descriptor JSON file or - for stdout")
    parser.add_argument("--dino", type=Path, help="Override the location of the pinned local DINOv2 model")
    parser.add_argument("--clip", type=Path, help="Override the location of the pinned local CLIP model")
    parser.add_argument("--threads", type=int, default=2, choices=range(1, 9))
    args = parser.parse_args()
    if args.output != "-" and os.path.lexists(args.output):
        parser.error("Choose a new output file")
    samples, manifest_hash = load_rows(args.manifest)
    warnings.simplefilter("error", Image.DecompressionBombWarning)
    ort.disable_telemetry_events()
    options = ort.SessionOptions()
    options.intra_op_num_threads = args.threads
    options.inter_op_num_threads = 1
    options.enable_cpu_mem_arena = False
    options.add_session_config_entry("session.intra_op.allow_spinning", "0")
    sessions, hashes = {}, {}
    for key, model in android["MODELS"].items():
        file = getattr(args, key) or android["MODEL_DIR"] / model.name
        with file.open("rb") as stream:
            android["verify_model"](stream, model)
        hashes[key] = model.sha256
        sessions[key] = ort.InferenceSession(str(file), options, providers=["CPUExecutionProvider"])
    rows = []
    for i, (file, digest, truth) in enumerate(samples, 1):
        rows.append({**truth, "descriptor": extract(file, digest, sessions)})
        if i % 100 == 0 or i == len(samples):
            print(f"Encoded {i}/{len(samples)}", file=sys.stderr, flush=True)
    data = {
        "format": FORMAT, "manifestSha256": manifest_hash, "modelSha256": hashes,
        "runtime": {"numpy": np.__version__, "onnxruntime": ort.__version__,
                    "pillow": pillow_version, "threads": args.threads},
        "rows": rows,
    }
    payload = json.dumps(data, allow_nan=False, separators=(",", ":")) + "\n"
    if args.output == "-":
        sys.stdout.write(payload)
    else:
        with open(args.output, "x", encoding="utf-8", newline="\n") as output:
            output.write(payload)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, RuntimeError, Image.DecompressionBombError,
            Image.DecompressionBombWarning) as error:
        if isinstance(error, ValueError):
            raise SystemExit(f"Extraction failed: {error}") from None
        raise SystemExit(f"Extraction failed ({type(error).__name__}). Check local files and model assets.") from None
