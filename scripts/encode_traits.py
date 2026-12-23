"""Encoding pipeline for Expansion Punks onchain storage.

Steps 1.1-1.4: Palette indexing, trait pixel encoding, RLE encoding, DEFLATE compression.
Outputs deployment-ready blobs for SSTORE2 contract storage.

Usage:
    python scripts/encode_traits.py
    python scripts/encode_traits.py --verify   # also verify round-trip per-trait
"""
import json
import os
import struct
import sys
import zlib
import io
from PIL import Image

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LAYERS_DIR = os.path.join(BASE_DIR, "layers")
DATA_DIR = os.path.join(BASE_DIR, ".context", "data")
DEPLOY_DIR = os.path.join(BASE_DIR, "deployment-data")


# ============================================================================
# Step 1.1: Palette Indexing
# ============================================================================

def build_onchain_palette(layers_dir, trait_names):
    """Build onchain palette from actual layer PNGs with index 0 = transparent.

    The palette must contain the raw layer colors (including semi-transparent),
    not the post-compositing colors from compositions.

    Colors are sorted: opaque first (by frequency), then semi-transparent (by frequency).

    Returns:
        palette: list of (R, G, B, A) tuples indexed 0..N
        color_to_index: dict mapping (R, G, B, A) -> palette index
    """
    from collections import Counter

    # Count how many layers use each color (frequency = number of layers, not pixels)
    color_freq = Counter()

    for trait_name in trait_names:
        layer_path = os.path.join(layers_dir, trait_name)
        img = Image.open(layer_path).convert('RGBA')
        layer_colors = set()
        for pixel in img.getdata():
            rgba = tuple(pixel)
            if rgba[3] > 0:  # skip transparent
                layer_colors.add(rgba)
        for c in layer_colors:
            color_freq[c] += 1

    # Separate opaque and semi-transparent
    opaque = {c: f for c, f in color_freq.items() if c[3] == 255}
    semi = {c: f for c, f in color_freq.items() if 0 < c[3] < 255}

    # Index 0 = transparent
    palette = [(0, 0, 0, 0)]
    color_to_index = {(0, 0, 0, 0): 0}

    # Add opaque colors sorted by frequency (most common first)
    for color, _ in sorted(opaque.items(), key=lambda x: -x[1]):
        idx = len(palette)
        palette.append(color)
        color_to_index[color] = idx

    # Add semi-transparent colors sorted by frequency
    for color, _ in sorted(semi.items(), key=lambda x: -x[1]):
        idx = len(palette)
        palette.append(color)
        color_to_index[color] = idx

    return palette, color_to_index


def save_palette_indexed(palette, color_to_index, output_path):
    """Save the onchain palette mapping to JSON."""
    entries = []
    for idx, rgba in enumerate(palette):
        r, g, b, a = rgba
        hex_val = f"#{r:02X}{g:02X}{b:02X}"
        if a < 255 and a > 0:
            hex_val = f"#{r:02X}{g:02X}{b:02X}{a:02X}"
        elif a == 0:
            hex_val = "#00000000"
        entries.append({
            "index": idx,
            "hex": hex_val,
            "rgba": list(rgba)
        })

    output = {
        "description": "Onchain palette from layer PNGs: index 0 = transparent",
        "totalColors": len(palette),
        "colors": entries
    }

    with open(output_path, 'w', encoding='utf-8') as f:
        json.dump(output, f, indent=2)

    return output


# ============================================================================
# Step 1.2: Trait Pixel Encoding
# ============================================================================

def get_trait_order(categories_path):
    """Get deterministic trait ordering: sorted by category, then by filename within each category.

    Returns list of filenames in the order they'll be indexed (0..198).
    Excludes um-nomouth.png (unused).
    """
    with open(categories_path, 'r', encoding='utf-8') as f:
        data = json.load(f)

    # Use layerToCategory for the full list of 199 used layers
    all_layers = sorted(data['layerToCategory'].keys())
    return all_layers


