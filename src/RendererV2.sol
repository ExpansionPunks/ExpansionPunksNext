// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {Base64} from "solady/utils/Base64.sol";
import {LibString} from "solady/utils/LibString.sol";
import {SSTORE2} from "solady/utils/SSTORE2.sol";

interface IPackedDescriptorV2 {
    function getTraits(uint256 tokenId) external view returns (uint8 layerCount, uint8[] memory traitIndices);
    function getTypeId(uint256 tokenId) external view returns (uint8);
}

/// @title Renderer for Expansion Punks Onchain
/// @notice Composites trait layers and generates SVG + tokenURI data URIs with full metadata attributes.
/// @dev Reads direct RLE trait data from one immutable code blob, composites,
///      and produces fully onchain SVG artwork with base64-encoded JSON metadata.
contract RendererV2 {
    using LibString for uint256;

    // -------------------------------------------------------------------------
    // Constants
    // -------------------------------------------------------------------------

    uint256 private constant PIXEL_COUNT = 576; // 24 x 24
    uint256 private constant IMAGE_WIDTH = 24;

    /// @dev Trait metadata category IDs, as encoded in the art data's trait metadata section
    uint8 private constant CAT_BLEMISH = 0;
    uint8 private constant CAT_EAR = 1;
    uint8 private constant CAT_EYES = 2;
    uint8 private constant CAT_FACIAL_HAIR = 3;
    uint8 private constant CAT_HAIR = 4;
    uint8 private constant CAT_MOUTH = 5;
    uint8 private constant CAT_MOUTH_PROP = 6;
    uint8 private constant CAT_NECK_ACCESSORY = 7;

    uint8 private constant CAT_BASE = 0xFF;
    uint8 private constant CAT_MOUTH_IMPLICIT = 0xFE;

    /// @dev Trait index of uf-nomouth.png (implicit mouth layer, not counted in attributes)
    uint8 private constant NOMOUTH_TRAIT_INDEX = 74;

    /// @dev Expansion Punks canonical background color (amber).
    string private constant BG_COLOR = "ffbf00";

    // -------------------------------------------------------------------------
    // Immutables
    // -------------------------------------------------------------------------

    IPackedDescriptorV2 public immutable descriptor;
    address public immutable artDataPointer;
    uint16 private constant TRAIT_METADATA_OFFSET = 14294;
    bytes32 public constant ART_DATA_CODEHASH = 0xb84a42d8af1eaf1dd34486c6564d1ef031bfbaed66db251df0ef22ed60de8c57;

    error InvalidDependency();

    // -------------------------------------------------------------------------
    // Constructor
    // -------------------------------------------------------------------------

    /// @dev The descriptor pins its own chunk codehashes in its constructor.
    constructor(address _artData, address _descriptor) {
        if (_artData.codehash != ART_DATA_CODEHASH || _descriptor.code.length == 0) {
            revert InvalidDependency();
        }

        descriptor = IPackedDescriptorV2(_descriptor);
        artDataPointer = _artData;
    }
    // -------------------------------------------------------------------------
    // External view functions
    // -------------------------------------------------------------------------

    /// @notice Returns the full tokenURI as a base64-encoded JSON data URI.
    /// @param tokenId The token ID (10000-19999).
    /// @return The data:application/json;base64,... URI string.
    function tokenURI(uint256 tokenId) external view returns (string memory) {
        // 1. Get trait data
        (uint8 layerCount, uint8[] memory traitIndices) = descriptor.getTraits(tokenId);

        // 2. Render SVG with background for tokenURI image
        string memory svg = _renderSVGFromTraits(layerCount, traitIndices);

        // 3. Build attributes JSON array
        string memory attributes = _buildAttributes(tokenId, layerCount, traitIndices);

        // 4. Build token ID string
        string memory idStr = tokenId.toString();

        // 5. Build JSON metadata (split into parts to avoid stack-too-deep)
        bytes memory jsonPart1 = abi.encodePacked(
            '{"name":"ExpansionPunk #',
            idStr,
            '","description":"ExpansionPunk #',
            idStr,
            ' has arrived onchain to expand the Punkverse to be more diverse and inclusive, while respecting the ethos of the CryptoPunks collection."'
        );

        bytes memory jsonPart2 = abi.encodePacked(
            ',"image":"data:image/svg+xml;base64,',
            Base64.encode(bytes(svg)),
            '","background_color":"FFBF00","attributes":',
            attributes,
            "}"
        );

        string memory json = string(abi.encodePacked(jsonPart1, jsonPart2));

        return string(abi.encodePacked("data:application/json;base64,", Base64.encode(bytes(json))));
    }

    /// @notice Returns the raw SVG string with the canonical #FFBF00 background.
    /// @param tokenId The token ID (10000-19999).
    /// @return The SVG string.
    function renderSVGWithBackground(uint256 tokenId) external view returns (string memory) {
        (uint8 layerCount, uint8[] memory traitIndices) = descriptor.getTraits(tokenId);
        return _renderSVGFromTraits(layerCount, traitIndices);
    }

    // -------------------------------------------------------------------------
    // Internal: metadata attributes
    // -------------------------------------------------------------------------

    /// @dev Returns the type name for a token from the nibble-packed SSTORE2 blob.
    function _getType(uint256 tokenId) internal view returns (string memory) {
        uint8 nibble = descriptor.getTypeId(tokenId);
        if (nibble == 0) return "Female";
        if (nibble == 1) return "Male";
        if (nibble == 2) return "Non-Binary";
        if (nibble == 3) return "Zombie";
        if (nibble == 4) return "Ape";
        return "Alien"; // nibble == 5
    }

    /// @dev Returns the skin tone string based on the base layer trait index.
    ///      Base trait indices (from trait-order.json):
    ///        21=uf-albino, 111=um-albino -> "Albino"
    ///        22=uf-alien,  112=um-alien  -> "Alien"
    ///        23=uf-ape,    113=um-ape    -> "Ape"
    ///        43=uf-dark,   133=um-dark   -> "Dark"
    ///        62=uf-light,  152=um-light  -> "Light"
    ///        65=uf-medium, 155=um-medium -> "Medium"
    ///       109=uf-zombie, 198=um-zombie -> "Zombie"
    function _getSkinTone(uint8 baseTraitIndex) internal pure returns (string memory) {
        if (baseTraitIndex == 21 || baseTraitIndex == 111) return "Albino";
        if (baseTraitIndex == 22 || baseTraitIndex == 112) return "Alien";
        if (baseTraitIndex == 23 || baseTraitIndex == 113) return "Ape";
        if (baseTraitIndex == 43 || baseTraitIndex == 133) return "Dark";
        if (baseTraitIndex == 62 || baseTraitIndex == 152) return "Light";
        if (baseTraitIndex == 65 || baseTraitIndex == 155) return "Medium";
        // 109=uf-zombie, 198=um-zombie
        return "Zombie";
    }

    /// @dev Reads the category ID and display name for a trait from the SSTORE2 metadata blob.
    /// @return categoryId The category (0-8, 0xFF=Base, 0xFE=Mouth Implicit)
    /// @return name The display name string
    function _getTraitMeta(bytes memory meta, uint8 traitIndex)
        internal
        pure
        returns (uint8 categoryId, string memory name)
    {
        // Header: 199 entries x 3 bytes each
        uint256 headerOffset = uint256(traitIndex) * 3;
        categoryId = uint8(meta[headerOffset]);
        uint16 nameOffset = uint16(uint8(meta[headerOffset + 1])) | (uint16(uint8(meta[headerOffset + 2])) << 8);

        // Read length-prefixed name string
        uint8 nameLen = uint8(meta[nameOffset]);
        name = "";
        if (nameLen > 0) {
            bytes memory nameBytes = new bytes(nameLen);
            for (uint256 i; i < nameLen; ++i) {
                nameBytes[i] = meta[nameOffset + 1 + i];
            }
            name = string(nameBytes);
        }
    }

    /// @dev Returns the category display name for an attribute.
    function _categoryName(uint8 categoryId) internal pure returns (string memory) {
        if (categoryId == CAT_BLEMISH) return "Blemish";
        if (categoryId == CAT_EAR) return "Ear";
        if (categoryId == CAT_EYES) return "Eyes";
        if (categoryId == CAT_FACIAL_HAIR) return "Facial Hair";
        if (categoryId == CAT_HAIR) return "Hair";
        if (categoryId == CAT_MOUTH) return "Mouth";
        if (categoryId == CAT_MOUTH_PROP) return "Mouth Prop";
        if (categoryId == CAT_NECK_ACCESSORY) return "Neck Accessory";
        return "Nose"; // category 8
    }

    /// @dev Builds the full attributes JSON array for a token.
    function _buildAttributes(uint256 tokenId, uint8 layerCount, uint8[] memory traitIndices)
        internal
        view
        returns (string memory)
    {
        string memory idStr = tokenId.toString();
        bytes memory meta = SSTORE2.read(artDataPointer, TRAIT_METADATA_OFFSET);

        // Count visible attributes (excluding base layer and nomouth)
        uint256 attrCount;
        uint8 baseTraitIndex = traitIndices[0]; // First layer is always the base

        unchecked {
            for (uint256 i = 1; i < layerCount; ++i) {
                if (traitIndices[i] != NOMOUTH_TRAIT_INDEX) {
                    ++attrCount;
                }
            }
        }

        // Build attribute count string
        string memory attrCountStr;
        if (attrCount == 0) {
            attrCountStr = "0 Attributes";
        } else if (attrCount == 1) {
            attrCountStr = "1 Attribute";
        } else {
            attrCountStr = string(abi.encodePacked(attrCount.toString(), " Attributes"));
        }

        // Start building: Type, Skin Tone, Attribute Count
        bytes memory attrs = abi.encodePacked(
            '[{"trait_type":"Type","value":"',
            _getType(tokenId),
            '"},{"trait_type":"Skin Tone","value":"',
            _getSkinTone(baseTraitIndex),
            '"},{"trait_type":"Attribute Count","value":"',
            attrCountStr,
            '"}'
        );

        // Add individual trait attributes (skip base layer at index 0 and nomouth)
        unchecked {
            for (uint256 i = 1; i < layerCount; ++i) {
                uint8 idx = traitIndices[i];
                if (idx == NOMOUTH_TRAIT_INDEX) continue;

                (uint8 catId, string memory traitName) = _getTraitMeta(meta, idx);

                // Skip Base and Mouth Implicit categories (should not appear here, but safety check)
                if (catId == CAT_BASE || catId == CAT_MOUTH_IMPLICIT) continue;

                attrs =
                    abi.encodePacked(attrs, ',{"trait_type":"', _categoryName(catId), '","value":"', traitName, '"}');
            }
        }

        // Add Name attribute (always last)
        attrs = abi.encodePacked(attrs, ',{"trait_type":"Name","value":"ExpansionPunk #', idStr, '"}]');

        return string(attrs);
    }

    // -------------------------------------------------------------------------
    // Internal: full pipeline
    // -------------------------------------------------------------------------

    /// @dev Orchestrates the entire render pipeline from trait indices.
    function _renderSVGFromTraits(uint8 layerCount, uint8[] memory traitIndices)
        internal
        view
        returns (string memory)
    {
        bytes memory palette = SSTORE2.read(artDataPointer, 6, 510);
        uint32[] memory composited = new uint32[](PIXEL_COUNT);

        unchecked {
            for (uint256 i; i < layerCount; ++i) {
                uint8 globalIdx = traitIndices[i];
                bytes memory rle = _getTraitRLE(globalIdx);
                _compositeLayer(composited, rle, palette);
            }
        }

        return _generateSVG(composited);
    }

    function _getTraitRLE(uint8 globalIndex) internal view returns (bytes memory) {
        uint256 tableOffset = 510 + uint256(globalIndex) * 2;
        bytes memory pair = SSTORE2.read(artDataPointer, tableOffset, tableOffset + 4);
        uint256 start = uint16(uint8(pair[0])) | (uint16(uint8(pair[1])) << 8);
        uint256 end = uint16(uint8(pair[2])) | (uint16(uint8(pair[3])) << 8);
        return SSTORE2.read(artDataPointer, start, end);
    }

    // -------------------------------------------------------------------------
    // Internal: compositing
    // -------------------------------------------------------------------------

    /// @dev Decodes an RLE trait and alpha-composites it onto the RGBA buffer.
    ///
    /// RLE format: sequence of (palette_index: uint8, run_length: uint8) pairs.
    /// Palette index 0 = transparent (skip). Palette format: [R,G,B,A] x 126 colors.
    ///
    /// Uses standard "source over" alpha compositing for semi-transparent pixels.
    function _compositeLayer(uint32[] memory composited, bytes memory rle, bytes memory palette) internal pure {
        unchecked {
            uint256 pixelPos;
            uint256 rleLen = rle.length;

            for (uint256 i; i < rleLen; i += 2) {
                uint256 paletteIdx = uint256(uint8(rle[i]));
                uint256 runLen = uint256(uint8(rle[i + 1]));

                if (paletteIdx == 0) {
                    // Transparent run -- skip
                    pixelPos += runLen;
                    continue;
                }

                // Look up RGBA from palette and pack as uint32: RGBA (R=high, A=low)
                uint256 pOff = paletteIdx * 4;
                uint32 srcPacked = (uint32(uint8(palette[pOff])) << 24) | (uint32(uint8(palette[pOff + 1])) << 16)
                    | (uint32(uint8(palette[pOff + 2])) << 8) | uint32(uint8(palette[pOff + 3]));

                uint256 srcA = uint256(uint8(srcPacked));

                if (srcA == 255) {
                    // Fully opaque -- just overwrite (common fast path)
                    for (uint256 r; r < runLen; ++r) {
                        composited[pixelPos] = srcPacked;
                        ++pixelPos;
                    }
                } else {
                    // Semi-transparent -- alpha blend each pixel
                    for (uint256 r; r < runLen; ++r) {
                        composited[pixelPos] = _alphaBlend(srcPacked, composited[pixelPos]);
                        ++pixelPos;
                    }
                }
            }
        }
    }

    /// @dev Performs "source over" alpha compositing of two packed RGBA pixels.
    ///      Pixel format: uint32 with R in bits 31-24, G in 23-16, B in 15-8, A in 7-0.
    function _alphaBlend(uint32 src, uint32 dst) internal pure returns (uint32) {
        unchecked {
            uint256 srcA = uint256(src & 0xFF);
            uint256 dstA = uint256(dst & 0xFF);
            uint256 invSrcA = 255 - srcA;

            uint256 outA = srcA + (dstA * invSrcA) / 255;
            if (outA == 0) return 0;

            uint256 srcR = uint256(src >> 24) & 0xFF;
            uint256 srcG = uint256(src >> 16) & 0xFF;
            uint256 srcB = uint256(src >> 8) & 0xFF;

            uint256 dstR = uint256(dst >> 24) & 0xFF;
            uint256 dstG = uint256(dst >> 16) & 0xFF;
            uint256 dstB = uint256(dst >> 8) & 0xFF;

            uint256 blendedDstA = (dstA * invSrcA) / 255;
            uint256 outR = (srcR * srcA + dstR * blendedDstA) / outA;
            uint256 outG = (srcG * srcA + dstG * blendedDstA) / outA;
            uint256 outB = (srcB * srcA + dstB * blendedDstA) / outA;

            return uint32((outR << 24) | (outG << 16) | (outB << 8) | outA);
        }
    }

    // -------------------------------------------------------------------------
    // Internal: SVG generation
    // -------------------------------------------------------------------------

    /// @dev Generates an SVG string from a composited RGBA pixel buffer.
    ///      Uses row-grouped rects: consecutive same-color pixels on the same
    ///      row are merged into a single wider <rect>.
    function _generateSVG(uint32[] memory composited) internal pure returns (string memory) {
        // Precompute coordinate strings for 0-24
        string[25] memory coords;
        unchecked {
            for (uint256 i; i < 25; ++i) {
                coords[i] = i.toString();
            }
        }

        // Build SVG body by accumulating rect strings, background first
        bytes memory rects = abi.encodePacked('<rect width="24" height="24" fill="#', BG_COLOR, '"/>');

        unchecked {
            for (uint256 y; y < IMAGE_WIDTH; ++y) {
                uint256 x;
                while (x < IMAGE_WIDTH) {
                    uint256 idx = y * IMAGE_WIDTH + x;
                    uint32 px = composited[idx];
                    uint8 alpha = uint8(px);

                    if (alpha == 0) {
                        // Transparent pixel -- skip
                        ++x;
                        continue;
                    }

                    // Start a run of same-color pixels on this row
                    uint256 runStart = x;
                    ++x;
                    while (x < IMAGE_WIDTH && composited[y * IMAGE_WIDTH + x] == px) {
                        ++x;
                    }
                    uint256 width = x - runStart;

                    // Extract RGB
                    uint8 r = uint8(px >> 24);
                    uint8 g = uint8(px >> 16);
                    uint8 b = uint8(px >> 8);

                    // Build the rect element
                    if (alpha == 255) {
                        rects = abi.encodePacked(
                            rects,
                            '<rect x="',
                            coords[runStart],
                            '" y="',
                            coords[y],
                            '" width="',
                            coords[width],
                            '" height="1" fill="#',
                            _colorToHex(r, g, b),
                            '"/>'
                        );
                    } else {
                        // Semi-transparent pixel
                        rects = abi.encodePacked(
                            rects,
                            '<rect x="',
                            coords[runStart],
                            '" y="',
                            coords[y],
                            '" width="',
                            coords[width],
                            '" height="1" fill="#',
                            _colorToHex(r, g, b),
                            '" fill-opacity="',
                            _alphaToDecimal(alpha),
                            '"/>'
                        );
                    }
                }
            }
        }

        return string(
            abi.encodePacked(
                '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" shape-rendering="crispEdges">',
                rects,
                "</svg>"
            )
        );
    }

    // -------------------------------------------------------------------------
    // Internal: color utilities
    // -------------------------------------------------------------------------

    /// @dev Converts RGB to a 6-character lowercase hex string (e.g. "ff00ab").
    function _colorToHex(uint8 r, uint8 g, uint8 b) internal pure returns (bytes memory) {
        bytes memory hex16 = "0123456789abcdef";
        bytes memory result = new bytes(6);
        unchecked {
            result[0] = hex16[r >> 4];
            result[1] = hex16[r & 0x0f];
            result[2] = hex16[g >> 4];
            result[3] = hex16[g & 0x0f];
            result[4] = hex16[b >> 4];
            result[5] = hex16[b & 0x0f];
        }
        return result;
    }

    /// @dev Converts an alpha value (0-255) to a decimal string like "0.50".
    ///      Uses fixed 2-decimal-place precision: alpha / 255, rounded.
    function _alphaToDecimal(uint8 alpha) internal pure returns (bytes memory) {
        unchecked {
            // Compute percentage: (alpha * 100 + 127) / 255 gives 0-100
            uint256 pct = (uint256(alpha) * 100 + 127) / 255;

            if (pct >= 100) return "1";
            if (pct == 0) return "0";

            uint8 tens = uint8(pct / 10);
            uint8 ones = uint8(pct % 10);

            if (ones == 0) {
                // e.g. "0.5" for 50%
                return abi.encodePacked("0.", bytes1(0x30 + tens));
            }
            // e.g. "0.50" for 50%, "0.12" for 12%
            return abi.encodePacked("0.", bytes1(0x30 + tens), bytes1(0x30 + ones));
        }
    }
}
