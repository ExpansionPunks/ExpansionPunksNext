// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {Test} from "forge-std/Test.sol";
import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {ExpansionPunksOnchainV2, IRewards} from "../../src/ExpansionPunksOnchainV2.sol";
import {RewardsDistributor} from "../../src/RewardsDistributor.sol";

contract AuditLegacyPunks is ERC721 {
    constructor() ERC721("Audit Legacy Punks", "aOLD") {}

    function mint(address to, uint256 tokenId) external {
        _mint(to, tokenId);
    }
}

contract AuditRenderer {
    function tokenURI(uint256) external pure returns (string memory) {
        return "audit://token";
    }
}

contract AuditSeedableMigration is ExpansionPunksOnchainV2 {
    constructor(address renderer, address legacy, address rewards, bytes32 rewardsHash)
        ExpansionPunksOnchainV2(renderer, legacy, rewards, rewardsHash)
    {}

    function seedPriorRewardCount(address migrator, uint256 count) external {
        IRewards(address(rewards)).onMigrate(migrator, count);
    }
}

/// @notice The live maximum of 9,998 reachable migrations fits below the 10,000 cap.
contract V2MigrationCustodyAuditTest is Test {
    function test_residualMintsAndExistingHoldersAllRemainRewarded() public {
        AuditLegacyPunks legacy = new AuditLegacyPunks();
        AuditRenderer renderer = new AuditRenderer();

        RewardsDistributor rewards = new RewardsDistributor(
            bytes32(0), 0, address(0xBEEF), 10_000, address(this), block.chainid, address(legacy)
        );
        AuditSeedableMigration token =
            new AuditSeedableMigration(address(renderer), address(legacy), address(rewards), address(rewards).codehash);
        vm.deal(address(this), 10_000);
        rewards.initialize{value: 10_000}(address(token), address(token).codehash);

        address priorMigrator = makeAddr("priorMigrator");
        token.seedPriorRewardCount(priorMigrator, 9_990);

        address residualAdmin = makeAddr("residualAdmin");
        uint256[] memory adminIds = new uint256[](5);
        for (uint256 i; i < 5; ++i) {
            adminIds[i] = 10_000 + i;
            legacy.mint(residualAdmin, adminIds[i]);
        }
        vm.startPrank(residualAdmin);
        legacy.setApprovalForAll(address(token), true);
        token.migrateBatch(adminIds);
        vm.stopPrank();

        address honestHolder = makeAddr("honestHolder");
        uint256[] memory honestIds = new uint256[](3);
        for (uint256 i; i < 3; ++i) {
            honestIds[i] = 10_005 + i;
            legacy.mint(honestHolder, honestIds[i]);
        }
        vm.startPrank(honestHolder);
        legacy.setApprovalForAll(address(token), true);
        token.migrateBatch(honestIds);
        vm.stopPrank();

        assertEq(rewards.totalYear1(), 9_998);
        assertEq(rewards.migratedCount(residualAdmin), 5);
        assertEq(rewards.migratedCount(honestHolder), 3);
        assertEq(honestHolder.balance, 3);
    }
}
