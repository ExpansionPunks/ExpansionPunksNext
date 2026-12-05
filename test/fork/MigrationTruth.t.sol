// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {console} from "forge-std/Test.sol";
import {ForkStack, IERC721Minimal} from "./ForkStack.sol";
import {ExpansionPunksOnchainV2} from "../../src/ExpansionPunksOnchainV2.sol";

/// @notice Migration against the real ERC721Enumerable legacy collection.
/// @dev The unit suite's MockOldPunks is a plain ERC721. Real legacy carries
///      enumerable owner-index bookkeeping on every transfer, so every gas
///      figure measured against the mock is optimistic. These tests measure the
///      truth and derive the gas limit apps/web must set.
contract MigrationTruthTest is ForkStack {
    uint256 internal constant WORST_CASE_TOKEN = 13016; // 3.89M gas tokenURI

    uint256[] internal batchGas;

    function setUp() public {
        _forkMainnet();
        _deployStack();
    }

    // ---------------------------------------------------------------------
    // T3 - real gas envelope
    // ---------------------------------------------------------------------

    function test_gasEnvelopeAgainstRealLegacy() public {
        string memory json = _readForkInputs();
        address[] memory top = vm.parseJsonAddressArray(json, ".topHolders");
        uint256[] memory counts = vm.parseJsonUintArray(json, ".topHolderCounts");

        // A holder large enough to fill a full 25-token batch.
        address whale;
        for (uint256 i; i < top.length; i++) {
            if (counts[i] >= 25 && top[i].code.length == 0) {
                whale = top[i];
                break;
            }
        }
        require(whale != address(0), "no EOA whale with >=25 punks in census");

        uint256[] memory owned = _tokensOf(whale, 25);

        vm.startPrank(whale);
        IERC721Minimal(LEGACY).setApprovalForAll(address(stack.token), true);

        // Single migration, measured against real enumerable legacy.
        uint256 before = gasleft();
        stack.token.migrate(owned[0]);
        uint256 singleGas = before - gasleft();

        // Batches of increasing size, each from a fresh set of tokens.
        uint256 cursor = 1;
        uint256[] memory sizes = new uint256[](4);
        sizes[0] = 2;
        sizes[1] = 5;
        sizes[2] = 10;
        sizes[3] = 7; // 1 + 2 + 5 + 10 + 7 == 25, the full MAX_BATCH_SIZE budget

        for (uint256 s; s < sizes.length; s++) {
            uint256 size = sizes[s];
            if (cursor + size > owned.length) break;
            uint256[] memory batch = new uint256[](size);
            for (uint256 i; i < size; i++) {
                batch[i] = owned[cursor + i];
            }
            cursor += size;

            uint256 b = gasleft();
            stack.token.migrateBatch(batch);
            batchGas.push(b - gasleft());
        }
        vm.stopPrank();

        console.log("");
        console.log("=== migration gas against REAL ERC721Enumerable legacy ===");
        console.log("migrate() single:            ", singleGas);
        uint256 running = 1;
        for (uint256 i; i < batchGas.length; i++) {
            console.log("migrateBatch size / gas:     ", sizes[i], batchGas[i]);
            console.log("  per token:                 ", batchGas[i] / sizes[i]);
            running += sizes[i];
        }

        // The reward hook needs this much headroom AFTER the loop completes.
        uint256 hookReserve = stack.token.REWARDS_CALL_GAS_LIMIT() + stack.token.REWARDS_CALL_GAS_LIMIT() / 63 + 50_000;
        console.log("reward-hook reserve required:", hookReserve);

        uint256 perToken = batchGas.length > 0 ? batchGas[batchGas.length - 1] / sizes[batchGas.length - 1] : singleGas;
        uint256 maxBatchEstimate = perToken * stack.token.MAX_BATCH_SIZE() + hookReserve + 40_000;
        console.log("suggested gas limit, 25-batch:", maxBatchEstimate);

        assertGt(singleGas, 0, "single migration measured nothing");
        assertLt(maxBatchEstimate, 30_000_000, "max batch must fit a mainnet block");
    }

    // ---------------------------------------------------------------------
    // T4 - approval matrix
    // ---------------------------------------------------------------------

    function test_migrationWorksViaSingleTokenApproval() public {
        address holder = _someEoaHolder();
        uint256 tokenId = _tokensOf(holder, 1)[0];

        vm.startPrank(holder);
        IERC721Minimal(LEGACY).approve(address(stack.token), tokenId);
        stack.token.migrate(tokenId);
        vm.stopPrank();

        assertEq(IERC721Minimal(LEGACY).ownerOf(tokenId), DEAD, "legacy token must burn to DEAD");
        assertEq(stack.token.ownerOf(tokenId), holder, "V2 owner must be the migrator");
    }

    function test_migrationWorksViaApprovalForAll() public {
        address holder = _someEoaHolder();
        uint256 tokenId = _tokensOf(holder, 1)[0];

        _migrateAs(holder, tokenId);

        assertEq(IERC721Minimal(LEGACY).ownerOf(tokenId), DEAD, "legacy token must burn to DEAD");
        assertEq(stack.token.ownerOf(tokenId), holder, "V2 owner must be the migrator");
    }

    function test_migrationRevertsWithoutApproval() public {
        address holder = _someEoaHolder();
        uint256 tokenId = _tokensOf(holder, 1)[0];

        vm.prank(holder);
        vm.expectRevert();
        stack.token.migrate(tokenId);
    }

    function test_nonOwnerCannotMigrate() public {
        address holder = _someEoaHolder();
        uint256 tokenId = _tokensOf(holder, 1)[0];

        address attacker = address(0xA11CE);
        vm.prank(attacker);
        vm.expectRevert(bytes("Not owner of old token"));
        stack.token.migrate(tokenId);
    }

    /// @dev A stale marketplace operator must not be able to divert a migration.
    ///      Migration is gated on ownerOf == msg.sender, never on approval alone.
    function test_staleOperatorCannotMigrateOnBehalfOfHolder() public {
        address holder = _someEoaHolder();
        uint256 tokenId = _tokensOf(holder, 1)[0];

        address operator = address(0x09E7A);
        vm.prank(holder);
        IERC721Minimal(LEGACY).setApprovalForAll(operator, true);

        vm.prank(operator);
        vm.expectRevert(bytes("Not owner of old token"));
        stack.token.migrate(tokenId);
    }

    // ---------------------------------------------------------------------
    // T11 - worst case renders after migration
    // ---------------------------------------------------------------------

    function test_worstCaseTokenRendersAfterMigration() public {
        address holder = IERC721Minimal(LEGACY).ownerOf(WORST_CASE_TOKEN);
        if (holder.code.length > 0) {
            console.log("worst-case token is contract-held, forcing migration for the render check");
        }
        _migrateAs(holder, WORST_CASE_TOKEN);

        uint256 before = gasleft();
        string memory uri = stack.token.tokenURI(WORST_CASE_TOKEN);
        uint256 used = before - gasleft();

        console.log("");
        console.log("=== worst-case tokenURI after migration ===");
        console.log("token:        ", WORST_CASE_TOKEN);
        console.log("gas:          ", used);
        console.log("uri bytes:    ", bytes(uri).length);

        assertGt(bytes(uri).length, 0, "worst-case token must render");
        assertLt(used, 30_000_000, "worst-case render must fit a mainnet block");
    }

    // ---------------------------------------------------------------------
    // helpers
    // ---------------------------------------------------------------------

    function _someEoaHolder() internal view returns (address) {
        string memory json = vm.readFile(FORK_INPUTS);
        address[] memory eoas = vm.parseJsonAddressArray(json, ".eoaSample");
        for (uint256 i; i < eoas.length; i++) {
            if (eoas[i].code.length == 0 && IERC721Minimal(LEGACY).balanceOf(eoas[i]) > 0) {
                return eoas[i];
            }
        }
        revert("no usable EOA holder in census sample");
    }

    function _tokensOf(address owner, uint256 count) internal view returns (uint256[] memory ids) {
        uint256 balance = IERC721Minimal(LEGACY).balanceOf(owner);
        require(balance >= count, "holder does not hold enough punks");
        ids = new uint256[](count);
        for (uint256 i; i < count; i++) {
            ids[i] = IERC721Minimal(LEGACY).tokenOfOwnerByIndex(owner, i);
        }
    }
}
