// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {console} from "forge-std/Test.sol";
import {ForkStack, IERC721Minimal} from "./ForkStack.sol";
import {ISafe} from "./SafeExec.sol";

/// @notice The treasury Safe migrating its own punks through a genuine
///         `execTransaction`, and receiving the base reward through its real
///         `receive()`.
/// @dev Uses the approved-hash signature scheme (v = 1) so no private keys are
///      needed: each owner is impersonated to call `approveHash`, exactly as an
///      owner would on-chain, then anyone may execute. This exercises the real
///      Safe envelope, threshold, nonce, and gas accounting.
///
///      This matters because if a Safe's receive costs more than
///      `BASE_PUSH_GAS_LIMIT` = 50,000, the DAO's own treasury lands in
///      `pending[]` and must call `withdrawPending` within 365 days.
contract SafeMigratorTest is ForkStack {
    ISafe internal safe;

    function setUp() public {
        _forkMainnet();
        _deployStack();
        safe = _safe();
    }

    function test_treasurySafeMigratesItsOwnPunks() public {
        uint256 held = IERC721Minimal(LEGACY).balanceOf(TREASURY_SAFE);
        assertGt(held, 0, "treasury Safe holds no punks");

        console.log("");
        console.log("=== treasury Safe as migrator ===");
        console.log("Safe version:   ", safe.VERSION());
        console.log("owners:         ", safe.getOwners().length);
        console.log("threshold:      ", safe.getThreshold());
        console.log("nonce:          ", safe.nonce());
        console.log("punks held:     ", held);

        uint256[] memory ids = new uint256[](held);
        for (uint256 i; i < held; i++) {
            ids[i] = IERC721Minimal(LEGACY).tokenOfOwnerByIndex(TREASURY_SAFE, i);
        }

        // Transaction 1: approve the migration contract on the legacy collection.
        _execFromSafe(
            LEGACY, 0, abi.encodeWithSignature("setApprovalForAll(address,bool)", address(stack.token), true)
        );
        assertTrue(
            IERC721Minimal(LEGACY).isApprovedForAll(TREASURY_SAFE, address(stack.token)),
            "Safe approval did not take effect"
        );

        // Transaction 2: migrate the whole position in one batch.
        uint256 balanceBefore = TREASURY_SAFE.balance;
        _execFromSafe(address(stack.token), 0, abi.encodeWithSignature("migrateBatch(uint256[])", ids));

        for (uint256 i; i < ids.length; i++) {
            assertEq(IERC721Minimal(LEGACY).ownerOf(ids[i]), DEAD, "legacy punk must burn to DEAD");
            assertEq(stack.token.ownerOf(ids[i]), TREASURY_SAFE, "Safe must own the migrated punk");
        }

        uint256 expectedReward = stack.basePerPunk * held;
        uint256 received = TREASURY_SAFE.balance - balanceBefore;
        uint256 pending = stack.rewards.pending(TREASURY_SAFE);

        console.log("base reward owed:", expectedReward);
        console.log("received direct: ", received);
        console.log("held as pending: ", pending);

        assertEq(received + pending, expectedReward, "the Safe must be credited its full base reward");

        // The headline question: does a Safe's receive() fit in 50,000 gas?
        if (pending == 0) {
            console.log("RESULT: the treasury Safe receives the base push directly at 50k gas.");
        } else {
            console.log("RESULT: the treasury Safe FAILS the 50k push and must call withdrawPending.");
        }
        assertEq(pending, 0, "treasury Safe should receive its base reward directly");
    }

    /// @dev Measures the Safe's bare ETH-receive cost, independent of migration.
    function test_safeReceiveCostAgainstPushLimit() public {
        Prober prober = new Prober();
        vm.deal(address(prober), 1 ether);

        uint256 minimum = 0;
        for (uint256 gasBudget = 2_300; gasBudget <= 60_000; gasBudget += 100) {
            if (prober.push(TREASURY_SAFE, stack.basePerPunk, gasBudget)) {
                minimum = gasBudget;
                break;
            }
        }

        console.log("");
        console.log("=== treasury Safe ETH receive cost ===");
        console.log("minimum forwarded gas that succeeds:", minimum);
        console.log("BASE_PUSH_GAS_LIMIT:                ", uint256(50_000));

        assertGt(minimum, 0, "Safe never accepted ETH within 60k gas");
        assertLt(minimum, 50_000, "Safe receive must fit inside BASE_PUSH_GAS_LIMIT");
    }

}

contract Prober {
    receive() external payable {}

    function push(address to, uint256 amount, uint256 gasLimit) external returns (bool ok) {
        (ok,) = to.call{value: amount, gas: gasLimit}("");
    }
}
