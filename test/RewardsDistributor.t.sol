// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {Test} from "forge-std/Test.sol";
import {RewardsDistributor} from "../src/RewardsDistributor.sol";

contract RewardsOldContractMock {}

contract ConfiguredMigrationToken {
    address public immutable rewards;
    bytes32 public immutable rewardsCodehash;
    address public immutable oldContract;

    constructor(address _rewards, address _oldContract) {
        rewards = _rewards;
        rewardsCodehash = _rewards.codehash;
        oldContract = _oldContract;
    }
}

/// @dev Wallet that refuses ETH; used to exercise the pending path.
contract RevertingReceiver {
    receive() external payable {
        revert("no ETH");
    }

    function callWithdraw(RewardsDistributor rewards, address to) external {
        rewards.withdrawPending(to);
    }

    function callClaimLatch(RewardsDistributor rewards) external {
        rewards.claimLatch(address(this));
    }
}

/// @dev Attacker that reenters a target function from receive(), swallowing the
///      inner revert so the outer transfer completes.
contract ReentrantClaimer {
    RewardsDistributor public rewards;
    bytes public reenterCall;
    uint256 public innerReverts;

    constructor(RewardsDistributor _rewards) {
        rewards = _rewards;
    }

    function setReenter(bytes calldata data) external {
        reenterCall = data;
    }

    function claimLatch() external {
        rewards.claimLatch(address(this));
    }

    function claimParticipation(uint256 amount, bytes32[] calldata proof) external {
        rewards.claimParticipation(amount, proof, address(this));
    }

    receive() external payable {
        if (reenterCall.length > 0) {
            bytes memory data = reenterCall;
            reenterCall = "";
            (bool ok,) = address(rewards).call(data);
            if (!ok) innerReverts++;
        }
    }
}

