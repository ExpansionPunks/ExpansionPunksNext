// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {console} from "forge-std/Test.sol";
import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {ForkBase} from "./ForkBase.sol";
import {IERC721Minimal} from "./ForkStack.sol";

/// @dev Byte-for-byte the legacy stand-in used by the unit suite
///      (test/ExpansionPunksOnchain.t.sol:16).
contract MockOldPunks is ERC721 {
    constructor() ERC721("Mock Old Punks", "MOP") {}

    function mint(address to, uint256 tokenId) external {
        _mint(to, tokenId);
    }
}

/// @notice Quantifies how far the unit suite's mock legacy diverges from the real
///         ERC721Enumerable collection on the one operation migration depends on.
/// @dev `_migrate` calls `oldContract.transferFrom(msg.sender, DEAD, tokenId)`.
///      That single call is where the mock and reality part company: real legacy
///      maintains owner and global token indexes, the mock maintains neither.
contract MockVsRealLegacyTest is ForkBase {
    function setUp() public {
        _forkMainnet();
    }

    function test_transferFromCostMockVersusReal() public {
        // --- real legacy, a genuine current holder -------------------------
        uint256 realTokenId = 10000;
        address realHolder = IERC721Minimal(LEGACY).ownerOf(realTokenId);

        vm.startPrank(realHolder);
        uint256 before = gasleft();
        IERC721Minimal(LEGACY).transferFrom(realHolder, DEAD, realTokenId);
        uint256 realGas = before - gasleft();
        vm.stopPrank();

        // --- the mock the unit suite uses, same operation ------------------
        MockOldPunks mock = new MockOldPunks();
        address mockHolder = address(0xB0C4);
        mock.mint(mockHolder, realTokenId);

        vm.startPrank(mockHolder);
        before = gasleft();
        mock.transferFrom(mockHolder, DEAD, realTokenId);
        uint256 mockGas = before - gasleft();
        vm.stopPrank();

        console.log("");
        console.log("=== legacy transferFrom: mock vs reality ===");
        console.log("real ERC721Enumerable:", realGas);
        console.log("MockOldPunks (plain):  ", mockGas);
        console.log("understated by:        ", realGas - mockGas);
        console.log("real cost is x/100 of mock:", (realGas * 100) / mockGas);

        assertGt(realGas, mockGas, "expected real enumerable legacy to cost more than the mock");
    }
}