def encode_trait_pixels(layer_path, color_to_index):
    """Convert a trait PNG to palette-indexed pixel data.

    Returns 576 bytes (24x24), each byte is a palette index (0-247).
    Transparent pixels map to index 0.
    """
    img = Image.open(layer_path).convert('RGBA')
    assert img.size == (24, 24), f"Expected 24x24, got {img.size}"

    pixels = list(img.getdata())
    indexed = bytearray(576)

    for i, pixel in enumerate(pixels):
        rgba = tuple(pixel)
        if rgba[3] == 0:
            # Any fully transparent pixel -> index 0
            indexed[i] = 0
        else:
            if rgba not in color_to_index:
                raise ValueError(f"Color {rgba} in {layer_path} not in palette!")
            indexed[i] = color_to_index[rgba]

    return bytes(indexed)


def verify_trait_roundtrip(indexed_pixels, palette, layer_path):
    """Verify that indexed pixels decode back to the original layer image."""
    img = Image.open(layer_path).convert('RGBA')
    original_pixels = list(img.getdata())

    for i, (idx, orig) in enumerate(zip(indexed_pixels, original_pixels)):
        decoded = palette[idx]
        orig_tuple = tuple(orig)

        # Both transparent -> match regardless of RGB
        if decoded[3] == 0 and orig_tuple[3] == 0:
            continue

        if decoded != orig_tuple:
            x, y = i % 24, i // 24
            raise ValueError(
                f"Round-trip mismatch at ({x},{y}): "
                f"decoded={decoded} vs original={orig_tuple} (index={idx})"
            )

    return True


# ============================================================================
# Step 1.3: RLE Encoding
# ============================================================================

def rle_encode(indexed_pixels):
    """Run-length encode palette-indexed pixel data.

    Scans left-to-right, top-to-bottom (row-major). Runs can span row boundaries.
    Format: sequence of (palette_index: uint8, run_length: uint8) pairs.
    Max run length = 255 (if longer, split into multiple runs).

    Returns: bytes
    """
    if len(indexed_pixels) == 0:
        return b''

    runs = []
    current_value = indexed_pixels[0]
    current_length = 1

    for i in range(1, len(indexed_pixels)):
        if indexed_pixels[i] == current_value and current_length < 255:
            current_length += 1
        else:
            runs.append((current_value, current_length))
            current_value = indexed_pixels[i]
            current_length = 1

    runs.append((current_value, current_length))

    # Encode as bytes: (value, length) pairs
    result = bytearray()
    for value, length in runs:
        result.append(value)
        result.append(length)

    return bytes(result)


def rle_decode(rle_data, expected_length=576):
    """Decode RLE data back to palette-indexed pixels."""
    result = bytearray()
    for i in range(0, len(rle_data), 2):
        value = rle_data[i]
        length = rle_data[i + 1]
        result.extend([value] * length)

    if len(result) != expected_length:
        raise ValueError(f"RLE decode produced {len(result)} pixels, expected {expected_length}")

    return bytes(result)


# ============================================================================
# Step 1.4: Batch & DEFLATE Compression
# ============================================================================

def batch_traits_by_category(trait_names, categories_path):
    """Group traits by their category for batch compression.

    Returns dict: category_name -> [trait_filename, ...]
    """
    with open(categories_path, 'r', encoding='utf-8') as f:
        data = json.load(f)

    layer_to_cat = data['layerToCategory']
    batches = {}

    for trait_name in trait_names:
        cat = layer_to_cat.get(trait_name, "Unknown")
        if cat not in batches:
            batches[cat] = []
        batches[cat].append(trait_name)

    return batches


def compress_batch(trait_rle_list, trait_names):
    """Compress a batch of RLE-encoded traits using DEFLATE.

    Batch format (before compression):
        Header:
            uint16 trait_count
            For each trait:
                uint16 rle_byte_length
        Body:
            Concatenated RLE data for each trait

    Returns: (compressed_bytes, uncompressed_size)
    """
    # Build header
    header = struct.pack('<H', len(trait_rle_list))  # trait count (uint16 LE)
    for rle_data in trait_rle_list:
        header += struct.pack('<H', len(rle_data))   # per-trait RLE length (uint16 LE)

    # Concatenate body
    body = b''.join(trait_rle_list)

    # Full uncompressed payload
    uncompressed = header + body
    uncompressed_size = len(uncompressed)

    # DEFLATE compress (raw deflate, no zlib header)
    # Use wbits=-15 for raw DEFLATE (matches inflate-sol)
    compressed = zlib.compress(uncompressed, level=9, wbits=-15)

    return compressed, uncompressed_size


