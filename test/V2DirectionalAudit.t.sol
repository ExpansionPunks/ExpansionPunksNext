// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {Test} from "forge-std/Test.sol";
import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";

import {ExpansionPunksOnchainV2} from "../src/ExpansionPunksOnchainV2.sol";
import {RewardsDistributor} from "../src/RewardsDistributor.sol";

contract ReservableLegacyPunks is ERC721 {
    constructor() ERC721("Legacy Expansion Punks", "xPUNK") {}

    function adminMint(address to, uint256 tokenId) external {
        _mint(to, tokenId);
    }
}

contract DirectionalAuditRenderer {
    function tokenURI(uint256) external pure returns (string memory) {
        return "audit://token";
    }
}

/// @dev Regression proofs for the legacy reserve/cap and batch-amplification fixes.
contract V2DirectionalAuditTest is Test {
    uint256 internal constant FULL_CAP = 10_000;

    address internal admin = makeAddr("legacy reserve admin");
    address internal victim = makeAddr("existing holder");
    address internal sweep = makeAddr("sweep");
    address internal priorMigrators = makeAddr("prior migrators");

    function _deploy(bytes32 root, uint256 participation)
        private
        returns (ReservableLegacyPunks legacy, RewardsDistributor rewards, ExpansionPunksOnchainV2 token)
    {
        legacy = new ReservableLegacyPunks();
        DirectionalAuditRenderer renderer = new DirectionalAuditRenderer();
        uint256 funding = participation + FULL_CAP;

        rewards =
            new RewardsDistributor(root, participation, sweep, funding, address(this), block.chainid, address(legacy));
        token =
            new ExpansionPunksOnchainV2(address(renderer), address(legacy), address(rewards), address(rewards).codehash);

        // Until the Safe-equivalent initializes atomically, no legacy NFT moves.
        legacy.adminMint(victim, 19_999);
        vm.prank(victim);
        legacy.approve(address(token), 19_999);
        vm.prank(victim);
        vm.expectRevert(ExpansionPunksOnchainV2.RewardsNotInitialized.selector);
        token.migrate(19_999);
        assertEq(legacy.ownerOf(19_999), victim);

        vm.deal(address(this), funding);
        rewards.initialize{value: funding}(address(token), address(token).codehash);
    }

    function test_reserveMigrationsNoLongerDisplaceExistingHolder() public {
        uint256 victimAllocation = 1 ether;
        bytes32 root = keccak256(abi.encodePacked(block.chainid, victim, victimAllocation));
        (ReservableLegacyPunks legacy, RewardsDistributor rewards, ExpansionPunksOnchainV2 token) =
            _deploy(root, victimAllocation);

        vm.prank(address(token));
        rewards.onMigrate(priorMigrators, 9_990);

        uint256[] memory reserveIds = new uint256[](5);
        reserveIds[0] = 10_033;
        reserveIds[1] = 13_192;
        reserveIds[2] = 14_087;
        reserveIds[3] = 17_503;
        reserveIds[4] = 19_848;
        for (uint256 i; i < reserveIds.length; ++i) {
            legacy.adminMint(admin, reserveIds[i]);
        }

        vm.startPrank(admin);
        legacy.setApprovalForAll(address(token), true);
        token.migrateBatch(reserveIds);
        vm.stopPrank();

        legacy.adminMint(victim, 10_000);
        vm.startPrank(victim);
        legacy.approve(address(token), 10_000);
        token.migrate(10_000);
        vm.stopPrank();

        assertEq(rewards.totalYear1(), 9_996);
        assertEq(rewards.migratedCount(victim), 1);

        bytes32[] memory emptyProof = new bytes32[](0);
        vm.prank(victim);
        rewards.claimParticipation(victimAllocation, emptyProof, victim);
        assertTrue(rewards.participationClaimed(victim));
    }

    function testFuzz_everySupportedBatchSizeReachesExactFinalBoundary(uint8 rawCount) public {
        uint256 count = bound(uint256(rawCount), 1, 25);
        (ReservableLegacyPunks legacy, RewardsDistributor rewards, ExpansionPunksOnchainV2 token) =
            _deploy(bytes32(0), 0);

        vm.prank(address(token));
        rewards.onMigrate(priorMigrators, FULL_CAP - count);

        uint256[] memory ids = new uint256[](count);
        for (uint256 i; i < count; ++i) {
            ids[i] = 10_000 + i;
            legacy.adminMint(victim, ids[i]);
        }

        vm.startPrank(victim);
        legacy.setApprovalForAll(address(token), true);
        token.migrateBatch(ids);
        vm.stopPrank();

        assertEq(rewards.totalYear1(), FULL_CAP);
        assertEq(rewards.migratedCount(victim), count);
    }

    function test_batchAtFinalBoundaryIsAcceptedAtomically() public {
        (ReservableLegacyPunks legacy, RewardsDistributor rewards, ExpansionPunksOnchainV2 token) =
            _deploy(bytes32(0), 0);

        vm.prank(address(token));
        rewards.onMigrate(priorMigrators, 9_975);

        uint256[] memory ids = new uint256[](25);
        for (uint256 i; i < ids.length; ++i) {
            ids[i] = 10_000 + i;
            legacy.adminMint(victim, ids[i]);
        }

        vm.startPrank(victim);
        legacy.setApprovalForAll(address(token), true);
        token.migrateBatch(ids);
        vm.stopPrank();

        assertEq(rewards.totalYear1(), FULL_CAP);
        assertEq(rewards.migratedCount(victim), 25);
        for (uint256 i; i < ids.length; ++i) {
            assertEq(token.ownerOf(ids[i]), victim);
        }
    }
}
