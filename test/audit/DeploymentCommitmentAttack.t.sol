// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {Test} from "forge-std/Test.sol";
import {MainnetRelease} from "../../script/lib/MainnetRelease.sol";
import {ExpansionPunksOnchainV2} from "../../src/ExpansionPunksOnchainV2.sol";
import {RewardsDistributor} from "../../src/RewardsDistributor.sol";

contract DeploymentCommitmentOldMock {}

contract DeploymentCommitmentSeededClone {
    constructor(bytes memory runtime, bytes32 pendingSlot, uint256 value) {
        assembly {
            sstore(pendingSlot, value)
            return(add(runtime, 0x20), mload(runtime))
        }
    }
}

/// @dev Regression proofs for the former funded-distributor deployment window.
contract DeploymentCommitmentAttackTest is Test {
    address internal safe = makeAddr("treasury Safe");
    address internal deployer = makeAddr("deployment EOA");
    address internal attacker = makeAddr("attacker");

    function _deploy() private returns (RewardsDistributor rewards, uint256 funding) {
        DeploymentCommitmentOldMock oldContract = new DeploymentCommitmentOldMock();
        uint256 participationPool = 13 ether;
        funding = participationPool + 17 ether;
        vm.prank(deployer);
        rewards = new RewardsDistributor(
            bytes32(uint256(1)),
            participationPool,
            makeAddr("sweep"),
            funding,
            safe,
            block.chainid,
            address(oldContract)
        );
    }

    function test_deploymentEoaCannotBindTokenOrTouchTreasuryFunds() public {
        (RewardsDistributor rewards, uint256 funding) = _deploy();
        assertEq(address(rewards).balance, 0, "distributor starts empty");

        vm.deal(deployer, funding);
        vm.prank(deployer);
        vm.expectRevert(RewardsDistributor.NotInitializer.selector);
        rewards.initialize{value: funding}(attacker, attacker.codehash);

        assertEq(address(rewards).balance, 0);
        assertEq(rewards.token(), address(0));
        assertEq(deployer.balance, funding, "reverted value remains with caller");
    }

    function test_safeCannotAccidentallyFundCodelessOrUncommittedToken() public {
        (RewardsDistributor rewards, uint256 funding) = _deploy();

        vm.deal(safe, funding);
        vm.prank(safe);
        vm.expectRevert(RewardsDistributor.InvalidTokenCommitment.selector);
        rewards.initialize{value: funding}(attacker, attacker.codehash);

        assertEq(address(rewards).balance, 0);
        assertEq(rewards.token(), address(0));
        assertEq(safe.balance, funding, "failed initialization keeps ETH in Safe");
    }

    function test_runtimeOnlyControlStillAllowsStateSeededCloneDrain() public {
        uint256 funding = 1 ether;
        DeploymentCommitmentOldMock oldContract = new DeploymentCommitmentOldMock();
        DeploymentCommitmentOldMock renderer = new DeploymentCommitmentOldMock();
        RewardsDistributor canonical = new RewardsDistributor(
            bytes32(0), 0, makeAddr("sweep"), funding, address(this), block.chainid, address(oldContract)
        );

        bytes32 pendingSlot = keccak256(abi.encode(attacker, uint256(6)));
        DeploymentCommitmentSeededClone rawClone =
            new DeploymentCommitmentSeededClone(address(canonical).code, pendingSlot, funding);
        RewardsDistributor clone = RewardsDistributor(payable(address(rawClone)));

        assertEq(address(clone).codehash, address(canonical).codehash, "runtime-only identity matches");
        assertEq(clone.token(), address(0));
        assertEq(clone.start(), 0);
        assertEq(clone.basePerPunk(), 0);
        assertEq(clone.pending(attacker), funding);

        ExpansionPunksOnchainV2 token = new ExpansionPunksOnchainV2(
            address(renderer), address(oldContract), address(clone), address(clone).codehash
        );
        clone.initialize{value: funding}(address(token), address(token).codehash);

        vm.prank(attacker);
        clone.withdrawPending(attacker);
        assertEq(attacker.balance, funding, "seeded pending credit drains funded clone");
        assertEq(address(clone).balance, 0);
    }

    /// @dev Arachnid deterministic-deployment proxy runtime, the code at MainnetRelease.FACTORY.
    bytes internal constant FACTORY_RUNTIME =
        hex"7fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffe03601600081602082378035828234f58015156039578182fd5b8082525050506014600cf3";

    function test_seededRuntimeCloneCannotLandAtTheCanonicalCreate2Address() public {
        vm.chainId(MainnetRelease.CHAIN_ID);
        vm.etch(MainnetRelease.LEGACY, address(new DeploymentCommitmentOldMock()).code);
        vm.etch(MainnetRelease.FACTORY, FACTORY_RUNTIME);
        assertEq(
            MainnetRelease.FACTORY.codehash, MainnetRelease.FACTORY_CODEHASH, "etched factory is the canonical one"
        );

        MainnetRelease.Inputs memory inputs;
        inputs.saltPreimage = "commitment-attack";
        inputs.merkleRoot = bytes32(uint256(1));
        inputs.participationTotal = 13 ether;
        inputs.fundingTarget = 30 ether;
        inputs.sweepSafe = makeAddr("sweep Safe");
        MainnetRelease.Plan memory unused;
        bytes memory initcode = MainnetRelease.initcodeOf(MainnetRelease.Part.Distributor, inputs, unused);
        bytes32 salt = keccak256(bytes(inputs.saltPreimage));
        address canonical = vm.computeCreate2Address(salt, keccak256(initcode), MainnetRelease.FACTORY);

        (bool ok,) = MainnetRelease.FACTORY.call(abi.encodePacked(salt, initcode));
        assertTrue(ok);
        RewardsDistributor rewards = RewardsDistributor(payable(canonical));
        assertEq(rewards.fundingTarget(), inputs.fundingTarget, "factory created the canonical distributor");

        bytes32 pendingSlot = keccak256(abi.encode(attacker, uint256(6)));
        DeploymentCommitmentSeededClone clone =
            new DeploymentCommitmentSeededClone(canonical.code, pendingSlot, 1 ether);

        assertEq(address(clone).codehash, canonical.codehash, "attack preserves runtime");
        assertEq(RewardsDistributor(payable(address(clone))).pending(attacker), 1 ether, "clone carries seeded credit");
        assertTrue(address(clone) != canonical, "custom initcode cannot land at the CREATE2 address");
        assertEq(rewards.pending(attacker), 0, "the canonical address holds only constructor state");
    }
}
