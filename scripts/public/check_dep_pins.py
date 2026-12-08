"""Check that foundry.lock pins the exact library sources the contracts were compiled from.

Reads the solc metadata of the deploy-set artifacts in out/, which records the
keccak256 of every source file the compiler saw. For each library file it compares
that hash with the file in lib/ and, with --fetch, with the same file at the commit
foundry.lock pins on GitHub. A public verifier who runs `forge install` gets the
lock's commits, so any difference there changes the deployed bytecode.

    python -I scripts/public/check_dep_pins.py [--fetch]

Run `forge build` first. Foundry hashes sources with LF line endings, so this
script normalizes CRLF before hashing.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
import urllib.request
from pathlib import Path

from Crypto.Hash import keccak

DEPLOY_SET = ["RewardsDistributor", "RendererV2", "PackedDescriptorV2", "ExpansionPunksOnchainV2"]


def keccak_lf(data: bytes) -> str:
    h = keccak.new(digest_bits=256)
    h.update(data.replace(b"\r\n", b"\n"))
    return "0x" + h.hexdigest()


def lib_head(path: Path) -> str | None:
    out = subprocess.run(["git", "-C", str(path), "rev-parse", "HEAD"], capture_output=True, text=True)
    return out.stdout.strip() or None


def github_repo(path: Path) -> str | None:
    out = subprocess.run(["git", "-C", str(path), "remote", "get-url", "origin"], capture_output=True, text=True)
    url = out.stdout.strip().removesuffix(".git")
    return url.split("github.com/")[-1] if "github.com/" in url else None


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[2])
    ap.add_argument("--fetch", action="store_true", help="compare against the lock-pinned files on GitHub")
    args = ap.parse_args()
    root = args.root.resolve()

    lock = json.loads((root / "foundry.lock").read_text(encoding="utf-8"))
    pins = {key.replace("\\", "/"): entry.get("tag", entry).get("rev") or entry.get("rev")
            for key, entry in lock.items()}

    problems = 0
    print("Library checkouts against foundry.lock:")
    for lib, rev in sorted(pins.items()):
        head = lib_head(root / lib)
        same = head == rev
        problems += not same
        print(f"  {'ok  ' if same else 'DIFF'}  {lib}  lock={rev[:12]}  lib/={(head or 'missing')[:12]}")

    sources: dict[str, str] = {}
    for name in DEPLOY_SET:
        artifact = root / "out" / f"{name}.sol" / f"{name}.json"
        if not artifact.exists():
            print(f"missing artifact {artifact.relative_to(root)}; run forge build first")
            return 2
        meta = json.loads(artifact.read_text(encoding="utf-8"))["metadata"]
        meta = json.loads(meta) if isinstance(meta, str) else meta
        for path, info in meta["sources"].items():
            sources[path] = info["keccak256"]

    lib_files = sorted(p for p in sources if p.startswith("lib/"))
    stale_local = lock_differs = 0
    print(f"\nLibrary sources compiled into the deploy set: {len(lib_files)}")
    for path in lib_files:
        local = root / path
        local_ok = local.exists() and keccak_lf(local.read_bytes()) == sources[path]
        stale_local += not local_ok
        verdict = "lib/ matches build" if local_ok else "lib/ DIFFERS from build (stale out/?)"
        if args.fetch:
            lib = next(l for l in pins if path.startswith(l + "/"))
            repo = github_repo(root / lib)
            url = f"https://raw.githubusercontent.com/{repo}/{pins[lib]}/{path[len(lib) + 1:]}"
            pinned_ok = keccak_lf(urllib.request.urlopen(url, timeout=30).read()) == sources[path]
            lock_differs += not pinned_ok
            verdict += ", lock matches build" if pinned_ok else ", LOCK DIFFERS from build"
        print(f"  {path}: {verdict}")

    problems += stale_local + lock_differs
    print(f"\n{stale_local} stale local files"
          + (f", {lock_differs} files where the foundry.lock commit compiles different source" if args.fetch else "")
          + ".")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
