// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {Test} from "forge-std/Test.sol";
import {ExpansionPunksOnchainV2} from "../src/ExpansionPunksOnchainV2.sol";
import {RewardsDistributor} from "../src/RewardsDistributor.sol";
import {MockOldPunks, MockRenderer} from "./ExpansionPunksOnchain.t.sol";

/// @notice Full lifecycle: fund -> initialize -> migrate (paid inline) ->
///         participation claim -> month-12 latch -> month-24 sweep -> empty.
contract RewardsLifecycleTest is Test {
    ExpansionPunksOnchainV2 punks;
    RewardsDistributor rewards;
    MockOldPunks oldPunks;
    MockRenderer renderer;

    address alice = makeAddr("alice");
    address bob = makeAddr("bob");
    address sweepDest = makeAddr("sweepDest");

    uint256 constant ALICE_ALLOC = 1 ether;
    uint256 constant BOB_ALLOC = 2 ether;
    uint256 constant PARTICIPATION_TOTAL = 3 ether;
    uint256 constant FUND = PARTICIPATION_TOTAL + 10_000 ether; // basePerPunk = 1 ether

    bytes32 leafAlice;
    bytes32 leafBob;

    function setUp() public {
        oldPunks = new MockOldPunks();
        renderer = new MockRenderer();

        leafAlice = keccak256(abi.encodePacked(block.chainid, alice, ALICE_ALLOC));
        leafBob = keccak256(abi.encodePacked(block.chainid, bob, BOB_ALLOC));
        bytes32 root = leafAlice < leafBob
            ? keccak256(abi.encodePacked(leafAlice, leafBob))
            : keccak256(abi.encodePacked(leafBob, leafAlice));

        // Production order: empty rewards -> token -> one atomic payable initialization.
        rewards = new RewardsDistributor(
            root, PARTICIPATION_TOTAL, sweepDest, FUND, address(this), block.chainid, address(oldPunks)
        );
        punks = new ExpansionPunksOnchainV2(
            address(renderer), address(oldPunks), address(rewards), address(rewards).codehash
        );
        vm.deal(address(this), FUND);
        rewards.initialize{value: FUND}(address(punks), address(punks).codehash);
    }

    function test_fullLifecycle() public {
        // --- Reward phase: alice migrates 2 punks via batch, bob migrates 1 ---
        uint256[] memory aliceIds = new uint256[](2);
        aliceIds[0] = 10000;
        aliceIds[1] = 10001;
        for (uint256 i; i < 2; ++i) {
            oldPunks.mint(alice, aliceIds[i]);
        }
        oldPunks.mint(bob, 10002);

        vm.startPrank(alice);
        oldPunks.setApprovalForAll(address(punks), true);
        punks.migrateBatch(aliceIds);
        vm.stopPrank();
        assertEq(alice.balance, 2 ether, "alice base reward (2 punks, inline)");

        vm.startPrank(bob);
        oldPunks.approve(address(punks), 10002);
        punks.migrate(10002);
        vm.stopPrank();
        assertEq(bob.balance, 1 ether, "bob base reward");

        assertEq(punks.ownerOf(10000), alice, "minted to alice");
        assertEq(oldPunks.ownerOf(10002), address(0xdEaD), "old token burned");

        // --- Participation: alice claims, bob never does ---
        bytes32[] memory aliceProof = new bytes32[](1);
        aliceProof[0] = leafBob;
        vm.prank(alice);
        rewards.claimParticipation(ALICE_ALLOC, aliceProof, alice);
        assertEq(alice.balance, 3 ether, "alice: base rewards + participation");

        // --- Month 12: latch. Pot = everything left ---
        vm.warp(rewards.start() + rewards.REWARD_WINDOW());
        uint256 pot = address(rewards).balance;

        vm.prank(alice);
        rewards.claimLatch(alice); // 2 of 3 year-1 punks
        assertEq(alice.balance, 3 ether + pot * 2 / 3);
        // bob forfeits his latch share by never claiming

        // --- Month 24: sweep ---
        vm.warp(rewards.start() + rewards.LATCH_WINDOW());
        rewards.sweep();
        assertEq(address(rewards).balance, 0, "contract ends empty");

        // --- Conservation: every wei accounted for ---
        assertEq(alice.balance + bob.balance + sweepDest.balance, FUND, "ETH created or destroyed across the lifecycle");

        // --- Post-sweep: migration still works, pays nothing, blocks nothing ---
        oldPunks.mint(bob, 10003);
        vm.startPrank(bob);
        oldPunks.approve(address(punks), 10003);
        punks.migrate(10003);
        vm.stopPrank();
        assertEq(punks.ownerOf(10003), bob, "late migration must succeed against swept contract");
        assertEq(rewards.totalLate(), 1, "late counter");
        assertEq(alice.balance + bob.balance + sweepDest.balance, FUND, "late migration must move zero wei");
    }
}
