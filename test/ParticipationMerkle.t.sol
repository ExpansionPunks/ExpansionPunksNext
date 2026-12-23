// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {Test} from "forge-std/Test.sol";
import {stdJson} from "forge-std/StdJson.sol";
import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";
import {RewardsDistributor} from "../src/RewardsDistributor.sol";

contract MerkleOldContractMock {}

contract MerkleConfiguredToken {
    address public immutable rewards;
    bytes32 public immutable rewardsCodehash;
    address public immutable oldContract;

    constructor(address _rewards, address _oldContract) {
        rewards = _rewards;
        rewardsCodehash = _rewards.codehash;
        oldContract = _oldContract;
    }
}
/// @notice Cross-checks that the off-chain Merkle tree (merkletreejs, leaf =
/// keccak256(abi.encodePacked(uint256 chainId, address, uint256)), sorted pairs)
/// verifies under OpenZeppelin `MerkleProof` exactly as the future
/// ParticipationReward claim contract will. Guards the leaf-encoding convention
/// end to end.

contract ParticipationMerkleTest is Test {
    using stdJson for string;

    string constant PATH = ".context/data/rewards/output/merkle.json";

    /// @dev Chain id that was baked into the tree at generation time (mainnet).
    ///      Must match the CHAIN_ID used when build-merkle.mjs generated merkle.json;
    ///      if the tree is regenerated for another chain, update this too.
    uint256 constant TREE_CHAIN_ID = 1;

    function _leaf(address account, uint256 amount) internal pure returns (bytes32) {
        return keccak256(abi.encodePacked(TREE_CHAIN_ID, account, amount));
    }

    function _verifyIndex(string memory json, bytes32 root, uint256 i) internal pure {
        string memory base = string.concat(".leaves[", vm.toString(i), "]");
        address account = json.readAddress(string.concat(base, ".address"));
        uint256 amount = json.readUint(string.concat(base, ".amountWei"));
        bytes32[] memory proof = json.readBytes32Array(string.concat(base, ".proof"));
        assertTrue(
            MerkleProof.verify(proof, root, _leaf(account, amount)), "proof failed to verify under OZ MerkleProof"
        );
    }

    function test_proofsVerifyUnderOZ() public view {
        string memory json = vm.readFile(PATH);
        bytes32 root = json.readBytes32(".root");
        uint256 count = json.readUint(".leafCount");
        assertGt(count, 0, "no leaves");

        // First, last, and a spread of interior leaves.
        _verifyIndex(json, root, 0);
        _verifyIndex(json, root, count - 1);
        for (uint256 i = 1; i < count - 1; i += (count / 7) + 1) {
            _verifyIndex(json, root, i);
        }
    }

    function test_tamperedLeafFails() public view {
        string memory json = vm.readFile(PATH);
        bytes32 root = json.readBytes32(".root");
        address account = json.readAddress(".leaves[0].address");
        uint256 amount = json.readUint(".leaves[0].amountWei");
        bytes32[] memory proof = json.readBytes32Array(".leaves[0].proof");
        // Wrong amount must NOT verify.
        assertFalse(
            MerkleProof.verify(proof, root, _leaf(account, amount + 1)), "tampered amount unexpectedly verified"
        );
    }

    /// @dev Deploy a RewardsDistributor funded from the real Merkle tree, initialize
    ///      it, and mark `account` as migrated so participation claims are gated open.
    ///      Returns the contract, the leaf-0 account, its allocation, and its proof.
    ///      Sets block.chainid to TREE_CHAIN_ID so the contract's leaf computation
    ///      matches the tree (which was generated with chainId = 1).
    function _deployAndPrime()
        private
        returns (RewardsDistributor rewards, address account, uint256 amount, bytes32[] memory proof)
    {
        string memory json = vm.readFile(PATH);
        bytes32 root = json.readBytes32(".root");
        account = json.readAddress(".leaves[0].address");
        amount = json.readUint(".leaves[0].amountWei");
        proof = json.readBytes32Array(".leaves[0].proof");

        uint256 participationTotal = json.readUint(".poolWei");
        assertEq(json.readUint(".chainId"), TREE_CHAIN_ID, "artifact chainId mismatch");
        vm.chainId(TREE_CHAIN_ID);

        MerkleOldContractMock oldContract = new MerkleOldContractMock();
        uint256 funding = participationTotal + 10_000 ether;
        rewards = new RewardsDistributor(
            root, participationTotal, makeAddr("sweep"), funding, address(this), TREE_CHAIN_ID, address(oldContract)
        );
        MerkleConfiguredToken tokenSim = new MerkleConfiguredToken(address(rewards), address(oldContract));
        vm.deal(address(this), funding);
        rewards.initialize{value: funding}(address(tokenSim), address(tokenSim).codehash);

        vm.prank(address(tokenSim));
        rewards.onMigrate(account, 1);
    }

    /// @notice End-to-end: the real tree's root + a real proof claim successfully
    ///         through the actual RewardsDistributor contract.
    function test_realLeafClaimsThroughContract() public {
        (RewardsDistributor rewards, address account, uint256 amount, bytes32[] memory proof) = _deployAndPrime();

        uint256 before = account.balance;
        vm.prank(account);
        rewards.claimParticipation(amount, proof, account);
        assertEq(account.balance - before, amount, "real-data claim payout mismatch");
    }

    /// @notice F101: payout is redirected to an alternate recipient while eligibility
    ///         stays bound to msg.sender (the Merkle leaf).
    function test_claimParticipation_redirectsToAlternateRecipient() public {
        (RewardsDistributor rewards, address account, uint256 amount, bytes32[] memory proof) = _deployAndPrime();

        address sink = makeAddr("sink");
        vm.prank(account);
        rewards.claimParticipation(amount, proof, sink);

        assertEq(sink.balance, amount, "payout must reach alternate recipient");
        assertTrue(rewards.participationClaimed(account), "eligibility flag must be on msg.sender");
    }

    /// @notice F101: zero address as recipient must revert with ZeroAddress.
    function test_claimParticipation_rejectsZeroRecipient() public {
        (RewardsDistributor rewards, address account, uint256 amount, bytes32[] memory proof) = _deployAndPrime();

        vm.prank(account);
        vm.expectRevert(RewardsDistributor.ZeroAddress.selector);
        rewards.claimParticipation(amount, proof, address(0));
    }
}
