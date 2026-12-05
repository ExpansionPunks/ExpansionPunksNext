// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

/// @title PackedDescriptorV2
/// @notice Five-byte immutable trait descriptor with runtime-code commitments.
contract PackedDescriptorV2 {
    uint256 public constant TOKEN_ID_MIN = 10000;
    uint256 public constant TOKEN_ID_MAX = 19999;
    uint256 internal constant RECORD_BYTES = 5;
    uint256 internal constant CHUNK_BYTES = 24575;

    bytes32 public constant CHUNK0_CODEHASH = 0xc0ce80b783fbf2d5286e1f5bafe58ca1c39a27c73ffa0b94a133ca084a394687;
    bytes32 public constant CHUNK1_CODEHASH = 0xaa90a769c785b922a168fed96f1caa5513c73cbabd4b8c1d8917f5f7a4390e9d;
    bytes32 public constant CHUNK2_CODEHASH = 0xe96ef87b5c55d86bebf89703d5b1f1a3add8d67976619d4782cdcac16347a040;

    bytes internal constant BASE_LOOKUP = hex"1516172b3e416d6f707185989bc6";
    bytes internal constant VARIANT_LOOKUP =
        hex"46595fa0b2b846595fa0b2b81c20343c565e767a8e96afb71c20343c565e767a8e96afb724365c7e90b524365c7e90b51a23323335393f47484b4c5a747d8c8d8f9399a1a2a4a5b31a23323335393f47484b4c5a747d8c8d8f9399a1a2a4a5b32e882e88000102030418191d1e21222a2c2d31383a3d424344454d4e4f50515355575b60616263646566676b6c0506070809727377787b7c8486878b9294979c9d9e9fa6a7a8a9aaacaeb0b4b9babbbcbdbebfc0c4c50a0b0c0d0e18191d1e21222a2c2d31383a3d424344454d4e4f50515355575b60616263646566676b6c0f10111213727377787b7c8486878b9294979c9d9e9fa6a7a8a9aaacaeb0b4b9babbbcbdbebfc0c4c5254052687f9aabc1254052687f9aabc1141b1f2627282f30373b4954585d696a6e7579808182898a9195a3adb1b6c2c3141b1f2627282f30373b4954585d696a6e7579808182898a9195a3adb1b6c2c329832983";

    address public immutable chunk0;
    address public immutable chunk1;
    address public immutable chunk2;

    error InvalidTokenId();
    error InvalidPointer();

    constructor(address _chunk0, address _chunk1, address _chunk2) {
        if (
            _chunk0.codehash != CHUNK0_CODEHASH || _chunk1.codehash != CHUNK1_CODEHASH
                || _chunk2.codehash != CHUNK2_CODEHASH
        ) revert InvalidPointer();
        chunk0 = _chunk0;
        chunk1 = _chunk1;
        chunk2 = _chunk2;
    }

    function getTypeId(uint256 tokenId) external view returns (uint8) {
        uint256 packed = _record(tokenId);
        uint256 baseName = ((packed >> 2) & 0x0f) % 7;
        if (baseName == 1) return 5;
        if (baseName == 2) return 4;
        if (baseName == 6) return 3;
        return uint8(packed & 0x03);
    }

    function getTraits(uint256 tokenId) external view returns (uint8 layerCount, uint8[] memory traitIndices) {
        uint256 packed = _record(tokenId);
        uint256 humanType = packed & 0x03;
        uint256 baseCode = (packed >> 2) & 0x0f;
        uint256[9] memory codes;
        codes[0] = (packed >> 6) & 0x03;
        codes[1] = (packed >> 24) & 0x07;
        codes[2] = (packed >> 30) & 0x03;
        codes[3] = (packed >> 14) & 0x0f;
        codes[4] = (packed >> 8) & 0x01;
        codes[5] = (packed >> 18) & 0x3f;
        codes[6] = (packed >> 27) & 0x07;
        codes[7] = (packed >> 9) & 0x1f;
        codes[8] = (packed >> 32) & 0x01;
        layerCount = 1;
        for (uint256 i; i < codes.length; ++i) {
            layerCount += uint8(_present(codes[i]));
        }
        traitIndices = new uint8[](layerCount);
        uint256 cursor;
        traitIndices[cursor++] = uint8(BASE_LOOKUP[baseCode]);
        uint256 presentation = _presentation(humanType, baseCode);
        if (codes[0] != 0) traitIndices[cursor++] = _lookup(0, 3, presentation, codes[0]);
        if (codes[1] != 0) traitIndices[cursor++] = codes[1] == 1 ? 74 : _lookup(12, 6, presentation, codes[1] - 1);
        if (codes[2] != 0) traitIndices[cursor++] = _lookup(36, 3, presentation, codes[2]);
        if (codes[3] != 0) traitIndices[cursor++] = _lookup(48, 12, presentation, codes[3]);
        if (codes[4] != 0) traitIndices[cursor++] = _lookup(96, 1, presentation, codes[4]);
        if (codes[5] != 0) traitIndices[cursor++] = _lookup(100, 41, presentation, codes[5]);
        if (codes[6] != 0) traitIndices[cursor++] = _lookup(264, 4, presentation, codes[6]);
        if (codes[7] != 0) traitIndices[cursor++] = _lookup(280, 16, presentation, codes[7]);
        if (codes[8] != 0) traitIndices[cursor++] = _lookup(344, 1, presentation, codes[8]);
    }

    function _record(uint256 tokenId) private view returns (uint256) {
        if (tokenId < TOKEN_ID_MIN || tokenId > TOKEN_ID_MAX) revert InvalidTokenId();
        return _readByOffset(tokenId - TOKEN_ID_MIN);
    }

    function _readByOffset(uint256 tokenOffset) private view returns (uint256 packed) {
        uint256 absoluteOffset = tokenOffset * RECORD_BYTES;
        uint256 chunkIndex = absoluteOffset / CHUNK_BYTES;
        uint256 localOffset = absoluteOffset - chunkIndex * CHUNK_BYTES;
        address pointer = chunkIndex == 0 ? chunk0 : chunkIndex == 1 ? chunk1 : chunk2;
        assembly {
            let scratch := mload(0x40)
            extcodecopy(pointer, scratch, add(localOffset, 1), 5)
            let word := mload(scratch)
            packed :=
                or(
                    or(byte(0, word), shl(8, byte(1, word))),
                    or(or(shl(16, byte(2, word)), shl(24, byte(3, word))), shl(32, byte(4, word)))
                )
        }
    }

    function _presentation(uint256 humanType, uint256 baseCode) private pure returns (uint256) {
        bool feminine = baseCode < 7;
        if (humanType == 2) return feminine ? 2 : 3;
        return feminine ? 0 : 1;
    }

    function _lookup(uint256 offset, uint256 rowLength, uint256 presentation, uint256 code)
        private
        pure
        returns (uint8)
    {
        return uint8(VARIANT_LOOKUP[offset + presentation * rowLength + code - 1]);
    }

    function _present(uint256 value) private pure returns (uint256) {
        return value == 0 ? 0 : 1;
    }
}
