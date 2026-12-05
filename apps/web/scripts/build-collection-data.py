"""Build the static catalogue data for /collection and /punk/[id].

Offline and deterministic. Run from anywhere:

    python -I apps/web/scripts/build-collection-data.py

Writes apps/web/public/collection/:
  catalogue.json      token layers + types and the trait vocabulary (names as RendererV2 emits them)
  atlas-24.png        all 10,000 punks on amber, 100 x 100 at 24 px (row = (id - 10000) // 100)
  atlas-12.webp       the same map box-downsampled to 12 px per punk, for the overview level
  layers/*.png        the 199 isolated layers, unchanged
  provenance/NN.json  legacy-contract transfers per token, sharded by map row (NN = row)
"""

from __future__ import annotations

import hashlib
import json
import shutil
from collections import Counter, defaultdict
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[3]
WEB = ROOT / "apps" / "web"
OUT = WEB / "public" / "collection"

TOKEN_MIN = 10_000
TOKEN_COUNT = 10_000
GRID = 100
AMBER = (0xFF, 0xBF, 0x00, 0xFF)

# Mirrors RendererV2: category ids from the trait metadata blob, and the type nibble.
CATEGORY_BY_ID = {
    0: "Blemish",
    1: "Ear",
    2: "Eyes",
    3: "Facial Hair",
    4: "Hair",
    5: "Mouth",
    6: "Mouth Prop",
    7: "Neck Accessory",
    8: "Nose",
}
CAT_BASE = 0xFF
CAT_MOUTH_IMPLICIT = 0xFE
TYPES = ["Female", "Male", "Non-Binary", "Zombie", "Ape", "Alien"]
SKIN_BY_BASE = {
    "albino": "Albino",
    "light": "Light",
    "medium": "Medium",
    "dark": "Dark",
    "zombie": "Zombie",
    "ape": "Ape",
    "alien": "Alien",
}
SKINS = ["Albino", "Light", "Medium", "Dark", "Zombie", "Ape", "Alien"]
# Display order for the filter column and the attributes table.
CATEGORY_ORDER = ["Hair", "Eyes", "Facial Hair", "Mouth", "Mouth Prop", "Blemish", "Neck Accessory", "Ear", "Nose"]

NULL = "0x0000000000000000000000000000000000000000"
TREASURY_SAFE = "0x6df748fd1d9154ffaea6f2f59d369ccacc1c9f2c"


