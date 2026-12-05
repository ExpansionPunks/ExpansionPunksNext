// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {Test} from "forge-std/Test.sol";
import {MainnetRelease} from "../../script/lib/MainnetRelease.sol";
import {PackedDescriptorV2} from "../../src/PackedDescriptorV2.sol";
import {RendererV2} from "../../src/RendererV2.sol";
import {ExpansionPunksOnchainV2} from "../../src/ExpansionPunksOnchainV2.sol";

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

    function test_committedInputsFileRefusesUntilTheReleaseIsFinal() public {
        vm.expectRevert("inputs: sweepSafe.address is not set");
        this.read(MainnetRelease.INPUTS_PATH);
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
    }

    function test_parserRefusesAnythingButAReal2of3SweepSafe() public {
        string memory sweep = "0x00000000000000000000000000000000005afe01";

        vm.expectRevert("inputs: sweepSafe.address is not set");
        this.parse(_json(_owners(), "2", "0x0000000000000000000000000000000000000000"));

        vm.expectRevert("inputs: sweepSafe must be its own Safe");
        this.parse(_json(_owners(), "2", "0x6Df748fD1d9154FFAEa6F2F59d369cCaCc1c9F2c"));

        vm.expectRevert("inputs: sweepSafe threshold must be 2");
        this.parse(_json(_owners(), "1", sweep));

        vm.expectRevert("inputs: sweepSafe must have 3 owners");
        this.parse(_json('["0x0000000000000000000000000000000000000011"]', "2", sweep));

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

    function test_eachPartLandsWherePlannedWithTheCodeTheLogicContractsAccept() public {
        _mainnetLike();
        MainnetRelease.Plan memory p = MainnetRelease.plan(_inputs(bytes32(uint256(1))));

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
