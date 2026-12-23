// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {ForkBase} from "./ForkBase.sol";

interface ISafe {
    function getOwners() external view returns (address[] memory);
    function getThreshold() external view returns (uint256);
    function nonce() external view returns (uint256);
    function VERSION() external view returns (string memory);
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
        uint256 _nonce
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

/// @notice Executes real Safe transactions on a fork without private keys.
/// @dev Uses the on-chain approved-hash scheme: each owner is impersonated to
///      call `approveHash`, then the transaction executes with v=1 signatures.
///      This is a genuine `execTransaction` - real envelope, real threshold, real
///      nonce, real gas accounting - and therefore the only way to observe
///      warm-storage behaviour such as the WETH unwrap stipend question.
///
///      What it does NOT reproduce is the human layer: hardware-wallet
///      blind-signing, Safe UI calldata decoding, and the Transaction Service
///      queue all remain untested by any fork.
abstract contract SafeExec is ForkBase {
    function _safe() internal pure returns (ISafe) {
        return ISafe(TREASURY_SAFE);
    }

    function _execFromSafe(address to, uint256 value, bytes memory data) internal returns (bool) {
        return _execFromSafeWithGas(to, value, data, 0);
    }

    function _execFromSafeWithGas(address to, uint256 value, bytes memory data, uint256 safeTxGas)
        internal
        returns (bool ok)
    {
        ISafe safe = _safe();
        uint256 nonce = safe.nonce();
        bytes32 txHash =
            safe.getTransactionHash(to, value, data, 0, safeTxGas, 0, 0, address(0), address(0), nonce);

        address[] memory owners = _sortedOwners();
        uint256 threshold = safe.getThreshold();

        for (uint256 i; i < threshold; i++) {
            vm.prank(owners[i]);
            safe.approveHash(txHash);
        }

        bytes memory signatures;
        for (uint256 i; i < threshold; i++) {
            signatures =
                abi.encodePacked(signatures, bytes32(uint256(uint160(owners[i]))), bytes32(0), uint8(1));
        }

        ok = safe.execTransaction(
            to, value, data, 0, safeTxGas, 0, 0, address(0), payable(address(0)), signatures
        );
        require(safe.nonce() == nonce + 1, "Safe nonce must advance exactly once");
    }

    /// @dev Safe requires signatures ordered by ascending owner address.
    function _sortedOwners() internal view returns (address[] memory owners) {
        owners = _safe().getOwners();
        for (uint256 i = 1; i < owners.length; i++) {
            address key = owners[i];
            uint256 j = i;
            while (j > 0 && uint160(owners[j - 1]) > uint160(key)) {
                owners[j] = owners[j - 1];
                j--;
            }
            owners[j] = key;
        }
    }
}
