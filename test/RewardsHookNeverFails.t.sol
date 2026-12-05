// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {Test, Vm} from "forge-std/Test.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {ExpansionPunksOnchainV2} from "../src/ExpansionPunksOnchainV2.sol";
import {RewardsDistributor} from "../src/RewardsDistributor.sol";
import {MockExpansionPunks} from "./mocks/MockExpansionPunks.sol";

contract HookProofRenderer {
    function tokenURI(uint256) external pure returns (string memory) {
        return "hook://token";
    }
}

/// @dev A migrator whose receive() is as hostile as 50,000 gas allows.
contract HostileMigrator {
    enum Mode {
        Accept,
        GasBomb,
        ReturnBomb,
        RevertBomb,
        Revert,
        Reenter
    }

    Mode public immutable mode;
    ExpansionPunksOnchainV2 public immutable token;
    uint256 public reenterId;

    constructor(Mode _mode, ExpansionPunksOnchainV2 _token) {
        mode = _mode;
        token = _token;
    }

    function approve(MockExpansionPunks legacy) external {
        legacy.setApprovalForAll(address(token), true);
    }

    function setReenterId(uint256 id) external {
        reenterId = id;
    }

    function migrate(uint256 id) external {
        token.migrate(id);
    }

    function migrateBatch(uint256[] calldata ids) external {
        token.migrateBatch(ids);
    }

    receive() external payable {
        Mode m = mode;
        if (m == Mode.Accept) return;
        if (m == Mode.GasBomb) {
            while (true) {}
        }
        if (m == Mode.Revert) revert("no ETH");
        if (m == Mode.Reenter) {
            try token.migrate(reenterId) {} catch {}
            return;
        }
        // Largest memory region this call frame can still pay for:
        // 3w + w^2/512 <= g  =>  w = sqrt(768^2 + 512g) - 768.
        uint256 g = gasleft() - 3_000;
        uint256 size = (Math.sqrt(589_824 + 512 * g) - 768) * 32;
        if (m == Mode.ReturnBomb) {
            assembly {
                return(0, size)
            }
        }
        assembly {
            revert(0, size)
        }
    }
}

/// @dev Proxy-plus-singleton wallet shaped like a Safe: receive goes through a
///      delegatecall into the singleton, which emits an event.
contract WalletSingleton {
    event Received(address indexed sender, uint256 value);

    receive() external payable {
        emit Received(msg.sender, msg.value);
    }

    function exec(address target, bytes calldata data) external {
        (bool ok, bytes memory ret) = target.call(data);
        if (!ok) {
            assembly {
                revert(add(ret, 0x20), mload(ret))
            }
        }
    }
}

contract WalletProxy {
    address internal immutable singleton;

    constructor(address _singleton) {
        singleton = _singleton;
    }

    fallback() external payable {
        address s = singleton;
        assembly {
            calldatacopy(0, 0, calldatasize())
            let ok := delegatecall(gas(), s, 0, calldatasize(), 0, 0)
            returndatacopy(0, 0, returndatasize())
            if iszero(ok) { revert(0, returndatasize()) }
            return(0, returndatasize())
        }
    }
}