contract RewardsDistributorTest is Test {
    RewardsDistributor rewards;

    address deployer = makeAddr("initializerSafe");
    address token;
    RewardsOldContractMock oldContractMock;
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");
    address carol = makeAddr("carol"); // not in the Merkle tree
    address sweepDest = makeAddr("sweepDest");

    // Redeclare events for vm.expectEmit (Foundry requirement).
    event BaseRewardPaid(address indexed migrator, uint256 count, uint256 amount);
    event BaseRewardPending(address indexed migrator, uint256 count, uint256 amount);
    event ParticipationClaimed(address indexed wallet, address indexed to, uint256 amount);
    event LatchClaimed(address indexed wallet, address indexed to, uint256 count, uint256 amount);
    event Swept(address indexed to, uint256 amount);

    uint256 constant ALICE_ALLOC = 1 ether;
    uint256 constant BOB_ALLOC = 2 ether;
    uint256 constant PARTICIPATION_TOTAL = 3 ether;
    // 10,000 ether base pool => basePerPunk = exactly 1 ether
    uint256 constant FUND = PARTICIPATION_TOTAL + 10_000 ether;

    bytes32 leafAlice;
    bytes32 leafBob;
    bytes32 root;

    function setUp() public {
        // Two-leaf tree using the project convention:
        // leaf = keccak256(abi.encodePacked(uint256 chainId, address, uint256)), sorted-pair parent.
        // block.chainid is used here (and in the contract) so both sides match regardless
        // of which chain Foundry runs on — no vm.chainId() needed.
        leafAlice = keccak256(abi.encodePacked(block.chainid, alice, ALICE_ALLOC));
        leafBob = keccak256(abi.encodePacked(block.chainid, bob, BOB_ALLOC));
        root = _hashPair(leafAlice, leafBob);

        oldContractMock = new RewardsOldContractMock();
        rewards = new RewardsDistributor(
            root, PARTICIPATION_TOTAL, sweepDest, FUND, deployer, block.chainid, address(oldContractMock)
        );
        token = address(new ConfiguredMigrationToken(address(rewards), address(oldContractMock)));
    }

    // =====================================================================
    // Helpers
    // =====================================================================

    function _hashPair(bytes32 a, bytes32 b) internal pure returns (bytes32) {
        return a < b ? keccak256(abi.encodePacked(a, b)) : keccak256(abi.encodePacked(b, a));
    }

    function _fundAndInit() internal {
        vm.deal(deployer, FUND);
        vm.prank(deployer);
        rewards.initialize{value: FUND}(token, token.codehash);
    }

    function _proofAlice() internal view returns (bytes32[] memory p) {
        p = new bytes32[](1);
        p[0] = leafBob;
    }

    function _proofBob() internal view returns (bytes32[] memory p) {
        p = new bytes32[](1);
        p[0] = leafAlice;
    }

    /// @dev Simulates the token contract notifying a migration.
    function _migrate(address who, uint256 count) internal {
        vm.prank(token);
        rewards.onMigrate(who, count);
    }

    // =====================================================================
    // Constructor + initialize
    // =====================================================================

    function test_constructor_storesImmutables() public view {
        assertEq(rewards.initializer(), deployer);
        assertEq(rewards.distributionChainId(), block.chainid);
        assertEq(rewards.expectedOldContract(), address(oldContractMock));
        assertEq(rewards.merkleRoot(), root);
        assertEq(rewards.participationTotal(), PARTICIPATION_TOTAL);
        assertEq(rewards.sweepAddress(), sweepDest);
        assertEq(rewards.fundingTarget(), FUND);
        assertEq(rewards.MAX_SUPPLY(), 10_000);
        assertEq(rewards.token(), address(0), "token must be unset pre-init");
        assertEq(rewards.start(), 0, "clock must be unset pre-init");
    }

    function test_constructor_rejectsZeroSweepAddress() public {
        vm.expectRevert(RewardsDistributor.ZeroAddress.selector);
        new RewardsDistributor(
            root, PARTICIPATION_TOTAL, address(0), FUND, deployer, block.chainid, address(oldContractMock)
        );
    }

    function test_constructor_rejectsFundingTargetWithoutBasePool() public {
        vm.expectRevert(RewardsDistributor.InvalidFundingTarget.selector);
        new RewardsDistributor(
            root,
            PARTICIPATION_TOTAL,
            sweepDest,
            PARTICIPATION_TOTAL + 9999,
            deployer,
            block.chainid,
            address(oldContractMock)
        );
    }

    function test_initialize_derivesBasePerPunkFromFundingCommitment() public {
        _fundAndInit();
        assertEq(rewards.token(), token);
        assertEq(rewards.start(), block.timestamp);
        // (FUND - PARTICIPATION_TOTAL) / 10,000 = 1 ether exactly
        assertEq(rewards.basePerPunk(), 1 ether);
    }

    function test_initialize_revertsUnlessExactValueIsSupplied() public {
        vm.deal(deployer, FUND);
        vm.prank(deployer);
        vm.expectRevert(RewardsDistributor.IncorrectFunding.selector);
        rewards.initialize{value: FUND - 1}(token, token.codehash);
    }

    function test_initialize_onlySafe() public {
        vm.deal(alice, FUND);
        vm.prank(alice);
        vm.expectRevert(RewardsDistributor.NotInitializer.selector);
        rewards.initialize{value: FUND}(token, token.codehash);
    }

    function test_initialize_onlyOnce() public {
        _fundAndInit();
        vm.prank(deployer);
        vm.expectRevert(RewardsDistributor.AlreadyInitialized.selector);
        rewards.initialize(token, token.codehash);
    }

    function test_initialize_rejectsZeroToken() public {
        vm.deal(deployer, FUND);
        vm.prank(deployer);
        vm.expectRevert(RewardsDistributor.ZeroAddress.selector);
        rewards.initialize{value: FUND}(address(0), bytes32(0));
    }

    function test_constructor_rejectsWrongChain() public {
        vm.expectRevert(RewardsDistributor.WrongChain.selector);
        new RewardsDistributor(
            root, PARTICIPATION_TOTAL, sweepDest, FUND, deployer, block.chainid + 1, address(oldContractMock)
        );
    }

    function test_initialize_rejectsWrongTokenCodehashAndRefundsSafe() public {
        vm.deal(deployer, FUND);
        vm.prank(deployer);
        vm.expectRevert(RewardsDistributor.InvalidTokenCommitment.selector);
        rewards.initialize{value: FUND}(token, bytes32(uint256(1)));
        assertEq(deployer.balance, FUND);
        assertEq(address(rewards).balance, 0);
    }

    function test_initialize_rejectsTokenWithWrongLegacyCommitment() public {
        RewardsOldContractMock wrongOldContract = new RewardsOldContractMock();
        ConfiguredMigrationToken wrongToken = new ConfiguredMigrationToken(address(rewards), address(wrongOldContract));

        vm.deal(deployer, FUND);
        vm.prank(deployer);
        vm.expectRevert(RewardsDistributor.InvalidTokenCommitment.selector);
        rewards.initialize{value: FUND}(address(wrongToken), address(wrongToken).codehash);

        assertEq(deployer.balance, FUND);
        assertEq(rewards.token(), address(0));
    }

    function test_forcedEthBeforeInitializeCannotChangeBaseEconomics() public {
        vm.deal(address(rewards), 7 ether);
        vm.deal(deployer, FUND);
        vm.prank(deployer);
        rewards.initialize{value: FUND}(token, token.codehash);

        assertEq(rewards.basePerPunk(), 1 ether);
        assertEq(address(rewards).balance, FUND + 7 ether);
    }

    function test_receive_rejectsDirectFundingBeforeInitialize() public {
        vm.deal(alice, 1 ether);
        vm.prank(alice);
        (bool ok,) = address(rewards).call{value: 1 ether}("");
        assertFalse(ok);
        assertEq(address(rewards).balance, 0);
    }

    function test_receive_acceptsDonationAfterInitialize() public {
        _fundAndInit();
        vm.deal(alice, 1 ether);
        vm.prank(alice);
        (bool ok,) = address(rewards).call{value: 1 ether}("");
        assertTrue(ok);
        assertEq(address(rewards).balance, FUND + 1 ether);
    }

    // =====================================================================
    // onMigrate (base reward)
    // =====================================================================

    function test_onMigrate_onlyToken() public {
        _fundAndInit();
        vm.prank(alice);
        vm.expectRevert(RewardsDistributor.OnlyToken.selector);
        rewards.onMigrate(alice, 1);
    }

    function test_onMigrate_uncallableBeforeInit() public {
        // token is address(0) pre-init, so no caller can ever pass the gate
        vm.prank(address(0));
        vm.expectRevert(RewardsDistributor.OnlyToken.selector);
        rewards.onMigrate(alice, 1);
    }

    function test_onMigrate_capsLifetimeCountAtMaxSupply() public {
        _fundAndInit();
        _migrate(alice, rewards.MAX_SUPPLY());
        vm.prank(token);
        vm.expectRevert(RewardsDistributor.InvalidMigration.selector);
        rewards.onMigrate(alice, 1);
        assertEq(address(rewards).balance, PARTICIPATION_TOTAL);
    }

    function test_onMigrate_capIncludesLateMigrations() public {
        _fundAndInit();
        _migrate(alice, 1);
        vm.warp(rewards.start() + rewards.REWARD_WINDOW());
        _migrate(bob, rewards.MAX_SUPPLY() - 1);
        vm.prank(token);
        vm.expectRevert(RewardsDistributor.InvalidMigration.selector);
        rewards.onMigrate(bob, 1);
    }

    function test_onMigrate_paysBaseRewardAndCounts() public {
        _fundAndInit();
        vm.expectEmit(true, false, false, true, address(rewards));
        emit BaseRewardPaid(alice, 1, 1 ether);
        _migrate(alice, 1);
        assertEq(alice.balance, 1 ether, "base reward not paid");
        assertEq(rewards.migratedCount(alice), 1);
        assertEq(rewards.totalYear1(), 1);
    }

    function test_onMigrate_batchPaysCountTimesBase() public {
        _fundAndInit();
        _migrate(alice, 25);
        assertEq(alice.balance, 25 ether);
        assertEq(rewards.migratedCount(alice), 25);
        assertEq(rewards.totalYear1(), 25);
    }

    function test_onMigrate_failedPushCreditsPending() public {
        _fundAndInit();
        RevertingReceiver rr = new RevertingReceiver();
        _migrate(address(rr), 2);
        // must NOT revert; credit pending instead
        assertEq(rewards.pending(address(rr)), 2 ether);
        assertEq(rewards.migratedCount(address(rr)), 2, "counts still recorded");
        assertEq(address(rr).balance, 0);
    }

    function test_onMigrate_afterWindow_noPaymentNoLatchEligibility() public {
        _fundAndInit();
        vm.warp(rewards.start() + rewards.REWARD_WINDOW());
        uint256 balBefore = address(rewards).balance;
        _migrate(alice, 3);
        assertEq(alice.balance, 0, "late migration must not pay");
        assertEq(rewards.migratedCount(alice), 0, "late migration must not earn latch shares");
        assertEq(rewards.totalYear1(), 0);
        assertEq(rewards.totalLate(), 3, "transparency counter");
        assertEq(address(rewards).balance, balBefore);
    }

    function test_onMigrate_lastSecondOfWindow_stillPays() public {
        _fundAndInit();
        vm.warp(rewards.start() + rewards.REWARD_WINDOW() - 1);
        _migrate(alice, 1);
        assertEq(alice.balance, 1 ether);
        assertEq(rewards.totalYear1(), 1);
    }

    // =====================================================================
    // withdrawPending
    // =====================================================================

    function test_withdrawPending_toAlternateAddress() public {
        _fundAndInit();
        RevertingReceiver rr = new RevertingReceiver();
        _migrate(address(rr), 1);
        assertEq(rewards.pending(address(rr)), 1 ether);

        // rr cannot receive ETH itself; withdraw to bob instead
        rr.callWithdraw(rewards, bob);
        assertEq(bob.balance, 1 ether);
        assertEq(rewards.pending(address(rr)), 0);
    }

    function test_withdrawPending_revertsWithNothingPending() public {
        _fundAndInit();
        vm.prank(alice);
        vm.expectRevert(RewardsDistributor.NothingPending.selector);
        rewards.withdrawPending(alice);
    }

    function test_withdrawPending_rejectsZeroTo() public {
        _fundAndInit();
        RevertingReceiver rr = new RevertingReceiver();
        _migrate(address(rr), 1);
        vm.expectRevert(RewardsDistributor.ZeroAddress.selector);
        rr.callWithdraw(rewards, address(0));
    }

    function test_withdrawPending_deadAfterRewardWindow() public {
        _fundAndInit();
        RevertingReceiver rr = new RevertingReceiver();
        _migrate(address(rr), 1);

        vm.warp(rewards.start() + rewards.REWARD_WINDOW());
        vm.expectRevert(RewardsDistributor.WindowClosed.selector);
        rr.callWithdraw(rewards, bob);
        // the forfeited 1 ether is now part of the (future) latch pot
    }

    function test_withdrawPending_revertsIfDestinationRejects() public {
        _fundAndInit();
        RevertingReceiver rr = new RevertingReceiver();
        RevertingReceiver rr2 = new RevertingReceiver();
        _migrate(address(rr), 1);
        vm.expectRevert(RewardsDistributor.TransferFailed.selector);
        rr.callWithdraw(rewards, address(rr2));
        assertEq(rewards.pending(address(rr)), 1 ether, "failed withdrawal must restore wallet pending");
    }

    // =====================================================================
    // claimParticipation
    // =====================================================================

    function test_claimParticipation_happyPath() public {
        _fundAndInit();
        _migrate(alice, 1); // gate: must have migrated
        uint256 balBefore = alice.balance;

        vm.expectEmit(true, true, false, true, address(rewards));
        emit ParticipationClaimed(alice, alice, ALICE_ALLOC);
        vm.prank(alice);
        rewards.claimParticipation(ALICE_ALLOC, _proofAlice(), alice);

        assertEq(alice.balance - balBefore, ALICE_ALLOC);
        assertTrue(rewards.participationClaimed(alice));
    }

    function test_claimParticipation_gatedOnMigration() public {
        _fundAndInit();
        vm.prank(alice); // alice has NOT migrated
        vm.expectRevert(RewardsDistributor.NotMigrated.selector);
        rewards.claimParticipation(ALICE_ALLOC, _proofAlice(), alice);
    }

    function test_claimParticipation_noDoubleClaim() public {
        _fundAndInit();
        _migrate(alice, 1);
        vm.prank(alice);
        rewards.claimParticipation(ALICE_ALLOC, _proofAlice(), alice);

        vm.prank(alice);
        vm.expectRevert(RewardsDistributor.AlreadyClaimed.selector);
        rewards.claimParticipation(ALICE_ALLOC, _proofAlice(), alice);
    }

    function test_claimParticipation_wrongAmountFails() public {
        _fundAndInit();
        _migrate(alice, 1);
        vm.prank(alice);
        vm.expectRevert(RewardsDistributor.InvalidProof.selector);
        rewards.claimParticipation(ALICE_ALLOC + 1, _proofAlice(), alice);
    }

    function test_claimParticipation_wrongWalletFails() public {
        _fundAndInit();
        _migrate(carol, 1); // carol migrated but is not in the tree
        vm.prank(carol);
        vm.expectRevert(RewardsDistributor.InvalidProof.selector);
        rewards.claimParticipation(ALICE_ALLOC, _proofAlice(), carol);
    }

    function test_claimParticipation_deadAfterRewardWindow() public {
        _fundAndInit();
        _migrate(alice, 1);
        vm.warp(rewards.start() + rewards.REWARD_WINDOW());
        vm.prank(alice);
        vm.expectRevert(RewardsDistributor.WindowClosed.selector);
        rewards.claimParticipation(ALICE_ALLOC, _proofAlice(), alice);
    }

    /// @dev F-2 regression: a tree whose leaves sum above participationTotal
    ///      must not pay the excess out of the base reserve.
    function test_claimParticipation_treeAboveCommittedTotalCannotEatBaseReserve() public {
        uint256 committed = ALICE_ALLOC;
        uint256 funding = committed + 10_000 ether;
        RewardsDistributor r = new RewardsDistributor(
            root, committed, sweepDest, funding, deployer, block.chainid, address(oldContractMock)
        );
        address t = address(new ConfiguredMigrationToken(address(r), address(oldContractMock)));
        vm.deal(deployer, funding);
        vm.prank(deployer);
        r.initialize{value: funding}(t, t.codehash);
        vm.startPrank(t);
        r.onMigrate(alice, 1);
        r.onMigrate(bob, 1);
        vm.stopPrank();

        vm.prank(alice);
        r.claimParticipation(ALICE_ALLOC, _proofAlice(), alice);

        vm.prank(bob);
        vm.expectRevert(bytes4(keccak256("ParticipationCapExceeded()")));
        r.claimParticipation(BOB_ALLOC, _proofBob(), bob);

        assertFalse(r.participationClaimed(bob));
        uint256 unpaidBase = (r.MAX_SUPPLY() - r.totalYear1()) * r.basePerPunk();
        assertGe(address(r).balance, unpaidBase, "base reserve raided by participation");
    }

    function test_claimParticipation_exactTotalIsFullyClaimable() public {
        _fundAndInit();
        _migrate(alice, 1);
        _migrate(bob, 1);
        uint256 before = address(rewards).balance;
        vm.prank(alice);
        rewards.claimParticipation(ALICE_ALLOC, _proofAlice(), alice);
        vm.prank(bob);
        rewards.claimParticipation(BOB_ALLOC, _proofBob(), bob);
        assertEq(before - address(rewards).balance, PARTICIPATION_TOTAL, "a tree summing to the total pays in full");
    }

    function test_claimParticipation_requiresInit() public {
        vm.prank(alice);
        vm.expectRevert(RewardsDistributor.NotInitialized.selector);
        rewards.claimParticipation(ALICE_ALLOC, _proofAlice(), alice);
    }

    // =====================================================================
    // claimLatch
    // =====================================================================

    /// @dev alice migrates 3, bob 1 => totalYear1 = 4. Warp into latch phase.
    function _setupLatch() internal {
        _fundAndInit();
        _migrate(alice, 3);
        _migrate(bob, 1);
        vm.warp(rewards.start() + rewards.REWARD_WINDOW());
    }

    function test_claimLatch_proRataPerPunk() public {
        _setupLatch();
        uint256 expectedPot = address(rewards).balance;
        uint256 aliceBefore = alice.balance;

        vm.expectEmit(true, true, false, true, address(rewards));
        emit LatchClaimed(alice, alice, 3, expectedPot * 3 / 4);
        vm.prank(alice);
        rewards.claimLatch(alice);

        assertEq(rewards.latchPot(), expectedPot, "pot snapshots full balance");
        assertEq(alice.balance - aliceBefore, expectedPot * 3 / 4);

        uint256 bobBefore = bob.balance;
        vm.prank(bob);
        rewards.claimLatch(bob);
        assertEq(bob.balance - bobBefore, expectedPot * 1 / 4);
    }

    function test_claimLatch_potIncludesForfeitedPending() public {
        _fundAndInit();
        RevertingReceiver rr = new RevertingReceiver();
        _migrate(address(rr), 1); // 1 ether stuck in pending
        _migrate(alice, 1);
        vm.warp(rewards.start() + rewards.REWARD_WINDOW());

        uint256 balance = address(rewards).balance;
        vm.prank(alice);
        rewards.claimLatch(alice);
        // pot = full balance, including the forfeited pending ether
        assertEq(rewards.latchPot(), balance);
        // and the credit is unreachable (covered in withdrawPending tests)
    }

    function test_claimLatch_notBeforeMonth12() public {
        _fundAndInit();
        _migrate(alice, 1);
        vm.warp(rewards.start() + rewards.REWARD_WINDOW() - 1);
        vm.prank(alice);
        vm.expectRevert(RewardsDistributor.LatchNotOpen.selector);
        rewards.claimLatch(alice);
    }

    function test_claimLatch_deadAtMonth24() public {
        _setupLatch();
        vm.warp(rewards.start() + rewards.LATCH_WINDOW());
        vm.prank(alice);
        vm.expectRevert(RewardsDistributor.WindowClosed.selector);
        rewards.claimLatch(alice);
    }

    function test_claimLatch_requiresYear1Migration() public {
        _setupLatch();
        vm.prank(carol);
        vm.expectRevert(RewardsDistributor.NotMigrated.selector);
        rewards.claimLatch(carol);
    }

    function test_claimLatch_lateMigratorIneligible() public {
        _fundAndInit();
        _migrate(alice, 1);
        vm.warp(rewards.start() + rewards.REWARD_WINDOW());
        _migrate(bob, 5); // late migration: counted in totalLate only
        vm.prank(bob);
        vm.expectRevert(RewardsDistributor.NotMigrated.selector);
        rewards.claimLatch(bob);
    }

    function test_claimLatch_noDoubleClaim() public {
        _setupLatch();
        vm.prank(alice);
        rewards.claimLatch(alice);
        vm.prank(alice);
        vm.expectRevert(RewardsDistributor.AlreadyClaimed.selector);
        rewards.claimLatch(alice);
    }

    function test_claimLatch_floorDivisionLeavesDustForSweep() public {
        _fundAndInit();
        _migrate(alice, 2);
        _migrate(bob, 1); // totalYear1 = 3; pot will not divide evenly by 3
        vm.warp(rewards.start() + rewards.REWARD_WINDOW());

        uint256 pot = address(rewards).balance;
        assertGt(pot % 3, 0, "fixture must produce rounding dust");

        uint256 aliceBefore = alice.balance;
        uint256 bobBefore = bob.balance;
        vm.prank(alice);
        rewards.claimLatch(alice);
        vm.prank(bob);
        rewards.claimLatch(bob);

        uint256 aliceShare = alice.balance - aliceBefore;
        uint256 bobShare = bob.balance - bobBefore;
        assertEq(aliceShare, pot * 2 / 3);
        assertEq(bobShare, pot / 3);
        assertLe(aliceShare + bobShare, pot);
        uint256 dust = pot - (aliceShare + bobShare);
        assertGt(dust, 0);
        assertLt(dust, 3, "dust bounded by totalYear1");
        assertEq(address(rewards).balance, dust, "dust waits for sweep");
    }

    function test_claimLatch_potSnapshotImmuneToLaterDonations() public {
        _setupLatch(); // alice 3, bob 1
        vm.prank(alice);
        rewards.claimLatch(alice);
        uint256 pot = rewards.latchPot();

        // stray donation AFTER the snapshot must not change shares
        vm.deal(carol, 5 ether);
        vm.prank(carol);
        (bool ok,) = address(rewards).call{value: 5 ether}("");
        assertTrue(ok);

        uint256 bobBefore = bob.balance;
        vm.prank(bob);
        rewards.claimLatch(bob);
        assertEq(bob.balance - bobBefore, pot * 1 / 4, "share computed from snapshot, not balance");
        assertEq(rewards.latchPot(), pot, "snapshot unchanged");

        // surplus reaches the sweep
        vm.warp(rewards.start() + rewards.LATCH_WINDOW());
        uint256 balanceAtSweep = address(rewards).balance;
        rewards.sweep();
        assertEq(sweepDest.balance, balanceAtSweep);
        assertEq(address(rewards).balance, 0);
    }

    function test_claimLatch_revertsIfReceiverRejects() public {
        _fundAndInit();
        RevertingReceiver rr = new RevertingReceiver();
        _migrate(address(rr), 1);
        vm.warp(rewards.start() + rewards.REWARD_WINDOW());
        vm.expectRevert(RewardsDistributor.TransferFailed.selector);
        rr.callClaimLatch(rewards);
    }

    function test_claimLatch_requiresInit() public {
        vm.prank(alice);
        vm.expectRevert(RewardsDistributor.NotInitialized.selector);
        rewards.claimLatch(alice);
    }

    function test_claimLatch_redirectsToAlternateRecipient() public {
        _fundAndInit();
        address migrator = makeAddr("migrator");
        _migrate(migrator, 1);
        vm.warp(rewards.start() + rewards.REWARD_WINDOW());

        address sink = makeAddr("latchSink");
        // migrator is the only year-1 migrant, so share == latchPot == full balance at claim.
        uint256 potAtClaim = address(rewards).balance;
        vm.prank(migrator);
        rewards.claimLatch(sink);

        assertEq(sink.balance, potAtClaim, "sink must receive the full latch share");
        assertEq(address(rewards).balance, 0, "pot fully paid out to redirect recipient");
        assertTrue(rewards.latchClaimed(migrator), "migrator must be marked claimed");
    }

    function test_claimLatch_rejectsZeroRecipient() public {
        _fundAndInit();
        address migrator = makeAddr("migrator");
        _migrate(migrator, 1);
        vm.warp(rewards.start() + rewards.REWARD_WINDOW());

        vm.prank(migrator);
        vm.expectRevert(RewardsDistributor.ZeroAddress.selector);
        rewards.claimLatch(address(0));
    }

    // =====================================================================
    // Reentrancy
    // =====================================================================

    function test_reentrancy_claimLatchCannotDoubleClaim() public {
        _fundAndInit();
        ReentrantClaimer attacker = new ReentrantClaimer(rewards);
        _migrate(address(attacker), 2);
        _migrate(alice, 1);
        vm.warp(rewards.start() + rewards.REWARD_WINDOW());

        uint256 pot = address(rewards).balance;
        uint256 attackerBefore = address(attacker).balance;
        attacker.setReenter(abi.encodeCall(rewards.claimLatch, (address(attacker))));
        attacker.claimLatch();

        assertEq(attacker.innerReverts(), 1, "inner reentrant call must revert");
        assertEq(address(attacker).balance - attackerBefore, pot * 2 / 3, "exactly one share paid");
        assertTrue(rewards.latchClaimed(address(attacker)));
    }

    function test_reentrancy_claimParticipationCannotDoubleClaim() public {
        // Predict the attacker address before deployment to build a consistent tree.
        uint256 nonceBefore = vm.getNonce(address(this));
        address predicted = vm.computeCreateAddress(address(this), nonceBefore);

        bytes32 leafAttacker = keccak256(abi.encodePacked(block.chainid, predicted, ALICE_ALLOC));
        bytes32 root2 = _hashPair(leafAttacker, leafBob);

        vm.prank(deployer);
        RewardsDistributor target = new RewardsDistributor(
            root2, PARTICIPATION_TOTAL, sweepDest, FUND, deployer, block.chainid, address(oldContractMock)
        );
        vm.prank(deployer);
        ConfiguredMigrationToken targetToken = new ConfiguredMigrationToken(address(target), address(oldContractMock));
        vm.deal(deployer, FUND);
        vm.prank(deployer);
        target.initialize{value: FUND}(address(targetToken), address(targetToken).codehash);

        ReentrantClaimer attacker = new ReentrantClaimer(target);
        assertEq(address(attacker), predicted, "attacker must land on predicted address");

        // Gate: attacker must have migrated.
        vm.prank(address(targetToken));
        target.onMigrate(address(attacker), 1);

        bytes32[] memory proof = new bytes32[](1);
        proof[0] = leafBob;

        attacker.setReenter(abi.encodeCall(target.claimParticipation, (ALICE_ALLOC, proof, address(attacker))));
        attacker.claimParticipation(ALICE_ALLOC, proof);

        assertEq(attacker.innerReverts(), 1, "inner reentrant call must revert");
        // base reward (1 ether from onMigrate) + participation (ALICE_ALLOC = 1 ether)
        assertEq(address(attacker).balance, 1 ether + ALICE_ALLOC, "exactly one participation share paid");
        assertTrue(target.participationClaimed(address(attacker)));
    }

    function test_reentrancy_onMigratePushCannotDoubleSpendParticipation() public {
        // A migrator's receive() may try to claim participation during the 50k-gas
        // base push. Whether that inner claim fits the stipend or the push falls
        // back to pending, nothing is paid twice and participation stays claimable.
        uint256 nonceBefore = vm.getNonce(address(this));
        address predicted = vm.computeCreateAddress(address(this), nonceBefore);

        bytes32 leafAttacker = keccak256(abi.encodePacked(block.chainid, predicted, ALICE_ALLOC));
        bytes32 root3 = _hashPair(leafAttacker, leafBob);

        vm.prank(deployer);
        RewardsDistributor target = new RewardsDistributor(
            root3, PARTICIPATION_TOTAL, sweepDest, FUND, deployer, block.chainid, address(oldContractMock)
        );
        vm.prank(deployer);
        ConfiguredMigrationToken targetToken = new ConfiguredMigrationToken(address(target), address(oldContractMock));
        vm.deal(deployer, FUND);
        vm.prank(deployer);
        target.initialize{value: FUND}(address(targetToken), address(targetToken).codehash);

        ReentrantClaimer attacker = new ReentrantClaimer(target);
        assertEq(address(attacker), predicted, "attacker must land on predicted address");

        bytes32[] memory proof = new bytes32[](1);
        proof[0] = leafBob;

        // Set attacker to claim participation when it receives the base reward push.
        attacker.setReenter(abi.encodeCall(target.claimParticipation, (ALICE_ALLOC, proof, address(attacker))));

        // Trigger onMigrate: base reward push -> attacker's receive() -> claimParticipation.
        vm.prank(address(targetToken));
        target.onMigrate(address(attacker), 1);

        assertEq(target.migratedCount(address(attacker)), 1);
        uint256 claimed = target.participationClaimed(address(attacker)) ? ALICE_ALLOC : 0;
        assertEq(
            address(attacker).balance + target.pending(address(attacker)),
            1 ether + claimed,
            "push paid or held exactly once"
        );

        if (claimed == 0) {
            attacker.setReenter("");
            attacker.claimParticipation(ALICE_ALLOC, proof);
        }
        assertTrue(target.participationClaimed(address(attacker)));
        assertEq(
            address(attacker).balance + target.pending(address(attacker)),
            1 ether + ALICE_ALLOC,
            "base reward + participation, each exactly once"
        );
    }

    // =====================================================================
    // sweep
    // =====================================================================

    function test_sweep_sendsFullBalanceAfterMonth24() public {
        _setupLatch();
        vm.prank(alice);
        rewards.claimLatch(alice); // partial latch claims; bob never claims

        vm.warp(rewards.start() + rewards.LATCH_WINDOW());
        uint256 residue = address(rewards).balance;
        assertGt(residue, 0, "bob's forfeited share + dust expected");

        vm.expectEmit(true, false, false, true, address(rewards));
        emit Swept(sweepDest, residue);
        vm.prank(carol); // anyone can trigger
        rewards.sweep();

        assertEq(sweepDest.balance, residue);
        assertEq(address(rewards).balance, 0, "contract must end empty");
    }

    function test_sweep_notBeforeMonth24() public {
        _setupLatch();
        vm.warp(rewards.start() + rewards.LATCH_WINDOW() - 1);
        vm.expectRevert(RewardsDistributor.SweepNotOpen.selector);
        rewards.sweep();
    }

    function test_sweep_onlyOnce() public {
        _setupLatch();
        vm.warp(rewards.start() + rewards.LATCH_WINDOW());
        rewards.sweep();
        vm.expectRevert(RewardsDistributor.AlreadySwept.selector);
        rewards.sweep();
    }

    function test_sweep_requiresInit() public {
        vm.expectRevert(RewardsDistributor.NotInitialized.selector);
        rewards.sweep();
    }

    function test_receive_rejectsEthAfterSweep() public {
        _setupLatch();
        vm.warp(rewards.start() + rewards.LATCH_WINDOW());
        rewards.sweep();
        vm.deal(carol, 1 ether);
        vm.prank(carol);
        (bool ok,) = address(rewards).call{value: 1 ether}("");
        assertFalse(ok);
        assertEq(address(rewards).balance, 0);
    }

    // =====================================================================
    // Conservation fuzz: total ETH out can never exceed ETH in
    // =====================================================================

    function testFuzz_conservation(uint256[8] calldata ops, uint8[8] calldata actorSeeds) public {
        _fundAndInit();
        address[3] memory actors = [alice, bob, carol];
        uint256 fund = address(rewards).balance;

        for (uint256 i; i < 8; ++i) {
            address actor = actors[actorSeeds[i] % 3];
            uint256 op = ops[i] % 6;

            if (op == 0) {
                // migrate 1-5 punks (only has effect in reward phase)
                vm.prank(token);
                rewards.onMigrate(actor, (ops[i] >> 8) % 5 + 1);
            } else if (op == 1 && actor == alice) {
                vm.prank(alice);
                try rewards.claimParticipation(ALICE_ALLOC, _proofAlice(), alice) {} catch {}
            } else if (op == 1 && actor == bob) {
                vm.prank(bob);
                try rewards.claimParticipation(BOB_ALLOC, _proofBob(), bob) {} catch {}
            } else if (op == 2) {
                vm.prank(actor);
                try rewards.claimLatch(actor) {} catch {}
            } else if (op == 3) {
                vm.prank(actor);
                try rewards.withdrawPending(actor) {} catch {}
            } else if (op == 4) {
                try rewards.sweep() {} catch {}
            } else {
                // advance time by up to ~8 months per step
                vm.warp(block.timestamp + (ops[i] >> 16) % 20_000_000);
            }
        }

        uint256 distributed = alice.balance + bob.balance + carol.balance + sweepDest.balance;
        assertEq(distributed + address(rewards).balance, fund, "ETH created or destroyed");
        assertLe(distributed, fund, "paid out more than funded");
    }
}