def read_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path: Path, value) -> None:
    path.write_text(json.dumps(value, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")


def slug(text: str) -> str:
    return "".join(ch if ch.isalnum() else "-" for ch in text.lower()).strip("-").replace("--", "-")


def onchain_trait_metadata() -> list[tuple[int, str]]:
    """(category id, display name) per trait index, read from the deployed art blob."""
    blob = (ROOT / "deployment-data" / "v2" / "direct_art.bin").read_bytes()
    offset = int.from_bytes(blob[4:6], "little")
    meta = blob[offset:]
    assert meta == (ROOT / "deployment-data" / "trait_metadata.bin").read_bytes(), "art blob metadata drifted"
    out = []
    for index in range(199):
        category = meta[index * 3]
        name_at = meta[index * 3 + 1] | (meta[index * 3 + 2] << 8)
        length = meta[name_at]
        out.append((category, meta[name_at + 1 : name_at + 1 + length].decode("utf-8")))
    return out


def live_descriptor() -> tuple[list[list[int]], list[int]]:
    records = (ROOT / "deployment-data" / "descriptor.bin").read_bytes()
    type_data = (ROOT / "deployment-data" / "type_lookup.bin").read_bytes()
    layers, types = [], []
    for token in range(TOKEN_COUNT):
        record = records[token * 10 : token * 10 + 10]
        layers.append(list(record[1 : 1 + record[0]]))
        packed = type_data[token // 2]
        types.append(packed >> 4 if token % 2 == 0 else packed & 0x0F)
    return layers, types


def build_catalogue():
    order = [entry["filename"] for entry in read_json(ROOT / "deployment-data" / "trait-order.json")["traits"]]
    index_of = {filename: index for index, filename in enumerate(order)}
    meta = onchain_trait_metadata()
    categories = read_json(ROOT / ".context" / "data" / "trait-categories.json")["layerToCategory"]

    token_traits = read_json(ROOT / ".context" / "data" / "token-traits.json")["tokens"]
    token_layers = [[index_of[name] for name in token_traits[str(TOKEN_MIN + t)]] for t in range(TOKEN_COUNT)]
    descriptor_layers, types = live_descriptor()
    assert token_layers == descriptor_layers, "token-traits.json disagrees with deployment-data/descriptor.bin"

    attributes: list[dict] = []
    attribute_of: dict[tuple[str, str], int] = {}
    layers = []
    for index, filename in enumerate(order):
        category_id, name = meta[index]
        prefix, base_name = filename.removesuffix(".png").split("-", 1)
        if category_id == CAT_BASE:
            assert categories[filename] == "Base"
            layers.append({"file": filename, "role": "base", "skin": SKINS.index(SKIN_BY_BASE[base_name]), "sex": prefix})
            continue
        if category_id == CAT_MOUTH_IMPLICIT:
            assert categories[filename] == "Mouth (Implicit)"
            layers.append({"file": filename, "role": "implicit"})
            continue
        category = CATEGORY_BY_ID[category_id]
        assert categories[filename] == category, (filename, categories[filename], category)
        key = (category, name)
        if key not in attribute_of:
            attribute_of[key] = len(attributes)
            attributes.append({"name": name, "category": CATEGORY_ORDER.index(category), "slug": slug(name), "layers": []})
        attributes[attribute_of[key]]["layers"].append(index)
        layers.append({"file": filename, "role": "attribute", "attribute": attribute_of[key]})

    # Each token carries at most one attribute per category, so a category is a
    # single-valued dimension the client can filter on.
    for t, indices in enumerate(token_layers):
        assert layers[indices[0]]["role"] == "base", TOKEN_MIN + t
        seen = [attributes[layers[i]["attribute"]]["category"] for i in indices if layers[i]["role"] == "attribute"]
        assert len(seen) == len(set(seen)), TOKEN_MIN + t

    for category in range(len(CATEGORY_ORDER)):
        slugs = [a["slug"] for a in attributes if a["category"] == category]
        assert len(slugs) == len(set(slugs)), CATEGORY_ORDER[category]

    sources = {
        name: hashlib.sha256((ROOT / name).read_bytes()).hexdigest()
        for name in [
            ".context/data/token-traits.json",
            "deployment-data/trait-order.json",
            "deployment-data/descriptor.bin",
            "deployment-data/type_lookup.bin",
            "deployment-data/v2/direct_art.bin",
        ]
    }
    return {
        "sources": sources,
        "types": TYPES,
        "skins": SKINS,
        "categories": CATEGORY_ORDER,
        "layers": layers,
        "attributes": attributes,
        "tokens": {"type": types, "layers": token_layers},
    }, order


def build_atlases() -> None:
    atlas = Image.new("RGBA", (GRID * 24, GRID * 24), AMBER)
    ground = Image.new("RGBA", (24, 24), AMBER)
    for t in range(TOKEN_COUNT):
        art = Image.open(ROOT / "compositions" / f"punk{TOKEN_MIN + t}.png").convert("RGBA")
        assert art.size == (24, 24)
        atlas.paste(Image.alpha_composite(ground, art), ((t % GRID) * 24, (t // GRID) * 24))
    rgb = atlas.convert("RGB")
    colours = rgb.getcolors(maxcolors=256)
    assert colours is not None, "atlas has more than 256 colours; palette PNG would be lossy"
    rgb.quantize(colors=len(colours), method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).save(
        OUT / "atlas-24.png", optimize=True
    )
    assert list(Image.open(OUT / "atlas-24.png").convert("RGB").getdata()) == list(rgb.getdata()), "atlas-24 not lossless"
    # The box filter averages each 2x2 block into thousands of new colours, so a
    # palette PNG would be lossy; lossless WebP is exact and a quarter smaller.
    rgb.resize((GRID * 12, GRID * 12), Image.Resampling.BOX).save(OUT / "atlas-12.webp", lossless=True, method=6)


def copy_layers(order: list[str]) -> None:
    target = OUT / "layers"
    if target.exists():
        shutil.rmtree(target)
    target.mkdir(parents=True)
    for filename in order:
        shutil.copyfile(ROOT / "layers" / filename, target / filename)


def build_provenance() -> dict:
    raw = ROOT / ".context" / "data" / "rewards" / "raw"
    cursor = read_json(raw / "cursor.json")
    timestamps = read_json(raw / "block-timestamps.json")
    labels = {a: v["label"] for a, v in read_json(ROOT / ".context" / "data" / "rewards" / "config" / "known-addresses.json")["addresses"].items()}
    labels[TREASURY_SAFE] = "ExpansionDAO treasury Safe"

    by_token: dict[int, list] = defaultdict(list)
    with (raw / "transfers.jsonl").open(encoding="utf-8") as handle:
        for line in handle:
            row = json.loads(line)
            by_token[row["tokenId"]].append(row)

    target = OUT / "provenance"
    if target.exists():
        shutil.rmtree(target)
    target.mkdir(parents=True)

    for shard in range(GRID):
        addresses: list[str] = []
        address_index: dict[str, int] = {}

        def ref(address: str) -> int:
            address = address.lower()
            if address not in address_index:
                address_index[address] = len(addresses)
                addresses.append(address)
            return address_index[address]

        tokens = {}
        for t in range(shard * GRID, shard * GRID + GRID):
            rows = sorted(by_token.get(TOKEN_MIN + t, []), key=lambda r: (r["blockNumber"], r["logIndex"]))
            for prev, cur in zip(rows, rows[1:]):
                assert prev["to"].lower() == cur["from"].lower(), (TOKEN_MIN + t, prev, cur)
            if rows:
                assert rows[0]["from"] == NULL, TOKEN_MIN + t
            tokens[str(TOKEN_MIN + t)] = [
                [r["blockNumber"], timestamps[str(r["blockNumber"])], r["txHash"], ref(r["from"]), ref(r["to"])] for r in rows
            ]
        write_json(
            target / f"{shard:02d}.json",
            {
                "contract": "0x0d0167a823c6619d430b1a96ad85b888bcf97c37",
                "asOfBlock": cursor["snapshot_block"],
                "asOfTime": cursor["snapshot_timestamp"],
                "addresses": addresses,
                "labels": {a: labels[a] for a in addresses if a in labels and a != NULL},
                "tokens": tokens,
            },
        )
    return {"asOfBlock": cursor["snapshot_block"], "transfers": sum(len(v) for v in by_token.values())}


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    catalogue, order = build_catalogue()
    catalogue["provenance"] = build_provenance()
    write_json(OUT / "catalogue.json", catalogue)
    copy_layers(order)
    build_atlases()

    counts = Counter(catalogue["types"][t] for t in catalogue["tokens"]["type"])
    print("types", dict(counts))
    print("attributes", len(catalogue["attributes"]))
    for path in sorted(OUT.rglob("*")):
        if path.is_file() and path.parent == OUT:
            print(f"{path.relative_to(OUT)}  {path.stat().st_size:,} bytes")
    for folder in ["layers", "provenance"]:
        files = list((OUT / folder).iterdir())
        print(f"{folder}/  {len(files)} files, {sum(f.stat().st_size for f in files):,} bytes")


if __name__ == "__main__":
    main()
