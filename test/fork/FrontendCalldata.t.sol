// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {console} from "forge-std/Test.sol";
import {ForkStack, IERC721Minimal} from "./ForkStack.sol";

/// @notice T10 — pushes the exact calldata `apps/web` builds through the real
///         migration path, and guards against drift between the app's constants
///         and the deployed contract.
/// @dev Constants come from `test-output/fork/web-constants.json`, produced by
///      `scripts/fork/extract-web-constants.mjs` parsing the shipped TypeScript.
///      Comparing against a literal copied into this file would not catch drift,
///      which is the entire point.
contract FrontendCalldataTest is ForkStack {
    string internal constant WEB_CONSTANTS = "test-output/fork/web-constants.json";

    function setUp() public {
        _forkMainnet();
        _deployStack();
    }

    function test_webBatchCapMatchesContract() public view {
        string memory json = vm.readFile(WEB_CONSTANTS);
        uint256 webCap = vm.parseJsonUint(json, ".maxMigrationBatchSize");

        console.log("");
        console.log("=== apps/web vs contract ===");
        console.log("web maxMigrationBatchSize:", webCap);
        console.log("contract MAX_BATCH_SIZE:  ", stack.token.MAX_BATCH_SIZE());

        uint256 wizardCap = vm.parseJsonUint(json, ".migrationCap");
        console.log("wizard MIGRATION_CAP:     ", wizardCap);

        assertEq(
            webCap,
            stack.token.MAX_BATCH_SIZE(),
            "apps/web batch cap has drifted from the contract's MAX_BATCH_SIZE"
        );
        // Two hand-maintained mirrors, so check both against the contract rather
        // than against each other.
        assertEq(
            wizardCap,
            stack.token.MAX_BATCH_SIZE(),
            "the wizard's MIGRATION_CAP has drifted from the contract's MAX_BATCH_SIZE"
        );
    }

    /// @dev A hardcoded gas limit can only be wrong when conditions change;
    ///      estimation executes the real path and accounts for the reward hook.
    function test_webDoesNotHardcodeGas() public view {
        string memory json = vm.readFile(WEB_CONSTANTS);
        assertFalse(
            vm.parseJsonBool(json, ".setsExplicitGas"),
            "apps/web now sets an explicit gas limit - re-measure before allowing it"
        );
    }

    /// @dev Replays the app's two-transaction flow byte for byte: the approval it
    ///      sends, then `migrate` for a single selection.
    function test_replaySingleSelectionCalldata() public {
        address holder = _eoaWithAtLeast(1);
        uint256 tokenId = IERC721Minimal(LEGACY).tokenOfOwnerByIndex(holder, 0);

        bytes memory approval =
            abi.encodeWithSignature("setApprovalForAll(address,bool)", address(stack.token), true);
        bytes memory migrateCall = abi.encodeWithSignature("migrate(uint256)", tokenId);

        assertEq(bytes4(approval), bytes4(0xa22cb465), "approval selector drift");
        assertEq(bytes4(migrateCall), bytes4(0x454b0608), "migrate selector drift");

        vm.startPrank(holder);
        (bool okApproval,) = LEGACY.call(approval);
        assertTrue(okApproval, "app approval calldata reverted");
        (bool okMigrate,) = address(stack.token).call(migrateCall);
        assertTrue(okMigrate, "app migrate calldata reverted");
        vm.stopPrank();

        assertEq(stack.token.ownerOf(tokenId), holder, "single-selection replay did not migrate");
    }

    /// @dev Replays a full-cap multi-selection, which is what a whale's first
    ///      transaction looks like.
    function test_replayFullCapBatchCalldata() public {
        string memory json = vm.readFile(WEB_CONSTANTS);
        uint256 cap = vm.parseJsonUint(json, ".maxMigrationBatchSize");

        address holder = _eoaWithAtLeast(cap);
        uint256[] memory ids = new uint256[](cap);
        for (uint256 i; i < cap; i++) {
            ids[i] = IERC721Minimal(LEGACY).tokenOfOwnerByIndex(holder, i);
        }

        bytes memory batchCall = abi.encodeWithSignature("migrateBatch(uint256[])", ids);
        assertEq(bytes4(batchCall), bytes4(0x0c794a6d), "migrateBatch selector drift");

        vm.startPrank(holder);
        IERC721Minimal(LEGACY).setApprovalForAll(address(stack.token), true);
        uint256 before = gasleft();
        (bool ok,) = address(stack.token).call(batchCall);
        uint256 used = before - gasleft();
        vm.stopPrank();

        assertTrue(ok, "app batch calldata reverted at full cap");
        for (uint256 i; i < cap; i++) {
            assertEq(stack.token.ownerOf(ids[i]), holder, "batch replay missed a token");
        }

        console.log("");
        console.log("=== full-cap batch as the app sends it ===");
        console.log("batch size:", cap);
        console.log("gas used:  ", used);
        console.log("calldata bytes:", batchCall.length);

        // An estimating wallet adds headroom on top of this; the figure is here
        // so any future regression in per-token cost is visible.
        assertLt(used, 30_000_000, "full-cap batch must fit a mainnet block");
    }

    /// @dev The app caps selections at MAX_BATCH_SIZE. Confirm the contract is the
    ///      backstop if that cap were ever raised in the UI.
    function test_contractRejectsOversizedBatch() public {
        uint256 cap = stack.token.MAX_BATCH_SIZE();
        address holder = _eoaWithAtLeast(cap + 1);

        uint256[] memory ids = new uint256[](cap + 1);
        for (uint256 i; i < ids.length; i++) {
            ids[i] = IERC721Minimal(LEGACY).tokenOfOwnerByIndex(holder, i);
        }

        vm.startPrank(holder);
        IERC721Minimal(LEGACY).setApprovalForAll(address(stack.token), true);
        vm.expectRevert();
        stack.token.migrateBatch(ids);
        vm.stopPrank();
    }

    function _eoaWithAtLeast(uint256 count) internal view returns (address) {
        string memory json = vm.readFile(FORK_INPUTS);
        address[] memory owners = vm.parseJsonAddressArray(json, ".allOwners");
        for (uint256 i; i < owners.length; i++) {
            if (owners[i].code.length != 0) continue;
            if (IERC721Minimal(LEGACY).balanceOf(owners[i]) >= count) return owners[i];
        }
        revert("no EOA holder with enough punks");
    }
}
