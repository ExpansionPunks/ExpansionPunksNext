"""Encode token-to-trait descriptor data for onchain storage.

Step 1.5: Fixed-width descriptor encoding.
Each punk = 10 bytes: 1 byte layer count + 9 bytes layer indices (0xFF padding).
Lookup: offset = (tokenId - 10000) * 10
Total: 100,000 bytes = 5 SSTORE2 contracts (ceil(100000 / 24576))

Usage:
    python scripts/encode_descriptor.py
"""
import json
import os
import struct
import sys
import io

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(BASE_DIR, ".context", "data")
DEPLOY_DIR = os.path.join(BASE_DIR, "deployment-data")

TOKENS_START = 10000
TOKENS_END = 19999
TOTAL_TOKENS = 10000
BYTES_PER_PUNK = 10
MAX_LAYERS = 9
SSTORE2_MAX = 24570  # 24 KB - 6 bytes (SSTORE2 adds 1-byte prefix; must stay under 24576 EIP-170 limit; divisible by 10)


def load_trait_order():
    """Load trait ordering from deployment data (produced by encode_traits.py)."""
    path = os.path.join(DEPLOY_DIR, "trait-order.json")
    with open(path, 'r', encoding='utf-8') as f:
        data = json.load(f)

    # Build filename -> index mapping
    name_to_index = {}
    for entry in data['traits']:
        name_to_index[entry['filename']] = entry['index']

    return name_to_index


def load_token_traits():
    """Load token-to-trait mappings."""
    path = os.path.join(DATA_DIR, "token-traits.json")
    with open(path, 'r', encoding='utf-8') as f:
        data = json.load(f)
    return data['tokens']


def encode_descriptor(token_traits, name_to_index):
    """Encode all 10,000 tokens as fixed-width 10-byte entries.

    Format per punk:
        byte 0: layer_count (1-9)
        bytes 1-9: layer_indices (0-198), padded with 0xFF

    Returns: 100,000 bytes
    """
    descriptor = bytearray(TOTAL_TOKENS * BYTES_PER_PUNK)

    layer_count_dist = {}
    missing_tokens = []

    for token_id in range(TOKENS_START, TOKENS_END + 1):
        layers = token_traits.get(str(token_id))
        if layers is None:
            missing_tokens.append(token_id)
            continue

        layer_count = len(layers)
        if layer_count > MAX_LAYERS:
            raise ValueError(f"Token {token_id} has {layer_count} layers (max {MAX_LAYERS})")

        # Track distribution
        layer_count_dist[layer_count] = layer_count_dist.get(layer_count, 0) + 1

        # Convert layer filenames to indices
        indices = []
        for layer_name in layers:
            if layer_name not in name_to_index:
                raise ValueError(f"Token {token_id}: layer '{layer_name}' not in trait order")
            indices.append(name_to_index[layer_name])

        # Encode at the right offset
        offset = (token_id - TOKENS_START) * BYTES_PER_PUNK
        descriptor[offset] = layer_count

        for j in range(MAX_LAYERS):
            if j < len(indices):
                descriptor[offset + 1 + j] = indices[j]
            else:
                descriptor[offset + 1 + j] = 0xFF  # padding

    if missing_tokens:
        print(f"  WARNING: {len(missing_tokens)} tokens missing from token-traits.json")
        print(f"    First 10: {missing_tokens[:10]}")

    return bytes(descriptor), layer_count_dist


def split_for_sstore2(data, max_size=SSTORE2_MAX):
    """Split data into chunks for SSTORE2 deployment.

    Returns list of (chunk_index, chunk_bytes, offset, length).
    """
    chunks = []
    offset = 0
    idx = 0
    while offset < len(data):
        chunk = data[offset:offset + max_size]
        chunks.append({
            'index': idx,
            'offset': offset,
            'length': len(chunk),
        })
        offset += max_size
        idx += 1
    return chunks


def main():
    os.makedirs(DEPLOY_DIR, exist_ok=True)

    print("=" * 60)
    print("Step 1.5: Encoding descriptor data...")

    name_to_index = load_trait_order()
    print(f"  Trait ordering: {len(name_to_index)} traits")

    token_traits = load_token_traits()
    print(f"  Token traits: {len(token_traits)} tokens")

    # Encode
    descriptor_bytes, layer_count_dist = encode_descriptor(token_traits, name_to_index)
    print(f"  Descriptor size: {len(descriptor_bytes):,} bytes ({len(descriptor_bytes) / 1024:.1f} KB)")

    # Verify: decode a few samples and check
    print("\n  Sample verification:")
    for test_id in [10000, 10001, 14441, 19999]:
        offset = (test_id - TOKENS_START) * BYTES_PER_PUNK
        count = descriptor_bytes[offset]
        indices = []
        for j in range(count):
            indices.append(descriptor_bytes[offset + 1 + j])

        # Reverse lookup
        index_to_name = {v: k for k, v in name_to_index.items()}
        layer_names = [index_to_name[idx] for idx in indices]
        expected = token_traits.get(str(test_id), [])

        match = layer_names == expected
        status = "OK" if match else "MISMATCH"
        print(f"    punk{test_id}: {count} layers, indices={indices} -> {layer_names} [{status}]")
        if not match:
            print(f"      Expected: {expected}")

    # Layer count distribution
    print(f"\n  Layer count distribution:")
    for count in sorted(layer_count_dist.keys()):
        n = layer_count_dist[count]
        print(f"    {count} layers: {n} punks ({n/100:.1f}%)")

    # Split for SSTORE2
    chunks = split_for_sstore2(descriptor_bytes)
    print(f"\n  SSTORE2 contracts: {len(chunks)}")
    for chunk in chunks:
        print(f"    Chunk {chunk['index']}: offset {chunk['offset']:,}, "
              f"length {chunk['length']:,} bytes")

    # Save descriptor binary
    desc_path = os.path.join(DEPLOY_DIR, "descriptor.bin")
    with open(desc_path, 'wb') as f:
        f.write(descriptor_bytes)
    print(f"\n  Saved: {desc_path}")

    # Save per-chunk files
    for chunk in chunks:
        chunk_path = os.path.join(DEPLOY_DIR, f"descriptor_chunk_{chunk['index']}.bin")
        chunk_data = descriptor_bytes[chunk['offset']:chunk['offset'] + chunk['length']]
        with open(chunk_path, 'wb') as f:
            f.write(chunk_data)

    # Save metadata
    meta = {
        "description": "Descriptor encoding metadata",
        "format": "fixed-width, 10 bytes per punk",
        "bytesPerPunk": BYTES_PER_PUNK,
        "maxLayers": MAX_LAYERS,
        "paddingByte": "0xFF",
        "totalBytes": len(descriptor_bytes),
        "tokenRange": [TOKENS_START, TOKENS_END],
        "sstore2Chunks": chunks,
        "layerCountDistribution": {str(k): v for k, v in sorted(layer_count_dist.items())}
    }
    meta_path = os.path.join(DEPLOY_DIR, "descriptor-metadata.json")
    with open(meta_path, 'w', encoding='utf-8') as f:
        json.dump(meta, f, indent=2)
    print(f"  Saved: {meta_path}")

    # Gas estimate
    gas_per_byte = 200
    desc_gas = len(descriptor_bytes) * gas_per_byte
    print(f"\n  Estimated descriptor gas: {desc_gas:,} ({desc_gas / 1e6:.1f}M)")
    print(f"  Estimated descriptor cost: ~{desc_gas * 20 * 1e-9:.6f} ETH (@ 20 gwei)")


if __name__ == "__main__":
    main()
