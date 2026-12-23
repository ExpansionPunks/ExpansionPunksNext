// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {Test, console} from "forge-std/Test.sol";

/// @notice Shared plumbing for the mainnet fork hardening suite.
/// @dev Every test in test/fork/ pins the same block so Foundry's per-block RPC
///      cache is reusable. Moving the pin invalidates the cache and makes the
///      10,000-slot legacy reads slow again.
abstract contract ForkBase is Test {
    /// @dev Census pin. Must match the --block passed to scripts/fork/build-census.mjs.
    uint256 internal constant FORK_BLOCK = 25_968_000;

    /// @dev Release-path pin, after the 2026-10-03 owner change (block 26,112,617), so
    ///      the treasury Safe is the live 3-of-10. The census suite stays on FORK_BLOCK.
    uint256 internal constant RELEASE_FORK_BLOCK = 26_250_000;

    // Both historical forks exercise the same settled SNAP-01 pools.
    uint256 internal constant PARTICIPATION_TOTAL_WEI = 12_049_430_118_615_795_684;
    uint256 internal constant FUNDING_TARGET_WEI = 28_115_336_943_436_856_596;

    address internal constant LEGACY = 0x0D0167A823C6619D430B1a96aD85B888bcF97C37;
    address internal constant DEAD = 0x000000000000000000000000000000000000dEaD;
    address internal constant TREASURY_SAFE = 0x6Df748fD1d9154FFAEa6F2F59d369cCaCc1c9F2c;
    address internal constant MULTICALL3 = 0xcA11bde05977b3631167028862bE2a173976CA11;

    string internal constant FORK_INPUTS = "test-output/fork/fork-inputs.json";

    function _forkMainnet() internal {
        _forkMainnetAt(FORK_BLOCK);
    }

    /// @dev A missing RPC fails the suite. FORK_OPTIONAL=1 turns that into an explicit
    ///      skip, never a silent pass.
    function _forkMainnetAt(uint256 blockNumber) internal {
        string memory rpc = vm.envOr("MAINNET_RPC_URL", string(""));
        if (bytes(rpc).length == 0) {
            if (keccak256(bytes(vm.envOr("FORK_OPTIONAL", string("")))) == keccak256("1")) {
                vm.skip(true, "MAINNET_RPC_URL unset and FORK_OPTIONAL=1");
            } else {
                revert("MAINNET_RPC_URL unset: fork tests need an archive RPC (FORK_OPTIONAL=1 skips them)");
            }
            return;
        }
        vm.createSelectFork(rpc, blockNumber);
        require(block.chainid == 1, "fork must preserve mainnet chain id");
    }

    function _readForkInputs() internal view returns (string memory json) {
        json = vm.readFile(FORK_INPUTS);
        require(bytes(json).length > 0, "fork inputs missing: run scripts/fork/build-census.mjs");
        require(
            vm.parseJsonUint(json, ".blockNumber") == FORK_BLOCK,
            "census block does not match FORK_BLOCK - regenerate the census"
        );
    }

    function _merkleRoot() internal view returns (bytes32 root) {
        string memory release = vm.readFile("release/mainnet-inputs.json");
        require(vm.parseJsonUint(release, ".participationTotalWei") == PARTICIPATION_TOTAL_WEI, "participation drift");
        require(vm.parseJsonUint(release, ".fundingTargetWei") == FUNDING_TARGET_WEI, "funding drift");
        root = vm.parseJsonBytes32(release, ".merkleRoot");
        string memory tree = vm.readFile(".context/data/rewards/output/merkle.json");
        require(vm.parseJsonUint(tree, ".chainId") == 1, "merkle tree is not mainnet");
        require(vm.parseJsonUint(tree, ".poolWei") == PARTICIPATION_TOTAL_WEI, "merkle pool drift");
        require(vm.parseJsonBytes32(tree, ".root") == root, "merkle root drift");
    }

    /// @dev An EIP-7702 delegated EOA carries exactly 23 bytes: 0xef0100 || delegate.
    function _is7702Delegated(address account) internal view returns (bool) {
        if (account.code.length != 23) return false;
        bytes memory code = account.code;
        return code[0] == 0xef && code[1] == 0x01 && code[2] == 0x00;
    }

    function _delegateOf(address account) internal view returns (address delegate) {
        if (!_is7702Delegated(account)) return address(0);
        bytes memory code = account.code;
        uint256 word;
        for (uint256 i = 3; i < 23; i++) {
            word = (word << 8) | uint8(code[i]);
        }
        delegate = address(uint160(word));
    }

    function _writeJson(string memory path, string memory contents) internal {
        vm.writeFile(path, contents);
        console.log("wrote", path);
    }
}
