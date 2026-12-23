// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {Test} from "forge-std/Test.sol";
import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {ExpansionPunksOnchainV2} from "../src/ExpansionPunksOnchainV2.sol";
import {RewardsDistributor} from "../src/RewardsDistributor.sol";

contract V2MockOldPunks is ERC721 {
    constructor() ERC721("Old Expansion Punks", "OLD") {}

    function mint(address to, uint256 tokenId) external {
        _mint(to, tokenId);
    }
}

contract V2MockRenderer {
    function tokenURI(uint256 tokenId) external pure returns (string memory) {
        return tokenId == 10043 ? "v2://10043" : "v2://token";
    }
}

contract ExpansionPunksOnchainV2Test is Test {
    V2MockOldPunks internal oldPunks;
    V2MockRenderer internal renderer;
    RewardsDistributor internal rewards;
    ExpansionPunksOnchainV2 internal token;
    address internal holder = address(0xBEEF);

    function setUp() public {
        oldPunks = new V2MockOldPunks();
        renderer = new V2MockRenderer();
        uint256 funding = 10_000;
        rewards = new RewardsDistributor(
            bytes32(0), 0, makeAddr("sweep"), funding, address(this), block.chainid, address(oldPunks)
        );
        token = new ExpansionPunksOnchainV2(
            address(renderer), address(oldPunks), address(rewards), address(rewards).codehash
        );
        vm.deal(address(this), funding);
        rewards.initialize{value: funding}(address(token), address(token).codehash);
    }

    /// @dev F-3 regression: the shipped token has no rewards-disabled mode.
    function test_constructorRejectsMissingRewards() public {
        vm.expectRevert(ExpansionPunksOnchainV2.InvalidRewards.selector);
        new ExpansionPunksOnchainV2(address(renderer), address(oldPunks), address(0), bytes32(0));
    }

    /// @dev A funded EOA has the empty-code hash, so a hash match alone would accept it.
    function test_constructorRejectsCodelessRewardsWithMatchingHash() public {
        address eoa = makeAddr("eoa");
        vm.deal(eoa, 1);
        assertEq(eoa.codehash, keccak256(""));
        vm.expectRevert(ExpansionPunksOnchainV2.InvalidRewards.selector);
        new ExpansionPunksOnchainV2(address(renderer), address(oldPunks), eoa, eoa.codehash);
    }

    function test_singleMigrationPreservesTokenIdAndUsesV2Renderer() public {
        oldPunks.mint(holder, 10043);
        vm.startPrank(holder);
        oldPunks.approve(address(token), 10043);
        token.migrate(10043);
        vm.stopPrank();

        assertEq(token.ownerOf(10043), holder);
        assertEq(oldPunks.ownerOf(10043), 0x000000000000000000000000000000000000dEaD);
        assertEq(token.tokenURI(10043), "v2://10043");
        assertEq(token.totalMigrated(), 1);
        assertEq(address(token.renderer()), address(renderer));
        assertEq(rewards.migratedCount(holder), 1);
    }

    function test_batchMigrationPreservesEveryTokenId() public {
        uint256[] memory ids = new uint256[](3);
        ids[0] = 10000;
        ids[1] = 13016;
        ids[2] = 19999;

        for (uint256 i; i < ids.length; ++i) {
            oldPunks.mint(holder, ids[i]);
        }
        vm.startPrank(holder);
        oldPunks.setApprovalForAll(address(token), true);
        token.migrateBatch(ids);
        vm.stopPrank();

        for (uint256 i; i < ids.length; ++i) {
            assertEq(token.ownerOf(ids[i]), holder);
            assertEq(oldPunks.ownerOf(ids[i]), 0x000000000000000000000000000000000000dEaD);
        }
        assertEq(token.totalMigrated(), 3);
        assertEq(rewards.migratedCount(holder), 3);
    }
}
