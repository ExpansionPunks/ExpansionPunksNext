// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {Script, console} from "forge-std/Script.sol";
import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";

import {MainnetRelease, ISafe} from "./lib/MainnetRelease.sol";
import {PackedDescriptorV2} from "../src/PackedDescriptorV2.sol";
import {RendererV2} from "../src/RendererV2.sol";
import {ExpansionPunksOnchainV2} from "../src/ExpansionPunksOnchainV2.sol";
import {RewardsDistributor} from "../src/RewardsDistributor.sol";

/// @title Independent read-only verification of the mainnet release, then the INIT-01 envelope
/// @notice Anyone can run this with their own RPC and a clean checkout of the release tag:
///           forge script script/VerifyMainnet.s.sol --rpc-url <your RPC>
///         It takes no addresses from anyone. It recomputes all eight CREATE2 addresses
///         from source and `release/mainnet-inputs.json`, compares each runtime codehash
///         with a local compile, reads every immutable and the wiring, checks the
///         clean state, the legacy supply and both Safes, executes INIT-01 through the
///         treasury Safe on a local fork, and prints the Safe transaction to sign.
/// @dev Nothing is broadcast. The INIT-01 execution runs inside a snapshot that is
///      reverted before the script returns.
contract VerifyMainnet is Script {
    uint256 internal constant SMOKE_TOKEN_ID = 10_000;
    address internal constant DEAD = 0x000000000000000000000000000000000000dEaD;

    struct Envelope {
        address safe;
        address to;
        uint256 value;
        bytes data;
        uint256 nonce;
        bytes32 domainSeparator;
        bytes32 messageHash;
        bytes32 safeTxHash;
    }

    function run() external {
        verify(MainnetRelease.readInputs(MainnetRelease.INPUTS_PATH));
    }

    /// @notice Rehearsal entry for a local fork. Signers run `run()` with no arguments.
    function run(string calldata inputsPath) external {
        console.log("!!! REHEARSAL INPUTS, NOT release/mainnet-inputs.json:", inputsPath);
        verify(MainnetRelease.readInputs(inputsPath));
    }

    function verify(MainnetRelease.Inputs memory inputs) public returns (Envelope memory e) {
        MainnetRelease.requireMainnetPreconditions();
        MainnetRelease.Plan memory p = MainnetRelease.plan(inputs);

        for (uint256 i; i < MainnetRelease.PARTS; ++i) {
            require(p.present[i], string.concat("verify: not deployed: ", MainnetRelease.name(MainnetRelease.Part(i))));
            require(
                p.at[i].codehash == p.codehash[i],
                string.concat("verify: code differs from local compile: ", MainnetRelease.name(MainnetRelease.Part(i)))
            );
        }
        _requireWiring(p, inputs);
        _requireUnused(p);
        MainnetRelease.requireSweepSafe(inputs);
        MainnetRelease.requireTreasurySafe(inputs.fundingTarget);

        e = _envelope(p, inputs);
        _simulateInit(p, inputs, e);
        _print(p, inputs, e);
    }

    function _requireWiring(MainnetRelease.Plan memory p, MainnetRelease.Inputs memory inputs) private view {
        PackedDescriptorV2 descriptor = PackedDescriptorV2(_at(p, MainnetRelease.Part.Descriptor));
        require(descriptor.chunk0() == _at(p, MainnetRelease.Part.Chunk0), "verify: descriptor chunk0");
        require(descriptor.chunk1() == _at(p, MainnetRelease.Part.Chunk1), "verify: descriptor chunk1");
        require(descriptor.chunk2() == _at(p, MainnetRelease.Part.Chunk2), "verify: descriptor chunk2");
        require(_at(p, MainnetRelease.Part.Chunk0).codehash == descriptor.CHUNK0_CODEHASH(), "verify: chunk0 payload");
        require(_at(p, MainnetRelease.Part.Chunk1).codehash == descriptor.CHUNK1_CODEHASH(), "verify: chunk1 payload");
        require(_at(p, MainnetRelease.Part.Chunk2).codehash == descriptor.CHUNK2_CODEHASH(), "verify: chunk2 payload");

        RendererV2 renderer = RendererV2(_at(p, MainnetRelease.Part.Renderer));
        require(renderer.artDataPointer() == _at(p, MainnetRelease.Part.Art), "verify: renderer art pointer");
        require(address(renderer.descriptor()) == address(descriptor), "verify: renderer descriptor");
        require(_at(p, MainnetRelease.Part.Art).codehash == renderer.ART_DATA_CODEHASH(), "verify: art payload");
        require(bytes(renderer.tokenURI(SMOKE_TOKEN_ID)).length != 0, "verify: render smoke failed");

        RewardsDistributor rewards = RewardsDistributor(payable(_at(p, MainnetRelease.Part.Distributor)));
        require(rewards.merkleRoot() == inputs.merkleRoot, "verify: distributor merkleRoot");
        require(rewards.participationTotal() == inputs.participationTotal, "verify: distributor participationTotal");
        require(rewards.sweepAddress() == inputs.sweepSafe, "verify: distributor sweepAddress");
        require(rewards.fundingTarget() == inputs.fundingTarget, "verify: distributor fundingTarget");
        require(rewards.initializer() == MainnetRelease.TREASURY_SAFE, "verify: distributor initializer");
        require(rewards.distributionChainId() == MainnetRelease.CHAIN_ID, "verify: distributor chain");
        require(rewards.expectedOldContract() == MainnetRelease.LEGACY, "verify: distributor legacy");
        require(rewards.MAX_SUPPLY() == MainnetRelease.SUPPLY, "verify: distributor supply");

        ExpansionPunksOnchainV2 token = ExpansionPunksOnchainV2(_at(p, MainnetRelease.Part.Token));
        require(address(token.renderer()) == address(renderer), "verify: token renderer");
        require(address(token.oldContract()) == MainnetRelease.LEGACY, "verify: token legacy");
        require(address(token.rewards()) == address(rewards), "verify: token rewards");
        require(token.rewardsCodehash() == address(rewards).codehash, "verify: token rewardsCodehash");
    }

    /// @dev Before INIT-01 nothing can write the canonical distributor's state, so any
    ///      nonzero value here means INIT-01 already happened or this is not that system.
    function _requireUnused(MainnetRelease.Plan memory p) private view {
        RewardsDistributor rewards = RewardsDistributor(payable(_at(p, MainnetRelease.Part.Distributor)));
        require(
            rewards.token() == address(0) && rewards.start() == 0 && rewards.basePerPunk() == 0,
            "verify: distributor is already initialized"
        );
        require(
            rewards.totalYear1() == 0 && rewards.totalLate() == 0 && rewards.latchPot() == 0 && !rewards.latchPotSet()
                && !rewards.swept() && rewards.participationPaid() == 0,
            "verify: distributor state is not clean"
        );
        require(
            ExpansionPunksOnchainV2(_at(p, MainnetRelease.Part.Token)).totalMigrated() == 0,
            "verify: token has migrations"
        );
    }

    function _envelope(MainnetRelease.Plan memory p, MainnetRelease.Inputs memory inputs)
        private
        view
        returns (Envelope memory e)
    {
        ISafe safe = ISafe(MainnetRelease.TREASURY_SAFE);
        e.safe = address(safe);
        e.to = _at(p, MainnetRelease.Part.Distributor);
        e.value = inputs.fundingTarget;
        e.data = MainnetRelease.initializeCalldata(p);
        e.nonce = safe.nonce();
        e.domainSeparator = safe.domainSeparator();
        e.messageHash = keccak256(
            abi.encode(
                MainnetRelease.SAFE_TX_TYPEHASH,
                e.to,
                e.value,
                keccak256(e.data),
                uint8(0),
                uint256(0),
                uint256(0),
                uint256(0),
                address(0),
                address(0),
                e.nonce
            )
        );
        e.safeTxHash = safe.getTransactionHash(e.to, e.value, e.data, 0, 0, 0, 0, address(0), address(0), e.nonce);
        require(
            e.safeTxHash == keccak256(abi.encodePacked(bytes2(0x1901), e.domainSeparator, e.messageHash)),
            "verify: Safe transaction hash does not match its EIP-712 parts"
        );
    }

    /// @dev Executes the exact envelope through the treasury Safe's own execTransaction,
    ///      approved on-chain by `threshold` impersonated owners, so the value really
    ///      leaves the Safe. Then one legacy punk migrates to show migration opened.
    function _simulateInit(MainnetRelease.Plan memory p, MainnetRelease.Inputs memory inputs, Envelope memory e)
        private
    {
        ISafe safe = ISafe(e.safe);
        RewardsDistributor rewards = RewardsDistributor(payable(e.to));
        ExpansionPunksOnchainV2 token = ExpansionPunksOnchainV2(_at(p, MainnetRelease.Part.Token));
        uint256 safeBalance = e.safe.balance;
        uint256 rewardsBalance = e.to.balance;
        uint256 snapshot = vm.snapshotState();

        address[] memory owners = _sorted(safe.getOwners());
        bytes memory signatures;
        for (uint256 i; i < safe.getThreshold(); ++i) {
            vm.prank(owners[i]);
            safe.approveHash(e.safeTxHash);
            signatures = abi.encodePacked(signatures, bytes32(uint256(uint160(owners[i]))), bytes32(0), uint8(1));
        }
        require(
            safe.execTransaction(e.to, e.value, e.data, 0, 0, 0, 0, address(0), payable(address(0)), signatures),
            "verify: INIT-01 failed from the Safe"
        );

        require(safe.nonce() == e.nonce + 1, "verify: Safe nonce did not advance");
        require(e.safe.balance == safeBalance - e.value, "verify: Safe did not pay exactly fundingTarget");
        require(e.to.balance == rewardsBalance + e.value, "verify: distributor not funded");
        require(rewards.token() == address(token), "verify: INIT-01 did not bind the token");
        require(rewards.start() == block.timestamp, "verify: INIT-01 start");
        require(
            rewards.basePerPunk() == (inputs.fundingTarget - inputs.participationTotal) / MainnetRelease.SUPPLY,
            "verify: INIT-01 basePerPunk"
        );

        IERC721 legacy = IERC721(MainnetRelease.LEGACY);
        (uint256 smokeId, address holder) = _pickSmokeToken(legacy, address(token));
        vm.prank(holder);
        legacy.setApprovalForAll(address(token), true);
        vm.prank(holder);
        token.migrate(smokeId);
        require(token.ownerOf(smokeId) == holder, "verify: migrated token not minted to holder");
        require(legacy.ownerOf(smokeId) == DEAD, "verify: legacy token not burned");
        require(rewards.migratedCount(holder) == 1, "verify: migration not credited");

        vm.revertToStateAndDelete(snapshot);
    }

    /// @dev Avoids depending on a single hardcoded token ID whose holder could transfer it
    ///      to `address(token)` or `DEAD` to DoS or hollow out the smoke check.
    function _pickSmokeToken(IERC721 legacy, address tokenAddr)
        private
        view
        returns (uint256 smokeId, address holder)
    {
        uint256 fallbackId;
        address fallbackHolder;
        for (uint256 id = SMOKE_TOKEN_ID; id < SMOKE_TOKEN_ID + MainnetRelease.SUPPLY; ++id) {
            address owner = legacy.ownerOf(id);
            if (owner == DEAD || owner == tokenAddr) continue;
            if (owner.code.length == 0) return (id, owner);
            if (fallbackHolder == address(0)) {
                fallbackId = id;
                fallbackHolder = owner;
            }
        }
        require(fallbackHolder != address(0), "verify: no eligible legacy token for smoke migration");
        return (fallbackId, fallbackHolder);
    }

    function _print(MainnetRelease.Plan memory p, MainnetRelease.Inputs memory inputs, Envelope memory e)
        private
        view
    {
        console.log("=== VERIFIED: all 8 parts at their CREATE2 addresses, code equal to the local compile ===");
        for (uint256 i; i < MainnetRelease.PARTS; ++i) {
            console.log(string.concat(MainnetRelease.name(MainnetRelease.Part(i)), ": ", vm.toString(p.at[i])));
        }
        console.log("salt preimage:", inputs.saltPreimage);
        console.log("merkleRoot:");
        console.logBytes32(inputs.merkleRoot);
        console.log("participationTotal (wei):", inputs.participationTotal);
        console.log("fundingTarget (wei):", inputs.fundingTarget);
        console.log("sweep Safe:", inputs.sweepSafe);
        console.log("forced ETH already at the distributor (wei):", e.to.balance);
        console.log("treasury Safe balance (wei):", e.safe.balance);

        console.log("");
        console.log("=== INIT-01: the Safe transaction to sign ===");
        console.log("Safe:", e.safe);
        console.log("to:", e.to);
        console.log("value (wei):", e.value);
        console.log("data:");
        console.logBytes(e.data);
        console.log("operation: 0 (CALL)   safeTxGas: 0   baseGas: 0   gasPrice: 0");
        console.log("gasToken: 0x0000000000000000000000000000000000000000");
        console.log("refundReceiver: 0x0000000000000000000000000000000000000000");
        console.log("nonce:", e.nonce);
        console.log("domain hash:");
        console.logBytes32(e.domainSeparator);
        console.log("message hash:");
        console.logBytes32(e.messageHash);
        console.log("safeTxHash:");
        console.logBytes32(e.safeTxHash);
        console.log("INIT-01 executed from the Safe on a local fork: PASSED. One punk migrated after it.");
        console.log("This script checks merkleRoot against the inputs, not the tree. Before signing, run");
        console.log("  node scripts/release/check-merkle.mjs <published merkle.json>   and require PASS.");

        console.log("");
        console.log("=== Etherscan: each must show Exact Match, never Similar Match ===");
        for (uint256 i = uint256(MainnetRelease.Part.Descriptor); i < MainnetRelease.PARTS; ++i) {
            MainnetRelease.Part part = MainnetRelease.Part(i);
            if (part == MainnetRelease.Part.Art) continue;
            console.log(
                string.concat(
                    "forge verify-contract ",
                    vm.toString(p.at[i]),
                    " ",
                    MainnetRelease.sourceOf(part),
                    " --chain mainnet --watch --constructor-args ",
                    vm.toString(MainnetRelease.constructorArgs(part, inputs, p))
                )
            );
        }
    }

    function _at(MainnetRelease.Plan memory p, MainnetRelease.Part part) private pure returns (address) {
        return p.at[uint256(part)];
    }

    function _sorted(address[] memory owners) private pure returns (address[] memory) {
        for (uint256 i = 1; i < owners.length; ++i) {
            address key = owners[i];
            uint256 j = i;
            while (j > 0 && owners[j - 1] > key) {
                owners[j] = owners[j - 1];
                --j;
            }
            owners[j] = key;
        }
        return owners;
    }
}
