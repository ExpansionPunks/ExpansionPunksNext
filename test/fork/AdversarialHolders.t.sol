// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {console} from "forge-std/Test.sol";
import {ForkStack, IERC721Minimal} from "./ForkStack.sol";
import {ExpansionPunksOnchainV2} from "../../src/ExpansionPunksOnchainV2.sol";

/// @notice Hostile and awkward holder contracts pushed through the real migration
///         path on a mainnet fork.
/// @dev The reentrancy window here is genuine rather than hypothetical: during
///      the base-reward push the token's `nonReentrant` guard is held, but
///      `RewardsDistributor.onMigrate` carries no guard of its own.
contract AdversarialHoldersTest is ForkStack {
    address internal donor;

    function setUp() public {
        _forkMainnet();
        _deployStack();
        donor = _eoaWithPunks(4);
    }

    // ---------------------------------------------------------------------
    // Gas boundary either side of BASE_PUSH_GAS_LIMIT
    // ---------------------------------------------------------------------

    function test_holderJustUnderGasLimitReceivesBaseReward() public {
        GasBurner holder = new GasBurner(40_000);
        uint256 tokenId = _giveOnePunk(address(holder));

        holder.migrate(stack.token, LEGACY, tokenId);

        assertEq(stack.token.ownerOf(tokenId), address(holder), "migration must succeed");
        assertGt(address(holder).balance, 0, "holder under the limit must be paid directly");
        assertEq(stack.rewards.pending(address(holder)), 0, "nothing should be pending");
    }

    function test_holderOverGasLimitFallsToPendingAndCanRecover() public {
        GasBurner holder = new GasBurner(400_000);
        uint256 tokenId = _giveOnePunk(address(holder));

        holder.migrate(stack.token, LEGACY, tokenId);

        assertEq(stack.token.ownerOf(tokenId), address(holder), "migration must still succeed");
        assertEq(address(holder).balance, 0, "push must have failed");
        uint256 owed = stack.rewards.pending(address(holder));
        assertEq(owed, stack.basePerPunk, "full base reward must be pending");

        // The documented recovery: withdraw to an address that can receive.
        address rescue = address(0xFE5CE1);
        holder.withdrawPending(IRewardsPending(address(stack.rewards)), rescue);
        assertEq(rescue.balance, owed, "pending must be recoverable to a chosen address");
        assertEq(stack.rewards.pending(address(holder)), 0, "pending must clear");
    }

    function test_holderRejectingEthFallsToPendingAndMigrationStillSucceeds() public {
        EthRejector holder = new EthRejector();
        uint256 tokenId = _giveOnePunk(address(holder));

        holder.migrate(stack.token, LEGACY, tokenId);

        assertEq(stack.token.ownerOf(tokenId), address(holder), "a holder rejecting ETH must still migrate");
        assertEq(stack.rewards.pending(address(holder)), stack.basePerPunk, "reward must be held as pending");
    }

    // ---------------------------------------------------------------------
    // Reentrancy from inside the base push
    // ---------------------------------------------------------------------

    function test_reentrantHolderCannotReenterMigrationFromBasePush() public {
        Reentrant holder = new Reentrant();
        uint256 first = _giveOnePunk(address(holder));
        uint256 second = _giveOnePunk(address(holder));
        holder.arm(stack.token, second);

        holder.migrate(stack.token, LEGACY, first);

        // The first migration must complete; the reentrant attempt must not have
        // produced a second one inside the same call.
        assertEq(stack.token.ownerOf(first), address(holder), "primary migration must complete");
        assertTrue(holder.reentryAttempted(), "the receive hook must have tried to reenter");
        assertFalse(holder.reentrySucceeded(), "reentry into migrate must be rejected");
        assertEq(stack.token.balanceOf(address(holder)), 1, "exactly one token may have migrated");
        assertEq(IERC721Minimal(LEGACY).ownerOf(second), address(holder), "the second punk must be untouched");
        assertEq(stack.rewards.totalYear1(), 1, "only one migration may be credited");
    }

    function test_returnDataBombHolderDoesNotBreakAccounting() public {
        DataBomb holder = new DataBomb();
        uint256 tokenId = _giveOnePunk(address(holder));

        holder.migrate(stack.token, LEGACY, tokenId);

        assertEq(stack.token.ownerOf(tokenId), address(holder), "migration must succeed");
        assertEq(stack.rewards.totalYear1(), 1, "exactly one migration credited");
        console.log("data-bomb holder balance:", address(holder).balance);
        console.log("data-bomb holder pending:", stack.rewards.pending(address(holder)));
    }

    // ---------------------------------------------------------------------
    // helpers
    // ---------------------------------------------------------------------

    function _eoaWithPunks(uint256 needed) internal view returns (address) {
        string memory json = vm.readFile(FORK_INPUTS);
        address[] memory top = vm.parseJsonAddressArray(json, ".topHolders");
        for (uint256 i; i < top.length; i++) {
            if (top[i].code.length == 0 && IERC721Minimal(LEGACY).balanceOf(top[i]) >= needed) {
                return top[i];
            }
        }
        revert("no EOA holder with enough punks");
    }

    /// @dev Moves a real punk to a freshly deployed holder contract so the
    ///      migration path runs against genuine legacy state.
    function _giveOnePunk(address to) internal returns (uint256 tokenId) {
        tokenId = IERC721Minimal(LEGACY).tokenOfOwnerByIndex(donor, 0);
        vm.prank(donor);
        IERC721Minimal(LEGACY).transferFrom(donor, to, tokenId);
        assertEq(IERC721Minimal(LEGACY).ownerOf(tokenId), to, "setup transfer failed");
    }
}

// -------------------------------------------------------------------------
// Hostile holders
// -------------------------------------------------------------------------

abstract contract HolderBase {
    function migrate(ExpansionPunksOnchainV2 token, address legacy, uint256 tokenId) external virtual {
        IERC721Minimal(legacy).setApprovalForAll(address(token), true);
        token.migrate(tokenId);
    }
}

/// @notice Burns a fixed amount of gas in `receive`.
contract GasBurner is HolderBase {
    uint256 public immutable burn;
    uint256 public sink;

    constructor(uint256 burn_) {
        burn = burn_;
    }

    receive() external payable {
        uint256 start = gasleft();
        uint256 i;
        while (start - gasleft() < burn) {
            sink = i++;
        }
    }

    function withdrawPending(IRewardsPending rewards, address to) external {
        rewards.withdrawPending(to);
    }
}

/// @notice Refuses ETH outright.
contract EthRejector is HolderBase {
    receive() external payable {
        revert("no ETH here");
    }
}

/// @notice Attempts to reenter `migrate` from inside the base-reward push.
contract Reentrant is HolderBase {
    ExpansionPunksOnchainV2 internal target;
    uint256 internal secondToken;
    bool public reentryAttempted;
    bool public reentrySucceeded;

    function arm(ExpansionPunksOnchainV2 token, uint256 tokenId) external {
        target = token;
        secondToken = tokenId;
    }

    receive() external payable {
        if (address(target) == address(0)) return;
        reentryAttempted = true;
        try target.migrate(secondToken) {
            reentrySucceeded = true;
        } catch {
            reentrySucceeded = false;
        }
    }
}

/// @notice Returns a large payload from `receive` to probe return-data handling.
contract DataBomb is HolderBase {
    receive() external payable {
        assembly {
            return(0, 60000)
        }
    }
}

interface IRewardsPending {
    function withdrawPending(address to) external;
}