def decompress_batch(compressed_data):
    """Decompress a DEFLATE batch and parse the header.

    Returns: list of RLE byte arrays (one per trait in the batch)
    """
    # Raw DEFLATE decompress
    uncompressed = zlib.decompress(compressed_data, wbits=-15)

    # Parse header
    offset = 0
    trait_count = struct.unpack_from('<H', uncompressed, offset)[0]
    offset += 2

    rle_lengths = []
    for _ in range(trait_count):
        rle_len = struct.unpack_from('<H', uncompressed, offset)[0]
        rle_lengths.append(rle_len)
        offset += 2

    # Extract RLE data for each trait
    trait_rle_list = []
    for rle_len in rle_lengths:
        rle_data = uncompressed[offset:offset + rle_len]
        assert len(rle_data) == rle_len, f"Expected {rle_len} bytes, got {len(rle_data)}"
        trait_rle_list.append(rle_data)
        offset += rle_len

    assert offset == len(uncompressed), f"Extra data: consumed {offset}/{len(uncompressed)}"

    return trait_rle_list


# ============================================================================
# Main Pipeline
# ============================================================================

def main():
    import argparse
    parser = argparse.ArgumentParser(description='Encode traits for onchain deployment')
    parser.add_argument('--verify', action='store_true', help='Verify round-trip per trait')
    args = parser.parse_args()

    os.makedirs(DEPLOY_DIR, exist_ok=True)

    categories_path = os.path.join(DATA_DIR, "trait-categories.json")

    # Get trait order first (needed for palette building)
    trait_order = get_trait_order(categories_path)

    # ---- Step 1.1: Palette Indexing ----
    print("=" * 60)
    print("Step 1.1: Building onchain palette from layer PNGs...")
    palette, color_to_index = build_onchain_palette(LAYERS_DIR, trait_order)
    opaque_count = sum(1 for c in palette if c[3] == 255)
    semi_count = sum(1 for c in palette if 0 < c[3] < 255)
    print(f"  Palette: {len(palette)} entries (1 transparent + {opaque_count} opaque + {semi_count} semi-transparent)")

    palette_indexed_path = os.path.join(DEPLOY_DIR, "palette-indexed.json")
    save_palette_indexed(palette, color_to_index, palette_indexed_path)
    print(f"  Saved: {palette_indexed_path}")

    # Save palette as raw bytes (RGBA, 4 bytes per color)
    palette_bytes = bytearray()
    for rgba in palette:
        palette_bytes.extend(rgba)
    palette_bin_path = os.path.join(DEPLOY_DIR, "palette.bin")
    with open(palette_bin_path, 'wb') as f:
        f.write(palette_bytes)
    print(f"  Palette binary: {len(palette_bytes)} bytes ({len(palette)} colors x 4)")

    # ---- Step 1.2: Trait Pixel Encoding ----
    print("\n" + "=" * 60)
    print("Step 1.2: Encoding trait pixels...")
    print(f"  {len(trait_order)} traits to encode")

    # Build trait name -> index mapping
    trait_name_to_index = {name: idx for idx, name in enumerate(trait_order)}

    # Save trait ordering
    trait_order_path = os.path.join(DEPLOY_DIR, "trait-order.json")
    with open(trait_order_path, 'w', encoding='utf-8') as f:
        json.dump({
            "description": "Onchain trait ordering (index used in descriptor)",
            "totalTraits": len(trait_order),
            "traits": [{"index": i, "filename": name} for i, name in enumerate(trait_order)]
        }, f, indent=2)

    trait_pixels = {}  # filename -> indexed bytes
    total_raw_bytes = 0

    for i, trait_name in enumerate(trait_order):
        layer_path = os.path.join(LAYERS_DIR, trait_name)
        indexed = encode_trait_pixels(layer_path, color_to_index)
        trait_pixels[trait_name] = indexed
        total_raw_bytes += len(indexed)

        # Count opaque pixels
        opaque = sum(1 for b in indexed if b != 0)

        if args.verify:
            verify_trait_roundtrip(indexed, palette, layer_path)

        if (i + 1) % 50 == 0 or i == 0:
            print(f"  [{i+1}/{len(trait_order)}] {trait_name}: {opaque} opaque pixels")

    print(f"  Total raw: {total_raw_bytes:,} bytes ({total_raw_bytes / 1024:.1f} KB)")
    if args.verify:
        print(f"  All {len(trait_order)} traits verified round-trip OK")

    # ---- Step 1.3: RLE Encoding ----
    print("\n" + "=" * 60)
    print("Step 1.3: RLE encoding traits...")

    trait_rle = {}  # filename -> rle bytes
    total_rle_bytes = 0
    rle_stats = []

    for trait_name in trait_order:
        indexed = trait_pixels[trait_name]
        rle_data = rle_encode(indexed)
        trait_rle[trait_name] = rle_data
        total_rle_bytes += len(rle_data)

        # Verify RLE round-trip
        decoded = rle_decode(rle_data)
        assert decoded == indexed, f"RLE round-trip failed for {trait_name}"

        ratio = len(rle_data) / 576
        rle_stats.append({
            'name': trait_name,
            'raw': 576,
            'rle': len(rle_data),
            'ratio': ratio
        })

    avg_rle_ratio = total_rle_bytes / total_raw_bytes
    print(f"  Total RLE: {total_rle_bytes:,} bytes ({total_rle_bytes / 1024:.1f} KB)")
    print(f"  Compression: {avg_rle_ratio:.2%} of raw ({1/avg_rle_ratio:.1f}x)")
    print(f"  RLE sizes: min={min(s['rle'] for s in rle_stats)}, "
          f"max={max(s['rle'] for s in rle_stats)}, "
          f"avg={total_rle_bytes / len(rle_stats):.0f}")

    # ---- Step 1.4: Batch & DEFLATE Compression ----
    print("\n" + "=" * 60)
    print("Step 1.4: Batching and DEFLATE compressing...")

    batches = batch_traits_by_category(trait_order, categories_path)
    print(f"  {len(batches)} batches (by category)")

    batch_results = []
    total_compressed = 0
    total_uncompressed = 0

    # Sort categories for deterministic ordering
    for cat_name in sorted(batches.keys()):
        cat_traits = batches[cat_name]
        rle_list = [trait_rle[name] for name in cat_traits]

        compressed, uncompressed_size = compress_batch(rle_list, cat_traits)

        # Verify decompression round-trip
        decoded_rle_list = decompress_batch(compressed)
        for orig_rle, decoded_rle in zip(rle_list, decoded_rle_list):
            assert orig_rle == decoded_rle, f"DEFLATE round-trip failed in batch {cat_name}"

        total_compressed += len(compressed)
        total_uncompressed += uncompressed_size

        batch_info = {
            'category': cat_name,
            'trait_count': len(cat_traits),
            'traits': cat_traits,
            'uncompressed_size': uncompressed_size,
            'compressed_size': len(compressed),
            'ratio': len(compressed) / uncompressed_size if uncompressed_size > 0 else 0,
            'sstore2_contracts': (len(compressed) + 24575) // 24576,  # ceil(size / 24KB)
        }
        batch_results.append(batch_info)

        print(f"  {cat_name}: {len(cat_traits)} traits, "
              f"{uncompressed_size:,} -> {len(compressed):,} bytes "
              f"({batch_info['ratio']:.1%}), "
              f"{batch_info['sstore2_contracts']} SSTORE2 contract(s)")

        # Save compressed batch
        batch_filename = cat_name.lower().replace(' ', '_').replace('(', '').replace(')', '')
        batch_path = os.path.join(DEPLOY_DIR, f"batch_{batch_filename}.deflate")
        with open(batch_path, 'wb') as f:
            f.write(compressed)

    print(f"\n  Total compressed: {total_compressed:,} bytes ({total_compressed / 1024:.1f} KB)")
    print(f"  Total uncompressed: {total_uncompressed:,} bytes ({total_uncompressed / 1024:.1f} KB)")
    print(f"  DEFLATE ratio: {total_compressed / total_uncompressed:.1%}")
    print(f"  Overall: {total_compressed / total_raw_bytes:.1%} of raw pixel data")

    total_sstore2 = sum(b['sstore2_contracts'] for b in batch_results)
    print(f"  SSTORE2 contracts needed: {total_sstore2}")

    # ---- Save batch metadata ----
    batch_meta_path = os.path.join(DEPLOY_DIR, "batch-metadata.json")
    with open(batch_meta_path, 'w', encoding='utf-8') as f:
        json.dump({
            "description": "DEFLATE batch metadata for deployment",
            "totalBatches": len(batch_results),
            "totalCompressedBytes": total_compressed,
            "totalUncompressedBytes": total_uncompressed,
            "totalSSTORE2Contracts": total_sstore2,
            "batches": batch_results
        }, f, indent=2)

    # ---- Save trait order with RLE sizes ----
    trait_sizes_path = os.path.join(DEPLOY_DIR, "trait-sizes.json")
    with open(trait_sizes_path, 'w', encoding='utf-8') as f:
        json.dump({
            "description": "Per-trait encoding sizes",
            "totalTraits": len(rle_stats),
            "totalRawBytes": total_raw_bytes,
            "totalRLEBytes": total_rle_bytes,
            "traits": rle_stats
        }, f, indent=2)

    # ---- Step 1.6: Trait Name Encoding ----
    print("\n" + "=" * 60)
    print("Step 1.6: Encoding trait names for JSON metadata...")

    # Load category data for the layer-to-category mapping
    with open(categories_path, 'r', encoding='utf-8') as f:
        cat_data = json.load(f)
    layer_to_cat = cat_data['layerToCategory']

    # Build trait name/category arrays indexed by trait order
    trait_names_list = []
    for trait_name in trait_order:
        # Convert filename to display name: "uf-fedora.png" -> "Fedora"
        base_name = trait_name.rsplit('.', 1)[0]  # remove .png
        # Remove prefix (f-, m-, nbf-, nbm-, uf-, um-)
        for prefix in ['nbf-', 'nbm-', 'uf-', 'um-', 'f-', 'm-']:
            if base_name.startswith(prefix):
                base_name = base_name[len(prefix):]
                break
        # Title-case and handle special cases
        display_name = base_name.replace('-', ' ').title()
        # Fix specific display names
        display_name = display_name.replace('3Dglasses', '3D Glasses')
        display_name = display_name.replace('Do Rag', 'Do-rag')
        display_name = display_name.replace('Vr', 'VR')

        category = layer_to_cat.get(trait_name, "Unknown")

        trait_names_list.append({
            'index': trait_name_to_index[trait_name],
            'filename': trait_name,
            'displayName': display_name,
            'category': category,
        })

    # Save trait names JSON
    trait_names_path = os.path.join(DEPLOY_DIR, "trait-names.json")
    with open(trait_names_path, 'w', encoding='utf-8') as f:
        json.dump({
            "description": "Trait display names and categories for JSON metadata",
            "totalTraits": len(trait_names_list),
            "traits": trait_names_list
        }, f, indent=2)

    # Calculate packed string bytes for Solidity
    total_name_bytes = sum(len(t['displayName'].encode('utf-8')) for t in trait_names_list)
    total_cat_bytes = sum(len(t['category'].encode('utf-8')) for t in trait_names_list)
    print(f"  {len(trait_names_list)} trait names encoded")
    print(f"  Name bytes: {total_name_bytes} bytes, Category bytes: {total_cat_bytes} bytes")
    print(f"  Saved: {trait_names_path}")

    # ---- Summary ----
    print("\n" + "=" * 60)
    print("ENCODING SUMMARY")
    print("=" * 60)
    print(f"  Traits encoded:     {len(trait_order)}")
    print(f"  Palette size:       {len(palette)} colors ({len(palette_bytes)} bytes)")
    print(f"  Raw pixel data:     {total_raw_bytes:,} bytes ({total_raw_bytes / 1024:.1f} KB)")
    print(f"  RLE encoded:        {total_rle_bytes:,} bytes ({total_rle_bytes / 1024:.1f} KB)")
    print(f"  DEFLATE compressed: {total_compressed:,} bytes ({total_compressed / 1024:.1f} KB)")
    print(f"  SSTORE2 contracts:  {total_sstore2} (for art data)")
    print(f"  Deployment files:   {DEPLOY_DIR}")

    # Estimated gas costs
    gas_per_byte = 200  # SSTORE2 deployment cost per byte
    art_gas = total_compressed * gas_per_byte
    print(f"\n  Estimated art storage gas: {art_gas:,} ({art_gas / 1e6:.1f}M)")
    print(f"  Estimated art storage cost: ~{art_gas * 20 * 1e-9:.6f} ETH (@ 20 gwei)")


if __name__ == "__main__":
    main()
