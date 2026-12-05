// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {SSTORE2} from "solady/utils/SSTORE2.sol";

import {SafeExec} from "./SafeExec.sol";
import {PackedDescriptorV2} from "../../src/PackedDescriptorV2.sol";
import {RendererV2} from "../../src/RendererV2.sol";
import {ExpansionPunksOnchainV2} from "../../src/ExpansionPunksOnchainV2.sol";
import {RewardsDistributor} from "../../src/RewardsDistributor.sol";

/// @notice Deploys the real V2 stack onto a mainnet fork.
/// @dev Plain CREATE with placeholder economics, for the census-pinned migration suite.
///      The production CREATE2 path (DeployMainnet, VerifyMainnet, INIT-01 through the
///      Safe) is exercised end to end in MainnetReleaseFork.t.sol.
abstract contract ForkStack is SafeExec {
    /// @dev Placeholder economics consistent with XIP 25's 40/30/25/5 split and
    ///      the current participation tree (13.3717 ETH == 30% of the pool).
    ///      Real figures await the authoritative treasury snapshot.
    uint256 internal constant PARTICIPATION_TOTAL_WEI = 13.3717 ether;
    uint256 internal constant FUNDING_TARGET_WEI = 31.20065 ether;

    address internal constant SWEEP_PLACEHOLDER = address(0xBEEF);

    struct Stack {
        address artDataPointer;
        PackedDescriptorV2 descriptor;
        RendererV2 renderer;
        RewardsDistributor rewards;
        ExpansionPunksOnchainV2 token;
        uint256 basePerPunk;
        /// @dev ETH already sitting at the distributor's address on the fork before
        ///      initialization. Real mainnet addresses carry dust, and the contract
        ///      is designed to tolerate it: basePerPunk derives from fundingTarget,
        ///      never from balance. Closure maths must add it back.
        uint256 forcedEth;
    }

    Stack internal stack;

    function _deployStack() internal returns (Stack memory) {
        bytes32 merkleRoot = _merkleRoot();

        RewardsDistributor rewards = new RewardsDistributor(
            merkleRoot, PARTICIPATION_TOTAL_WEI, SWEEP_PLACEHOLDER, FUNDING_TARGET_WEI, TREASURY_SAFE, 1, LEGACY
        );

        address chunk0 = SSTORE2.write(vm.readFileBinary("deployment-data/v2/packed_descriptor_chunk_0.bin"));
        address chunk1 = SSTORE2.write(vm.readFileBinary("deployment-data/v2/packed_descriptor_chunk_1.bin"));
        address chunk2 = SSTORE2.write(vm.readFileBinary("deployment-data/v2/packed_descriptor_chunk_2.bin"));
        PackedDescriptorV2 descriptor = new PackedDescriptorV2(chunk0, chunk1, chunk2);

        address artDataPointer = SSTORE2.write(vm.readFileBinary("deployment-data/v2/direct_art.bin"));
        RendererV2 renderer = new RendererV2(artDataPointer, address(descriptor));

        ExpansionPunksOnchainV2 token =
            new ExpansionPunksOnchainV2(address(renderer), LEGACY, address(rewards), address(rewards).codehash);

        uint256 forcedEth = address(rewards).balance;

        // The Safe performs the single value-bearing call, exactly as the runbook
        // specifies. Impersonated here; T9 exercises the real execTransaction path.
        vm.deal(TREASURY_SAFE, TREASURY_SAFE.balance + FUNDING_TARGET_WEI);
        vm.prank(TREASURY_SAFE);
        rewards.initialize{value: FUNDING_TARGET_WEI}(address(token), address(token).codehash);

        require(rewards.token() == address(token), "fork stack: initialize did not bind");

        stack = Stack({
            artDataPointer: artDataPointer,
            descriptor: descriptor,
            renderer: renderer,
            rewards: rewards,
            token: token,
            basePerPunk: rewards.basePerPunk(),
            forcedEth: forcedEth
        });
        return stack;
    }

    function _merkleRoot() internal view returns (bytes32) {
        string memory json = vm.readFile(".context/data/rewards/output/merkle.json");
        require(vm.parseJsonUint(json, ".chainId") == 1, "merkle tree is not mainnet");
        return vm.parseJsonBytes32(json, ".root");
    }

    /// @dev Grants the caller legacy approval and migrates, as a real holder would.
    function _migrateAs(address holder, uint256 tokenId) internal {
        vm.startPrank(holder);
        IERC721Minimal(LEGACY).setApprovalForAll(address(stack.token), true);
        stack.token.migrate(tokenId);
        vm.stopPrank();
    }
}

interface IERC721Minimal {
    function ownerOf(uint256 tokenId) external view returns (address);
    function balanceOf(address owner) external view returns (uint256);
    function approve(address to, uint256 tokenId) external;
    function setApprovalForAll(address operator, bool approved) external;
    function isApprovedForAll(address owner, address operator) external view returns (bool);
    function transferFrom(address from, address to, uint256 tokenId) external;
    function tokenOfOwnerByIndex(address owner, uint256 index) external view returns (uint256);
}
