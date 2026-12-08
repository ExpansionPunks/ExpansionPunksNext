// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {Test} from "forge-std/Test.sol";
import {SSTORE2} from "solady/utils/SSTORE2.sol";
import {PackedDescriptorV2} from "../src/PackedDescriptorV2.sol";

contract PackedDescriptorV2Test is Test {
    /// @dev Recorded from the V1 Descriptor and its type_lookup.bin (deleted in W1d, still in
    ///      git history), with V1 and V2 asserted equal for every token in the same run. Folds
    ///      abi.encode(layerCount, traitIndices, typeId) over IDs 10000-19999 in order.
    bytes32 internal constant V1_TRAITS_AND_TYPES = 0x451eb6e2736d76a02b9714b56a16635d9e59b67bf168c0c529fdb5f74cea0edb;

    PackedDescriptorV2 internal packedDescriptor;

    function setUp() public {
        packedDescriptor = _deployPacked();
    }

    function _deployPacked() internal returns (PackedDescriptorV2 descriptor) {
        address c0 = SSTORE2.write(vm.readFileBinary("deployment-data/v2/packed_descriptor_chunk_0.bin"));
        address c1 = SSTORE2.write(vm.readFileBinary("deployment-data/v2/packed_descriptor_chunk_1.bin"));
        address c2 = SSTORE2.write(vm.readFileBinary("deployment-data/v2/packed_descriptor_chunk_2.bin"));
        descriptor = new PackedDescriptorV2(c0, c1, c2);
    }

    function test_exhaustiveByteExactTraitsAndTypes() public view {
        bytes32 rolling;
        for (uint256 tokenId = 10000; tokenId <= 19999; ++tokenId) {
            (uint8 count, uint8[] memory traits) = packedDescriptor.getTraits(tokenId);
            rolling = keccak256(abi.encode(rolling, count, traits, packedDescriptor.getTypeId(tokenId)));
        }
        assertEq(rolling, V1_TRAITS_AND_TYPES, "traits or types differ from V1");
    }

    function test_rejectsMutatedOrSwappedChunks() public {
        bytes memory bad0 = vm.readFileBinary("deployment-data/v2/packed_descriptor_chunk_0.bin");
        bad0[0] = bytes1(uint8(bad0[0]) ^ 1);
        address c0 = SSTORE2.write(bad0);
        address c1 = SSTORE2.write(vm.readFileBinary("deployment-data/v2/packed_descriptor_chunk_1.bin"));
        address c2 = SSTORE2.write(vm.readFileBinary("deployment-data/v2/packed_descriptor_chunk_2.bin"));

        vm.expectRevert(PackedDescriptorV2.InvalidPointer.selector);
        new PackedDescriptorV2(c0, c1, c2);

        vm.expectRevert(PackedDescriptorV2.InvalidPointer.selector);
        new PackedDescriptorV2(c1, c0, c2);
    }

    function test_runtimeCodehashCommitmentsMatchFixtures() public {
        address c0 = SSTORE2.write(vm.readFileBinary("deployment-data/v2/packed_descriptor_chunk_0.bin"));
        address c1 = SSTORE2.write(vm.readFileBinary("deployment-data/v2/packed_descriptor_chunk_1.bin"));
        address c2 = SSTORE2.write(vm.readFileBinary("deployment-data/v2/packed_descriptor_chunk_2.bin"));
        assertEq(c0.codehash, packedDescriptor.CHUNK0_CODEHASH());
        assertEq(c1.codehash, packedDescriptor.CHUNK1_CODEHASH());
        assertEq(c2.codehash, packedDescriptor.CHUNK2_CODEHASH());
    }
}
