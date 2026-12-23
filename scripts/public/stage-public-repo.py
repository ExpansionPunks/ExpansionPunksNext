"""Assemble the public ExpansionPunksNext tree from this private repo, then check it.

    python -I scripts/public/stage-public-repo.py [--out DIR] [--include-gated] [--no-npm | --lock-source DIR]
    python -I scripts/public/stage-public-repo.py --publish PATH [--commit]

The allowlist is scripts/public/public-manifest.json. Public paths equal private
paths unless an entry names another source. Text files are written with LF line
endings, which is what git stores and what .gitattributes checks out.

Staging writes DIR/tree and DIR/stage-report.{txt,json}, and never touches the
private repo. --publish mirrors DIR/tree into an existing clone of the public repo,
keeping .git, node_modules, .next, and lib/. --commit then stages everything, adds
the submodule pins, and commits. It never pushes.

Exit codes: 0 clean, 1 findings to review, 2 a secret or a missing required path.
"""

from __future__ import annotations

import argparse
import fnmatch
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from dataclasses import dataclass, field
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
TEMPLATES = HERE / "templates"
DEFAULT_OUT = Path(tempfile.gettempdir()) / "xpunks-public-staging"

BINARY_EXT = {".png", ".bin", ".deflate", ".ico", ".woff", ".woff2", ".jpg", ".jpeg", ".gif", ".webp", ".pdf", ".zip"}
ALWAYS_SKIP = ["**/__pycache__/*", "**/*.pyc", "**/.DS_Store", "**/Thumbs.db", "**/desktop.ini"]
PRESERVE_ON_PUBLISH = [".git", "node_modules", "apps/web/node_modules", "apps/web/.next", "lib"]

# Mentions of these in published text point at files the public cannot see.
PRIVATE_PREFIXES = [
    ".context/findings", ".context/decisions", ".audit/", "marketing/", "research/", "articles/",
    "docs/superpowers", "docs/plans", "docs/HANDOVER", "docs/safe-signer-session",
    "C:\\Projects", "C:/Projects", "C:\\Users", "C:/Users",
]

