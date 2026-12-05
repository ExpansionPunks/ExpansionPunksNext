// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {Script} from "forge-std/Script.sol";

/// @title Disabled V1 deployment entry point
/// @notice V1 is intentionally non-deployable from this repository. Production
///         releases use DeployMainnet.s.sol, then VerifyMainnet.s.sol.
contract Deploy is Script {
    error V1DeploymentDisabled();

    function run() external pure {
        revert V1DeploymentDisabled();
    }
}
