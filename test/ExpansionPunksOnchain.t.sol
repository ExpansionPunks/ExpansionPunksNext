// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {Test} from "forge-std/Test.sol";
import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {IERC721Errors} from "@openzeppelin/contracts/interfaces/draft-IERC6093.sol";
import {ExpansionPunksOnchainV2} from "../src/ExpansionPunksOnchainV2.sol";
import {RewardsDistributor} from "../src/RewardsDistributor.sol";

// ---------------------------------------------------------------------------
// Mock contracts
// ---------------------------------------------------------------------------

/// @dev Minimal ERC721 that allows minting any token ID, used to simulate the
///      original Expansion Punks contract in tests.
contract MockOldPunks is ERC721 {
    constructor() ERC721("Old Punks", "OP") {}

    function mint(address to, uint256 tokenId) external {
        _mint(to, tokenId);
    }
}

/// @dev Stub renderer that returns a deterministic URI for any token ID.
contract MockRenderer {
    function tokenURI(uint256 tokenId) external pure returns (string memory) {
        // Return a simple fixed-format string that includes the token ID.
        // We manually convert the uint to a decimal string to avoid extra deps.
        return string(abi.encodePacked("mock://", _toString(tokenId)));
    }

    function _toString(uint256 value) internal pure returns (string memory) {
        if (value == 0) return "0";
        uint256 temp = value;
        uint256 digits;
        while (temp != 0) {
            digits++;
            temp /= 10;
        }
        bytes memory buffer = new bytes(digits);
        while (value != 0) {
            digits--;
            buffer[digits] = bytes1(uint8(48 + (value % 10)));
            value /= 10;
        }
        return string(buffer);
    }
}

contract ReadyRewardsMock {
    address public token;

    function setToken(address _token) external {
        token = _token;
    }
}

/// @dev Records onMigrate hook calls.
contract MockRewards is ReadyRewardsMock {
    address public lastMigrator;
    uint256 public lastCount;
    uint256 public calls;

    function onMigrate(address migrator, uint256 count) external {
        lastMigrator = migrator;
        lastCount = count;
        calls++;
    }
}

/// @dev Hook that always reverts; migration must survive it.
contract RevertingRewards is ReadyRewardsMock {
    function onMigrate(address, uint256) external pure {
        revert("rewards broken");
    }
}

/// @dev Burns all forwarded gas.
contract GasBombRewards is ReadyRewardsMock {
    function onMigrate(address, uint256) external pure {
        while (true) {}
    }
}

/// @dev Reverts with a huge returndata payload.
contract ReturndataBombRewards is ReadyRewardsMock {
    function onMigrate(address, uint256) external pure {
        bytes memory bomb = new bytes(300_000);
        assembly {
            revert(add(bomb, 0x20), mload(bomb))
        }
    }
}

/// @dev Reenters migrate() from the hook to probe state consistency.
contract ReentrantRewards is ReadyRewardsMock {
    ExpansionPunksOnchainV2 public punks;
    uint256 public reenterTokenId;
    bool public didReenter;
    bool public reenterOk;

    function setTarget(ExpansionPunksOnchainV2 _punks, uint256 _tokenId) external {
        punks = _punks;
        reenterTokenId = _tokenId;
    }

    function onMigrate(address, uint256) external {
        if (!didReenter && reenterTokenId != 0) {
            didReenter = true;
            try punks.migrate(reenterTokenId) {
                reenterOk = true;
            } catch {}
        }
    }
}

// ---------------------------------------------------------------------------
// Test suite
// ---------------------------------------------------------------------------

