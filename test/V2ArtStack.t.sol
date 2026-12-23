// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {Test, console} from "forge-std/Test.sol";
import {SSTORE2} from "solady/utils/SSTORE2.sol";
import {Base64} from "solady/utils/Base64.sol";
import {LibString} from "solady/utils/LibString.sol";
import {PackedDescriptorV2} from "../src/PackedDescriptorV2.sol";
import {RendererV2} from "../src/RendererV2.sol";

/// @dev The expected hashes were recorded from the V1 DEFLATE renderer (src/Renderer.sol,
///      deleted in W1d, still in git history) before it was removed, with V1 and V2 asserted
///      equal for every token in the same run. V1 is the stack verified against the original
///      IPFS metadata, so these hashes carry that parity forward without shipping V1.
contract V2ArtStackTest is Test {
    PackedDescriptorV2 internal packedDescriptor;
    RendererV2 internal directRenderer;

    function setUp() public {
        packedDescriptor = _deployPackedDescriptor();
        address directArtPointer = SSTORE2.write(vm.readFileBinary("deployment-data/v2/direct_art.bin"));
        directRenderer = new RendererV2(directArtPointer, address(packedDescriptor));
    }

    function _deployPackedDescriptor() internal returns (PackedDescriptorV2 descriptor) {
        address c0 = SSTORE2.write(vm.readFileBinary("deployment-data/v2/packed_descriptor_chunk_0.bin"));
        address c1 = SSTORE2.write(vm.readFileBinary("deployment-data/v2/packed_descriptor_chunk_1.bin"));
        address c2 = SSTORE2.write(vm.readFileBinary("deployment-data/v2/packed_descriptor_chunk_2.bin"));
        descriptor = new PackedDescriptorV2(c0, c1, c2);
    }

    function test_selectedTokenURIByteExact() public view {
        uint256[12] memory ids =
            [uint256(10000), 10036, 10043, 11177, 12101, 12238, 12810, 14857, 16620, 18124, 19998, 19999];
        bytes32[12] memory expected = [
            bytes32(0x4288d33cfcde605e74bf299bc2c0875e1ab811cb8fbb413c2010b2a9d970a70c),
            bytes32(0x7c4437bc3fcaf55f1c101ca54611bd7ffc7f1e544df8396c21d8742ca6533d17),
            bytes32(0x7456f605cb416a7d1c117abae024dd5276a28bb7d6a3c2b26d316ab1cafd4c03),
            bytes32(0xef323a6f73c100963505c972d8b3e7eb9b6d34ffffca982f59bb95a536914f2f),
            bytes32(0x82b95903a06f296620bbc4d6705c2b7ee965580e6e9aab1cf6cd9bf672cc3edd),
            bytes32(0xc4501139ff397f00eec53f4dc1423229405cae155f94f6bfe42a87e3d17c0ef1),
            bytes32(0x264d4b2f68b51ddbd0445e68e040f27a4471ecccd5e1f494a298eb8c1958f48f),
            bytes32(0x8576937ee3ea3dd7a5307439eb306a9433669bdd800ef19337af475a17c049c3),
            bytes32(0x9f63a69f501d6079c32b1881f7336f64f1da7036de921e2b59a9a42a029b23fd),
            bytes32(0x7294a15148f1a2492673eaaaceb9e6d253bcfe37107a9caee6b6c1520152fe9b),
            bytes32(0xb93d4b455ee8ac1e204f9bd033274333445df112f23f19efab505f510f67b6bb),
            bytes32(0x9389171a5ebd4fcaaaae3e28f716d73c2659650ff856e5fb48605facdf885101)
        ];
        for (uint256 i; i < ids.length; ++i) {
            assertEq(keccak256(bytes(directRenderer.tokenURI(ids[i]))), expected[i], "tokenURI differs from V1");
        }
    }

    /// @notice The website and the verification kit read renderSVGWithBackground; it must be
    ///         exactly the image the golden-checked tokenURI embeds.
    function test_renderSVGWithBackgroundIsTheTokenURIImage() public view {
        uint256[3] memory ids = [uint256(10000), 13016, 19999];
        for (uint256 i; i < ids.length; ++i) {
            string memory uri = directRenderer.tokenURI(ids[i]);
            string memory json = string(Base64.decode(LibString.slice(uri, 29)));
            string memory image = string.concat(
                '"image":"data:image/svg+xml;base64,',
                Base64.encode(bytes(directRenderer.renderSVGWithBackground(ids[i]))),
                '"'
            );
            assertTrue(LibString.contains(json, image), "renderSVGWithBackground differs from the tokenURI image");
        }
    }

    /// @notice Slow exhaustive release gate, split to stay below Foundry's
    /// per-test aggregate gas ceiling while covering the complete collection.
    /// Each shard folds keccak256(tokenURI) over 1,000 IDs in order.
    function _assertTokenURIParity(uint256 startToken, bytes32 expected) internal view {
        bytes32 rolling;
        for (uint256 tokenId = startToken; tokenId < startToken + 1000; ++tokenId) {
            rolling = keccak256(abi.encode(rolling, keccak256(bytes(directRenderer.tokenURI(tokenId)))));
        }
        assertEq(rolling, expected, "V2 tokenURI differs from V1");
    }

    function test_tokenURIParityShard00() public view {
        _assertTokenURIParity(10000, 0x6c846b2663986b3309d6473de62c37295e45b3b216c904d6dec27f5d90205a4d);
    }

    function test_tokenURIParityShard01() public view {
        _assertTokenURIParity(11000, 0x60f8fc1cf91c967abbd5ad175d6ef3e8bb176bb997e73a0469691560500b7ece);
    }

    function test_tokenURIParityShard02() public view {
        _assertTokenURIParity(12000, 0xa6039f6e783a326b069711daaefc3f627ac3194864fc29d6146864002e9f85b2);
    }

    function test_tokenURIParityShard03() public view {
        _assertTokenURIParity(13000, 0xcde988a126b76cdfba36d01e4231b373f9b076f392f706fbdc8032fa79e1c1d1);
    }

    function test_tokenURIParityShard04() public view {
        _assertTokenURIParity(14000, 0x7223a5005c1c92e1b31ab26e16055d1f502525eaaa11294b5d2a30e41222d8a9);
    }

    function test_tokenURIParityShard05() public view {
        _assertTokenURIParity(15000, 0xdee9274f0b23dafca6d27a388af4df52a3586f2f04882883e681375fdf1f035d);
    }

    function test_tokenURIParityShard06() public view {
        _assertTokenURIParity(16000, 0x4f5293a6e10c77ea837adc3f4314747f780b5086a4f98a51078b0b89029589e3);
    }

    function test_tokenURIParityShard07() public view {
        _assertTokenURIParity(17000, 0x7e46dc7310018c51b574ac46d276fe5f0b48d50df6ddb291e81f40368fbfea5b);
    }

    function test_tokenURIParityShard08() public view {
        _assertTokenURIParity(18000, 0xed3038b0df295b29123aefaa2c8fdf66c0f8655c228dde1bd26d107e6b33e6fe);
    }

    function test_tokenURIParityShard09() public view {
        _assertTokenURIParity(19000, 0xec9258983d218b814c652c3c930c81897f5ebe0f0b887e8b606e707b84c6ef80);
    }

    function test_renderGasRepresentativeAndWorst() public view {
        uint256[6] memory ids = [uint256(10000), 10043, 12101, 13016, 18124, 19999];
        for (uint256 i; i < ids.length; ++i) {
            uint256 g = gasleft();
            directRenderer.tokenURI(ids[i]);
            uint256 directGas = g - gasleft();
            console.log("token", ids[i]);
            console.log("direct tokenURI", directGas);
            assertLt(directGas, 4_200_000, "V2 render above the release ceiling");
        }
    }

    function directTokenURIGas(uint256 tokenId) external view returns (uint256 used) {
        uint256 g = gasleft();
        directRenderer.tokenURI(tokenId);
        used = g - gasleft();
    }

    function _directGasOf(uint256 tokenId) internal view returns (bool ok, uint256 used) {
        bytes memory result;
        (ok, result) = address(this).staticcall(abi.encodeWithSelector(this.directTokenURIGas.selector, tokenId));
        if (ok && result.length == 32) used = abi.decode(result, (uint256));
    }

    /// @notice Slow exhaustive gate. Run alone with a raised aggregate test limit.
    function test_sweepAllDirectTokens() public view {
        uint256 worstGas;
        uint256 worstId;
        uint256 reverts;
        for (uint256 tokenId = 10000; tokenId <= 19999; ++tokenId) {
            (bool ok, uint256 used) = _directGasOf(tokenId);
            if (!ok) {
                ++reverts;
                continue;
            }
            if (used > worstGas) {
                worstGas = used;
                worstId = tokenId;
            }
        }
        console.log("direct sweep worst token", worstId);
        console.log("direct sweep worst gas", worstGas);
        console.log("direct sweep reverts", reverts);
        assertEq(reverts, 0);
        assertLt(worstGas, 4_200_000, "V2 worst-case gas regression");
    }

    function test_rejectsMutatedArtData() public {
        bytes memory badArt = vm.readFileBinary("deployment-data/v2/direct_art.bin");
        badArt[1000] = bytes1(uint8(badArt[1000]) ^ 1);
        address badPointer = SSTORE2.write(badArt);
        vm.expectRevert(RendererV2.InvalidDependency.selector);
        new RendererV2(badPointer, address(packedDescriptor));
    }

    function test_runtimeCodehashAndContractSizeCommitments() public view {
        assertEq(directRenderer.artDataPointer().codehash, directRenderer.ART_DATA_CODEHASH());
        assertLt(address(directRenderer).code.length, 24_576, "renderer exceeds EIP-170");
        assertLt(address(packedDescriptor).code.length, 24_576, "descriptor exceeds EIP-170");
    }
}
