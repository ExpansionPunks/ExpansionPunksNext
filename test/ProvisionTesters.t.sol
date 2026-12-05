// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {Test} from "forge-std/Test.sol";
import {MockExpansionPunks} from "./mocks/MockExpansionPunks.sol";
import {ProvisionTesters} from "../script/ProvisionTesters.s.sol";

contract ProvisionTestersTest is Test {
    function test_airdropOne_mintsAndIsIdempotent() public {
        MockExpansionPunks mock = new MockExpansionPunks();
        ProvisionTesters prov = new ProvisionTesters();
        address tester = makeAddr("tester");
        uint256[] memory ids = new uint256[](2);
        ids[0] = 10000;
        ids[1] = 10001;

        prov.airdropOne(mock, tester, ids);
        assertEq(mock.ownerOf(10000), tester);
        assertEq(mock.ownerOf(10001), tester);

        // Idempotent: a second run with an overlapping set must not revert.
        uint256[] memory ids2 = new uint256[](2);
        ids2[0] = 10001; // already owned
        ids2[1] = 15000; // new
        prov.airdropOne(mock, tester, ids2);
        assertEq(mock.ownerOf(15000), tester);
    }
}
