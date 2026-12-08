// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {Test} from "forge-std/Test.sol";
import {IERC721Errors} from "@openzeppelin/contracts/interfaces/draft-IERC6093.sol";
import {ExpansionPunksOnchainV2} from "../../src/ExpansionPunksOnchainV2.sol";
import {RewardsDistributor} from "../../src/RewardsDistributor.sol";
import {MockExpansionPunks} from "../mocks/MockExpansionPunks.sol";

contract SeededCloneRenderer {
    function tokenURI(uint256) external pure returns (string memory) {
        return "seeded://token";
    }
}

/// @dev Deploys `runtime` verbatim after writing arbitrary storage, so the result
///      has the genuine runtime codehash and getters but attacker-chosen state.
contract SeededTokenCloneFactory {
    constructor(bytes memory runtime, bytes32[] memory slots, uint256[] memory values) {
        for (uint256 i; i < slots.length; ++i) {
            bytes32 slot = slots[i];
            uint256 value = values[i];
            assembly {
                sstore(slot, value)
            }
        }
        assembly {
            return(add(runtime, 0x20), mload(runtime))
        }
    }
}

/// @notice F-1 regression (contract-first-principles 2026-10-25). A token clone with
///         constructor-seeded storage passes every runtime-codehash and getter check
///         in `initialize`. Seeded token storage must have no route to distributor ETH.
contract SeededTokenCloneTest is Test {
    uint256 internal constant PARTICIPATION = 10 ether;
    uint256 internal constant FUNDING = 30 ether;

    address internal safe = makeAddr("treasury Safe");
    address internal attacker = makeAddr("attacker");
    address internal holder = makeAddr("honest holder");

    MockExpansionPunks internal legacy;
    RewardsDistributor internal rewards;
    ExpansionPunksOnchainV2 internal genuine;

    function setUp() public {
        legacy = new MockExpansionPunks();
        rewards = new RewardsDistributor(
            bytes32(0), PARTICIPATION, makeAddr("sweep"), FUNDING, safe, block.chainid, address(legacy)
        );
        genuine = new ExpansionPunksOnchainV2(
            address(new SeededCloneRenderer()), address(legacy), address(rewards), address(rewards).codehash
        );
    }

    function _clone(bytes32[] memory slots, uint256[] memory values) internal returns (ExpansionPunksOnchainV2 c) {
        c = ExpansionPunksOnchainV2(address(new SeededTokenCloneFactory(address(genuine).code, slots, values)));
        assertEq(address(c).codehash, address(genuine).codehash, "clone keeps the genuine runtime codehash");
        assertEq(address(c.oldContract()), address(legacy));
        assertEq(address(c.rewards()), address(rewards));
        assertEq(c.rewardsCodehash(), address(rewards).codehash);

        vm.deal(safe, FUNDING);
        vm.prank(safe);
        rewards.initialize{value: FUNDING}(address(c), address(c).codehash);
    }

    function _attackerKeyedSlots(uint256 value)
        internal
        view
        returns (bytes32[] memory slots, uint256[] memory values)
    {
        slots = new bytes32[](10);
        values = new uint256[](10);
        for (uint256 base; base < 8; ++base) {
            slots[base] = keccak256(abi.encode(attacker, base));
            values[base] = value;
        }
        slots[8] = bytes32(uint256(6));
        values[8] = value;
        slots[9] = keccak256(abi.encode(attacker, keccak256(abi.encode(attacker, uint256(5)))));
        values[9] = 1;
    }

    function _tryEveryTokenEntryPoint(ExpansionPunksOnchainV2 c) internal {
        vm.startPrank(attacker);
        (bool ok,) = address(c).call(abi.encodeWithSignature("retryRewards()"));
        ok;
        try c.migrate(10_042) {} catch {}
        try c.migrateBatch(new uint256[](0)) {} catch {}
        uint256[] memory one = new uint256[](1);
        one[0] = 10_042;
        try c.migrateBatch(one) {} catch {}
        try c.transferFrom(attacker, holder, 10_042) {} catch {}
        vm.stopPrank();
    }

    function test_seededRewardNotificationsCannotDrainBasePool() public {
        bytes32[] memory slots = new bytes32[](1);
        uint256[] memory values = new uint256[](1);
        slots[0] = keccak256(abi.encode(attacker, uint256(7)));
        values[0] = 10_000;
        ExpansionPunksOnchainV2 c = _clone(slots, values);

        _tryEveryTokenEntryPoint(c);

        assertEq(attacker.balance, 0, "seeded storage reached the base pool");
        assertEq(address(rewards).balance, FUNDING, "distributor balance moved without a burn");
        assertEq(rewards.migratedCount(attacker), 0, "seeded storage bought latch weight");

        vm.warp(rewards.start() + rewards.REWARD_WINDOW());
        vm.prank(attacker);
        vm.expectRevert(RewardsDistributor.NotMigrated.selector);
        rewards.claimLatch(attacker);
    }

    function testFuzz_seededStorageCannotMoveDistributorEthWithoutBurns(bytes32 extraSlot, uint256 rawValue) public {
        uint256 value = bound(rawValue, 1, 10_000);
        (bytes32[] memory keyed, uint256[] memory keyedValues) = _attackerKeyedSlots(value);
        bytes32[] memory slots = new bytes32[](keyed.length + 1);
        uint256[] memory values = new uint256[](keyed.length + 1);
        for (uint256 i; i < keyed.length; ++i) {
            slots[i] = keyed[i];
            values[i] = keyedValues[i];
        }
        slots[keyed.length] = extraSlot;
        values[keyed.length] = value;
        ExpansionPunksOnchainV2 c = _clone(slots, values);

        _tryEveryTokenEntryPoint(c);

        assertEq(address(rewards).balance, FUNDING, "distributor balance moved without a burn");
        assertEq(rewards.totalYear1() + rewards.totalLate(), 0, "a migration was credited without a burn");
        assertEq(attacker.balance, 0);
    }

    /// @dev Documents the residual risk the offchain CREATE-lineage check still covers.
    ///      ETH is safe, but a seeded clone can forge NFT ownership and block the real holder.
    function test_seededCloneCanStillForgeOwnershipSoCreationLineageStaysRequired() public {
        uint256 id = 10_042;
        bytes32[] memory slots = new bytes32[](2);
        uint256[] memory values = new uint256[](2);
        slots[0] = keccak256(abi.encode(id, uint256(2)));
        values[0] = uint256(uint160(attacker));
        slots[1] = keccak256(abi.encode(attacker, uint256(3)));
        values[1] = 1;
        ExpansionPunksOnchainV2 c = _clone(slots, values);

        assertEq(c.ownerOf(id), attacker, "seeded clone forges ownership without a legacy burn");

        legacy.mint(holder, id);
        vm.startPrank(holder);
        legacy.approve(address(c), id);
        vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721InvalidSender.selector, address(0)));
        c.migrate(id);
        vm.stopPrank();

        assertEq(legacy.ownerOf(id), holder, "honest holder keeps the legacy token");
        assertEq(address(rewards).balance, FUNDING, "no ETH moves");
    }
}
