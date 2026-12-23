// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {Test} from "forge-std/Test.sol";
import {MainnetRelease} from "../../script/lib/MainnetRelease.sol";
import {PackedDescriptorV2} from "../../src/PackedDescriptorV2.sol";
import {RendererV2} from "../../src/RendererV2.sol";
import {ExpansionPunksOnchainV2} from "../../src/ExpansionPunksOnchainV2.sol";
import {RewardsDistributor} from "../../src/RewardsDistributor.sol";
import {V2MockOldPunks} from "../ExpansionPunksOnchainV2.t.sol";

contract LegacyStub {}

/// @notice The release as data, without a fork: the inputs boundary and the CREATE2 plan.
contract MainnetReleaseTest is Test {
    bytes internal constant FACTORY_RUNTIME =
        hex"7fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffe03601600081602082378035828234f58015156039578182fd5b8082525050506014600cf3";

    function parse(string memory json) external view returns (MainnetRelease.Inputs memory) {
        return MainnetRelease.parseInputs(json);
    }

    function read(string memory path) external view returns (MainnetRelease.Inputs memory) {
        return MainnetRelease.readInputs(path);
    }

    function preconditions() external view {
        MainnetRelease.requireMainnetPreconditions();
    }

    function test_parserRefusesAnUnsetSweepSafe() public {
        vm.expectRevert("inputs: sweepSafe.address is not set");
        this.parse(_json("[]", "2", "0x0000000000000000000000000000000000000000"));
    }

    function test_completeInputsParse() public view {
        MainnetRelease.Inputs memory inputs =
            this.parse(_json(_owners(), "2", "0x00000000000000000000000000000000005afe01"));
        assertEq(inputs.saltPreimage, "test/1");
        assertEq(inputs.merkleRoot, bytes32(uint256(0xabc)));
        assertEq(inputs.participationTotal, 13_371_700_000_000_000_000);
        assertEq(inputs.fundingTarget, 31_200_650_000_000_000_000);
        assertEq(inputs.sweepSafe, address(0x5afe01));
        assertEq(inputs.sweepOwners.length, 3);
        assertEq(inputs.sweepThreshold, 2);
        assertEq(inputs.sweepSaltNonce, 0);
        assertFalse(inputs.sweepChainSpecific);
        assertFalse(inputs.sweepSetupToL2, "no setup helper unless the inputs say so");
        assertEq(inputs.sweepPaymentReceiver, address(0));
        assertEq(inputs.sweepNonce, 0, "an unreviewed Safe must not have executed anything");
    }

    function test_parserRefusesAnythingButAReal2of3SweepSafe() public {
        string memory sweep = "0x00000000000000000000000000000000005afe01";

        vm.expectRevert("inputs: sweepSafe must be its own Safe");
        this.parse(_json(_owners(), "2", "0x6Df748fD1d9154FFAEa6F2F59d369cCaCc1c9F2c"));

        vm.expectRevert("inputs: sweepSafe threshold must be 2");
        this.parse(_json(_owners(), "1", sweep));

        vm.expectRevert("inputs: sweepSafe must have 3 to 10 owners");
        this.parse(_json('["0x0000000000000000000000000000000000000011"]', "2", sweep));

        vm.expectRevert("inputs: sweepSafe must have 3 to 10 owners");
        this.parse(_json('["0x0000000000000000000000000000000000000011","0x0000000000000000000000000000000000000012"]', "2", sweep));

        vm.expectRevert("inputs: duplicate sweepSafe owner");
        this.parse(
            _json(
                '["0x0000000000000000000000000000000000000011","0x0000000000000000000000000000000000000011","0x0000000000000000000000000000000000000013"]',
                "2",
                sweep
            )
        );
    }

    function test_parserRefusesEconomicsTheDistributorCouldNotHonour() public {
        vm.expectRevert("inputs: fundingTargetWei must cover participation plus 1 wei per punk");
        this.parse(
            string.concat(
                '{"saltPreimage":"test/1","merkleRoot":"0x0000000000000000000000000000000000000000000000000000000000000abc",',
                '"participationTotalWei":"10","fundingTargetWei":"10009",',
                '"sweepSafe":{"address":"0x00000000000000000000000000000000005afe01","owners":',
                _owners(),
                ',"threshold":2,"saltNonce":"0"}}'
            )
        );
    }

    function test_preconditionsRefuseANonCanonicalFactory() public {
        vm.chainId(MainnetRelease.CHAIN_ID);
        vm.etch(MainnetRelease.FACTORY, hex"00");
        vm.expectRevert("release: CREATE2 factory is not canonical");
        this.preconditions();
    }

    /// @dev Includes solc metadata. An unintended compiler or remapping change would
    /// move the deterministic deployment even if every runtime behaviour stayed the same.
    function test_releaseCreationCodeMatchesLockedBuild() public pure {
        assertEq(
            sha256(type(ExpansionPunksOnchainV2).creationCode),
            bytes32(0x43739c80e3e71a870eee60eb7ce2113d9de6dd5da0fde0ce9917d7cd5441aa96),
            "ExpansionPunksOnchainV2 creation code drift"
        );
        assertEq(
            sha256(type(RendererV2).creationCode),
            bytes32(0x3bf712b04e08c34caddfa02b4208dc9f4733155cd79294ddd78b7b8ccd5d0c0a),
            "RendererV2 creation code drift"
        );
        assertEq(
            sha256(type(PackedDescriptorV2).creationCode),
            bytes32(0xcfcab3b1cc832b7b6ebc8a8ec4939afd5319203a3117ab9cc212b7a3d8a5adeb),
            "PackedDescriptorV2 creation code drift"
        );
        assertEq(
            sha256(type(RewardsDistributor).creationCode),
            bytes32(0x2afc23ece87747d1074c802490e6e63eb97fae0249cc7b1a331f3223f7d994f9),
            "RewardsDistributor creation code drift"
        );
    }

    function test_eachPartLandsWherePlannedWithTheCodeTheLogicContractsAccept() public {
        _mainnetLike();
        MainnetRelease.Plan memory p = MainnetRelease.plan(_inputs(bytes32(uint256(1))));
        _createParts(p);
        PackedDescriptorV2 descriptor = PackedDescriptorV2(p.at[uint256(MainnetRelease.Part.Descriptor)]);
        assertEq(p.codehash[uint256(MainnetRelease.Part.Chunk0)], descriptor.CHUNK0_CODEHASH());
        assertEq(p.codehash[uint256(MainnetRelease.Part.Chunk1)], descriptor.CHUNK1_CODEHASH());
        assertEq(p.codehash[uint256(MainnetRelease.Part.Chunk2)], descriptor.CHUNK2_CODEHASH());
        RendererV2 renderer = RendererV2(p.at[uint256(MainnetRelease.Part.Renderer)]);
        assertEq(p.codehash[uint256(MainnetRelease.Part.Art)], renderer.ART_DATA_CODEHASH());
        ExpansionPunksOnchainV2 token = ExpansionPunksOnchainV2(p.at[uint256(MainnetRelease.Part.Token)]);
        assertEq(address(token.rewards()), p.at[uint256(MainnetRelease.Part.Distributor)]);
        assertEq(token.rewardsCodehash(), p.at[uint256(MainnetRelease.Part.Distributor)].codehash);
        assertGt(bytes(renderer.renderSVGWithBackground(10_000)).length, 0);
    }

    function _createParts(MainnetRelease.Plan memory p) private {
        for (uint256 i; i < MainnetRelease.PARTS; ++i) {
            assertFalse(p.present[i], "a fresh chain has no part yet");
            assertEq(p.at[i].code.length, 0, "planning leaves the chain untouched");
        }
        for (uint256 i; i < MainnetRelease.PARTS; ++i) {
            (bool ok, bytes memory created) =
                MainnetRelease.FACTORY.call(MainnetRelease.factoryCalldata(p, MainnetRelease.Part(i)));
            assertTrue(ok, MainnetRelease.name(MainnetRelease.Part(i)));
            assertEq(address(bytes20(created)), p.at[i], "factory created the part at the planned address");
            assertEq(p.at[i].codehash, p.codehash[i], "runtime equals the local compile");
        }
    }

    // Foundry decodes JSON object keys alphabetically (address, amountWei, proof).
    struct Allocation {
        address wallet;
        string amountWei;
        bytes32[] proof;
    }

    /// @dev Offline accounting exercise. Each recipient gets one synthetic legacy ID.
    /// The fork suite separately checks actual custody and Safe execution.
    function test_releaseTreePaysEveryAllocationAndClosesToTheWei() public {
        _mainnetLike();
        vm.etch(MainnetRelease.LEGACY, address(new V2MockOldPunks()).code);
        V2MockOldPunks legacy = V2MockOldPunks(MainnetRelease.LEGACY);
        MainnetRelease.Inputs memory inputs = _releaseInputs();
        MainnetRelease.Plan memory p = MainnetRelease.plan(inputs);
        _createParts(p);
        RewardsDistributor rewards = RewardsDistributor(payable(p.at[uint256(MainnetRelease.Part.Distributor)]));
        ExpansionPunksOnchainV2 token = ExpansionPunksOnchainV2(p.at[uint256(MainnetRelease.Part.Token)]);
        vm.deal(MainnetRelease.TREASURY_SAFE, inputs.fundingTarget);
        vm.prank(MainnetRelease.TREASURY_SAFE);
        rewards.initialize{value: inputs.fundingTarget}(address(token), address(token).codehash);
        assertEq(rewards.basePerPunk(), 1_606_590_682_482_106, "SNAP-01 base per punk");

        string memory tree = vm.readFile(".context/data/rewards/output/merkle.json");
        Allocation[] memory leaves = abi.decode(vm.parseJson(tree, ".leaves"), (Allocation[]));
        assertEq(leaves.length, 3016, "SNAP-01 recipients");
        uint256 paid;
        for (uint256 i; i < leaves.length; ++i) {
            // These are independent transactions. Reset the aggregate test budget between wallets.
            vm.resetGasMetering();
            Allocation memory leaf = leaves[i];
            uint256 amount = vm.parseUint(leaf.amountWei);
            uint256 id = 10_000 + i;
            uint256 before = leaf.wallet.balance;
            legacy.mint(leaf.wallet, id);
            vm.startPrank(leaf.wallet);
            legacy.approve(address(token), id);
            token.migrate(id);
            rewards.claimParticipation(amount, leaf.proof, leaf.wallet);
            vm.stopPrank();
            assertEq(legacy.ownerOf(id), address(0xdead));
            assertEq(token.ownerOf(id), leaf.wallet);
            uint256 received = leaf.wallet.balance - before;
            assertEq(received, rewards.basePerPunk() + amount);
            paid += received;
        }
        assertEq(rewards.participationPaid(), inputs.participationTotal);
        assertEq(rewards.totalYear1(), leaves.length);
        vm.warp(rewards.start() + 365 days);
        address recipient = makeAddr("latch recipient");
        vm.prank(leaves[0].wallet);
        rewards.claimLatch(recipient);
        assertEq(recipient.balance, (inputs.fundingTarget - paid) / leaves.length);
        vm.warp(rewards.start() + 730 days);
        uint256 sweepBefore = inputs.sweepSafe.balance;
        rewards.sweep();
        assertEq(paid + recipient.balance + (inputs.sweepSafe.balance - sweepBefore), inputs.fundingTarget);
        assertEq(address(rewards).balance, 0);
    }

    function test_releaseInputsDescribeTheReviewedSweepSafe() public view {
        MainnetRelease.Inputs memory release = this.read(MainnetRelease.INPUTS_PATH);
        assertEq(release.sweepSafe, 0xfc722228615A5ab06cBd390D5862305d0C93D9f9);
        assertEq(release.sweepOwners.length, 4);
        assertEq(release.sweepOwners[2], MainnetRelease.DEPLOYER, "owners in original setup order");
        assertEq(release.sweepThreshold, 2);
        assertTrue(release.sweepSetupToL2, "created through the Safe wallet's SafeToL2Setup helper");
        assertEq(release.sweepPaymentReceiver, 0x5afe7A11E7000000000000000000000000000000);
        assertEq(release.sweepNonce, 1, "nonce 0 was the reviewed 0.001 ETH test transfer");
        assertFalse(release.sweepChainSpecific);
    }

    // Accounting uses the actual destination without authorizing a deployment.
    // A fork is required to exercise the receiver's deployed code.
    function _releaseInputs() private view returns (MainnetRelease.Inputs memory inputs) {
        string memory json = vm.readFile(MainnetRelease.INPUTS_PATH);
        inputs.sweepSafe = vm.parseJsonAddress(json, ".sweepSafe.address");
        assertEq(inputs.sweepSafe, 0xfc722228615A5ab06cBd390D5862305d0C93D9f9);
        inputs.merkleRoot = vm.parseJsonBytes32(json, ".merkleRoot");
        inputs.saltPreimage = vm.parseJsonString(json, ".saltPreimage");
        inputs.participationTotal = vm.parseJsonUint(json, ".participationTotalWei");
        inputs.fundingTarget = vm.parseJsonUint(json, ".fundingTargetWei");
        assertEq(inputs.fundingTarget, 28_115_336_943_436_856_596, "SNAP-01 funding");
    }

    function test_economicInputsMoveOnlyTheDistributorAndTheToken() public {
        _mainnetLike();
        MainnetRelease.Plan memory a = MainnetRelease.plan(_inputs(bytes32(uint256(1))));
        MainnetRelease.Plan memory b = MainnetRelease.plan(_inputs(bytes32(uint256(2))));

        for (uint256 i; i <= uint256(MainnetRelease.Part.Renderer); ++i) {
            assertEq(a.at[i], b.at[i], "the art stack does not depend on the economics");
        }
        assertTrue(a.at[uint256(MainnetRelease.Part.Distributor)] != b.at[uint256(MainnetRelease.Part.Distributor)]);
        assertTrue(a.at[uint256(MainnetRelease.Part.Token)] != b.at[uint256(MainnetRelease.Part.Token)]);
    }

    function _mainnetLike() private {
        vm.chainId(MainnetRelease.CHAIN_ID);
        vm.etch(MainnetRelease.FACTORY, FACTORY_RUNTIME);
        vm.etch(MainnetRelease.LEGACY, address(new LegacyStub()).code);
    }

    function _inputs(bytes32 root) private pure returns (MainnetRelease.Inputs memory inputs) {
        inputs.saltPreimage = "test/1";
        inputs.merkleRoot = root;
        inputs.participationTotal = 13.3717 ether;
        inputs.fundingTarget = 31.20065 ether;
        inputs.sweepSafe = address(0x5AFE);
    }

    function _owners() private pure returns (string memory) {
        return
        '["0x0000000000000000000000000000000000000011","0x0000000000000000000000000000000000000012","0x0000000000000000000000000000000000000013"]';
    }

    function _json(string memory owners, string memory threshold, string memory sweep)
        private
        pure
        returns (string memory)
    {
        return string.concat(
            '{"saltPreimage":"test/1","merkleRoot":"0x0000000000000000000000000000000000000000000000000000000000000abc",',
            '"participationTotalWei":"13371700000000000000","fundingTargetWei":"31200650000000000000",',
            '"sweepSafe":{"address":"',
            sweep,
            '","owners":',
            owners,
            ',"threshold":',
            threshold,
            ',"saltNonce":"0"}}'
        );
    }
}