SECRET_PATTERNS = [
    ("RPC URL with key", re.compile(r"(?i)(alchemy\.com/v2/|infura\.io/v3/|quiknode\.pro/)[A-Za-z0-9_-]{16,}")),
    ("assigned private key", re.compile(r"(?i)\b[A-Z0-9_]*(PRIVATE_KEY|MNEMONIC|SEED)\b\s*[=:]\s*['\"]?(0x)?[0-9a-f]{64}\b")),
    ("PEM private key", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
    ("Etherscan API key", re.compile(r"(?i)api[_-]?key['\"]?\s*[=:]\s*['\"]?[A-Z0-9]{34}\b")),
]
# Anvil's default dev keys are public and fund nothing on a real chain.
ANVIL_KEYS = {
    "ac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
    "59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
    "5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
}
HEX64 = re.compile(r"(?i)\b(?:0x)?([0-9a-f]{64})\b")
EMAIL = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
EMAIL_OK = {"noreply@anthropic.com"}
ENV_SECRETS = ["MAINNET_RPC_URL", "SEPOLIA_RPC_URL", "ETHERSCAN_API_KEY", "INFURA_RPC", "ALCHEMY_RPC"]
# These two files name private paths on purpose.
MENTION_SCAN_SKIP = {"scripts/public/stage-public-repo.py", "scripts/public/public-manifest.json"}
MD_LINK = re.compile(r"\]\(([^)\s]+)\)")

REWARD_HASHED = {
    "rubric": "docs/rewards/participation-rubric-v1.json",
    "exclusions": "docs/rewards/exclusions-v1.json",
    "knownAddresses": ".context/data/rewards/config/known-addresses.json",
    "transfers": ".context/data/rewards/raw/transfers.jsonl",
    "votes": ".context/data/rewards/snapshot/votes.jsonl",
    "proposals": ".context/data/rewards/snapshot/proposals.json",
    "scores": ".context/data/rewards/output/scores.json",
    "allocations": ".context/data/rewards/output/allocations.json",
    "merkle": ".context/data/rewards/output/merkle.json",
}


@dataclass
class Entry:
    path: str
    group: str
    status: str
    purpose: str
    kind: str = "file"
    source: str | None = None
    gated: str | None = None
    regen: str | None = None
    patterns: list[str] = field(default_factory=list)
    exclude: list[str] = field(default_factory=list)
    keep: list[str] = field(default_factory=list)
    warn_if_present: list[str] = field(default_factory=list)

    @classmethod
    def parse(cls, raw: dict) -> "Entry":
        return cls(path=raw["path"], group=raw["group"], status=raw["status"], purpose=raw["purpose"],
                   kind=raw.get("kind", "file"), source=raw.get("from"), gated=raw.get("gated"),
                   regen=raw.get("regen"), patterns=raw.get("patterns", []), exclude=raw.get("exclude", []),
                   keep=raw.get("keep", []), warn_if_present=raw.get("warn_if_present", []))

    @property
    def private_path(self) -> str:
        return self.source or self.path


@dataclass
class Report:
    staged: dict[str, str] = field(default_factory=dict)
    missing: list[dict] = field(default_factory=list)
    gated: list[dict] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    secrets: list[str] = field(default_factory=list)
    review: list[str] = field(default_factory=list)
    checks: list[tuple[bool, str]] = field(default_factory=list)
    submodules: list[dict] = field(default_factory=list)

    def check(self, ok: bool, text: str):
        self.checks.append((ok, text))


def posix(p: Path) -> str:
    return p.as_posix()


def matches(rel: str, globs: list[str]) -> bool:
    for g in globs:
        if rel == g or rel.startswith(g.rstrip("/") + "/") or fnmatch.fnmatch(rel, g):
            return True
    return False


def git_ignored(paths: list[str]) -> set[str]:
    if not paths:
        return set()
    out = subprocess.run(["git", "-C", str(ROOT), "check-ignore", "--stdin"], input="\n".join(paths),
                         capture_output=True, text=True)
    return {line.strip() for line in out.stdout.splitlines() if line.strip()}


def is_binary(path: Path, data: bytes) -> bool:
    return path.suffix.lower() in BINARY_EXT or b"\0" in data[:8000]


def resolve(entry: Entry) -> list[tuple[str, str]]:
    """Return (public_rel, private_rel) pairs for one entry."""
    if entry.kind == "glob":
        found = sorted({posix(p.relative_to(ROOT)) for pat in entry.patterns for p in ROOT.glob(pat) if p.is_file()})
        return [(rel, rel) for rel in found]
    src = ROOT / entry.private_path
    if entry.kind == "file":
        return [(entry.path, entry.private_path)] if src.is_file() else []
    if not src.is_dir():
        return []
    pairs = []
    for p in sorted(src.rglob("*")):
        if not p.is_file():
            continue
        rel = posix(p.relative_to(ROOT))
        if matches(rel, ALWAYS_SKIP) or (matches(rel, entry.exclude) and not matches(rel, entry.keep)):
            continue
        pairs.append((entry.path + rel[len(entry.private_path):], rel))
    ignored = git_ignored([priv for _, priv in pairs if not matches(priv, entry.keep)])
    return [(pub, priv) for pub, priv in pairs if priv not in ignored]


def write(dest: Path, data: bytes, normalize: bool):
    dest.parent.mkdir(parents=True, exist_ok=True)
    if normalize and not is_binary(dest, data):
        data = data.replace(b"\r\n", b"\n")
    dest.write_bytes(data)


def stage(entries: list[Entry], tree: Path, include_gated: bool, report: Report):
    for e in entries:
        if e.gated and not include_gated:
            report.gated.append({"path": e.path, "reason": e.gated})
            continue
        if e.kind in ("gitmodules", "npm-lock"):
            continue
        if e.private_path.startswith("template:"):
            name = e.private_path.split(":", 1)[1]
            write(tree / e.path, (TEMPLATES / name).read_bytes(), True)
            report.staged[e.path] = e.private_path
            continue
        pairs = resolve(e)
        if not pairs:
            report.missing.append({"path": e.path, "status": e.status, "purpose": e.purpose})
            continue
        for pub, priv in pairs:
            write(tree / pub, (ROOT / priv).read_bytes(), True)
            report.staged[pub] = priv
        for stale in e.warn_if_present:
            if (ROOT / stale).exists():
                report.warnings.append(f"{stale} is still present and was staged; the end state removes it")


def lib_pins() -> list[dict]:
    lock = json.loads((ROOT / "foundry.lock").read_text(encoding="utf-8"))
    pins = []
    for key, entry in sorted(lock.items()):
        lib = key.replace("\\", "/")
        rev = entry.get("tag", entry).get("rev") or entry.get("rev")
        git = lambda *a: subprocess.run(["git", "-C", str(ROOT / lib), *a], capture_output=True, text=True).stdout.strip()
        pins.append({"path": lib, "url": git("remote", "get-url", "origin").removesuffix(".git"),
                     "head": git("rev-parse", "HEAD"), "lock": rev,
                     "tag": entry.get("tag", {}).get("name")})
    return pins


def stage_gitmodules(tree: Path, report: Report):
    pins = lib_pins()
    report.submodules = pins
    body = "".join(f'[submodule "{p["path"]}"]\n\tpath = {p["path"]}\n\turl = {p["url"]}\n' for p in pins)
    write(tree / ".gitmodules", body.encode(), True)
    report.staged[".gitmodules"] = "generated from lib/*"
    for p in pins:
        same = p["head"] == p["lock"]
        report.check(same, f"{p['path']}: lib/ at {p['head'][:12]}, foundry.lock pins {p['lock'][:12]}"
                     + ("" if same else " (gitlink uses lib/ HEAD; reconcile before publishing)"))


def stage_npm_locks(entries: list[Entry], tree: Path, report: Report, run_npm: bool, lock_source: Path | None):
    npm = shutil.which("npm")
    for e in (x for x in entries if x.kind == "npm-lock"):
        cwd = tree / e.private_path
        if not run_npm or not npm or not (cwd / "package.json").exists():
            reason = "skipped (--no-npm)" if not run_npm else "npm not found" if not npm else "no package.json"
            report.missing.append({"path": e.path, "status": e.status, "purpose": f"{e.purpose}; {reason}"})
            continue
        args = ["install", "--package-lock-only"]
        if lock_source:
            # A public checkout has two standalone locks. The private workspace lock
            # has a different layout and cannot be substituted for either of them.
            source = lock_source / e.path
            package = source.with_name("package.json")
            if not source.is_file() or not package.is_file() or (
                json.loads(package.read_text(encoding="utf-8")) != json.loads((cwd / "package.json").read_text(encoding="utf-8"))
            ):
                report.missing.append({"path": e.path, "status": e.status,
                                       "purpose": "lock source missing or package.json differs"})
                continue
            write(tree / e.path, source.read_bytes(), True)
            args = ["ci", "--offline", "--dry-run"]
        out = subprocess.run([npm, *args, "--ignore-scripts", "--no-audit", "--no-fund"],
                             cwd=cwd, capture_output=True, text=True, timeout=600)
        if out.returncode or not (tree / e.path).exists():
            report.missing.append({"path": e.path, "status": e.status,
                                   "purpose": f"{e.purpose}; npm failed: {out.stderr.strip()[-200:]}"})
            continue
        write(tree / e.path, (tree / e.path).read_bytes(), True)
        report.staged[e.path] = "validated public lock" if lock_source else "generated by npm"


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def check_commitments(tree: Path, report: Report):
    manifest_path = tree / ".context/data/rewards/manifest.json"
    if manifest_path.exists():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        for key, rel in REWARD_HASHED.items():
            want = (manifest.get("hashes", {}).get(key) or "").removeprefix("sha256:")
            if not (tree / rel).exists():
                report.check(False, f"rewards manifest {key}: {rel} not staged")
                continue
            got = sha256(tree / rel)
            report.check(got == want, f"rewards manifest {key} sha256 {'matches' if got == want else 'DIFFERS for'} {rel}")
        merkle_path = tree / REWARD_HASHED["merkle"]
        if merkle_path.exists():
            merkle = json.loads(merkle_path.read_text(encoding="utf-8"))
            total = sum(int(leaf["amountWei"]) for leaf in merkle["leaves"])
            report.check(merkle["root"] == manifest.get("merkleRoot"), "merkle.json root equals rewards manifest merkleRoot")
            report.check(len(merkle["leaves"]) == merkle["leafCount"] == manifest.get("merkleLeafCount"),
                         f"merkle.json has {len(merkle['leaves'])} leaves, as both files state")
            report.check(str(total) == merkle["poolWei"] == manifest.get("poolWei"),
                         f"merkle.json leaves sum to {total} wei, the stated pool")
    art_path = tree / "deployment-data/v2/manifest.json"
    if art_path.exists():
        art = json.loads(art_path.read_text(encoding="utf-8"))["candidate"]["sha256"]
        wanted = {"deployment-data/v2/direct_art.bin": art["directArt"],
                  "deployment-data/v2/packed_descriptor.bin": art["packedDescriptor"]}
        wanted.update({f"deployment-data/v2/packed_descriptor_chunk_{i}.bin": h for i, h in enumerate(art["descriptorChunks"])})
        for rel, want in wanted.items():
            got = "0x" + sha256(tree / rel) if (tree / rel).exists() else "missing"
            report.check(got == want, f"art manifest sha256 {'matches' if got == want else 'DIFFERS for'} {rel}")


def scan_text(tree: Path, report: Report):
    env_values = [(name, os.environ[name]) for name in ENV_SECRETS if len(os.environ.get(name, "")) >= 12]
    broken_links, mentions = [], {}
    pending = {m["path"] for m in report.missing} | {g["path"] for g in report.gated}
    for rel in sorted(report.staged):
        path = tree / rel
        data = path.read_bytes()
        if is_binary(path, data):
            continue
        text = data.decode("utf-8", errors="replace")
        for label, pattern in SECRET_PATTERNS:
            for found in pattern.finditer(text):
                keys = {k.lower() for k in HEX64.findall(found.group(0))}
                if keys and keys <= ANVIL_KEYS:
                    report.review.append(f"{rel}: anvil default test key (public, harmless)")
                else:
                    report.secrets.append(f"{rel}: {label}")
        for name, value in env_values:
            if value in text:
                report.secrets.append(f"{rel}: contains the value of ${name}")
        for email in sorted(set(EMAIL.findall(text)) - EMAIL_OK):
            if not rel.endswith("package-lock.json"):
                report.review.append(f"{rel}: email address {email}")
        hits = [] if rel in MENTION_SCAN_SKIP else [p for p in PRIVATE_PREFIXES if p in text]
        if hits:
            mentions[rel] = hits
        if rel.endswith(".md") and not rel.startswith("scripts/public/templates/"):
            for target in MD_LINK.findall(text):
                if re.match(r"^(https?:|mailto:|#|<)", target):
                    continue
                file_part = target.split("#", 1)[0]
                resolved = (path.parent / file_part).resolve()
                if file_part and not resolved.exists():
                    inside = resolved.is_relative_to(tree.resolve())
                    later = inside and posix(resolved.relative_to(tree.resolve())) in pending
                    broken_links.append(f"{rel} -> {target}" + (" (published later)" if later else ""))
    for rel, hits in mentions.items():
        report.review.append(f"{rel}: mentions private path {', '.join(hits)}")
    for link in broken_links:
        report.review.append(f"broken link {link}")


def size_summary(tree: Path, report: Report) -> dict:
    by_top: dict[str, int] = {}
    largest = []
    total = 0
    for rel in report.staged:
        size = (tree / rel).stat().st_size
        total += size
        top = rel.split("/", 1)[0] if "/" in rel else "(root files)"
        by_top[top] = by_top.get(top, 0) + size
        largest.append((size, rel))
        if size > 50 * 1024 * 1024:
            report.warnings.append(f"{rel} is {size / 1e6:.1f} MB; GitHub warns above 50 MB")
    largest.sort(reverse=True)
    return {"files": len(report.staged), "bytes": total, "byTopLevel": dict(sorted(by_top.items(), key=lambda kv: -kv[1])),
            "largest": [{"path": r, "bytes": s} for s, r in largest[:8]]}


def render(report: Report, sizes: dict, out: Path) -> str:
    mb = lambda n: f"{n / 1e6:.2f} MB"
    lines = [f"Staged tree: {out / 'tree'}", f"Files: {sizes['files']}, size: {mb(sizes['bytes'])}", "", "Size by top-level path:"]
    lines += [f"  {mb(size):>10}  {top}" for top, size in sizes["byTopLevel"].items()]
    lines += ["", "Largest files:"] + [f"  {mb(x['bytes']):>10}  {x['path']}" for x in sizes["largest"]]
    for status in ("now", "expected", "post-exec"):
        items = [m for m in report.missing if m["status"] == status]
        title = {"now": "MISSING (required now)", "expected": "Missing, expected from an in-flight workstream",
                 "post-exec": "Not yet published (after an onchain event)"}[status]
        lines += ["", f"{title}: {len(items)}"] + [f"  {m['path']}  ({m['purpose']})" for m in items]
    lines += ["", f"Gated, needs owner sign-off (staged only with --include-gated): {len(report.gated)}"]
    lines += [f"  {g['path']}  ({g['reason']})" for g in report.gated]
    lines += ["", "Checks:"] + [f"  {'ok  ' if ok else 'FAIL'}  {text}" for ok, text in report.checks]
    lines += ["", f"Warnings: {len(report.warnings)}"] + [f"  {w}" for w in report.warnings]
    lines += ["", f"SECRETS: {len(report.secrets)}"] + [f"  {s}" for s in report.secrets]
    lines += ["", f"To review before publishing: {len(report.review)}"] + [f"  {r}" for r in report.review]
    return "\n".join(lines) + "\n"


def markdown_table(entries: list[Entry]) -> str:
    def source(e: Entry) -> str:
        if e.kind == "glob":
            return ", ".join(f"`{p}`" for p in e.patterns)
        if e.kind == "gitmodules":
            return "generated from `lib/*` HEADs"
        if e.kind == "npm-lock":
            return f"generated by npm in `{e.private_path}`"
        if e.private_path.startswith("template:"):
            return f"`scripts/public/templates/{e.private_path.split(':', 1)[1]}`"
        return "same path" if e.private_path == e.path else f"`{e.private_path}`"

    rows = ["| Public path | Private source | Status | Regenerate with | Purpose |", "| --- | --- | --- | --- | --- |"]
    for e in entries:
        status = e.status + (", gated" if e.gated else "")
        regen = f"`{e.regen}`" if e.regen else ""
        name = e.path if e.kind == "glob" else f"`{e.path}{'/' if e.kind == 'tree' else ''}`"
        rows.append(f"| {name} | {source(e)} | {status} | {regen} | {e.purpose} |")
    return "\n".join(rows)


def exit_code(report: Report) -> int:
    if report.secrets or any(m["status"] == "now" for m in report.missing):
        return 2
    return 1 if (report.review or report.warnings or not all(ok for ok, _ in report.checks)) else 0


def publish(tree: Path, target: Path, report: Report, commit: bool):
    if not (target / ".git").exists():
        raise SystemExit(f"{target} is not a git clone")
    staged = {rel for rel in report.staged}
    for path in sorted(target.rglob("*"), reverse=True):
        rel = posix(path.relative_to(target))
        if matches(rel, PRESERVE_ON_PUBLISH):
            continue
        if path.is_file() and rel not in staged:
            path.unlink()
        elif path.is_dir() and not any(path.iterdir()):
            path.rmdir()
    for rel in staged:
        dest = target / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(tree / rel, dest)
    git = ["git", "-C", str(target)]
    commands = [git + ["add", "-A"]]
    commands += [git + ["update-index", "--add", "--cacheinfo", f"160000,{p['head']},{p['path']}"] for p in report.submodules]
    commands += [git + ["commit", "-m", "Publish verification tree from the development repo"]]
    print(f"Mirrored {len(staged)} files into {target}.")
    if not commit:
        print("Review with `git status`, then commit with:")
        print("  " + " && ".join(" ".join(c) for c in commands))
        return
    for c in commands:
        subprocess.run(c, check=True)
    print("Committed. Nothing was pushed.")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--out", type=Path, default=DEFAULT_OUT)
    ap.add_argument("--include-gated", action="store_true")
    locks = ap.add_mutually_exclusive_group()
    locks.add_argument("--no-npm", action="store_true", help="skip generating package-lock.json files")
    locks.add_argument("--lock-source", type=Path, help="reuse matching standalone locks from a public checkout, validated by npm ci --offline --dry-run")
    ap.add_argument("--publish", type=Path, help="mirror the staged tree into this public clone")
    ap.add_argument("--commit", action="store_true", help="with --publish, commit the result (never pushes)")
    ap.add_argument("--table", action="store_true", help="print the manifest as a markdown table and exit")
    args = ap.parse_args()

    manifest = json.loads((HERE / "public-manifest.json").read_text(encoding="utf-8"))
    entries = [Entry.parse(raw) for raw in manifest["entries"]]
    if args.table:
        print(markdown_table(entries))
        return 0
    out = args.out.resolve()
    tree = out / "tree"
    if tree.exists():
        shutil.rmtree(tree)
    tree.mkdir(parents=True)

    report = Report()
    stage(entries, tree, args.include_gated, report)
    stage_gitmodules(tree, report)
    stage_npm_locks(entries, tree, report, not args.no_npm, args.lock_source)
    check_commitments(tree, report)
    scan_text(tree, report)
    sizes = size_summary(tree, report)

    text = render(report, sizes, out)
    (out / "stage-report.txt").write_text(text, encoding="utf-8")
    (out / "stage-report.json").write_text(json.dumps({
        "sizes": sizes, "missing": report.missing, "gated": report.gated, "warnings": report.warnings,
        "secrets": report.secrets, "review": report.review, "submodules": report.submodules,
        "checks": [{"ok": ok, "text": t} for ok, t in report.checks], "files": report.staged,
    }, indent=2) + "\n", encoding="utf-8")
    sys.stdout.write(text)

    code = exit_code(report)
    if args.publish:
        if code == 2:
            raise SystemExit("Refusing to publish: a secret or a required path is missing. See the report.")
        publish(tree, args.publish.resolve(), report, args.commit)
    return code


if __name__ == "__main__":
    sys.exit(main())
