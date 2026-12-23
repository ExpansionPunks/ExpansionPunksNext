// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {console} from "forge-std/Test.sol";
import {ForkStack, IERC721Minimal} from "./ForkStack.sol";

/// @notice T7, done properly: does migration get more expensive as DEAD's owner
///         enumeration fills toward 10,000 entries?
/// @dev The sweep's first/last samples could not answer this. They compare
///      different holders at different points in one long transaction, so they
///      conflate depth with holder-specific state.
///
///      This isolates the variable. `gasleft()` deltas around a single call are
///      unaffected by refund timing (refunds are applied at transaction end, not
///      per call), so the instrument is sound; what the sweep lacked was a
///      controlled comparison, not a refund correction.
contract StateGrowthTest is ForkStack {
    function setUp() public {
        _forkMainnet();
        _deployStack();
    }

    /// @dev Isolates the one operation whose cost could depend on DEAD's list:
    ///      `legacy.transferFrom(holder, DEAD, id)`. Measured at depth 0 and
    ///      again after ~9,000 tokens have been pushed into DEAD's enumeration,
    ///      using the same holder profile both times.
    function test_legacyTransferToDeadCostIsFlatAcrossDepth() public {
        uint256 shallow = _measureTransferAtCurrentDepth();
        uint256 shallowDepth = IERC721Minimal(LEGACY).balanceOf(DEAD);

        uint256 grown = _growDeadEnumeration(9_000);

        uint256 deep = _measureTransferAtCurrentDepth();
        uint256 deepDepth = IERC721Minimal(LEGACY).balanceOf(DEAD);

        console.log("");
        console.log("=== legacy transferFrom -> DEAD, by enumeration depth ===");
        console.log("shallow depth (DEAD balance):", shallowDepth);
        console.log("  gas:                       ", shallow);
        console.log("tokens pushed into DEAD:     ", grown);
        console.log("deep depth (DEAD balance):   ", deepDepth);
        console.log("  gas:                       ", deep);

        if (deep > shallow) {
            console.log("difference (deep - shallow): ", deep - shallow);
        } else {
            console.log("difference (shallow - deep): ", shallow - deep);
        }

        // Single-punk holders are deliberately left untouched so there is always
        // a like-for-like holder to measure, which caps how much can be moved.
        assertGt(deepDepth, shallowDepth + 5_000, "did not actually grow the enumeration");

        // ERC721Enumerable appends with a push and removes with swap-and-pop,
        // both O(1). Cost must not scale with the list. A tolerance of 5,000 gas
        // covers warm/cold differences between the two sampled holders.
        uint256 delta = deep > shallow ? deep - shallow : shallow - deep;
        assertLt(delta, 5_000, "transfer-to-DEAD cost varies with enumeration depth");
    }

    /// @dev End-to-end `migrate()` at both depths, each measured as its own
    ///      isolated call.
    function test_migrateCostIsFlatAcrossDepth() public {
        uint256 shallow = _measureMigrateAtCurrentDepth();
        _growDeadEnumeration(9_000);
        uint256 deep = _measureMigrateAtCurrentDepth();

        console.log("");
        console.log("=== migrate() by enumeration depth ===");
        console.log("shallow:", shallow);
        console.log("deep:   ", deep);
        uint256 delta = deep > shallow ? deep - shallow : shallow - deep;
        console.log("delta:  ", delta);

        // Wider tolerance than the isolated transfer: migrate() also touches the
        // distributor, whose totals are cold on the first call and warm later,
        // and mints into a V2 contract whose storage differs between the points.
        assertLt(delta, 40_000, "migrate cost varies materially with enumeration depth");
    }

    // ---------------------------------------------------------------------
    // helpers
    // ---------------------------------------------------------------------

    /// @dev Finds an EOA holding exactly one punk and measures the isolated
    ///      legacy transfer, then reverts so the measurement leaves no trace.
    function _measureTransferAtCurrentDepth() internal returns (uint256 used) {
        address holder = _singlePunkEoa();
        uint256 tokenId = IERC721Minimal(LEGACY).tokenOfOwnerByIndex(holder, 0);

        uint256 snapshot = vm.snapshotState();
        vm.startPrank(holder);
        // Warm the participants first so the measurement reflects steady-state
        // cost rather than one-off cold-access charges.
        IERC721Minimal(LEGACY).balanceOf(DEAD);
        uint256 before = gasleft();
        IERC721Minimal(LEGACY).transferFrom(holder, DEAD, tokenId);
        used = before - gasleft();
        vm.stopPrank();
        vm.revertToState(snapshot);
    }

    function _measureMigrateAtCurrentDepth() internal returns (uint256 used) {
        address holder = _singlePunkEoa();
        uint256 tokenId = IERC721Minimal(LEGACY).tokenOfOwnerByIndex(holder, 0);

        uint256 snapshot = vm.snapshotState();
        vm.startPrank(holder);
        IERC721Minimal(LEGACY).setApprovalForAll(address(stack.token), true);
        uint256 before = gasleft();
        stack.token.migrate(tokenId);
        used = before - gasleft();
        vm.stopPrank();
        vm.revertToState(snapshot);
    }

    /// @dev Pushes tokens into DEAD's enumeration with direct legacy transfers,
    ///      which is far cheaper than migrating and moves the only variable
    ///      under test.
    function _growDeadEnumeration(uint256 target) internal returns (uint256 moved) {
        string memory json = _readForkInputs();
        address[] memory owners = vm.parseJsonAddressArray(json, ".allOwners");

        for (uint256 i; i < owners.length && moved < target; i++) {
            address owner = owners[i];
            if (owner == DEAD) continue;
            uint256 balance = IERC721Minimal(LEGACY).balanceOf(owner);
            if (balance <= 1) continue; // leave single-punk holders for measuring

            uint256 take = balance - 1;
            if (moved + take > target) take = target - moved;

            uint256[] memory ids = new uint256[](take);
            for (uint256 k; k < take; k++) {
                ids[k] = IERC721Minimal(LEGACY).tokenOfOwnerByIndex(owner, k);
            }
            vm.startPrank(owner);
            for (uint256 k; k < take; k++) {
                IERC721Minimal(LEGACY).transferFrom(owner, DEAD, ids[k]);
            }
            vm.stopPrank();
            moved += take;
        }
    }

    function _singlePunkEoa() internal view returns (address) {
        string memory json = vm.readFile(FORK_INPUTS);
        address[] memory owners = vm.parseJsonAddressArray(json, ".allOwners");
        for (uint256 i = owners.length; i > 0; i--) {
            address candidate = owners[i - 1];
            if (candidate == DEAD) continue;
            if (candidate.code.length != 0) continue;
            if (IERC721Minimal(LEGACY).balanceOf(candidate) == 1) return candidate;
        }
        revert("no single-punk EOA available");
    }
}
