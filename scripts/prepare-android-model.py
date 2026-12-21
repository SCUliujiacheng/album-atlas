"""Prepare the pinned Android vision encoders at build time for offline use."""
import argparse
import hashlib
import os
from http.client import HTTPException
from pathlib import Path
from tempfile import NamedTemporaryFile
from time import sleep
from typing import NamedTuple
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, build_opener


class Model(NamedTuple):
    name: str
    repository: str
    revision: str
    asset: str
    size: int
    sha256: str

    @property
    def url(self):
        return f"https://huggingface.co/{self.repository}/resolve/{self.revision}/onnx/{self.asset}"


MODELS = {
    "clip": Model(
        "vision_model_quantized.onnx", "Xenova/clip-vit-base-patch32",
        "6ef1ebc8b0766a7a8d11b146462c99cdf74dd22d", "vision_model_quantized.onnx", 89_117_001,
        "583fd1110a514667812fee7d684952aaf82a99b959760c8d7dca7e0ab9839299",
    ),
    "dino": Model(
        "dinov2-small.onnx", "Xenova/dinov2-small",
        "c2bb04a51fab207c420665f1946016107bffc701", "model_quantized.onnx", 24_451_943,
        "3afdc8bc63b50558d6e5770f5b799bb82455c2311183a2de43803f343a29d917",
    ),
}
MODEL_DIR = Path(__file__).resolve().parents[1] / "android" / "model"
ATTEMPTS = 3


class SecureRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if urlsplit(newurl).scheme != "https":
            raise ValueError("Refusing a non-HTTPS model redirect")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def verify_model(stream, model, output=None):
    """Verify a local file, network response or ZIP member with bounded memory."""
    digest = hashlib.sha256()
    size = 0
    while chunk := stream.read(1024 * 1024):
        size += len(chunk)
        if size > model.size:
            raise ValueError(f"{model.name} exceeds {model.size} bytes")
        digest.update(chunk)
        if output is not None:
            output.write(chunk)
    if size != model.size or digest.hexdigest() != model.sha256:
        raise ValueError(f"Invalid {model.name} ({size} bytes, SHA-256 {digest.hexdigest()})")


def install(stream, model, target):
    # The temporary file must be in the destination directory for atomic replace.
    tmp = NamedTemporaryFile(dir=target.parent, prefix=f".{target.name}.", suffix=".part", delete=False)
    staging = Path(tmp.name)
    try:
        with tmp as output:
            verify_model(stream, model, output)
            output.flush()
            os.fsync(output.fileno())
        staging.replace(target)
    finally:
        staging.unlink(missing_ok=True)


def prepare(model, source, target, offline=False):
    if target.is_symlink():
        raise ValueError("Refusing to replace a model symlink")
    if target.exists():
        with target.open("rb") as existing:
            try:
                verify_model(existing, model)
                return "Reused"
            except ValueError:
                pass  # Keep the current file until a replacement has been verified.
    if offline and source is None:
        raise ValueError(f"Offline mode requires a local file for {model.name}")
    target.parent.mkdir(parents=True, exist_ok=True)
    if source is not None:
        with source.open("rb") as stream:
            install(stream, model, target)
        return "Copied"

    opener = build_opener(SecureRedirect())
    for attempt in range(1, ATTEMPTS + 1):
        try:
            with opener.open(model.url, timeout=45) as response:
                install(response, model, target)
            return "Downloaded"
        except (OSError, HTTPException, ValueError) as error:
            permanent = isinstance(error, HTTPError) and error.code < 500 and error.code not in (408, 429)
            if permanent or attempt == ATTEMPTS:
                raise
            print(f"Attempt {attempt} failed ({type(error).__name__}), retrying...")
            sleep(2 ** attempt)


def main():
    parser = argparse.ArgumentParser(description=__doc__, epilog="Either local source flag disables all downloads.")
    parser.add_argument("--source", type=Path, help="Local CLIP vision_model_quantized.onnx")
    parser.add_argument("--dino-source", type=Path, help="Local DINOv2 model_quantized.onnx")
    args = parser.parse_args()
    sources = {"clip": args.source, "dino": args.dino_source}
    for key, model in MODELS.items():
        target = MODEL_DIR / model.name
        try:
            status = prepare(model, sources[key], target, offline=any(sources.values()))
        except (OSError, HTTPException, ValueError) as error:
            raise SystemExit(f"Cannot prepare {model.name}: {error}") from None
        print(f"{status} {target} ({model.size} bytes, SHA-256 {model.sha256})")


if __name__ == "__main__":
    main()
