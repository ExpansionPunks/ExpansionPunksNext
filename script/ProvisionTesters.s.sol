// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {Script} from "forge-std/Script.sol";
import {stdJson} from "forge-std/StdJson.sol";
import {MockExpansionPunks} from "../test/mocks/MockExpansionPunks.sol";

/// @title Airdrop tester punks on the mock + optionally fund tester gas.
contract ProvisionTesters is Script {
    using stdJson for string;

    /// @dev Mint `ids` to `tester`, skipping any already minted (idempotent).
    function airdropOne(MockExpansionPunks mock, address tester, uint256[] memory ids) public {
        uint256[] memory todo = new uint256[](ids.length);
        uint256 n;
        for (uint256 i; i < ids.length; ++i) {
            // _exists is internal; probe via ownerOf which reverts on unminted.
            try mock.ownerOf(ids[i]) returns (address) {
                // already minted — skip
            } catch {
                todo[n++] = ids[i];
            }
        }
        if (n == 0) return;
        uint256[] memory batch = new uint256[](n);
        for (uint256 i; i < n; ++i) {
            batch[i] = todo[i];
        }
        mock.mintBatch(tester, batch);
    }

    function run() external {
        MockExpansionPunks mock = MockExpansionPunks(vm.envAddress("MOCK"));
        string memory path = vm.envOr("TESTERS_PATH", string("script/testnet/testers.json"));
        uint256 gasFund = vm.envOr("GAS_FUND_WEI", uint256(0));
        string memory json = vm.readFile(path);

        vm.startBroadcast();
        uint256 i;
        while (true) {
            string memory base = string.concat(".testers[", vm.toString(i), "]");
            if (!vm.keyExistsJson(json, string.concat(base, ".address"))) break;
            address tester = json.readAddress(string.concat(base, ".address"));
            uint256[] memory ids = json.readUintArray(string.concat(base, ".punkIds"));
            airdropOne(mock, tester, ids);
            if (gasFund > 0 && tester.balance < gasFund) {
                (bool ok,) = tester.call{value: gasFund}("");
                require(ok, "gas funding failed");
            }
            unchecked {
                ++i;
            }
        }
        vm.stopBroadcast();
    }
}
