"""
Generate the type and trait-name tables from project data files.

Outputs, both in deployment-data/:
  - type_lookup.bin: 5000 bytes, nibble-packed type per token (10000-19999)
  - trait_metadata.bin: trait index -> (categoryId, nameOffset) + name strings

scripts/generate_v2_data.py copies trait_metadata.bin into the art blob and checks
every type against type_lookup.bin. scripts/public/check_layer_fixtures.py imports
the build functions below.

Usage:
  python scripts/generate_metadata.py
"""

import json
import os
import sys

# Force UTF-8
sys.stdout.reconfigure(encoding='utf-8')

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def load_json(relpath):
    path = os.path.join(PROJECT_ROOT, relpath)
    with open(path, 'r', encoding='utf-8-sig') as f:
        return json.load(f)


def build_type_lookup():
    """Build 5000-byte nibble-packed type lookup.

    High nibble = even token offset, low nibble = odd token offset.
    Token 10000 -> byte 0 high nibble, token 10001 -> byte 0 low nibble, etc.
    """
    meta = load_json('.context/data/token-metadata.json')
    tokens = meta['tokens']

    type_map = {
        'Female': 0,
        'Male': 1,
        'Non-Binary': 2,
        'Zombie': 3,
        'Ape': 4,
        'Alien': 5,
    }

    result = bytearray(5000)
    for token_id in range(10000, 20000):
        token_data = tokens[str(token_id)]
        type_val = type_map[token_data['type']]
        offset = token_id - 10000
        byte_idx = offset // 2
        if offset % 2 == 0:
            result[byte_idx] |= (type_val << 4)
        else:
            result[byte_idx] |= type_val

    # Verify
    for token_id in range(10000, 20000):
        offset = token_id - 10000
        byte_idx = offset // 2
        if offset % 2 == 0:
            val = (result[byte_idx] >> 4) & 0x0F
        else:
            val = result[byte_idx] & 0x0F
        expected = type_map[tokens[str(token_id)]['type']]
        assert val == expected, f"Type mismatch for token {token_id}: got {val}, expected {expected}"

    print(f"Type lookup: {len(result)} bytes")

    # Print distribution
    counts = {}
    for token_id in range(10000, 20000):
        t = tokens[str(token_id)]['type']
        counts[t] = counts.get(t, 0) + 1
    for t, c in sorted(counts.items(), key=lambda x: -x[1]):
        print(f"  {t}: {c}")

    return bytes(result)


def build_display_name_map():
    """Build baseName -> display name mapping from token-metadata.json.

    Cross-references actual IPFS metadata trait values with layer baseNames
    to derive exact display names.
    """
    meta = load_json('.context/data/token-metadata.json')
    trait_index = load_json('.context/data/trait-index.json')
    trait_cats = load_json('.context/data/trait-categories.json')
    token_traits_raw = load_json('.context/data/token-traits.json')
    token_traits_data = token_traits_raw['tokens']
    tokens = meta['tokens']

    # Build filename -> baseName mapping
    filename_to_basename = {}
    for trait in trait_index['traits']:
        filename_to_basename[trait['filename']] = trait['baseName']

    # Build filename -> category mapping
    layer_to_cat = trait_cats['layerToCategory']

    # For each token, match its layers to its IPFS trait values
    # to build baseName -> displayName mapping
    basename_to_display = {}

    for token_id_str, token_meta in tokens.items():
        if token_id_str not in token_traits_data:
            continue

        layers = token_traits_data[token_id_str]
        traits = token_meta.get('traits', {})

        for layer_filename in layers:
            if layer_filename not in filename_to_basename:
                continue
            base = filename_to_basename[layer_filename]
            cat = layer_to_cat.get(layer_filename, '')

            # Skip Base and Mouth (Implicit) categories
            if cat in ('Base', 'Mouth (Implicit)'):
                continue

            # Find matching display name from IPFS traits
            if cat in traits:
                display_name = traits[cat]
                if base not in basename_to_display:
                    basename_to_display[base] = display_name
                else:
                    # Verify consistency
                    if basename_to_display[base] != display_name:
                        print(f"  WARNING: Inconsistent display name for '{base}': "
                              f"'{basename_to_display[base]}' vs '{display_name}'")

    # Print the mapping
    print(f"\nDisplay name mapping ({len(basename_to_display)} entries):")
    for base in sorted(basename_to_display.keys()):
        print(f"  {base} -> {basename_to_display[base]}")

    return basename_to_display


