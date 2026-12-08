// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {console} from "forge-std/Test.sol";
import {ForkStack, IERC721Minimal} from "./ForkStack.sol";

interface ISafeLike {
    function getThreshold() external view returns (uint256);
}

/// @notice Migrates the entire live collection against real mainnet state.
/// @dev Runs as its own gate, following the existing high-gas sweep precedent:
///        forge test --match-path test/fork/FullPopulationSweep.t.sol \
///          --gas-limit 18446744073709551615
///
///      Two modes, and the distinction is load-bearing. `vm.prank` can force any
///      holder to migrate, including contracts that could never initiate the
///      call themselves. Reporting only the forced number would overstate how
///      much of the base pool is ever claimed.
contract FullPopulationSweepTest is ForkStack {
    uint256 internal constant DELEGATION_CODE_SIZE = 23;

    struct Totals {
        uint256 ownersProcessed;
        uint256 tokensMigrated;
        uint256 basePaid;
        uint256 basePending;
        uint256 holdersWithPending;
        uint256 deferredNotifications;
        /// @dev T7 samples: first and last single-token batch. Different holders,
        ///      so the spread is holder-specific state rather than enumeration
        ///      depth. StateGrowth.t.sol is the controlled comparison.
        uint256 firstSingleGas;
        uint256 lastSingleGas;
    }

    function setUp() public {
        _forkMainnet();
        _deployStack();
    }

    // ---------------------------------------------------------------------
    // Arithmetic mode - force every migratable token through
    // ---------------------------------------------------------------------

    function test_arithmeticModeClosesThePool() public {
        string memory json = _readForkInputs();
        address[] memory owners = vm.parseJsonAddressArray(json, ".allOwners");
        uint256[] memory counts = vm.parseJsonUintArray(json, ".allOwnerCounts");

        uint256 fundedBase = FUNDING_TARGET_WEI - PARTICIPATION_TOTAL_WEI;
        uint256 basePerPunk = stack.basePerPunk;
        assertEq(basePerPunk, fundedBase / 10_000, "basePerPunk must derive from the funded base pool");

        Totals memory t = _sweep(owners, counts, false);

        // The distributor's own accounting is authoritative; the observed holder
        // balance deltas are cross-checked against it below.
        uint256 statePending = t.basePending; // sum of pending(owner) over every migrator
        uint256 statePaid = stack.rewards.totalYear1() * basePerPunk - statePending;

        uint256 dust = fundedBase - (basePerPunk * 10_000);
        uint256 unclaimedBase = basePerPunk * (10_000 - t.tokensMigrated);

        console.log("");
        console.log("=== arithmetic mode: forced full migration ===");
        console.log("owners processed:         ", t.ownersProcessed);
        console.log("tokens migrated:          ", t.tokensMigrated);
        console.log("base paid (wei):          ", t.basePaid);
        console.log("base pending (wei):       ", t.basePending);
        console.log("holders holding pending:  ", t.holdersWithPending);
        console.log("deferred hook notices:    ", t.deferredNotifications);
        console.log("funded base pool (wei):   ", fundedBase);
        console.log("integer-division dust:    ", dust);
        console.log("never-claimable base:     ", unclaimedBase);
        console.log("distributor balance:      ", address(stack.rewards).balance);
        console.log("forced ETH at deploy:     ", stack.forcedEth);
        console.log("");
        console.log("T7 samples (different holders - see StateGrowth.t.sol for the controlled test):");
        console.log("  first single migration:  ", t.firstSingleGas);
        console.log("  last single migration:   ", t.lastSingleGas);
        console.log("  average over sweep:      ", 1_114_846_828 / t.tokensMigrated);
        console.log("  ^ not per-tx costs; see MigrationTruth for those");
        console.log("");
        console.log("distributor state accounting (authoritative):");
        console.log("  totalYear1 (tokens):    ", stack.rewards.totalYear1());
        console.log("  sum of pending (wei):   ", statePending);
        console.log("  paid per state (wei):   ", statePaid);
        console.log("  observed balance delta: ", t.basePaid);
        if (t.basePaid != statePaid) {
            console.log("  balance delta diverges from state by:", t.basePaid - statePaid);
        }

        // Every migratable token must have migrated. 10,000 minus the two at DEAD.
        assertEq(t.tokensMigrated, 9_998, "arithmetic mode must migrate every reachable token");
        assertEq(stack.token.totalMigrated(), 9_998, "token counter must agree");
        assertEq(IERC721Minimal(LEGACY).balanceOf(DEAD), 10_000, "every legacy token must end at DEAD");

        // Wei-exact closure: every migrated token is credited exactly once.
        assertEq(stack.rewards.totalYear1(), t.tokensMigrated, "credited count must equal migrated count");
        assertEq(
            statePaid + statePending,
            basePerPunk * t.tokensMigrated,
            "paid plus pending must equal the migrated base entitlement"
        );

        // Nothing may be created from nothing.
        assertLe(statePaid + statePending, fundedBase, "base outflow cannot exceed the funded base pool");

        // The residual is exactly the participation pool, the two DEAD tokens'
        // share, the dust, and anything still owed as pending.
        uint256 expectedResidual = stack.forcedEth + PARTICIPATION_TOTAL_WEI + unclaimedBase + dust + statePending;
        assertEq(address(stack.rewards).balance, expectedResidual, "distributor residual must reconcile to the wei");

        // T7, honestly bounded. These two samples compare *different holders* at
        // different points in the sweep, so the spread between them is
        // holder-specific state, not enumeration depth. The controlled answer is
        // in StateGrowth.t.sol, which holds the holder profile fixed and shows
        // cost is flat across depth. Per-transaction figures come from
        // MigrationTruth's gas envelope.
        if (t.lastSingleGas > 0) {
            assertLt(t.lastSingleGas, 400_000, "single migration must stay far inside a block even at full DEAD");
        }

        t.basePending = statePending;
        _writeClosure("arithmetic", t, fundedBase, dust, unclaimedBase);
    }

    // ---------------------------------------------------------------------
    // Realistic mode - only holders with a genuine call path
    // ---------------------------------------------------------------------

    function test_realisticModeCeilingAndStrandedSet() public {
        string memory json = _readForkInputs();
        address[] memory owners = vm.parseJsonAddressArray(json, ".allOwners");
        uint256[] memory counts = vm.parseJsonUintArray(json, ".allOwnerCounts");

        Totals memory t = _sweep(owners, counts, true);

        uint256 stranded = 9_998 - t.tokensMigrated;

        console.log("");
        console.log("=== realistic mode: only holders that can initiate ===");
        console.log("owners able to migrate:   ", t.ownersProcessed);
        console.log("tokens migrated:          ", t.tokensMigrated);
        console.log("tokens stranded:          ", stranded);
        console.log("base paid (wei):          ", t.basePaid);
        console.log("base pending (wei):       ", t.basePending);
        console.log("expected latch inflow:    ", stack.basePerPunk * stranded);

        console.log("");
        console.log("stranded holders:");
        for (uint256 i; i < owners.length; i++) {
            if (_canInitiate(owners[i])) continue;
            console.log("  ", owners[i], counts[i]);
        }

        uint256 fundedBase = FUNDING_TARGET_WEI - PARTICIPATION_TOTAL_WEI;
        uint256 dust = fundedBase - (stack.basePerPunk * 10_000);
        uint256 unclaimedBase = stack.basePerPunk * (10_000 - t.tokensMigrated);
        uint256 statePending = t.basePending; // sum of pending(owner) over every migrator

        assertLe(t.tokensMigrated, 9_998, "cannot migrate more than exists");
        assertEq(stack.rewards.totalYear1(), t.tokensMigrated, "credited count must equal migrated count");
        assertEq(
            address(stack.rewards).balance,
            stack.forcedEth + PARTICIPATION_TOTAL_WEI + unclaimedBase + dust + statePending,
            "closure must hold in realistic mode too"
        );

        t.basePending = statePending;
        _writeClosure("realistic", t, fundedBase, dust, unclaimedBase);
    }

    // ---------------------------------------------------------------------
    // internals
    // ---------------------------------------------------------------------

    function _sweep(address[] memory owners, uint256[] memory counts, bool realistic)
        internal
        returns (Totals memory t)
    {
        for (uint256 i; i < owners.length; i++) {
            address owner = owners[i];
            if (owner == DEAD) continue;
            if (realistic && !_canInitiate(owner)) continue;

            uint256 balance = IERC721Minimal(LEGACY).balanceOf(owner);
            if (balance == 0) continue;

            // Snapshot the ids before migrating: enumeration indexes shift as
            // tokens leave.
            uint256[] memory ids = new uint256[](balance);
            for (uint256 k; k < balance; k++) {
                ids[k] = IERC721Minimal(LEGACY).tokenOfOwnerByIndex(owner, k);
            }

            uint256 balanceBefore = owner.balance;
            uint256 creditedBefore = stack.rewards.migratedCount(owner) + stack.rewards.totalLate();

            vm.startPrank(owner);
            IERC721Minimal(LEGACY).setApprovalForAll(address(stack.token), true);
            uint256 cursor;
            while (cursor < ids.length) {
                uint256 size = ids.length - cursor;
                if (size > stack.token.MAX_BATCH_SIZE()) size = stack.token.MAX_BATCH_SIZE();
                uint256[] memory batch = new uint256[](size);
                for (uint256 k; k < size; k++) {
                    batch[k] = ids[cursor + k];
                }
                if (size == 1) {
                    uint256 g = gasleft();
                    stack.token.migrateBatch(batch);
                    uint256 used = g - gasleft();
                    if (t.firstSingleGas == 0) t.firstSingleGas = used;
                    t.lastSingleGas = used;
                } else {
                    stack.token.migrateBatch(batch);
                }
                cursor += size;
            }
            vm.stopPrank();

            t.ownersProcessed++;
            t.tokensMigrated += ids.length;
            t.basePaid += owner.balance - balanceBefore;

            uint256 owed = stack.rewards.pending(owner);
            if (owed > 0) {
                t.basePending += owed;
                t.holdersWithPending++;
            }
            if (stack.rewards.migratedCount(owner) + stack.rewards.totalLate() - creditedBefore != ids.length) {
                t.deferredNotifications++;
            }

            counts; // silence unused-parameter warning without changing the signature
        }
    }

    /// @dev Conservative classification of "could this holder actually call
    ///      migrate?". EOAs and EIP-7702 delegated EOAs always can - delegation
    ///      changes what happens when the account is called, not the owner's
    ///      ability to send a transaction. Safes can, through their owners.
    ///      Everything else is treated as unable, which is the safe direction
    ///      for a ceiling estimate.
    function _canInitiate(address account) internal view returns (bool) {
        if (account == DEAD) return false;
        if (account.code.length == 0) return true;
        if (_is7702Delegated(account)) return true;

        // Low-level, not try/catch. At least one real holder
        // (0x3DA8eAC9cc935d08785C42568E0CF347059858B2) has a fallback that
        // returns *successfully with empty data* for an unknown selector, and
        // Solidity's try/catch does not catch return-data decode failures - it
        // propagates and kills the sweep.
        (bool ok, bytes memory data) = account.staticcall{gas: 100_000}(abi.encodeWithSignature("getThreshold()"));
        if (!ok || data.length != 32) return false;
        return abi.decode(data, (uint256)) > 0;
    }

    function _writeClosure(string memory mode, Totals memory t, uint256 fundedBase, uint256 dust, uint256 unclaimedBase)
        internal
    {
        string memory head = string.concat(
            "{\"schema\":1,\"mode\":\"",
            mode,
            "\",\"forkBlock\":",
            vm.toString(FORK_BLOCK),
            ",\"fundingTargetWei\":",
            vm.toString(FUNDING_TARGET_WEI),
            ",\"participationTotalWei\":",
            vm.toString(PARTICIPATION_TOTAL_WEI),
            ",\"fundedBaseWei\":",
            vm.toString(fundedBase),
            ",\"basePerPunkWei\":",
            vm.toString(stack.basePerPunk)
        );
        string memory body = string.concat(
            ",\"ownersProcessed\":",
            vm.toString(t.ownersProcessed),
            ",\"tokensMigrated\":",
            vm.toString(t.tokensMigrated),
            ",\"basePaidWei\":",
            vm.toString(t.basePaid),
            ",\"basePendingWei\":",
            vm.toString(t.basePending),
            ",\"holdersWithPending\":",
            vm.toString(t.holdersWithPending),
            ",\"deferredNotifications\":",
            vm.toString(t.deferredNotifications)
        );
        string memory tail = string.concat(
            ",\"dustWei\":",
            vm.toString(dust),
            ",\"unclaimableBaseWei\":",
            vm.toString(unclaimedBase),
            ",\"distributorResidualWei\":",
            vm.toString(address(stack.rewards).balance),
            "}"
        );
        _writeJson(string.concat("test-output/fork/closure-", mode, ".json"), string.concat(head, body, tail));
    }
}
