// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {Script, console} from "forge-std/Script.sol";
import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";

interface IMigrate {
    function migrate(uint256 tokenId) external;
    function migrateBatch(uint256[] calldata tokenIds) external;
    function tokenURI(uint256 tokenId) external view returns (string memory);
    function isMigrated(uint256 tokenId) external view returns (bool);
    function totalMigrated() external view returns (uint256);
}

/// @title Testnet Migration Helper
/// @notice Standalone script for migrating tokens after testnet deployment.
///         Reads contract addresses from env vars and migrates tokens.
/// @dev Usage:
///   OLD_CONTRACT=0x... NEW_CONTRACT=0x... forge script script/MigrateTestnet.s.sol \
///     --rpc-url http://localhost:8545 --broadcast
contract MigrateTestnet is Script {
    function run() external {
        address oldAddr = vm.envAddress("OLD_CONTRACT");
        address newAddr = vm.envAddress("NEW_CONTRACT");

        IERC721 oldContract = IERC721(oldAddr);
        IMigrate newContract = IMigrate(newAddr);

        // Default test token IDs (remaining after DeployTestnet migrated 10000)
        uint256[] memory tokenIds = new uint256[](5);
        tokenIds[0] = 10001;
        tokenIds[1] = 10014;
        tokenIds[2] = 10043;
        tokenIds[3] = 15000;
        tokenIds[4] = 19999;

        console.log("=== Testnet Migration ===");
        console.log("Old contract:", oldAddr);
        console.log("New contract:", newAddr);
        console.log("Tokens to migrate: %d", tokenIds.length);
        console.log("");

        vm.startBroadcast();

        // Approve the new contract for all old tokens
        oldContract.setApprovalForAll(newAddr, true);
        console.log("Approved new contract for all old tokens");

        // Migrate each token individually with logging
        for (uint256 i; i < tokenIds.length; ++i) {
            uint256 tokenId = tokenIds[i];

            // Skip if already migrated
            if (newContract.isMigrated(tokenId)) {
                console.log("  Token %d: already migrated, skipping", tokenId);
                continue;
            }

            newContract.migrate(tokenId);
            console.log("  Token %d: migrated", tokenId);
        }

        vm.stopBroadcast();

        // Log results (read-only calls, outside broadcast)
        console.log("");
        console.log("=== Migration Results ===");
        console.log("Total migrated: %d", newContract.totalMigrated());

        for (uint256 i; i < tokenIds.length; ++i) {
            uint256 tokenId = tokenIds[i];
            string memory uri = newContract.tokenURI(tokenId);
            console.log("  tokenURI(%d) length: %d bytes", tokenId, bytes(uri).length);
        }
        console.log("=========================");
    }
}
