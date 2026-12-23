// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {console} from "forge-std/Test.sol";
import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";

import {SafeExec} from "./SafeExec.sol";
import {DeployMainnet} from "../../script/DeployMainnet.s.sol";
import {VerifyMainnet} from "../../script/VerifyMainnet.s.sol";
import {MainnetRelease} from "../../script/lib/MainnetRelease.sol";
import {RewardsDistributor} from "../../src/RewardsDistributor.sol";
import {ExpansionPunksOnchainV2} from "../../src/ExpansionPunksOnchainV2.sol";

interface ISafeProxyFactory {
    function createProxyWithNonce(address singleton, bytes memory initializer, uint256 saltNonce)
        external
        returns (address proxy);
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

interface ISafeViews {
    function VERSION() external view returns (string memory);
    function getStorageAt(uint256 offset, uint256 length) external view returns (bytes memory);
    function getOwners() external view returns (address[] memory);
    function getThreshold() external view returns (uint256);
}

/// @dev A singleton that tells every view call what a verifier hopes to hear: it claims a
///      canonical singleton in slot 0 and reports the expected owners, threshold, no
///      modules and no guard. Behind a canonical proxy it runs by delegatecall, so it
///      reads its answers from its own address with a plain call.
contract FakeSafeSingleton {
    FakeSafeSingleton private immutable self;
    address private claimed;
    address[] private owners;
    uint256 private threshold;

    constructor(address claimed_, address[] memory owners_, uint256 threshold_) {
        self = this;
        claimed = claimed_;
        owners = owners_;
        threshold = threshold_;
    }

    function answers() external view returns (address, address[] memory, uint256) {
        return (claimed, owners, threshold);
    }

    function getStorageAt(uint256 offset, uint256) external view returns (bytes memory) {
        (address claimed_,,) = self.answers();
        return abi.encode(offset == 0 ? claimed_ : address(0));
    }

    function getOwners() external view returns (address[] memory owners_) {
        (, owners_,) = self.answers();
    }

    function isOwner(address owner) external view returns (bool) {
        (, address[] memory owners_,) = self.answers();
        for (uint256 i; i < owners_.length; ++i) {
            if (owners_[i] == owner) return true;
        }
        return false;
    }

    function getThreshold() external view returns (uint256 threshold_) {
        (,, threshold_) = self.answers();
    }

    function getModulesPaginated(address, uint256) external pure returns (address[] memory, address) {
        return (new address[](0), address(0x1));
    }
}

/// @dev Returns `runtime` as its code after writing one storage slot, the way a
///      counterfeit deployment would pre-seed state behind a byte-identical runtime.
contract SeededCopy {
    constructor(bytes memory runtime, bytes32 slot, uint256 value) {
        assembly {
            sstore(slot, value)
            return(add(runtime, 0x20), mload(runtime))
        }
    }
}

contract SetupBackdoor {
    function plantUnlinkedModule(address attacker) external {
        bytes32 slot = keccak256(abi.encode(attacker, uint256(1)));
        assembly {
            sstore(slot, 1)
        }
    }
}

/// @notice The production deploy path end to end on a mainnet fork: DeployMainnet,
///         VerifyMainnet, then INIT-01 through the real treasury Safe.
contract MainnetReleaseForkTest is SafeExec {
    /// @dev Mainnet entries of safe-global/safe-deployments, transcribed independently of
    ///      MainnetRelease. The codehashes are the registry's, and the tests compare them
    ///      with the chain.
    address internal constant SAFE_PROXY_FACTORY_130 = 0xa6B71E26C5e0845f74c812102Ca7114b6a896AB2;
    address internal constant SAFE_SINGLETON_130 = 0xd9Db270c1B5E3Bd161E8c8503c55cEABeE709552;
    address internal constant SAFE_SINGLETON_L2_130 = 0x3E5c63644E683549055b9Be8653de26E0B4CD36E;
    address internal constant SAFE_FALLBACK_130 = 0xf48f2B2d2a534e402487b3ee7C18c33Aec0Fe5e4;
    address internal constant SAFE_PROXY_FACTORY_141 = 0x4e1DCf7AD4e460CfD30791CCC4F9c8a4f820ec67;
    address internal constant SAFE_SINGLETON_141 = 0x41675C099F32341bf84BFc5382aF534df5C7461a;
    address internal constant SAFE_SINGLETON_L2_141 = 0x29fcB43b46531BcA003ddC8FCB67FFE91900C762;
    address internal constant SAFE_FALLBACK_141 = 0xfd0732Dc9E303f09fCEf3a7388Ad10A83459Ec99;
    address internal constant SAFE_PROXY_FACTORY_150 = 0x14F2982D601c9458F93bd70B218933A6f8165e7b;
    address internal constant SAFE_SINGLETON_150 = 0xFf51A5898e281Db6DfC7855790607438dF2ca44b;
    address internal constant SAFE_SINGLETON_L2_150 = 0xEdd160fEBBD92E350D4D398fb636302fccd67C7e;
    address internal constant SAFE_FALLBACK_150 = 0x3EfCBb83A4A7AfcB4F68D501E2c2203a38be77f4;
    /// @dev The Safe wallet's referral marker, passed as setup()'s paymentReceiver with zero payment.
    address internal constant SAFE_MARKER = 0x5afe7A11E7000000000000000000000000000000;
    bytes32 internal constant FALLBACK_HANDLER_SLOT = keccak256("fallback_manager.handler.address");

    /// @dev Safe Allowance Module 0.1.0, enabled on the treasury since 2022. Step c2 of
    ///      the Safe inventory disables it; the verifier refuses INIT-01 until then.
    address internal constant ALLOWANCE_MODULE = 0xCFbFaC74C26F8647cBDb8c5caf80BB5b32E43134;

    uint256 internal constant TOKEN = uint256(MainnetRelease.Part.Token);
    uint256 internal constant DISTRIBUTOR = uint256(MainnetRelease.Part.Distributor);

    DeployMainnet internal deployScript;
    VerifyMainnet internal verifyScript;
    MainnetRelease.Inputs internal inputs;

    function setUp() public {
        _forkMainnetAt(RELEASE_FORK_BLOCK);
        deployScript = new DeployMainnet();
        verifyScript = new VerifyMainnet();

        address[] memory owners = _sweepOwners();
        inputs.saltPreimage = "expansion-punks-onchain/fork-rehearsal";
        inputs.merkleRoot = _merkleRoot();
        inputs.participationTotal = PARTICIPATION_TOTAL_WEI;
        inputs.fundingTarget = FUNDING_TARGET_WEI;
        inputs.sweepSafe = _standInSafe(owners, 2, 0);
        inputs.sweepOwners = owners;
        inputs.sweepThreshold = 2;
    }

    function test_deployVerifyAndInit01EndToEnd() public {
        uint256 nonceBefore = vm.getNonce(MainnetRelease.DEPLOYER);
        MainnetRelease.Plan memory p = deployScript.deploy(inputs);
        assertEq(vm.getNonce(MainnetRelease.DEPLOYER), nonceBefore + 8, "one deployer transaction per part");
        for (uint256 i; i < MainnetRelease.PARTS; ++i) {
            console.log(MainnetRelease.name(MainnetRelease.Part(i)), p.at[i], p.txGas[i]);
        }

        _fundTreasury();
        uint256 safeNonce = _safe().nonce();
        VerifyMainnet.Envelope memory e = verifyScript.verify(inputs);

        assertEq(e.to, p.at[DISTRIBUTOR]);
        assertEq(e.value, FUNDING_TARGET_WEI);
        assertEq(e.data, abi.encodeCall(RewardsDistributor.initialize, (p.at[TOKEN], p.at[TOKEN].codehash)));
        assertEq(_safe().nonce(), safeNonce, "verification executed nothing on chain");
        assertEq(RewardsDistributor(payable(e.to)).token(), address(0), "verification left the distributor untouched");

        assertEq(
            _safeTxHash(e.to, e.value, e.data, safeNonce), e.safeTxHash, "the hash signers compare is the Safe's own"
        );
        assertTrue(_execFromSafe(e.to, e.value, e.data), "INIT-01 executes through the treasury Safe");

        RewardsDistributor rewards = RewardsDistributor(payable(e.to));
        ExpansionPunksOnchainV2 token = ExpansionPunksOnchainV2(p.at[TOKEN]);
        assertEq(rewards.token(), address(token));
        assertEq(rewards.basePerPunk(), (FUNDING_TARGET_WEI - PARTICIPATION_TOTAL_WEI) / 10_000);

        address holder = IERC721(LEGACY).ownerOf(10_001);
        vm.startPrank(holder);
        IERC721(LEGACY).setApprovalForAll(address(token), true);
        token.migrate(10_001);
        vm.stopPrank();
        assertEq(token.ownerOf(10_001), holder, "migration is open after INIT-01");

        vm.expectRevert("verify: distributor is already initialized");
        verifyScript.verify(inputs);
    }

    function test_rerunSkipsFrontRunPartsAndResumesAPartialDeploy() public {
        MainnetRelease.Plan memory planned = MainnetRelease.plan(inputs);
        address frontRunner = makeAddr("front-runner");
        uint256[4] memory occupied = [
            uint256(MainnetRelease.Part.Chunk0),
            uint256(MainnetRelease.Part.Chunk1),
            uint256(MainnetRelease.Part.Chunk2),
            DISTRIBUTOR
        ];
        for (uint256 k; k < occupied.length; ++k) {
            vm.prank(frontRunner);
            (bool ok,) =
                MainnetRelease.FACTORY.call(MainnetRelease.factoryCalldata(planned, MainnetRelease.Part(occupied[k])));
            assertTrue(ok, "an earlier partial run or a front-runner created this part");
        }

        uint256 nonceBefore = vm.getNonce(MainnetRelease.DEPLOYER);
        MainnetRelease.Plan memory p = deployScript.deploy(inputs);
        assertEq(vm.getNonce(MainnetRelease.DEPLOYER), nonceBefore + 4, "occupied parts are not resent");
        for (uint256 k; k < occupied.length; ++k) {
            assertTrue(p.present[occupied[k]], "front-run part recognised as deployed");
        }

        uint256 nonceAfterFirst = vm.getNonce(MainnetRelease.DEPLOYER);
        deployScript.deploy(inputs);
        assertEq(vm.getNonce(MainnetRelease.DEPLOYER), nonceAfterFirst, "a complete deploy reruns as a no-op");

        _fundTreasury();
        verifyScript.verify(inputs);
    }

    function test_prefundedPredictedDistributorStillDeploysAndInitializes() public {
        MainnetRelease.Plan memory planned = MainnetRelease.plan(inputs);
        address predicted = planned.at[DISTRIBUTOR];
        vm.deal(predicted, 1 ether);

        deployScript.deploy(inputs);
        _fundTreasury();
        VerifyMainnet.Envelope memory e = verifyScript.verify(inputs);
        assertTrue(_execFromSafe(e.to, e.value, e.data));

        RewardsDistributor rewards = RewardsDistributor(payable(predicted));
        assertEq(predicted.balance, FUNDING_TARGET_WEI + 1 ether, "forced ETH stays as surplus");
        assertEq(rewards.basePerPunk(), (FUNDING_TARGET_WEI - PARTICIPATION_TOTAL_WEI) / 10_000, "economics ignore it");
    }

    /// @dev A copy with the canonical runtime passes every codehash and getter check the
    ///      distributor makes, and it can forge NFT ownership. Only its address gives it
    ///      away, and the verifier derives that address instead of accepting one.
    function test_seededTokenCopyAtAnotherAddressIsNotWhatSignersApprove() public {
        MainnetRelease.Plan memory p = deployScript.deploy(inputs);
        _fundTreasury();
        VerifyMainnet.Envelope memory e = verifyScript.verify(inputs);

        address attacker = makeAddr("attacker");
        address canonical = p.at[TOKEN];
        bytes32 ownersSlot = keccak256(abi.encode(uint256(19_999), uint256(2)));
        address copy = address(new SeededCopy(canonical.code, ownersSlot, uint256(uint160(attacker))));

        assertEq(copy.codehash, canonical.codehash, "byte-identical runtime");
        assertEq(ExpansionPunksOnchainV2(copy).ownerOf(19_999), attacker, "the copy forges ownership");
        assertTrue(copy != canonical);

        bytes memory counterfeit = abi.encodeCall(RewardsDistributor.initialize, (copy, copy.codehash));
        assertTrue(
            _safeTxHash(e.to, e.value, counterfeit, e.nonce) != e.safeTxHash,
            "a proposal naming the copy never matches the verified hash"
        );

        uint256 snapshot = vm.snapshotState();
        assertTrue(_execFromSafe(e.to, e.value, counterfeit), "the distributor alone would accept the copy");
        vm.revertToState(snapshot);
    }

    function test_terminalSweepPaysIntoTheSweepSafeProxy() public {
        deployScript.deploy(inputs);
        _fundTreasury();
        VerifyMainnet.Envelope memory e = verifyScript.verify(inputs);
        assertTrue(_execFromSafe(e.to, e.value, e.data));

        RewardsDistributor rewards = RewardsDistributor(payable(e.to));
        vm.warp(rewards.start() + rewards.LATCH_WINDOW());
        uint256 residue = e.to.balance;
        uint256 before = inputs.sweepSafe.balance;
        rewards.sweep();

        assertTrue(rewards.swept());
        assertEq(e.to.balance, 0);
        assertEq(inputs.sweepSafe.balance, before + residue, "the 2-of-3 Safe received the residue");
    }

    function test_deployRefusesWithoutTheConfiguredSweepSafe() public {
        MainnetRelease.Inputs memory bad = inputs;

        bad.sweepSafe = makeAddr("plain EOA");
        vm.expectRevert("sweep Safe: not a canonical Safe proxy");
        deployScript.deploy(bad);

        bad.sweepSafe = _standInSafe(inputs.sweepOwners, 1, 1);
        vm.expectRevert("Safe: threshold differs");
        deployScript.deploy(bad);

        address[] memory others = _sweepOwners();
        others[2] = makeAddr("someone else");
        bad.sweepSafe = _standInSafe(others, 2, 2);
        vm.expectRevert("Safe: expected owner missing");
        deployScript.deploy(bad);
    }

    function test_deployRefusesWhenTheDeployerCannotPayAndSendsNothing() public {
        vm.deal(MainnetRelease.DEPLOYER, 0);
        uint256 nonceBefore = vm.getNonce(MainnetRelease.DEPLOYER);
        vm.expectRevert("deploy: deployer balance below estimated cost");
        deployScript.deploy(inputs);
        assertEq(vm.getNonce(MainnetRelease.DEPLOYER), nonceBefore);
    }

    function test_verifyRefusesWhileTheTreasuryHasAModuleEnabled() public {
        deployScript.deploy(inputs);
        vm.deal(TREASURY_SAFE, TREASURY_SAFE.balance + FUNDING_TARGET_WEI);
        vm.expectRevert("Safe: modules are enabled");
        verifyScript.verify(inputs);
    }

    function test_verifyRefusesWhileTheTreasuryCannotFundTheTarget() public {
        deployScript.deploy(inputs);
        _disableAllowanceModule();
        assertLt(TREASURY_SAFE.balance, FUNDING_TARGET_WEI, "pre-consolidation treasury holds less than the target");
        vm.expectRevert("treasury Safe: balance below fundingTarget");
        verifyScript.verify(inputs);
    }

    function test_verifyRefusesAPartialSystem() public {
        MainnetRelease.Plan memory planned = MainnetRelease.plan(inputs);
        (bool ok,) =
            MainnetRelease.FACTORY.call(MainnetRelease.factoryCalldata(planned, MainnetRelease.Part.Distributor));
        assertTrue(ok);
        _fundTreasury();
        vm.expectRevert("verify: not deployed: descriptor chunk 0");
        verifyScript.verify(inputs);
    }

    function test_sweepSafeOfEveryCanonicalReleasePasses() public {
        _requireAccepted(
            SAFE_PROXY_FACTORY_130,
            SAFE_SINGLETON_130,
            0xbba688fbdb21ad2bb58bc320638b43d94e7d100f6f3ebaab0a4e4de6304b1c2e,
            SAFE_FALLBACK_130,
            "1.3.0"
        );
        _requireAccepted(
            SAFE_PROXY_FACTORY_130,
            SAFE_SINGLETON_L2_130,
            0x21842597390c4c6e3c1239e434a682b054bd9548eee5e9b1d6a4482731023c0f,
            SAFE_FALLBACK_130,
            "1.3.0"
        );
        _requireAccepted(
            SAFE_PROXY_FACTORY_141,
            SAFE_SINGLETON_141,
            0x1fe2df852ba3299d6534ef416eefa406e56ced995bca886ab7a553e6d0c5e1c4,
            address(0),
            "1.4.1"
        );
        _requireAccepted(
            SAFE_PROXY_FACTORY_141,
            SAFE_SINGLETON_L2_141,
            0xb1f926978a0f44a2c0ec8fe822418ae969bd8c3f18d61e5103100339894f81ff,
            SAFE_FALLBACK_141,
            "1.4.1"
        );
        _requireAccepted(
            SAFE_PROXY_FACTORY_150,
            SAFE_SINGLETON_150,
            0xdda019cbd7c867a533a2a86e5c53434fdc50b13122b5a5ddb4a8df61b31c20f2,
            SAFE_FALLBACK_150,
            "1.5.0"
        );
        _requireAccepted(
            SAFE_PROXY_FACTORY_150,
            SAFE_SINGLETON_L2_150,
            0x180193227186ccb85316c94db1f0d156ed932b14712cfaac78901899178572dc,
            SAFE_FALLBACK_150,
            "1.5.0"
        );
        assertEq(SAFE_FALLBACK_130.codehash, 0x03e69f7ce809e81687c69b19a7d7cca45b6d551ffdec73d9bb87178476de1abf);
        assertEq(SAFE_FALLBACK_141.codehash, 0x7c6007a5d711cea8dfd5d91f5940ec29c7f200fe511eb1fc1397b367af3c42f9);
        assertEq(SAFE_FALLBACK_150.codehash, 0x3c6a85bcf7b563daa624b884b4e9a1b9fa5371edde7be945d998071a48f28bbc);
    }

    function test_sweepSafeBehindACanonicalProxyOverAFakeSingletonIsRefused() public {
        FakeSafeSingleton fake = new FakeSafeSingleton(SAFE_SINGLETON_141, inputs.sweepOwners, 2);
        address proxy = ISafeProxyFactory(SAFE_PROXY_FACTORY_141).createProxyWithNonce(address(fake), "", 7);

        assertEq(proxy.codehash, inputs.sweepSafe.codehash, "the canonical 1.4.1 proxy runtime");
        assertEq(_slot(proxy, 0), address(fake), "slot 0 names the fake");
        ISafeViews views = ISafeViews(proxy);
        assertEq(abi.decode(views.getStorageAt(0, 1), (address)), SAFE_SINGLETON_141, "it claims the real singleton");
        assertEq(views.getThreshold(), 2);
        assertEq(views.getOwners(), inputs.sweepOwners);

        MainnetRelease.Inputs memory bad = inputs;
        bad.sweepSafe = proxy;
        vm.expectRevert("Safe: singleton is not canonical");
        deployScript.deploy(bad);
    }

    function test_sweepSafeWithAnotherFallbackHandlerIsRefused() public {
        MainnetRelease.Inputs memory bad = inputs;

        bad.sweepSafe = _safe(SAFE_PROXY_FACTORY_141, SAFE_SINGLETON_141, SAFE_FALLBACK_130, inputs.sweepOwners, 2, 11);
        vm.expectRevert("Safe: fallback handler is not canonical");
        deployScript.deploy(bad);

        bad.sweepSafe =
            _safe(SAFE_PROXY_FACTORY_141, SAFE_SINGLETON_141, makeAddr("signature oracle"), inputs.sweepOwners, 2, 12);
        bad.sweepSaltNonce = 12;
        vm.expectRevert("Safe: fallback handler is not canonical");
        deployScript.deploy(bad);
    }

    function test_sweepSafeWithSetupDelegatecallBackdoorOrNonZeroNonceIsRefused() public {
        // 1. Setup delegatecall writing an unlinked module in slot 1 (modules[attacker] = address(1))
        SetupBackdoor backdoor = new SetupBackdoor();
        address attacker = makeAddr("unlinked module");
        bytes memory setup = abi.encodeCall(
            ISafeSetup.setup,
            (
                inputs.sweepOwners,
                2,
                address(backdoor),
                abi.encodeCall(SetupBackdoor.plantUnlinkedModule, (attacker)),
                SAFE_FALLBACK_141,
                address(0),
                0,
                address(0)
            )
        );
        address backdoored =
            ISafeProxyFactory(SAFE_PROXY_FACTORY_141).createProxyWithNonce(SAFE_SINGLETON_141, setup, 77);
        MainnetRelease.Inputs memory bad = inputs;
        bad.sweepSafe = backdoored;
        bad.sweepSaltNonce = 77;
        vm.expectRevert("sweep Safe: not created cleanly by canonical factory");
        this.requireSweepSafe(bad);

        // 2. Clean factory Safe with nonce > 0 is refused
        bad = inputs;
        vm.store(bad.sweepSafe, bytes32(uint256(5)), bytes32(uint256(1)));
        vm.expectRevert("sweep Safe: nonce differs from the reviewed nonce");
        this.requireSweepSafe(bad);

        // 3. Safe 1.5.0 module guard slot non-zero is refused
        bad = inputs;
        vm.store(bad.sweepSafe, keccak256("module_manager.module_guard.address"), bytes32(uint256(uint160(attacker))));
        vm.expectRevert("Safe: a module guard is set");
        this.requireSweepSafe(bad);
    }

    function test_verifyRefusesATreasuryWithAnotherFallbackHandlerOrSingleton() public {
        deployScript.deploy(inputs);
        _fundTreasury();
        assertEq(_slot(TREASURY_SAFE, FALLBACK_HANDLER_SLOT), SAFE_FALLBACK_130, "the treasury runs the 1.3.0 handler");
        verifyScript.verify(inputs);

        uint256 snapshot = vm.snapshotState();
        bytes memory setHandler = abi.encodeWithSignature("setFallbackHandler(address)", makeAddr("signature oracle"));
        assertTrue(_execFromSafe(TREASURY_SAFE, 0, setHandler));
        vm.expectRevert("Safe: fallback handler is not canonical");
        verifyScript.verify(inputs);
        vm.revertToState(snapshot);

        FakeSafeSingleton fake = new FakeSafeSingleton(SAFE_SINGLETON_130, MainnetRelease.treasuryOwners(), 3);
        vm.store(TREASURY_SAFE, 0, bytes32(uint256(uint160(address(fake)))));
        vm.expectRevert("Safe: singleton is not canonical");
        verifyScript.verify(inputs);
    }

    /// @dev The Safe wallet's default creation: Safe 1.5.0 with SafeToL2Setup as the setup target,
    ///      and its referral marker as the (inert, zero-payment) payment receiver.
    function test_sweepSafeCreatedThroughTheSafeToL2SetupHelperPassesOnlyAsDeclared() public {
        bytes memory toL2 = abi.encodeWithSelector(MainnetRelease.SETUP_TO_L2_SELECTOR, SAFE_SINGLETON_L2_150);
        bytes memory setup = abi.encodeCall(
            ISafeSetup.setup,
            (inputs.sweepOwners, 2, MainnetRelease.SAFE_150_TO_L2_SETUP, toL2, SAFE_FALLBACK_150, address(0), 0, SAFE_MARKER)
        );
        address helped = ISafeProxyFactory(SAFE_PROXY_FACTORY_150).createProxyWithNonce(SAFE_SINGLETON_150, setup, 88);
        assertEq(_slot(helped, bytes32(0)), SAFE_SINGLETON_150, "setupToL2 is a no-op on mainnet");
        this.requireSweepSafe(_toL2Candidate(helped, 88));

        MainnetRelease.Inputs memory bad = _toL2Candidate(helped, 88);
        bad.sweepSetupToL2 = false;
        vm.expectRevert("sweep Safe: not created cleanly by canonical factory");
        this.requireSweepSafe(bad);

        bad = _toL2Candidate(helped, 88);
        bad.sweepPaymentReceiver = address(0);
        vm.expectRevert("sweep Safe: not created cleanly by canonical factory");
        this.requireSweepSafe(bad);

        // A 1.4.1 proxy cannot claim the 1.5.0 helper.
        address older = _safe(SAFE_PROXY_FACTORY_141, SAFE_SINGLETON_141, SAFE_FALLBACK_141, inputs.sweepOwners, 2, 89);
        vm.expectRevert("sweep Safe: setupToL2 needs a Safe 1.5.0 proxy");
        this.requireSweepSafe(_toL2Candidate(older, 89));

        // Any later Safe transaction needs a fresh review.
        bad = _toL2Candidate(helped, 88);
        bad.sweepNonce = 1;
        vm.expectRevert("sweep Safe: nonce differs from the reviewed nonce");
        this.requireSweepSafe(bad);
    }

    /// @dev A fresh copy each call: assigning one memory struct to another only copies the reference.
    function _toL2Candidate(address safe, uint256 saltNonce) private view returns (MainnetRelease.Inputs memory c) {
        c = inputs;
        c.sweepSafe = safe;
        c.sweepSaltNonce = saltNonce;
        c.sweepSetupToL2 = true;
        c.sweepPaymentReceiver = SAFE_MARKER;
    }

    function requireSweepSafe(MainnetRelease.Inputs memory candidate) external view {
        MainnetRelease.requireSweepSafe(candidate);
    }

    function _requireAccepted(
        address factory,
        address singleton,
        bytes32 singletonCodehash,
        address handler,
        string memory version
    ) private {
        assertEq(singleton.codehash, singletonCodehash, "registry singleton code");
        MainnetRelease.Inputs memory candidate = inputs;
        uint256 saltNonce = uint256(singletonCodehash);
        candidate.sweepSafe = _safe(factory, singleton, handler, inputs.sweepOwners, 2, saltNonce);
        candidate.sweepSaltNonce = saltNonce;
        assertEq(ISafeViews(candidate.sweepSafe).VERSION(), version);
        this.requireSweepSafe(candidate);
    }

    function _slot(address account, bytes32 slot) private view returns (address) {
        return address(uint160(uint256(vm.load(account, slot))));
    }

    function _safeTxHash(address to, uint256 value, bytes memory data, uint256 nonce) private view returns (bytes32) {
        return _safe().getTransactionHash(to, value, data, 0, 0, 0, 0, address(0), address(0), nonce);
    }

    function _fundTreasury() private {
        _disableAllowanceModule();
        vm.deal(TREASURY_SAFE, TREASURY_SAFE.balance + FUNDING_TARGET_WEI);
    }

    function _disableAllowanceModule() private {
        bytes memory disable = abi.encodeWithSignature("disableModule(address,address)", address(0x1), ALLOWANCE_MODULE);
        assertTrue(_execFromSafe(TREASURY_SAFE, 0, disable), "c2: disable the Allowance Module");
    }

    function _sweepOwners() private returns (address[] memory owners) {
        owners = new address[](3);
        owners[0] = makeAddr("hardware wallet 1");
        owners[1] = makeAddr("hardware wallet 2");
        owners[2] = makeAddr("hardware wallet 3");
    }

    function _standInSafe(address[] memory owners, uint256 threshold, uint256 saltNonce) private returns (address) {
        return _safe(SAFE_PROXY_FACTORY_141, SAFE_SINGLETON_141, SAFE_FALLBACK_141, owners, threshold, saltNonce);
    }

    function _safe(
        address factory,
        address singleton,
        address handler,
        address[] memory owners,
        uint256 threshold,
        uint256 saltNonce
    ) private returns (address) {
        bytes memory setup =
            abi.encodeCall(ISafeSetup.setup, (owners, threshold, address(0), "", handler, address(0), 0, address(0)));
        return ISafeProxyFactory(factory).createProxyWithNonce(singleton, setup, saltNonce);
    }
}