def build_trait_metadata(basename_to_display):
    """Build trait metadata blob.

    Format:
      [199 x 3-byte entries: categoryId(1) + nameOffset(2 LE)]
      [concatenated length-prefixed name strings: len(1) + chars]

    Category IDs:
      0 = Blemish
      1 = Ear
      2 = Eyes
      3 = Facial Hair
      4 = Hair
      5 = Mouth
      6 = Mouth Prop
      7 = Neck Accessory
      8 = Nose
      0xFF = Base (skip in attributes)
      0xFE = Mouth Implicit (skip in attributes)
    """
    # Use trait-order.json as the source of truth for onchain indices
    trait_order = load_json('deployment-data/trait-order.json')
    trait_cats = load_json('.context/data/trait-categories.json')
    layer_to_cat = trait_cats['layerToCategory']

    category_ids = {
        'Blemish': 0,
        'Ear': 1,
        'Eyes': 2,
        'Facial Hair': 3,
        'Hair': 4,
        'Mouth': 5,
        'Mouth Prop': 6,
        'Neck Accessory': 7,
        'Nose': 8,
        'Base': 0xFF,
        'Mouth (Implicit)': 0xFE,
    }

    # Build name strings section
    names_bytes = bytearray()
    # Track offset for each trait's display name
    trait_entries = []  # (categoryId, nameOffset) for each of 199 traits

    # Cache: display_name -> offset in names_bytes (deduplicate)
    name_offsets = {}

    traits = trait_order['traits']
    assert len(traits) == 199, f"Expected 199 traits, got {len(traits)}"
    for i in range(199):
        trait = traits[i]
        filename = trait['filename']
        # Extract baseName from filename: strip prefix and .png
        parts = filename.rsplit('.', 1)[0]  # remove .png
        prefix_end = parts.index('-') + 1
        basename = parts[prefix_end:]
        cat = layer_to_cat.get(filename, 'Base')
        cat_id = category_ids.get(cat, 0xFF)

        # Get display name
        if cat in ('Base', 'Mouth (Implicit)'):
            display_name = ''  # No display name needed for base/implicit
        else:
            display_name = basename_to_display.get(basename, '')
            if not display_name:
                print(f"  WARNING: No display name for trait {i} ({filename}), baseName='{basename}'")

        # Store name and get offset
        if display_name in name_offsets:
            offset = name_offsets[display_name]
        else:
            offset = len(names_bytes)
            name_offsets[display_name] = offset
            name_encoded = display_name.encode('ascii')
            assert len(name_encoded) < 256, f"Name too long: {display_name}"
            names_bytes.append(len(name_encoded))
            names_bytes.extend(name_encoded)

        trait_entries.append((cat_id, offset))

    # Build the blob: headers first, then names
    header_size = 199 * 3
    blob = bytearray()

    for cat_id, name_offset in trait_entries:
        # Adjust offset to account for header section
        absolute_offset = header_size + name_offset
        blob.append(cat_id)
        blob.append(absolute_offset & 0xFF)  # LE low byte
        blob.append((absolute_offset >> 8) & 0xFF)  # LE high byte

    assert len(blob) == header_size
    blob.extend(names_bytes)

    print(f"\nTrait metadata blob: {len(blob)} bytes")
    print(f"  Header: {header_size} bytes (199 x 3)")
    print(f"  Names: {len(names_bytes)} bytes ({len(name_offsets)} unique strings)")

    # Print skin tone -> base trait index mapping for Solidity comments
    print("\nBase trait indices (for skin tone mapping in Solidity):")
    for i in range(199):
        trait = traits[i]
        cat = layer_to_cat.get(trait['filename'], '')
        if cat == 'Base':
            parts = trait['filename'].rsplit('.', 1)[0]
            prefix_end = parts.index('-') + 1
            base = parts[prefix_end:]
            print(f"  Index {i}: {trait['filename']} ({base})")

    return bytes(blob)


def main():
    print("=== Generating type and trait-name tables ===\n")

    print("--- Type Lookup ---")
    type_lookup = build_type_lookup()

    print("\n--- Display Name Mapping ---")
    basename_to_display = build_display_name_map()

    print("\n--- Trait Metadata ---")
    trait_metadata = build_trait_metadata(basename_to_display)

    print(f"\nTotal deployment data: {len(type_lookup) + len(trait_metadata)} bytes")

    deploy_dir = os.path.join(PROJECT_ROOT, 'deployment-data')
    os.makedirs(deploy_dir, exist_ok=True)

    type_path = os.path.join(deploy_dir, 'type_lookup.bin')
    with open(type_path, 'wb') as f:
        f.write(type_lookup)
    print(f"Type lookup binary: {type_path} ({len(type_lookup)} bytes)")

    trait_path = os.path.join(deploy_dir, 'trait_metadata.bin')
    with open(trait_path, 'wb') as f:
        f.write(trait_metadata)
    print(f"Trait metadata binary: {trait_path} ({len(trait_metadata)} bytes)")


if __name__ == '__main__':
    main()
