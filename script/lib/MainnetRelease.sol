// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {Vm} from "forge-std/Vm.sol";

import {PackedDescriptorV2} from "../../src/PackedDescriptorV2.sol";
import {RendererV2} from "../../src/RendererV2.sol";
import {ExpansionPunksOnchainV2} from "../../src/ExpansionPunksOnchainV2.sol";
import {RewardsDistributor} from "../../src/RewardsDistributor.sol";

interface ISafe {
    function VERSION() external view returns (string memory);
    function domainSeparator() external view returns (bytes32);
    function getOwners() external view returns (address[] memory);
    function isOwner(address owner) external view returns (bool);
    function getThreshold() external view returns (uint256);
    function getModulesPaginated(address start, uint256 pageSize)
        external
        view
        returns (address[] memory array, address next);
    function nonce() external view returns (uint256);
    function approveHash(bytes32 hashToApprove) external;
    function getTransactionHash(
        address to,
        uint256 value,
        bytes calldata data,
        uint8 operation,
        uint256 safeTxGas,
        uint256 baseGas,
        uint256 gasPrice,
        address gasToken,
        address refundReceiver,
        uint256 nonce_
    ) external view returns (bytes32);
    function execTransaction(
        address to,
        uint256 value,
        bytes calldata data,
        uint8 operation,
        uint256 safeTxGas,
        uint256 baseGas,
        uint256 gasPrice,
        address gasToken,
        address payable refundReceiver,
        bytes calldata signatures
    ) external payable returns (bool success);
}

interface ILegacySupply {
    function totalSupply() external view returns (uint256);
    function numTokens() external view returns (uint256);
    function getReservedLeft() external view returns (uint256);
}

interface ISafeProxyFactory {
    function proxyCreationCode() external pure returns (bytes memory);
}

interface ISafeSetup {
    function setup(
        address[] calldata owners,
        uint256 threshold,
        address to,
        bytes calldata data,
        address fallbackHandler,
        address paymentToken,
        uint256 payment,
        address paymentReceiver
    ) external;
}

