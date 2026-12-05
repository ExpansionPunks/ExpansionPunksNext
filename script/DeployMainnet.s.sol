// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {Script, console} from "forge-std/Script.sol";
import {MainnetRelease} from "./lib/MainnetRelease.sol";

/// @title Deploy the eight mainnet contracts through the canonical CREATE2 factory
/// @notice Moves no treasury ETH. The treasury Safe funds and initializes the
///         distributor later in INIT-01, after public verification.
/// @dev Idempotent: an address that already holds the expected code is skipped, so a
///      front-run is harmless and an interrupted run resumes where it stopped.
///      Broadcasting is pinned to the historical deployer; forge refuses to send
///      unless that account's signer is supplied.
///
///      Dry run (prints the address set and the INIT-01 calldata, sends nothing):
///        forge script script/DeployMainnet.s.sol --rpc-url $RPC
///      Deploy:
///        forge script script/DeployMainnet.s.sol --rpc-url $RPC --broadcast --slow \
///          --ledger --sender 0x930b9Cc24c46C341803e5fEFb3590bDb4FF576a6 --mnemonic-derivation-paths "<deployer path>"
contract DeployMainnet is Script {
    /// @dev Priority fee assumed by the balance pre-flight on top of twice the base fee.
    uint256 internal constant PRIORITY_FEE = 2 gwei;

    function run() external {
        deploy(MainnetRelease.readInputs(MainnetRelease.INPUTS_PATH));
    }

    /// @notice Rehearsal entry for a local fork, e.g. inputs naming a stand-in sweep Safe.
    function run(string calldata inputsPath) external {
        console.log("Inputs file:", inputsPath);
        deploy(MainnetRelease.readInputs(inputsPath));
    }

    function deploy(MainnetRelease.Inputs memory inputs) public returns (MainnetRelease.Plan memory p) {
        MainnetRelease.requireMainnetPreconditions();
        MainnetRelease.requireSweepSafe(inputs);
        p = MainnetRelease.plan(inputs);

        uint256 gasNeeded;
        for (uint256 i; i < MainnetRelease.PARTS; ++i) {
            if (p.present[i]) continue;
            require(p.txGas[i] < MainnetRelease.TX_GAS_CAP, "deploy: a part exceeds the per-transaction gas cap");
            gasNeeded += p.txGas[i];
        }
        uint256 costCeiling = gasNeeded * (2 * block.basefee + PRIORITY_FEE);
        require(MainnetRelease.DEPLOYER.balance >= costCeiling, "deploy: deployer balance below estimated cost");

        vm.startBroadcast(MainnetRelease.DEPLOYER);
        for (uint256 i; i < MainnetRelease.PARTS; ++i) {
            if (p.present[i]) continue;
            (bool ok,) = MainnetRelease.FACTORY.call(MainnetRelease.factoryCalldata(p, MainnetRelease.Part(i)));
            require(ok, "deploy: factory call failed");
        }
        vm.stopBroadcast();

        for (uint256 i; i < MainnetRelease.PARTS; ++i) {
            require(p.at[i].codehash == p.codehash[i], "deploy: deployed code differs from the local compile");
        }

        _print(p, gasNeeded, costCeiling);
    }

    function _print(MainnetRelease.Plan memory p, uint256 gasNeeded, uint256 costCeiling) private pure {
        console.log("=== Mainnet release parts ===");
        console.log("salt:");
        console.logBytes32(p.salt);
        for (uint256 i; i < MainnetRelease.PARTS; ++i) {
            console.log(
                string.concat(
                    MainnetRelease.name(MainnetRelease.Part(i)),
                    ": ",
                    vm.toString(p.at[i]),
                    p.present[i]
                        ? " (already deployed, skipped)"
                        : string.concat(" (sent, est. gas ", vm.toString(p.txGas[i]), ")")
                )
            );
            console.logBytes32(p.codehash[i]);
        }
        console.log("Estimated gas for this run:", gasNeeded);
        console.log("Balance pre-flight ceiling (wei):", costCeiling);
        console.log("INIT-01 calldata (to RewardsDistributor, value = fundingTarget):");
        console.logBytes(MainnetRelease.initializeCalldata(p));
        console.log("REQUIRED before deploy and before signing: node scripts/release/check-merkle.mjs prints PASS.");
        console.log("NEXT: publish the addresses, verify on Etherscan, run VerifyMainnet.s.sol. Send no ETH.");
    }
}
