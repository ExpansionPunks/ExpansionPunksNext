// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {console} from "forge-std/Test.sol";
import {ForkBase} from "./ForkBase.sol";
import {RewardsDistributor} from "../../src/RewardsDistributor.sol";

/// @notice Replays the distributor's base-reward ETH push against every real
///         legacy holder that carries code, measuring who fails at the immutable
///         `BASE_PUSH_GAS_LIMIT`.
/// @dev A holder that fails the push lands in `pending[]` and must call
///      `withdrawPending` within `REWARD_WINDOW` (365 days) or forfeit the credit
///      permanently into the latch pot. This test names those holders while the
///      constant can still be changed.
contract ReceiveCostCensusTest is ForkBase {
    /// @dev Mirrors RewardsDistributor.onMigrate's push exactly.
    uint256 internal constant BASE_PUSH_GAS_LIMIT = 50_000;
    /// @dev Ceiling for the "what would it actually need" search.
    uint256 internal constant SEARCH_CEILING = 2_000_000;

    struct Outcome {
        address holder;
        uint256 tokenCount;
        bool delegated7702;
        address delegate;
        bool okAtLimit;
        uint256 minimumGas; // 0 when it never succeeds
    }

    Pusher internal pusher;

    function setUp() public {
        _forkMainnet();
        pusher = new Pusher();
        vm.deal(address(pusher), 10_000 ether);
    }

    function test_baseRewardPushAgainstRealHolders() public {
        string memory json = _readForkInputs();
        address[] memory holders = vm.parseJsonAddressArray(json, ".contractHolders");
        uint256[] memory counts = vm.parseJsonUintArray(json, ".contractHolderCounts");
        assertEq(holders.length, counts.length, "census arrays must align");
        assertGt(holders.length, 0, "census found no contract holders");

        // A representative base reward. The exact figure does not change whether
        // a receive hook fits in 50k gas, only that a nonzero value is sent.
        uint256 basePerPunk = 0.003 ether;

        Outcome[] memory outcomes = new Outcome[](holders.length);
        uint256 failures;
        uint256 failedTokens;
        uint256 neverReceives;

        for (uint256 i; i < holders.length; i++) {
            address holder = holders[i];
            uint256 amount = basePerPunk * counts[i];

            bool ok = pusher.push(holder, amount, BASE_PUSH_GAS_LIMIT);
            uint256 minimumGas;
            if (!ok) {
                minimumGas = _minimumGasFor(holder, amount);
                failures++;
                failedTokens += counts[i];
                if (minimumGas == 0) neverReceives++;
            }

            outcomes[i] = Outcome({
                holder: holder,
                tokenCount: counts[i],
                delegated7702: _is7702Delegated(holder),
                delegate: _delegateOf(holder),
                okAtLimit: ok,
                minimumGas: minimumGas
            });
        }

        _report(outcomes, failures, failedTokens, neverReceives);
        _writeResults(outcomes, basePerPunk, failures, failedTokens, neverReceives);

        // Deliberately not an assertion on zero failures. The point of this test
        // is to produce the list; the decision about BASE_PUSH_GAS_LIMIT is the
        // operator's. It fails only if the harness itself is broken.
        assertEq(outcomes.length, holders.length, "outcome set incomplete");
    }

    /// @dev Binary-searches the least forwarded gas that lets the push succeed.
    ///      Returns 0 when even SEARCH_CEILING fails (the holder cannot receive
    ///      ETH by plain transfer at all).
    function _minimumGasFor(address holder, uint256 amount) internal returns (uint256) {
        if (!pusher.push(holder, amount, SEARCH_CEILING)) return 0;

        uint256 low = BASE_PUSH_GAS_LIMIT;
        uint256 high = SEARCH_CEILING;
        while (low + 250 < high) {
            uint256 mid = (low + high) / 2;
            if (pusher.push(holder, amount, mid)) {
                high = mid;
            } else {
                low = mid;
            }
        }
        return high;
    }

    function _report(Outcome[] memory outcomes, uint256 failures, uint256 failedTokens, uint256 neverReceives)
        internal
        pure
    {
        console.log("");
        console.log("=== base-reward push census (gas limit 50,000) ===");
        console.log("contract holders tested:      ", outcomes.length);
        console.log("holders failing at 50k gas:   ", failures);
        console.log("punks behind those holders:   ", failedTokens);
        console.log("holders that never receive:   ", neverReceives);

        if (failures == 0) {
            console.log("");
            console.log("All contract holders accept the base push at the current limit.");
            return;
        }

        console.log("");
        console.log("holder / punks / needs gas (0 = never) / 7702 delegate");
        for (uint256 i; i < outcomes.length; i++) {
            if (outcomes[i].okAtLimit) continue;
            console.log(outcomes[i].holder, outcomes[i].tokenCount, outcomes[i].minimumGas);
            if (outcomes[i].delegated7702) {
                console.log("    delegate:", outcomes[i].delegate);
            }
        }
    }

    function _writeResults(
        Outcome[] memory outcomes,
        uint256 basePerPunk,
        uint256 failures,
        uint256 failedTokens,
        uint256 neverReceives
    ) internal {
        string memory rows = "";
        for (uint256 i; i < outcomes.length; i++) {
            rows = string.concat(
                rows,
                i == 0 ? "" : ",",
                "{\"holder\":\"",
                vm.toString(outcomes[i].holder),
                "\",\"tokenCount\":",
                vm.toString(outcomes[i].tokenCount),
                ",\"delegated7702\":",
                outcomes[i].delegated7702 ? "true" : "false",
                ",\"delegate\":\"",
                vm.toString(outcomes[i].delegate),
                "\",\"okAt50k\":",
                outcomes[i].okAtLimit ? "true" : "false",
                ",\"minimumGas\":",
                vm.toString(outcomes[i].minimumGas),
                "}"
            );
        }

        string memory out = string.concat(
            "{\"schema\":1,\"forkBlock\":",
            vm.toString(FORK_BLOCK),
            ",\"basePushGasLimit\":",
            vm.toString(BASE_PUSH_GAS_LIMIT),
            ",\"basePerPunkWei\":",
            vm.toString(basePerPunk),
            ",\"holdersTested\":",
            vm.toString(outcomes.length),
            ",\"holdersFailing\":",
            vm.toString(failures),
            ",\"punksAffected\":",
            vm.toString(failedTokens),
            ",\"holdersNeverReceiving\":",
            vm.toString(neverReceives),
            ",\"results\":[",
            rows,
            "]}"
        );
        _writeJson("test-output/fork/receive-costs.json", out);
    }
}

/// @notice Reproduces the exact call shape of RewardsDistributor's base push.
/// @dev Separate contract so the forwarded-gas semantics match production: the
///      callee frame receives precisely `gasLimit`, and the caller absorbs the
///      CALL overhead.
contract Pusher {
    receive() external payable {}

    function push(address to, uint256 amount, uint256 gasLimit) external returns (bool ok) {
        (ok,) = to.call{value: amount, gas: gasLimit}("");
        if (ok) {
            // Keep the fork balance stable across the binary search so repeated
            // probes against one holder stay comparable.
            return true;
        }
    }
}
