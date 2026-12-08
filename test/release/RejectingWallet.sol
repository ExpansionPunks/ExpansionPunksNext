// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

/// @notice A smart wallet that can act for its owner but cannot receive ETH. The fork
///         rehearsal uses it as a real (non-impersonated) migrator whose base push fails.
contract RejectingWallet {
    address public immutable owner;

    constructor(address _owner) {
        owner = _owner;
    }

    function exec(address to, bytes calldata data) external returns (bytes memory result) {
        require(msg.sender == owner, "RejectingWallet: not owner");
        bool ok;
        (ok, result) = to.call(data);
        if (!ok) {
            assembly {
                revert(add(result, 0x20), mload(result))
            }
        }
    }
}