/// @notice The mainnet release as data: hardcoded identities, the public inputs file,
///         and the eight CREATE2 parts derived from them.
/// @dev Every part is created by the canonical factory from `salt || initcode`, so its
///      address is a pure function of compiled source and public constructor values.
///      Code at a predicted address can only be the canonical creation, whoever paid
///      for it, which is why deploy skips occupied addresses and verify needs no
///      transaction history.
library MainnetRelease {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

    uint256 internal constant CHAIN_ID = 1;
    address internal constant FACTORY = 0x4e59b44847b379578588920cA78FbF26c0B4956C;
    bytes32 internal constant FACTORY_CODEHASH = 0x2fa86add0aed31f33a762c9d88e807c475bd51d0f52bd0955754b2608f7e4989;
    address internal constant DEPLOYER = 0x930b9Cc24c46C341803e5fEFb3590bDb4FF576a6;
    address internal constant LEGACY = 0x0D0167A823C6619D430B1a96aD85B888bcF97C37;
    address internal constant TREASURY_SAFE = 0x6Df748fD1d9154FFAEa6F2F59d369cCaCc1c9F2c;
    uint256 internal constant SUPPLY = 10_000;
    string internal constant INPUTS_PATH = "release/mainnet-inputs.json";

    /// @dev EIP-7825 (Fusaka) per-transaction gas cap.
    uint256 internal constant TX_GAS_CAP = 16_777_216;

    uint256 internal constant TREASURY_THRESHOLD = 3;
    /// @dev The treasury proxy predates the 1.3.0 factory, so its runtime differs from
    ///      the canonical factory proxies below. Observed on mainnet, Safe singleton 1.3.0.
    bytes32 internal constant TREASURY_PROXY_CODEHASH =
        0xaea7d4252f6245f301e540cfbee27d3a88de543af8e49c5c62405d5499fab7e5;

    uint256 internal constant SWEEP_MIN_OWNERS = 3;
    uint256 internal constant SWEEP_MAX_OWNERS = 10;
    uint256 internal constant SWEEP_THRESHOLD = 2;

    /// @dev Safe 1.5.0's SafeToL2Setup, which the Safe wallet passes as the setup delegatecall
    ///      target. `setupToL2(singletonL2)` swaps in the L2 singleton on chains other than 1
    ///      and does nothing on mainnet. Runtime codehash observed on mainnet.
    address internal constant SAFE_150_FACTORY = 0x14F2982D601c9458F93bd70B218933A6f8165e7b;
    address internal constant SAFE_150_TO_L2_SETUP = 0x900C7589200010D6C6eCaaE5B06EBe653bc2D82a;
    bytes32 internal constant SAFE_150_TO_L2_SETUP_CODEHASH =
        0xf6034d841bcbff8912aa55526b0f1609212536aaf60bb16f5e8a269a4ab38f18;
    bytes4 internal constant SETUP_TO_L2_SELECTOR = 0xfe51f643; // setupToL2(address)

    address internal constant SAFE_SENTINEL = address(0x1);
    bytes32 internal constant SAFE_SINGLETON_SLOT = bytes32(0);
    bytes32 internal constant SAFE_GUARD_SLOT = keccak256("guard_manager.guard.address");
    bytes32 internal constant SAFE_MODULE_GUARD_SLOT = keccak256("module_manager.module_guard.address");
    bytes32 internal constant SAFE_FALLBACK_HANDLER_SLOT = keccak256("fallback_manager.handler.address");
    bytes32 internal constant SAFE_TX_TYPEHASH = keccak256(
        "SafeTx(address to,uint256 value,bytes data,uint8 operation,uint256 safeTxGas,uint256 baseGas,uint256 gasPrice,address gasToken,address refundReceiver,uint256 nonce)"
    );

    uint256 internal constant PARTS = 8;

    enum Part {
        Chunk0,
        Chunk1,
        Chunk2,
        Descriptor,
        Art,
        Renderer,
        Distributor,
        Token
    }

    struct Inputs {
        string saltPreimage;
        bytes32 merkleRoot;
        uint256 participationTotal;
        uint256 fundingTarget;
        address sweepSafe;
        address[] sweepOwners;
        uint256 sweepThreshold;
        uint256 sweepSaltNonce;
        bool sweepChainSpecific;
        /// @dev Created through Safe 1.5.0's SafeToL2Setup helper (the Safe wallet's default).
        bool sweepSetupToL2;
        /// @dev setup()'s paymentReceiver. Inert, since the payment is always zero.
        address sweepPaymentReceiver;
        /// @dev The Safe nonce whose executed transactions were reviewed (see sweepSafe.testTx).
        uint256 sweepNonce;
    }

    struct Plan {
        bytes32 salt;
        bytes[PARTS] initcode;
        address[PARTS] at;
        /// @dev Runtime codehash of a local CREATE from the same initcode.
        bytes32[PARTS] codehash;
        /// @dev True when the address already held code before this run.
        bool[PARTS] present;
        /// @dev Estimated transaction gas for parts that are not yet present.
        uint256[PARTS] txGas;
    }

    // ------------------------------------------------------------------
    // Hardcoded identities
    // ------------------------------------------------------------------

    function treasuryOwners() internal pure returns (address[] memory owners) {
        owners = new address[](10);
        owners[0] = 0x930b9Cc24c46C341803e5fEFb3590bDb4FF576a6;
        owners[1] = 0x277ad5d56cB83DBfe5926232495888ABc0710e2F;
        owners[2] = 0xc9B6dE4810585ee3f4280A38365A306F8E8957A6;
        owners[3] = 0xF50ec836441B7bD9ea452561b6C086cFEcfeaE67;
        owners[4] = 0xf815F301D2cA77FEDbdd424DfBCa55B07f424690;
        owners[5] = 0xe76FBF260946Fd45f2778A15D8D1aA51f65Ab850;
        owners[6] = 0xb4b07E49115D66eb6dC39622A6782806ac33291a;
        owners[7] = 0xFd96bC289b6E74A8B496d09b4C3c8fD3A76ee2e4;
        owners[8] = 0x3Cd1676e8e0511aa96495c8eB24879d584dc3fdB;
        owners[9] = 0x6D8dEC3fD68D94a7189A98346EA52B4D32e00012;
    }

    /// @dev One Safe release on mainnet: its proxy factory, Safe and SafeL2 singletons,
    ///      and CompatibilityFallbackHandler, per safe-global/safe-deployments (canonical).
    struct SafeRelease {
        address factory;
        address singleton;
        address singletonL2;
        address fallbackHandler;
    }

    function safe130() internal pure returns (SafeRelease memory) {
        return SafeRelease(
            0xa6B71E26C5e0845f74c812102Ca7114b6a896AB2,
            0xd9Db270c1B5E3Bd161E8c8503c55cEABeE709552,
            0x3E5c63644E683549055b9Be8653de26E0B4CD36E,
            0xf48f2B2d2a534e402487b3ee7C18c33Aec0Fe5e4
        );
    }

    /// @dev Maps the runtime of a proxy from the canonical SafeProxyFactory 1.3.0, 1.4.1
    ///      or 1.5.0 (measured on a mainnet fork) to that factory's release.
    function sweepSafeRelease(bytes32 proxyCodehash) internal pure returns (SafeRelease memory) {
        if (proxyCodehash == 0xb89c1b3bdf2cf8827818646bce9a8f6e372885f8c55e5c07acbd307cb133b000) return safe130();
        if (proxyCodehash == 0xd7d408ebcd99b2b70be43e20253d6d92a8ea8fab29bd3be7f55b10032331fb4c) {
            return SafeRelease(
                0x4e1DCf7AD4e460CfD30791CCC4F9c8a4f820ec67,
                0x41675C099F32341bf84BFc5382aF534df5C7461a,
                0x29fcB43b46531BcA003ddC8FCB67FFE91900C762,
                0xfd0732Dc9E303f09fCEf3a7388Ad10A83459Ec99
            );
        }
        if (proxyCodehash == 0x4e381985ca68b3e5d27b4425fa581c19cf33146d3f887a3cfca96f55528ea46f) {
            return SafeRelease(
                0x14F2982D601c9458F93bd70B218933A6f8165e7b,
                0xFf51A5898e281Db6DfC7855790607438dF2ca44b,
                0xEdd160fEBBD92E350D4D398fb636302fccd67C7e,
                0x3EfCBb83A4A7AfcB4F68D501E2c2203a38be77f4
            );
        }
        revert("sweep Safe: not a canonical Safe proxy");
    }

    // ------------------------------------------------------------------
    // Inputs file (the only boundary)
    // ------------------------------------------------------------------

    function readInputs(string memory path) internal view returns (Inputs memory) {
        return parseInputs(vm.readFile(path));
    }

    function parseInputs(string memory json) internal view returns (Inputs memory inputs) {
        inputs.saltPreimage = vm.parseJsonString(json, ".saltPreimage");
        inputs.merkleRoot = vm.parseJsonBytes32(json, ".merkleRoot");
        inputs.participationTotal = vm.parseJsonUint(json, ".participationTotalWei");
        inputs.fundingTarget = vm.parseJsonUint(json, ".fundingTargetWei");
        inputs.sweepSafe = vm.parseJsonAddress(json, ".sweepSafe.address");

        require(bytes(inputs.saltPreimage).length != 0, "inputs: saltPreimage is empty");
        require(inputs.merkleRoot != bytes32(0), "inputs: merkleRoot is not set");
        require(inputs.participationTotal != 0, "inputs: participationTotalWei is not set");
        require(
            inputs.fundingTarget >= inputs.participationTotal + SUPPLY,
            "inputs: fundingTargetWei must cover participation plus 1 wei per punk"
        );
        require(inputs.sweepSafe != address(0), "inputs: sweepSafe.address is not set");
        require(
            inputs.sweepSafe != TREASURY_SAFE && inputs.sweepSafe != DEPLOYER, "inputs: sweepSafe must be its own Safe"
        );

        inputs.sweepOwners = vm.parseJsonAddressArray(json, ".sweepSafe.owners");
        inputs.sweepThreshold = vm.parseJsonUint(json, ".sweepSafe.threshold");
        inputs.sweepSaltNonce = vm.parseJsonUint(json, ".sweepSafe.saltNonce");
        if (vm.keyExistsJson(json, ".sweepSafe.chainSpecific")) {
            inputs.sweepChainSpecific = vm.parseJsonBool(json, ".sweepSafe.chainSpecific");
        }
        if (vm.keyExistsJson(json, ".sweepSafe.setupToL2")) {
            inputs.sweepSetupToL2 = vm.parseJsonBool(json, ".sweepSafe.setupToL2");
        }
        if (vm.keyExistsJson(json, ".sweepSafe.paymentReceiver")) {
            inputs.sweepPaymentReceiver = vm.parseJsonAddress(json, ".sweepSafe.paymentReceiver");
        }
        if (vm.keyExistsJson(json, ".sweepSafe.nonce")) {
            inputs.sweepNonce = vm.parseJsonUint(json, ".sweepSafe.nonce");
        }
        require(
            inputs.sweepOwners.length >= SWEEP_MIN_OWNERS && inputs.sweepOwners.length <= SWEEP_MAX_OWNERS,
            "inputs: sweepSafe must have 3 to 10 owners"
        );
        require(inputs.sweepThreshold == SWEEP_THRESHOLD, "inputs: sweepSafe threshold must be 2");
        for (uint256 i; i < inputs.sweepOwners.length; ++i) {
            require(inputs.sweepOwners[i] != address(0), "inputs: sweepSafe owner is zero");
            for (uint256 j; j < i; ++j) {
                require(inputs.sweepOwners[i] != inputs.sweepOwners[j], "inputs: duplicate sweepSafe owner");
            }
        }
    }

    // ------------------------------------------------------------------
    // Chain preconditions
    // ------------------------------------------------------------------

    function requireMainnetPreconditions() internal view {
        require(block.chainid == CHAIN_ID, "release: not Ethereum mainnet");
        require(FACTORY.codehash == FACTORY_CODEHASH, "release: CREATE2 factory is not canonical");
        ILegacySupply legacy = ILegacySupply(LEGACY);
        require(legacy.totalSupply() == SUPPLY, "release: legacy totalSupply must be 10000");
        require(legacy.numTokens() == SUPPLY, "release: legacy numTokens must be 10000");
        require(legacy.getReservedLeft() == 0, "release: legacy reserves must all be minted");
    }

    /// @dev The sweep receiver is an immutable of the distributor, so it is checked
    ///      before deploy and again before INIT-01. A counterfactual address is refused,
    ///      and canonical SafeProxyFactory CREATE2 provenance with a known Safe.setup
    ///      prevents setup delegatecall or SeededCopy storage backdoors (unlinked
    ///      modules/owners or pre-approved hashes). The setup either makes no delegatecall
    ///      (to == address(0), data == "") or makes Safe 1.5.0's own SafeToL2Setup call,
    ///      which is a no-op on mainnet. The payment is always zero. Pinning the nonce to the
    ///      reviewed value means every transaction the Safe has executed was checked by hand
    ///      (published as sweepSafe.testTx); any further one fails this check until reviewed.
    function requireSweepSafe(Inputs memory inputs) internal view {
        address safe = inputs.sweepSafe;
        SafeRelease memory release = sweepSafeRelease(safe.codehash);
        (address singleton, address handler) = requireSafeCode(safe, release);
        requireSafeConfig(safe, inputs.sweepOwners, inputs.sweepThreshold);
        require(ISafe(safe).nonce() == inputs.sweepNonce, "sweep Safe: nonce differs from the reviewed nonce");

        address setupTo;
        bytes memory setupData;
        if (inputs.sweepSetupToL2) {
            require(release.factory == SAFE_150_FACTORY, "sweep Safe: setupToL2 needs a Safe 1.5.0 proxy");
            require(
                SAFE_150_TO_L2_SETUP.codehash == SAFE_150_TO_L2_SETUP_CODEHASH,
                "sweep Safe: SafeToL2Setup code is not canonical"
            );
            setupTo = SAFE_150_TO_L2_SETUP;
            setupData = abi.encodeWithSelector(SETUP_TO_L2_SELECTOR, release.singletonL2);
        }
        bytes memory initializer = abi.encodeCall(
            ISafeSetup.setup,
            (
                inputs.sweepOwners,
                inputs.sweepThreshold,
                setupTo,
                setupData,
                handler,
                address(0),
                0,
                inputs.sweepPaymentReceiver
            )
        );
        bytes memory deploymentData =
            abi.encodePacked(ISafeProxyFactory(release.factory).proxyCreationCode(), uint256(uint160(singleton)));
        bytes32 salt = inputs.sweepChainSpecific
            ? keccak256(abi.encodePacked(keccak256(initializer), inputs.sweepSaltNonce, CHAIN_ID))
            : keccak256(abi.encodePacked(keccak256(initializer), inputs.sweepSaltNonce));
        address expected = vm.computeCreate2Address(salt, keccak256(deploymentData), release.factory);
        require(safe == expected, "sweep Safe: not created cleanly by canonical factory");
    }

    function requireTreasurySafe(uint256 fundingTarget) internal view {
        require(TREASURY_SAFE.codehash == TREASURY_PROXY_CODEHASH, "treasury Safe: proxy code changed");
        requireSafeCode(TREASURY_SAFE, safe130());
        requireSafeConfig(TREASURY_SAFE, treasuryOwners(), TREASURY_THRESHOLD);
        require(TREASURY_SAFE.balance >= fundingTarget, "treasury Safe: balance below fundingTarget");
    }

    /// @dev Must run before any call into the Safe. A proxy delegates every call to the
    ///      singleton named in slot 0, so only a raw storage read can vouch for slot 0.
    function requireSafeCode(address safe, SafeRelease memory release)
        internal
        view
        returns (address singleton, address handler)
    {
        singleton = _slotAddress(safe, SAFE_SINGLETON_SLOT);
        require(singleton == release.singleton || singleton == release.singletonL2, "Safe: singleton is not canonical");
        handler = _slotAddress(safe, SAFE_FALLBACK_HANDLER_SLOT);
        require(handler == address(0) || handler == release.fallbackHandler, "Safe: fallback handler is not canonical");
    }

    function requireSafeConfig(address safe, address[] memory owners, uint256 threshold) internal view {
        ISafe s = ISafe(safe);
        require(s.getOwners().length == owners.length, "Safe: owner count differs");
        for (uint256 i; i < owners.length; ++i) {
            require(s.isOwner(owners[i]), "Safe: expected owner missing");
        }
        require(s.getThreshold() == threshold, "Safe: threshold differs");
        (address[] memory modules, address next) = s.getModulesPaginated(SAFE_SENTINEL, 10);
        require(modules.length == 0 && next == SAFE_SENTINEL, "Safe: modules are enabled");
        require(vm.load(safe, SAFE_GUARD_SLOT) == bytes32(0), "Safe: a guard is set");
        require(vm.load(safe, SAFE_MODULE_GUARD_SLOT) == bytes32(0), "Safe: a module guard is set");
    }

    // ------------------------------------------------------------------
    // The plan
    // ------------------------------------------------------------------

    /// @notice Derives every part from the inputs and the chain, without changing the chain.
    /// @dev Parts are derived in dependency order. A part that is absent is created through
    ///      the factory inside a snapshot, so later parts can reference it and its gas is
    ///      measured. Each codehash comes from a separate local CREATE of the same
    ///      initcode, the "local compile" that deploy and verify compare against.
    function plan(Inputs memory inputs) internal returns (Plan memory p) {
        p.salt = keccak256(bytes(inputs.saltPreimage));
        uint256 snapshot = vm.snapshotState();
        for (uint256 i; i < PARTS; ++i) {
            bytes memory initcode = initcodeOf(Part(i), inputs, p);
            address at = vm.computeCreate2Address(p.salt, keccak256(initcode), FACTORY);
            p.initcode[i] = initcode;
            p.at[i] = at;
            p.present[i] = at.code.length != 0;
            if (!p.present[i]) p.txGas[i] = _simulateCreate(p.salt, initcode, at);
            p.codehash[i] = _localCreate(initcode).codehash;
        }
        vm.revertToStateAndDelete(snapshot);
    }

    function initcodeOf(Part part, Inputs memory inputs, Plan memory p) internal view returns (bytes memory) {
        if (part == Part.Chunk0) {
            return pointerInitcode(vm.readFileBinary("deployment-data/v2/packed_descriptor_chunk_0.bin"));
        }
        if (part == Part.Chunk1) {
            return pointerInitcode(vm.readFileBinary("deployment-data/v2/packed_descriptor_chunk_1.bin"));
        }
        if (part == Part.Chunk2) {
            return pointerInitcode(vm.readFileBinary("deployment-data/v2/packed_descriptor_chunk_2.bin"));
        }
        if (part == Part.Art) return pointerInitcode(vm.readFileBinary("deployment-data/v2/direct_art.bin"));
        return abi.encodePacked(creationCodeOf(part), constructorArgs(part, inputs, p));
    }

    function creationCodeOf(Part part) internal pure returns (bytes memory) {
        if (part == Part.Descriptor) return type(PackedDescriptorV2).creationCode;
        if (part == Part.Renderer) return type(RendererV2).creationCode;
        if (part == Part.Distributor) return type(RewardsDistributor).creationCode;
        if (part == Part.Token) return type(ExpansionPunksOnchainV2).creationCode;
        revert("release: SSTORE2 pointers have no Solidity source");
    }

    function constructorArgs(Part part, Inputs memory inputs, Plan memory p) internal pure returns (bytes memory) {
        if (part == Part.Descriptor) {
            return abi.encode(p.at[uint256(Part.Chunk0)], p.at[uint256(Part.Chunk1)], p.at[uint256(Part.Chunk2)]);
        }
        if (part == Part.Renderer) return abi.encode(p.at[uint256(Part.Art)], p.at[uint256(Part.Descriptor)]);
        if (part == Part.Distributor) {
            return abi.encode(
                inputs.merkleRoot,
                inputs.participationTotal,
                inputs.sweepSafe,
                inputs.fundingTarget,
                TREASURY_SAFE,
                CHAIN_ID,
                LEGACY
            );
        }
        if (part == Part.Token) {
            return abi.encode(
                p.at[uint256(Part.Renderer)],
                LEGACY,
                p.at[uint256(Part.Distributor)],
                p.codehash[uint256(Part.Distributor)]
            );
        }
        revert("release: SSTORE2 pointers have no constructor");
    }

    /// @dev solady SSTORE2 creation code: runtime is `0x00 || data`, so it cannot be called.
    function pointerInitcode(bytes memory data) internal pure returns (bytes memory) {
        return abi.encodePacked(hex"61", uint16(data.length + 1), hex"80600a3d393df300", data);
    }

    function factoryCalldata(Plan memory p, Part part) internal pure returns (bytes memory) {
        return abi.encodePacked(p.salt, p.initcode[uint256(part)]);
    }

    function initializeCalldata(Plan memory p) internal pure returns (bytes memory) {
        return
            abi.encodeCall(RewardsDistributor.initialize, (p.at[uint256(Part.Token)], p.codehash[uint256(Part.Token)]));
    }

    function name(Part part) internal pure returns (string memory) {
        string[PARTS] memory names = [
            "descriptor chunk 0",
            "descriptor chunk 1",
            "descriptor chunk 2",
            "PackedDescriptorV2",
            "art pointer",
            "RendererV2",
            "RewardsDistributor",
            "ExpansionPunksOnchainV2"
        ];
        return names[uint256(part)];
    }

    function sourceOf(Part part) internal pure returns (string memory) {
        if (part == Part.Descriptor) return "src/PackedDescriptorV2.sol:PackedDescriptorV2";
        if (part == Part.Renderer) return "src/RendererV2.sol:RendererV2";
        if (part == Part.Distributor) return "src/RewardsDistributor.sol:RewardsDistributor";
        if (part == Part.Token) return "src/ExpansionPunksOnchainV2.sol:ExpansionPunksOnchainV2";
        return "";
    }

    // ------------------------------------------------------------------
    // Internals
    // ------------------------------------------------------------------

    function _simulateCreate(bytes32 salt, bytes memory initcode, address expected) private returns (uint256) {
        bytes memory data = abi.encodePacked(salt, initcode);
        uint256 before = gasleft();
        (bool ok, bytes memory created) = FACTORY.call(data);
        uint256 executionGas = before - gasleft();
        require(ok && created.length == 20 && address(bytes20(created)) == expected, "release: factory create failed");
        return _transactionGas(data, executionGas);
    }

    function _localCreate(bytes memory initcode) private returns (address created) {
        assembly ("memory-safe") {
            created := create(0, add(initcode, 0x20), mload(initcode))
        }
        require(created != address(0), "release: local compile could not be created");
    }

    /// @dev Intrinsic plus calldata gas, with the EIP-7623 calldata floor.
    function _transactionGas(bytes memory data, uint256 executionGas) private pure returns (uint256) {
        uint256 zeros;
        for (uint256 i; i < data.length; ++i) {
            if (data[i] == 0) ++zeros;
        }
        uint256 tokens = zeros + 4 * (data.length - zeros);
        uint256 standard = 21_000 + 4 * tokens + executionGas;
        uint256 floor = 21_000 + 10 * tokens;
        return standard > floor ? standard : floor;
    }

    function _slotAddress(address account, bytes32 slot) private view returns (address) {
        uint256 raw = uint256(vm.load(account, slot));
        require(raw >> 160 == 0, "Safe: dirty storage slot");
        return address(uint160(raw));
    }
}