/// @notice R10 proof. With the deferred-retry path removed, a failed reward hook
///         is final for that migration. These tests show a legitimate migration
///         through the genuine token/distributor pair never reaches that path:
///         every hostile receive() still leaves the migrator credited.
contract RewardsHookNeverFailsTest is Test {
    uint256 internal constant BASE = 0.0015 ether;
    uint256 internal constant PARTICIPATION = 11 ether;
    uint256 internal constant FUNDING = PARTICIPATION + 10_000 * BASE;

    bytes32 internal constant HOOK_FAILED = keccak256("RewardsHookFailed(address,uint256)");
    bytes32 internal constant LEGACY_DEFERRED = keccak256("RewardsNotificationDeferred(address,uint256)");

    MockExpansionPunks internal legacy;
    RewardsDistributor internal rewards;
    ExpansionPunksOnchainV2 internal token;
    uint256 internal nextId = 10_000;

    function setUp() public {
        legacy = new MockExpansionPunks();
        rewards = new RewardsDistributor(
            bytes32(0), PARTICIPATION, makeAddr("sweep"), FUNDING, address(this), block.chainid, address(legacy)
        );
        token = new ExpansionPunksOnchainV2(
            address(new HookProofRenderer()), address(legacy), address(rewards), address(rewards).codehash
        );
        vm.deal(address(this), FUNDING);
        rewards.initialize{value: FUNDING}(address(token), address(token).codehash);
    }

    function _ids(uint256 count) internal returns (uint256[] memory ids) {
        ids = new uint256[](count);
        for (uint256 i; i < count; ++i) {
            ids[i] = nextId++;
        }
    }

    function _hostile(HostileMigrator.Mode mode, uint256 count)
        internal
        returns (HostileMigrator m, uint256[] memory ids)
    {
        m = new HostileMigrator(mode, token);
        ids = _ids(count);
        for (uint256 i; i < count; ++i) {
            legacy.mint(address(m), ids[i]);
        }
        m.approve(legacy);
    }

    function _assertNoHookFailure() internal {
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter != address(token)) continue;
            assertTrue(logs[i].topics[0] != HOOK_FAILED, "reward hook failed for a legitimate migration");
            assertTrue(logs[i].topics[0] != LEGACY_DEFERRED, "reward hook failed for a legitimate migration");
        }
    }

    function _assertCredited(address migrator, uint256 count, bool pushAccepted) internal view {
        assertEq(rewards.migratedCount(migrator), count, "migrator not credited");
        if (pushAccepted) {
            assertEq(migrator.balance, count * BASE, "base reward not paid");
            assertEq(rewards.pending(migrator), 0);
        } else {
            assertEq(rewards.pending(migrator), count * BASE, "base reward not held as pending");
        }
    }

    function _runMode(HostileMigrator.Mode mode, uint256 count, bool pushAccepted) internal {
        (HostileMigrator m, uint256[] memory ids) = _hostile(mode, count);
        if (mode == HostileMigrator.Mode.Reenter) {
            uint256[] memory extra = _ids(1);
            legacy.mint(address(m), extra[0]);
            m.setReenterId(extra[0]);
        }
        vm.recordLogs();
        if (count == 1) m.migrate(ids[0]);
        else m.migrateBatch(ids);
        _assertNoHookFailure();
        _assertCredited(address(m), count, pushAccepted);
        for (uint256 i; i < count; ++i) {
            assertEq(token.ownerOf(ids[i]), address(m));
        }
    }

    function test_acceptingMigrator_single() public {
        _runMode(HostileMigrator.Mode.Accept, 1, true);
    }

    function test_acceptingMigrator_batch25() public {
        _runMode(HostileMigrator.Mode.Accept, 25, true);
    }

    function test_gasBombMigrator_single() public {
        _runMode(HostileMigrator.Mode.GasBomb, 1, false);
    }

    function test_gasBombMigrator_batch25() public {
        _runMode(HostileMigrator.Mode.GasBomb, 25, false);
    }

    function test_returndataBombMigrator_single() public {
        _runMode(HostileMigrator.Mode.ReturnBomb, 1, true);
    }

    function test_returndataBombMigrator_batch25() public {
        _runMode(HostileMigrator.Mode.ReturnBomb, 25, true);
    }

    function test_revertdataBombMigrator_single() public {
        _runMode(HostileMigrator.Mode.RevertBomb, 1, false);
    }

    function test_revertdataBombMigrator_batch25() public {
        _runMode(HostileMigrator.Mode.RevertBomb, 25, false);
    }

    function test_revertingReceiveMigrator_single() public {
        _runMode(HostileMigrator.Mode.Revert, 1, false);
    }

    function test_revertingReceiveMigrator_batch25() public {
        _runMode(HostileMigrator.Mode.Revert, 25, false);
    }

    function test_reenteringMigrator_single() public {
        _runMode(HostileMigrator.Mode.Reenter, 1, true);
    }

    function test_reenteringMigrator_batch25() public {
        _runMode(HostileMigrator.Mode.Reenter, 25, true);
    }

    function test_safeShapedContractWallet_batch25() public {
        WalletProxy wallet = WalletProxy(payable(address(new WalletProxy(address(new WalletSingleton())))));
        uint256[] memory ids = _ids(25);
        for (uint256 i; i < ids.length; ++i) {
            legacy.mint(address(wallet), ids[i]);
        }
        WalletSingleton w = WalletSingleton(payable(address(wallet)));
        w.exec(address(legacy), abi.encodeCall(legacy.setApprovalForAll, (address(token), true)));

        vm.recordLogs();
        w.exec(address(token), abi.encodeCall(token.migrateBatch, (ids)));
        _assertNoHookFailure();
        _assertCredited(address(wallet), 25, true);
    }

    function test_bombsDeliverTheirPayloadWithinThePushStipend() public {
        HostileMigrator returner = new HostileMigrator(HostileMigrator.Mode.ReturnBomb, token);
        HostileMigrator reverter = new HostileMigrator(HostileMigrator.Mode.RevertBomb, token);
        uint256 stipend = rewards.BASE_PUSH_GAS_LIMIT();
        vm.deal(address(this), 2);

        (bool ok, bytes memory data) = address(returner).call{value: 1, gas: stipend}("");
        assertTrue(ok, "return bomb must succeed");
        assertGt(data.length, 128_000, "return bomb payload");

        (ok, data) = address(reverter).call{value: 1, gas: stipend}("");
        assertFalse(ok, "revert bomb must revert");
        assertGt(data.length, 128_000, "revert bomb payload");
    }

    /// @dev The precheck guarantees the hook its full 250k. The hook's own worst
    ///      case must fit inside that with margin: a cold first migration whose
    ///      migrator reverts with the largest returndata 50k gas can buy, so every
    ///      zero-to-nonzero store on the pending path is paid.
    function test_hookWorstCaseFitsForwardedGas() public {
        HostileMigrator m = new HostileMigrator(HostileMigrator.Mode.RevertBomb, token);
        uint256 lo = 50_000;
        uint256 hi = token.REWARDS_CALL_GAS_LIMIT();
        uint256 snap = vm.snapshotState();
        vm.prank(address(token));
        rewards.onMigrate{gas: hi}(address(m), 25);
        vm.revertToState(snap);
        while (lo < hi) {
            uint256 mid = (lo + hi) / 2;
            snap = vm.snapshotState();
            vm.prank(address(token));
            try rewards.onMigrate{gas: mid}(address(m), 25) {
                hi = mid;
            } catch {
                lo = mid + 1;
            }
            vm.revertToState(snap);
        }
        emit log_named_uint("worst-case onMigrate gas", lo);
        emit log_named_uint("forwarded hook gas", token.REWARDS_CALL_GAS_LIMIT());
        assertLt(lo * 4, token.REWARDS_CALL_GAS_LIMIT() * 3, "worst-case hook uses over 75% of forwarded gas");
    }

    /// @dev At the gas a wallet's estimateGas returns, the worst-case migrator is
    ///      still credited. Below it, the migration reverts before any burn.
    function test_estimatedGasCreditsWorstCaseMigrator() public {
        (HostileMigrator m, uint256[] memory ids) = _hostile(HostileMigrator.Mode.RevertBomb, 1);
        uint256 lo = 21_000;
        uint256 hi = 5_000_000;
        while (lo < hi) {
            uint256 mid = (lo + hi) / 2;
            uint256 snap = vm.snapshotState();
            try m.migrate{gas: mid}(ids[0]) {
                hi = mid;
            } catch {
                lo = mid + 1;
            }
            vm.revertToState(snap);
        }

        uint256 snapBelow = vm.snapshotState();
        vm.expectRevert(ExpansionPunksOnchainV2.InsufficientGasForRewardHook.selector);
        m.migrate{gas: lo - 1}(ids[0]);
        vm.revertToState(snapBelow);

        vm.recordLogs();
        m.migrate{gas: lo}(ids[0]);
        _assertNoHookFailure();
        _assertCredited(address(m), 1, false);
    }

    function test_windowBoundary() public {
        vm.warp(rewards.start() + rewards.REWARD_WINDOW() - 1);
        _runMode(HostileMigrator.Mode.Accept, 1, true);

        vm.warp(rewards.start() + rewards.REWARD_WINDOW());
        (HostileMigrator late, uint256[] memory ids) = _hostile(HostileMigrator.Mode.Accept, 25);
        vm.recordLogs();
        late.migrateBatch(ids);
        _assertNoHookFailure();
        assertEq(rewards.totalLate(), 25, "late migrations must still be recorded");
        assertEq(rewards.migratedCount(address(late)), 0);
        assertEq(address(late).balance, 0);
    }

    /// @dev Every one of the 10,000 IDs migrates through the genuine pair, in
    ///      batches of 25. The distributor count tracks the token count exactly
    ///      and the lifetime cap is reached without ever rejecting a hook. Gas
    ///      metering is paused for the first 399 batches only to fit the test gas
    ///      limit; the batch that reaches the cap runs metered.
    function test_everyIdMigratesToTheCapWithoutHookFailure() public {
        address whale = makeAddr("whale");
        vm.pauseGasMetering();
        for (uint256 id = 10_000; id < 20_000; ++id) {
            legacy.mint(whale, id);
        }
        vm.prank(whale);
        legacy.setApprovalForAll(address(token), true);

        uint256[] memory batch = new uint256[](25);
        for (uint256 first = 10_000; first < 20_000; first += 25) {
            for (uint256 i; i < 25; ++i) {
                batch[i] = first + i;
            }
            if (first == 19_975) vm.resumeGasMetering();
            vm.recordLogs();
            vm.prank(whale);
            token.migrateBatch(batch);
            _assertNoHookFailure();
        }

        assertEq(token.totalMigrated(), 10_000);
        assertEq(rewards.totalYear1(), rewards.MAX_SUPPLY(), "cap reached exactly");
        assertEq(rewards.migratedCount(whale), 10_000);
        assertEq(whale.balance, 10_000 * BASE);
        assertEq(address(rewards).balance, PARTICIPATION, "participation pool intact after every base push");
    }
}
