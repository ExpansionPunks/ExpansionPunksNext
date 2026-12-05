// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {Script, console} from "forge-std/Script.sol";
import {stdJson} from "forge-std/StdJson.sol";
import {SSTORE2} from "solady/utils/SSTORE2.sol";

import {PackedDescriptorV2} from "../src/PackedDescriptorV2.sol";
import {RendererV2} from "../src/RendererV2.sol";
import {ExpansionPunksOnchainV2} from "../src/ExpansionPunksOnchainV2.sol";
import {RewardsDistributor} from "../src/RewardsDistributor.sol";
import {MockExpansionPunks} from "../test/mocks/MockExpansionPunks.sol";

/// @title Full-fidelity V2 testnet deployment
/// @notice Uses only the isolated testnet Merkle tree and writes only testnet addresses.
contract DeployTestnetV2 is Script {
    using stdJson for string;

    struct Deployment {
        address oldContract;
        address artDataPointer;
        PackedDescriptorV2 descriptor;
        RendererV2 renderer;
        RewardsDistributor rewards;
        ExpansionPunksOnchainV2 token;
    }

    function run() external {
        require(block.chainid != 1, "testnet script cannot run on mainnet");

        string memory merklePath = vm.envOr("MERKLE_JSON", string(".context/data/rewards/output/testnet/merkle.json"));
        string memory merkleJson = vm.readFile(merklePath);
        bytes32 root = merkleJson.readBytes32(".root");
        uint256 participationTotal = merkleJson.readUint(".poolWei");
        require(merkleJson.readUint(".chainId") == block.chainid, "merkle chainId mismatch");
        uint256 expectedFund = vm.envUint("EXPECTED_FUND_WEI");
        require(expectedFund > participationTotal, "funding must exceed participation pool");

        Deployment memory deployment = _deploy(
            vm.envOr("OLD_CONTRACT", address(0)),
            vm.envOr("SWEEP_ADDRESS", address(0xdEaD)),
            root,
            participationTotal,
            expectedFund
        );
        _verify(deployment, root, expectedFund);
        _writeAddresses(deployment, root);
    }

    function _deploy(
        address oldContract,
        address sweepAddress,
        bytes32 root,
        uint256 participationTotal,
        uint256 expectedFund
    ) internal returns (Deployment memory deployment) {
        vm.startBroadcast();

        if (oldContract == address(0)) {
            oldContract = address(new MockExpansionPunks());
            console.log("MockExpansionPunks:", oldContract);
        } else {
            require(oldContract.code.length > 0, "OLD_CONTRACT has no code");
        }
        deployment.oldContract = oldContract;
        (, address broadcaster,) = vm.readCallers();
        deployment.rewards = new RewardsDistributor(
            root, participationTotal, sweepAddress, expectedFund, broadcaster, block.chainid, oldContract
        );

        address chunk0 = SSTORE2.write(vm.readFileBinary("deployment-data/v2/packed_descriptor_chunk_0.bin"));
        address chunk1 = SSTORE2.write(vm.readFileBinary("deployment-data/v2/packed_descriptor_chunk_1.bin"));
        address chunk2 = SSTORE2.write(vm.readFileBinary("deployment-data/v2/packed_descriptor_chunk_2.bin"));
        deployment.descriptor = new PackedDescriptorV2(chunk0, chunk1, chunk2);

        deployment.artDataPointer = SSTORE2.write(vm.readFileBinary("deployment-data/v2/direct_art.bin"));
        deployment.renderer = new RendererV2(deployment.artDataPointer, address(deployment.descriptor));

        bytes32 rewardsCodehash = address(deployment.rewards).codehash;
        deployment.token = new ExpansionPunksOnchainV2(
            address(deployment.renderer), oldContract, address(deployment.rewards), rewardsCodehash
        );
        deployment.rewards.initialize{value: expectedFund}(
            address(deployment.token), address(deployment.token).codehash
        );

        vm.stopBroadcast();
    }

    function _verify(Deployment memory deployment, bytes32 root, uint256 expectedFund) internal view {
        require(deployment.artDataPointer.codehash == deployment.renderer.ART_DATA_CODEHASH(), "art codehash mismatch");
        require(
            address(deployment.renderer.descriptor()) == address(deployment.descriptor), "renderer descriptor mismatch"
        );
        require(address(deployment.token.renderer()) == address(deployment.renderer), "token renderer mismatch");
        require(address(deployment.token.oldContract()) == deployment.oldContract, "old contract mismatch");
        require(address(deployment.token.rewards()) == address(deployment.rewards), "token rewards mismatch");
        require(deployment.rewards.token() == address(deployment.token), "rewards token mismatch");
        require(deployment.rewards.merkleRoot() == root, "rewards root mismatch");
        require(deployment.rewards.fundingTarget() == expectedFund, "funding target mismatch");
        require(deployment.rewards.distributionChainId() == block.chainid, "chain commitment mismatch");
        require(deployment.rewards.initializer() != address(0), "initializer missing");
        require(deployment.token.rewardsCodehash() == address(deployment.rewards).codehash, "rewards codehash mismatch");
        require(deployment.rewards.basePerPunk() > 0, "base reward is zero");
        require(bytes(deployment.renderer.renderSVGWithBackground(10000)).length > 0, "render smoke failed");

        console.log("=== Sepolia V2 Deployment ===");
        console.log("Old contract:            ", deployment.oldContract);
        console.log("Art pointer:             ", deployment.artDataPointer);
        console.log("PackedDescriptorV2:      ", address(deployment.descriptor));
        console.log("RendererV2:              ", address(deployment.renderer));
        console.log("RewardsDistributor:      ", address(deployment.rewards));
        console.log("ExpansionPunksOnchainV2: ", address(deployment.token));
        console.log("basePerPunk (wei):       ", deployment.rewards.basePerPunk());
    }

    function _writeAddresses(Deployment memory deployment, bytes32 root) internal {
        string memory obj = "v2Testnet";
        vm.serializeUint(obj, "chainId", block.chainid);
        vm.serializeAddress(obj, "mock", deployment.oldContract);
        vm.serializeAddress(obj, "artDataPointer", deployment.artDataPointer);
        vm.serializeAddress(obj, "descriptor", address(deployment.descriptor));
        vm.serializeAddress(obj, "renderer", address(deployment.renderer));
        vm.serializeAddress(obj, "rewards", address(deployment.rewards));
        vm.serializeBytes32(obj, "merkleRoot", root);
        string memory output = vm.serializeAddress(obj, "token", address(deployment.token));
        vm.writeJson(output, "deployment-data/testnet/addresses-v2.json");
        console.log("Wrote deployment-data/testnet/addresses-v2.json");
    }
}
