"""Re-derive the V1 art fixtures from the layer PNGs and compare with the committed copies.

generate_v2_data.py proves the V2 payloads derive from deployment-data/. This script
proves deployment-data/ itself derives from layers/*.png, the trait categories, and
the per-token layer lists. It also checks those layer lists against the creators'
original generation commands in metadata.csv.

The V1 encoders hardcode an absolute repo path, so this script imports them and
points their directory globals at --root and a scratch directory. Nothing under
--root is written.

    python -I scripts/public/check_layer_fixtures.py
"""

from __future__ import annotations

import argparse
import contextlib
import csv
import importlib.util
import io
import json
import os
import sys
import tempfile
import zlib
from pathlib import Path


class UnclosableBytes(io.BytesIO):
    def close(self):
        pass


def load_module(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def read_json(path: Path):
    with open(path, encoding="utf-8-sig") as f:
        return json.load(f)


def inflate_traits(blob: bytes) -> list[bytes]:
    raw = zlib.decompress(blob, wbits=-15)
    count = int.from_bytes(raw[0:2], "little")
    lengths = [int.from_bytes(raw[2 + 2 * i:4 + 2 * i], "little") for i in range(count)]
    offset = 2 + 2 * count
    traits = []
    for n in lengths:
        traits.append(raw[offset:offset + n])
        offset += n
    return traits


def csv_layers(metadata_csv: Path) -> dict[str, list[str]]:
    layers = {}
    with open(metadata_csv, encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f, delimiter=";"):
            words = row["Generation Script"].split()
            start = words.index("convert") + 1
            end = words.index("-background")
            layers[row["Punk#"]] = words[start:end]
    return layers


def main() -> int:
    here = Path(__file__).resolve()
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--root", type=Path, default=here.parents[2])
    args = ap.parse_args()

    root = args.root.resolve()
    layers_dir = root / "layers"
    source_dir = root / ".context" / "data"
    committed = root / "deployment-data"
    scripts = root / "scripts"

    real_stdout = sys.stdout
    results: list[tuple[str, bool, str]] = []

    def check(name: str, ok: bool, detail: str = ""):
        results.append((name, ok, detail))

    with tempfile.TemporaryDirectory(prefix="xpunks-fixtures-") as tmp:
        out = Path(tmp)
        # The encoders rewrap sys.stdout.buffer at import. A discarded wrapper closes
        # its buffer when collected, so the sink's buffer must survive close().
        quiet = io.TextIOWrapper(UnclosableBytes(), encoding="utf-8")
        with contextlib.redirect_stdout(quiet):
            encode_traits = load_module("encode_traits", scripts / "encode_traits.py")
            encode_traits.LAYERS_DIR = str(layers_dir)
            encode_traits.DATA_DIR = str(source_dir)
            encode_traits.DEPLOY_DIR = str(out)
            saved_argv = sys.argv
            sys.argv = ["encode_traits.py", "--verify"]
            try:
                encode_traits.main()
            finally:
                sys.argv = saved_argv

            encode_descriptor = load_module("encode_descriptor", scripts / "encode_descriptor.py")
            encode_descriptor.DATA_DIR = str(source_dir)
            encode_descriptor.DEPLOY_DIR = str(out)
            encode_descriptor.main()

            generate_metadata = load_module("generate_metadata", scripts / "generate_metadata.py")

            def load_json(relpath: str):
                if relpath == "deployment-data/trait-order.json":
                    return read_json(out / "trait-order.json")
                return read_json(root / relpath)

            generate_metadata.load_json = load_json
            type_lookup = bytes(generate_metadata.build_type_lookup())
            names = generate_metadata.build_display_name_map()
            trait_metadata = bytes(generate_metadata.build_trait_metadata(names))
        sys.stdout = real_stdout

        def same_bytes(name: str, fresh: bytes):
            old = (committed / name).read_bytes()
            check(name, fresh == old, f"{len(fresh)} bytes regenerated, {len(old)} committed")

        same_bytes("palette.bin", (out / "palette.bin").read_bytes())
        same_bytes("descriptor.bin", (out / "descriptor.bin").read_bytes())
        same_bytes("type_lookup.bin", type_lookup)
        same_bytes("trait_metadata.bin", trait_metadata)

        fresh_order = [t["filename"] for t in read_json(out / "trait-order.json")["traits"]]
        old_order = [t["filename"] for t in read_json(committed / "trait-order.json")["traits"]]
        check("trait-order.json", fresh_order == old_order, f"{len(fresh_order)} traits")

        check("trait-names.json",
              read_json(out / "trait-names.json")["traits"] == read_json(committed / "trait-names.json")["traits"])

        fresh_batches = {b["category"]: b["traits"] for b in read_json(out / "batch-metadata.json")["batches"]}
        old_batches = {b["category"]: b["traits"] for b in read_json(committed / "batch-metadata.json")["batches"]}
        check("batch-metadata.json trait lists", fresh_batches == old_batches, f"{len(fresh_batches)} batches")

        identical_streams = 0
        batch_files = sorted(p.name for p in committed.glob("batch_*.deflate"))
        for name in batch_files:
            fresh_blob = (out / name).read_bytes()
            old_blob = (committed / name).read_bytes()
            identical_streams += fresh_blob == old_blob
            check(f"{name} (decompressed RLE)", inflate_traits(fresh_blob) == inflate_traits(old_blob))
        check("batch_*.deflate count", len(batch_files) == len(list(out.glob("batch_*.deflate"))),
              f"{len(batch_files)} committed")

    token_traits = read_json(source_dir / "token-traits.json")["tokens"]
    from_csv = csv_layers(root / "metadata.csv")
    differing = sorted(t for t in from_csv if from_csv[t] != token_traits.get(t))
    order_only = [t for t in differing if sorted(from_csv[t]) == sorted(token_traits.get(t, []))]
    check("token-traits.json matches metadata.csv generation commands", not differing,
          f"{len(from_csv)} punks, {len(differing)} differ"
          + (f" ({len(order_only)} by layer order only): {', '.join(differing[:10])}" if differing else ""))

    width = max(len(name) for name, _, _ in results)
    for name, ok, detail in results:
        print(f"{'ok  ' if ok else 'FAIL'}  {name.ljust(width)}  {detail}")
    failed = sum(1 for _, ok, _ in results if not ok)
    print(f"\n{len(results) - failed}/{len(results)} checks passed."
          f" DEFLATE streams byte-identical: {identical_streams}/{len(batch_files)}"
          " (zlib-version dependent; nothing onchain reads them).")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
