// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {console} from "forge-std/Test.sol";
import {ForkStack, IERC721Minimal} from "./ForkStack.sol";
import {ExpansionPunksOnchainV2} from "../../src/ExpansionPunksOnchainV2.sol";
import {RewardsDistributor} from "../../src/RewardsDistributor.sol";

/// @notice T8 — invariants driven by an actor set drawn from real mainnet
///         holders, not synthetic addresses.
/// @dev The handler migrates randomised slices of real holders' real positions
///      and exercises the pending-withdrawal recovery path. Invariants assert the accounting
///      identities that must hold no matter what order any of that happens in.
contract MigrationInvariantsTest is ForkStack {
    MigrationHandler internal handler;

    function setUp() public {
        _forkMainnet();
        _deployStack();

        string memory json = _readForkInputs();
        address[] memory owners = vm.parseJsonAddressArray(json, ".allOwners");

        // Take a bounded slice of real holders as actors. The full 3,193 would
        // make each invariant run needlessly slow without adding coverage.
        uint256 actorCount = 120;
        address[] memory actors = new address[](actorCount);
        for (uint256 i; i < actorCount; i++) {
            actors[i] = owners[i];
        }

        handler = new MigrationHandler(stack.token, stack.rewards, LEGACY, actors);
        targetContract(address(handler));
    }

    /// forge-config: default.invariant.runs = 24
    /// forge-config: default.invariant.depth = 24
    /// forge-config: default.invariant.fail-on-revert = false
    function invariant_migrationAccountingHolds() public view {
        uint256 migrated = stack.token.totalMigrated();
        uint256 credited = stack.rewards.totalYear1();
        uint256 basePerPunk = stack.basePerPunk;

        // 1. Never more than the reachable supply. 10,000 minus the two at DEAD.
        assertLe(migrated, 9_998, "migrated more than the reachable supply");

        // 2. Every migration is credited exactly once, and only once.
        assertEq(credited, migrated, "credited count diverged from migrated count");

        // 3. DEAD accumulates exactly the migrations plus the two already there.
        assertEq(
            IERC721Minimal(LEGACY).balanceOf(DEAD), migrated + 2, "legacy DEAD balance diverged from migration count"
        );

        // 4. ETH that left the distributor equals what was credited minus what is
        //    still owed. Forced ETH is added back because it was never part of
        //    the funding.
        uint256 startingBalance = FUNDING_TARGET_WEI + stack.forcedEth;
        uint256 left = startingBalance - address(stack.rewards).balance;
        uint256 owed = handler.owedTotal();
        assertEq(left, credited * basePerPunk - owed, "base outflow does not reconcile");

        // 5. The participation pool is never raided to pay base rewards. This is
        //    the invariant that matters most: participation claims must remain
        //    fully funded no matter how many base rewards have been pushed.
        assertGe(
            address(stack.rewards).balance,
            PARTICIPATION_TOTAL_WEI + owed,
            "distributor balance fell below participation plus outstanding pending"
        );
    }

    /// forge-config: default.invariant.runs = 24
    /// forge-config: default.invariant.depth = 24
    /// forge-config: default.invariant.fail-on-revert = false
    function invariant_noTokenMigratesTwice() public view {
        // Sum of per-actor V2 balances can never exceed total migrations, and a
        // double migration would break the equality in invariant 3 above. This
        // checks the complementary direction: no V2 token exists without a
        // corresponding legacy burn.
        assertEq(
            stack.token.totalMigrated(),
            IERC721Minimal(LEGACY).balanceOf(DEAD) - 2,
            "V2 supply and legacy burns diverged"
        );
    }
}

/// @notice Drives randomised migrations and recovery calls from real holders.
contract MigrationHandler {
    ExpansionPunksOnchainV2 internal immutable token;
    RewardsDistributor internal immutable rewards;
    address internal immutable legacy;
    address[] internal actors;

    uint256 public migrateCalls;
    uint256 public withdrawCalls;

    constructor(
        ExpansionPunksOnchainV2 token_,
        RewardsDistributor rewards_,
        address legacy_,
        address[] memory actors_
    ) {
        token = token_;
        rewards = rewards_;
        legacy = legacy_;
        actors = actors_;
    }

    function migrateSome(uint256 actorSeed, uint256 countSeed) external {
        address actor = actors[actorSeed % actors.length];
        uint256 balance = IERC721Minimal(legacy).balanceOf(actor);
        if (balance == 0) return;

        uint256 cap = token.MAX_BATCH_SIZE();
        uint256 count = (countSeed % (balance < cap ? balance : cap)) + 1;

        uint256[] memory ids = new uint256[](count);
        for (uint256 i; i < count; i++) {
            ids[i] = IERC721Minimal(legacy).tokenOfOwnerByIndex(actor, i);
        }

        vm.prank(actor);
        IERC721Minimal(legacy).setApprovalForAll(address(token), true);
        vm.prank(actor);
        if (count == 1) {
            token.migrate(ids[0]);
        } else {
            token.migrateBatch(ids);
        }
        migrateCalls++;
    }

    /// @dev Only actors migrate, so their credits are every pending credit.
    function owedTotal() external view returns (uint256 owed) {
        for (uint256 i; i < actors.length; ++i) {
            owed += rewards.pending(actors[i]);
        }
    }

    function withdrawPending(uint256 actorSeed) external {
        address actor = actors[actorSeed % actors.length];
        if (rewards.pending(actor) == 0) return;
        vm.prank(actor);
        rewards.withdrawPending(actor);
        withdrawCalls++;
    }

    Vm internal constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
}

interface Vm {
    function prank(address) external;
}