contract ExpansionPunksOnchainTest is Test {
    ExpansionPunksOnchainV2 public punks;
    MockOldPunks public oldPunks;
    MockRenderer public renderer;
    MockRewards public hook;

    address constant DEAD = 0x000000000000000000000000000000000000dEaD;

    address alice = makeAddr("alice");
    address bob = makeAddr("bob");

    // -- Events (must redeclare for vm.expectEmit) --
    event Migrated(address indexed owner, uint256 indexed tokenId);
    event Transfer(address indexed from, address indexed to, uint256 indexed tokenId);
    event RewardsHookFailed(address indexed migrator, uint256 count);

    function setUp() public {
        oldPunks = new MockOldPunks();
        renderer = new MockRenderer();
        hook = new MockRewards();
        punks = _tokenWithRewards(hook);
    }

    // =====================================================================
    // Helpers
    // =====================================================================

    /// @dev Mints an old punk to `to` and approves the new contract for it.
    function _mintAndApprove(address to, uint256 tokenId) internal {
        oldPunks.mint(to, tokenId);
        vm.prank(to);
        oldPunks.approve(address(punks), tokenId);
    }

    function _tokenWithRewards(ReadyRewardsMock rewardHook) internal returns (ExpansionPunksOnchainV2 p) {
        p = new ExpansionPunksOnchainV2(
            address(renderer), address(oldPunks), address(rewardHook), address(rewardHook).codehash
        );
        rewardHook.setToken(address(p));
    }

    function _tokenWithRealRewards() internal returns (RewardsDistributor realRewards, ExpansionPunksOnchainV2 p) {
        uint256 funding = 10_000 ether;
        realRewards = new RewardsDistributor(
            bytes32(0), 0, makeAddr("sweep"), funding, address(this), block.chainid, address(oldPunks)
        );
        p = new ExpansionPunksOnchainV2(
            address(renderer), address(oldPunks), address(realRewards), address(realRewards).codehash
        );
        vm.deal(address(this), funding);
        realRewards.initialize{value: funding}(address(p), address(p).codehash);
    }

    // =====================================================================
    // 1. Single migration
    // =====================================================================

    function test_migrate_single() public {
        uint256 id = 10000;
        _mintAndApprove(alice, id);

        // Expect the Migrated event
        vm.expectEmit(true, true, false, true, address(punks));
        emit Migrated(alice, id);

        vm.prank(alice);
        punks.migrate(id);

        // Old token should now be at the DEAD address
        assertEq(oldPunks.ownerOf(id), DEAD, "old token not at DEAD");

        // New token should be owned by alice
        assertEq(punks.ownerOf(id), alice, "new token not owned by alice");

        // Counter should be 1
        assertEq(punks.totalMigrated(), 1, "totalMigrated should be 1");
    }

    function test_migrate_lastId() public {
        uint256 id = 19999;
        _mintAndApprove(alice, id);

        vm.prank(alice);
        punks.migrate(id);

        assertEq(punks.ownerOf(id), alice);
        assertEq(oldPunks.ownerOf(id), DEAD);
    }

    // =====================================================================
    // 2. Batch migration
    // =====================================================================

    function test_migrateBatch() public {
        uint256[] memory ids = new uint256[](3);
        ids[0] = 10000;
        ids[1] = 15000;
        ids[2] = 19999;

        for (uint256 i; i < ids.length; i++) {
            _mintAndApprove(alice, ids[i]);
        }

        vm.prank(alice);
        punks.migrateBatch(ids);

        for (uint256 i; i < ids.length; i++) {
            assertEq(punks.ownerOf(ids[i]), alice, "new token owner mismatch");
            assertEq(oldPunks.ownerOf(ids[i]), DEAD, "old token not burned");
            assertTrue(punks.isMigrated(ids[i]), "isMigrated should be true");
        }

        assertEq(punks.totalMigrated(), 3, "totalMigrated should be 3");
    }

    function test_migrateBatch_revertsAboveCap() public {
        uint256[] memory ids = new uint256[](26);

        vm.expectRevert(ExpansionPunksOnchainV2.BatchTooLarge.selector);
        punks.migrateBatch(ids);
    }

    function test_migrateBatch_empty() public {
        uint256[] memory ids = new uint256[](0);

        vm.prank(alice);
        punks.migrateBatch(ids);

        assertEq(punks.totalMigrated(), 0, "totalMigrated should remain 0");
    }

    // =====================================================================
    // 3. tokenURI
    // =====================================================================

    function test_tokenURI_afterMigration() public {
        uint256 id = 12345;
        _mintAndApprove(alice, id);

        vm.prank(alice);
        punks.migrate(id);

        string memory uri = punks.tokenURI(id);
        assertEq(uri, "mock://12345", "tokenURI mismatch");
    }

    function test_tokenURI_reverts_beforeMigration() public {
        uint256 id = 10042;
        // Token not migrated, so it does not exist on the new contract.
        vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721NonexistentToken.selector, id));
        punks.tokenURI(id);
    }

    // =====================================================================
    // 4. isMigrated
    // =====================================================================

    function test_isMigrated_false_beforeMigration() public view {
        assertFalse(punks.isMigrated(10000), "should be false before migration");
    }

    function test_isMigrated_true_afterMigration() public {
        uint256 id = 10001;
        _mintAndApprove(alice, id);

        vm.prank(alice);
        punks.migrate(id);

        assertTrue(punks.isMigrated(id), "should be true after migration");
    }

    // =====================================================================
    // 5. totalMigrated
    // =====================================================================

    function test_totalMigrated_startsAtZero() public view {
        assertEq(punks.totalMigrated(), 0);
    }

    function test_totalMigrated_increments() public {
        for (uint256 i; i < 5; i++) {
            uint256 id = 10000 + i;
            _mintAndApprove(alice, id);
            vm.prank(alice);
            punks.migrate(id);
            assertEq(punks.totalMigrated(), i + 1);
        }
    }

    // =====================================================================
    // 6. Invalid token ID
    // =====================================================================

    function test_migrate_reverts_tokenIdTooLow() public {
        uint256 id = 9999;
        oldPunks.mint(alice, id);
        vm.prank(alice);
        oldPunks.approve(address(punks), id);

        vm.prank(alice);
        vm.expectRevert("Invalid token ID");
        punks.migrate(id);
    }

    function test_migrate_reverts_tokenIdTooHigh() public {
        uint256 id = 20000;
        oldPunks.mint(alice, id);
        vm.prank(alice);
        oldPunks.approve(address(punks), id);

        vm.prank(alice);
        vm.expectRevert("Invalid token ID");
        punks.migrate(id);
    }

    function test_migrate_reverts_tokenIdZero() public {
        // Edge case: token ID 0
        oldPunks.mint(alice, 0);
        vm.prank(alice);
        oldPunks.approve(address(punks), 0);

        vm.prank(alice);
        vm.expectRevert("Invalid token ID");
        punks.migrate(0);
    }

    // =====================================================================
    // 7. Not owner of old token
    // =====================================================================

    function test_migrate_reverts_notOwner() public {
        uint256 id = 10500;
        // Bob owns the old token
        _mintAndApprove(bob, id);

        // Alice tries to migrate Bob's token
        vm.prank(alice);
        vm.expectRevert("Not owner of old token");
        punks.migrate(id);
    }

    // =====================================================================
    // 8. Not approved
    // =====================================================================

    function test_migrate_reverts_notApproved() public {
        uint256 id = 11000;
        oldPunks.mint(alice, id);
        // Alice does NOT approve the new contract

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721InsufficientApproval.selector, address(punks), id));
        punks.migrate(id);
    }

    // =====================================================================
    // 9. Double migration
    // =====================================================================

    function test_migrate_reverts_doubleMigration() public {
        uint256 id = 12000;
        _mintAndApprove(alice, id);

        vm.prank(alice);
        punks.migrate(id);

        // The old token is now at DEAD. Alice no longer owns it on the old contract.
        // Attempting to migrate again should revert with "Not owner of old token"
        // (since the old token's owner is now DEAD, not alice).
        vm.prank(alice);
        vm.expectRevert("Not owner of old token");
        punks.migrate(id);
    }

    // =====================================================================
    // 10. ERC721 basics
    // =====================================================================

    function test_name() public view {
        assertEq(punks.name(), "Expansion Punks Onchain");
    }

    function test_symbol() public view {
        assertEq(punks.symbol(), "xPUNK");
    }

    function test_balanceOf_afterMigration() public {
        // Migrate 3 tokens to alice
        for (uint256 i; i < 3; i++) {
            uint256 id = 10100 + i;
            _mintAndApprove(alice, id);
            vm.prank(alice);
            punks.migrate(id);
        }
        assertEq(punks.balanceOf(alice), 3, "balanceOf mismatch");
    }

    function test_ownerOf_afterMigration() public {
        uint256 id = 10200;
        _mintAndApprove(alice, id);
        vm.prank(alice);
        punks.migrate(id);
        assertEq(punks.ownerOf(id), alice);
    }

    function test_ownerOf_reverts_unmigrated() public {
        vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721NonexistentToken.selector, uint256(10200)));
        punks.ownerOf(10200);
    }

    // =====================================================================
    // 11. No public mint (only migrate)
    // =====================================================================

    // The contract has no public mint function. The only way to create tokens
    // is through migrate() / migrateBatch(). We verify that:
    //   - There is no mint(), safeMint(), or similar external function
    //   - Tokens can only be created via the migration path
    // This test ensures the migration path is the sole minting mechanism by
    // confirming that after migration, ownership is correct, and there is no
    // way to mint without owning the old token.

    function test_noPublicMint_onlyMigrationPath() public {
        uint256 id = 10300;

        // Without owning the old token, migration should fail
        vm.prank(alice);
        vm.expectRevert(); // Will revert because token doesn't exist in old contract
        punks.migrate(id);

        // Confirm no token was created
        assertFalse(punks.isMigrated(id));
        assertEq(punks.totalMigrated(), 0);
    }

    // =====================================================================
    // Additional edge cases
    // =====================================================================

    /// @dev Ensure the immutable renderer and oldContract addresses are set correctly.
    function test_constructor_immutables() public view {
        assertEq(address(punks.renderer()), address(renderer));
        assertEq(address(punks.oldContract()), address(oldPunks));
    }

    function test_constructor_rejectsCodelessRenderer() public {
        vm.expectRevert(ExpansionPunksOnchainV2.InvalidRenderer.selector);
        new ExpansionPunksOnchainV2(address(0x1234), address(oldPunks), address(hook), address(hook).codehash);
    }

    function test_constructor_rejectsCodelessOldContract() public {
        vm.expectRevert(ExpansionPunksOnchainV2.InvalidOldContract.selector);
        new ExpansionPunksOnchainV2(address(renderer), address(0x1234), address(hook), address(hook).codehash);
    }

    /// @dev Migrated token can be transferred via standard ERC721 transfer.
    function test_transfer_afterMigration() public {
        uint256 id = 10400;
        _mintAndApprove(alice, id);

        vm.prank(alice);
        punks.migrate(id);

        // Alice transfers to Bob
        vm.prank(alice);
        punks.transferFrom(alice, bob, id);

        assertEq(punks.ownerOf(id), bob);
        assertEq(punks.balanceOf(alice), 0);
        assertEq(punks.balanceOf(bob), 1);
    }

    /// @dev Approval-based migration using setApprovalForAll on the old contract.
    function test_migrate_withApprovalForAll() public {
        uint256 id = 10500;
        oldPunks.mint(alice, id);

        // Use setApprovalForAll instead of per-token approve
        vm.prank(alice);
        oldPunks.setApprovalForAll(address(punks), true);

        vm.prank(alice);
        punks.migrate(id);

        assertEq(punks.ownerOf(id), alice);
        assertEq(oldPunks.ownerOf(id), DEAD);
    }

    /// @dev Multiple users can migrate their own tokens independently.
    function test_migrate_multipleUsers() public {
        uint256 aliceId = 10600;
        uint256 bobId = 10601;

        _mintAndApprove(alice, aliceId);
        _mintAndApprove(bob, bobId);

        vm.prank(alice);
        punks.migrate(aliceId);

        vm.prank(bob);
        punks.migrate(bobId);

        assertEq(punks.ownerOf(aliceId), alice);
        assertEq(punks.ownerOf(bobId), bob);
        assertEq(punks.totalMigrated(), 2);
    }

    /// @dev migrateBatch reverts entirely if any single token in the batch is invalid.
    function test_migrateBatch_reverts_partialInvalid() public {
        uint256[] memory ids = new uint256[](2);
        ids[0] = 10700;
        ids[1] = 9999; // Invalid - out of range

        _mintAndApprove(alice, ids[0]);
        oldPunks.mint(alice, ids[1]);
        vm.prank(alice);
        oldPunks.approve(address(punks), ids[1]);

        vm.prank(alice);
        vm.expectRevert("Invalid token ID");
        punks.migrateBatch(ids);

        // Nothing should have been migrated (tx reverted atomically)
        assertFalse(punks.isMigrated(ids[0]));
        assertEq(punks.totalMigrated(), 0);
    }

    // =====================================================================
    // Rewards hook
    // =====================================================================

    function test_hook_singleMigrateNotifiesOnce() public {
        MockRewards rewardsMock = new MockRewards();
        ExpansionPunksOnchainV2 p = _tokenWithRewards(rewardsMock);
        oldPunks.mint(alice, 10000);
        vm.prank(alice);
        oldPunks.approve(address(p), 10000);

        vm.prank(alice);
        p.migrate(10000);

        assertEq(rewardsMock.calls(), 1);
        assertEq(rewardsMock.lastMigrator(), alice);
        assertEq(rewardsMock.lastCount(), 1);
    }

    function test_hook_batchNotifiesOnceWithTotalCount() public {
        MockRewards rewardsMock = new MockRewards();
        ExpansionPunksOnchainV2 p = _tokenWithRewards(rewardsMock);
        uint256[] memory ids = new uint256[](3);
        for (uint256 i; i < 3; ++i) {
            ids[i] = 10000 + i;
            oldPunks.mint(alice, ids[i]);
        }
        vm.prank(alice);
        oldPunks.setApprovalForAll(address(p), true);

        vm.prank(alice);
        p.migrateBatch(ids);

        assertEq(rewardsMock.calls(), 1, "exactly one hook call per batch tx");
        assertEq(rewardsMock.lastCount(), 3);
        assertEq(p.totalMigrated(), 3);
    }

    function test_hook_revertingRewardsNeverBlocksMigration() public {
        RevertingRewards broken = new RevertingRewards();
        ExpansionPunksOnchainV2 p = _tokenWithRewards(broken);
        oldPunks.mint(alice, 10000);
        vm.prank(alice);
        oldPunks.approve(address(p), 10000);

        vm.expectEmit(true, false, false, true, address(p));
        emit RewardsHookFailed(alice, 1);
        vm.prank(alice);
        p.migrate(10000); // must NOT revert

        assertEq(p.ownerOf(10000), alice, "migration must succeed despite broken rewards");
    }

    function test_hook_emptyBatchDoesNotNotify() public {
        MockRewards rewardsMock = new MockRewards();
        ExpansionPunksOnchainV2 p = _tokenWithRewards(rewardsMock);
        uint256[] memory ids = new uint256[](0);
        vm.prank(alice);
        p.migrateBatch(ids);
        assertEq(rewardsMock.calls(), 0);
    }

    function test_constructor_rejectsCodelessRewardsAddress() public {
        vm.expectRevert(ExpansionPunksOnchainV2.InvalidRewards.selector);
        new ExpansionPunksOnchainV2(address(renderer), address(oldPunks), address(0xDEADBEEF11), bytes32(uint256(1)));
    }

    function test_hook_gasBombRewardsNeverBlocksMigration() public {
        GasBombRewards bomb = new GasBombRewards();
        ExpansionPunksOnchainV2 p = _tokenWithRewards(bomb);
        oldPunks.mint(alice, 10000);
        vm.prank(alice);
        oldPunks.approve(address(p), 10000);

        vm.expectEmit(true, false, false, true, address(p));
        emit RewardsHookFailed(alice, 1);
        vm.prank(alice);
        p.migrate(10000); // bounded hook gas keeps the gas bomb contained

        assertEq(p.ownerOf(10000), alice);
    }

    function test_hook_returndataBombNeverBlocksMigration() public {
        ReturndataBombRewards bomb = new ReturndataBombRewards();
        ExpansionPunksOnchainV2 p = _tokenWithRewards(bomb);
        oldPunks.mint(alice, 10000);
        vm.prank(alice);
        oldPunks.approve(address(p), 10000);

        vm.expectEmit(true, false, false, true, address(p));
        emit RewardsHookFailed(alice, 1);
        vm.prank(alice);
        p.migrate(10000);

        assertEq(p.ownerOf(10000), alice);
    }

    function test_hook_reentrantRewardsSeesSettledState() public {
        ReentrantRewards reentrant = new ReentrantRewards();
        ExpansionPunksOnchainV2 p = _tokenWithRewards(reentrant);

        // alice owns 10000 and 10001; hook will reenter migrate(10001) as the
        // rewards contract (which does NOT own 10001), so the inner call reverts --
        // but the probe proves the outer migration's state was fully settled first.
        oldPunks.mint(alice, 10000);
        oldPunks.mint(alice, 10001);
        vm.startPrank(alice);
        oldPunks.setApprovalForAll(address(p), true);
        vm.stopPrank();
        reentrant.setTarget(p, 10001);

        vm.prank(alice);
        p.migrate(10000);

        assertTrue(reentrant.didReenter(), "hook must have attempted reentry");
        assertFalse(reentrant.reenterOk(), "inner migrate must fail (hook is not the owner)");
        assertEq(p.ownerOf(10000), alice, "outer migration settled");
        assertEq(p.totalMigrated(), 1);
        assertFalse(p.isMigrated(10001));
    }

    function test_hook_batchWithRevertingRewardsStillMigratesAll() public {
        RevertingRewards broken = new RevertingRewards();
        ExpansionPunksOnchainV2 p = _tokenWithRewards(broken);
        uint256[] memory ids = new uint256[](3);
        for (uint256 i; i < 3; ++i) {
            ids[i] = 10000 + i;
            oldPunks.mint(alice, ids[i]);
        }
        vm.prank(alice);
        oldPunks.setApprovalForAll(address(p), true);

        vm.expectEmit(true, false, false, true, address(p));
        emit RewardsHookFailed(alice, 3);
        vm.prank(alice);
        p.migrateBatch(ids);

        assertEq(p.totalMigrated(), 3, "all three migrated despite reverting rewards");
        for (uint256 i; i < 3; ++i) {
            assertEq(p.ownerOf(ids[i]), alice);
        }
    }

    // =====================================================================
    // Reward-hook gas provisioning (eth_estimateGas faithfulness)
    // =====================================================================

    /// @dev Mimics eth_estimateGas: binary-searches the minimal top-level gas
    ///      limit at which migrate() does not revert. State is rolled back between
    ///      probes via snapshots so each probe sees identical pre-migration state.
    function _estimateMigrateGas(ExpansionPunksOnchainV2 p, address who, uint256 id) internal returns (uint256) {
        uint256 lo = 21_000;
        uint256 hi = 5_000_000;
        while (lo < hi) {
            uint256 mid = (lo + hi) / 2;
            uint256 snap = vm.snapshotState();
            vm.prank(who);
            try p.migrate{gas: mid}(id) {
                hi = mid;
            } catch {
                lo = mid + 1;
            }
            vm.revertToState(snap);
        }
        return lo;
    }

    /// @notice At the gas a wallet's estimateGas would return, the reward hook must
    ///         actually run. This is the migrate gas bug: because a starved hook is
    ///         swallowed, the minimal top-level-success gas covers only the mint, so
    ///         the hook OOGs and migratedCount stays 0 (locking out participation).
    function test_estimateGas_fundsRewardHook() public {
        (RewardsDistributor realRewards, ExpansionPunksOnchainV2 p) = _tokenWithRealRewards();
        uint256 id = 10000;
        oldPunks.mint(alice, id);
        vm.prank(alice);
        oldPunks.setApprovalForAll(address(p), true);

        // What a wallet would put on the tx.
        uint256 estimate = _estimateMigrateGas(p, alice, id);

        // Send exactly that.
        vm.prank(alice);
        p.migrate{gas: estimate}(id);

        assertEq(p.ownerOf(id), alice, "migration must land");
        assertEq(
            realRewards.migratedCount(alice),
            1,
            "reward hook must run within the estimated gas (else base reward + participation are lost)"
        );
    }

    /// @notice The new property: a migration that does not provision enough gas to run
    ///         the reward hook reverts (cleanly, with the custom error) instead of
    ///         silently succeeding with the reward lost. The tx is atomic, so the punk
    ///         is retained for a retry. This is exactly what raises the estimate above.
    function test_migrate_reverts_whenGasStarvesRewardHook() public {
        (, ExpansionPunksOnchainV2 p) = _tokenWithRealRewards();
        uint256 id = 10000;
        oldPunks.mint(alice, id);
        vm.prank(alice);
        oldPunks.setApprovalForAll(address(p), true);

        // One gas unit below the wallet's estimate: enough to mint, not enough to fund
        // the hook -> the floor check fires.
        uint256 estimate = _estimateMigrateGas(p, alice, id);
        vm.prank(alice);
        vm.expectRevert(ExpansionPunksOnchainV2.InsufficientGasForRewardHook.selector);
        p.migrate{gas: estimate - 1}(id);

        // Atomic: nothing migrated, old punk retained.
        assertFalse(p.isMigrated(id), "no token minted on revert");
        assertEq(oldPunks.ownerOf(id), alice, "old punk retained for retry");
    }

    // =====================================================================
    // Gas benchmark
    // =====================================================================

    function test_gas_migrateBatch25_withRealRewards() public {
        (, ExpansionPunksOnchainV2 p) = _tokenWithRealRewards();
        uint256[] memory ids = new uint256[](25);
        for (uint256 i; i < 25; ++i) {
            ids[i] = 10000 + i;
            oldPunks.mint(alice, ids[i]);
        }
        vm.startPrank(alice);
        oldPunks.setApprovalForAll(address(p), true);
        uint256 gasBefore = gasleft();
        p.migrateBatch(ids);
        uint256 gasUsed = gasBefore - gasleft();
        vm.stopPrank();

        emit log_named_uint("migrateBatch(25) gas with rewards hook", gasUsed);
        assertLt(gasUsed, 2_500_000, "batch-25 gas regression beyond expected envelope");
    }
}
