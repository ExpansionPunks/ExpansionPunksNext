// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {Test} from "forge-std/Test.sol";
import {stdJson} from "forge-std/StdJson.sol";
import {RewardsDistributor} from "../src/RewardsDistributor.sol";

contract TestnetTreeOldMock {}

contract TestnetTreeTokenMock {
    address public immutable rewards;
    bytes32 public immutable rewardsCodehash;
    address public immutable oldContract;

    constructor(address _rewards, address _oldContract) {
        rewards = _rewards;
        rewardsCodehash = _rewards.codehash;
        oldContract = _oldContract;
    }
}

contract TestnetTreeParityTest is Test {
    using stdJson for string;

    string constant PATH = ".context/data/rewards/output/testnet/merkle.json";
    uint256 constant TREE_CHAIN_ID = 11155111;

    function test_nodeBuiltTestnetProofClaimsThroughContract() public {
        string memory json = vm.readFile(PATH);
        bytes32 root = json.readBytes32(".root");
        address account = json.readAddress(".leaves[0].address");
        uint256 amount = json.readUint(".leaves[0].amountWei");
        bytes32[] memory proof = json.readBytes32Array(".leaves[0].proof");
        uint256 participationTotal = json.readUint(".poolWei");
        assertEq(json.readUint(".chainId"), TREE_CHAIN_ID, "artifact chainId mismatch");
        vm.chainId(TREE_CHAIN_ID);

        TestnetTreeOldMock oldContract = new TestnetTreeOldMock();
        uint256 funding = participationTotal + 10_000 ether;
        RewardsDistributor rewards = new RewardsDistributor(
            root, participationTotal, makeAddr("sweep"), funding, address(this), TREE_CHAIN_ID, address(oldContract)
        );
        TestnetTreeTokenMock tokenSim = new TestnetTreeTokenMock(address(rewards), address(oldContract));
        vm.deal(address(this), funding);
        rewards.initialize{value: funding}(address(tokenSim), address(tokenSim).codehash);

        vm.prank(address(tokenSim));
        rewards.onMigrate(account, 1); // gate participation open

        uint256 before = account.balance;
        vm.prank(account);
        rewards.claimParticipation(amount, proof, account);
        assertEq(account.balance - before, amount, "node-built testnet proof failed to claim");
    }
}
