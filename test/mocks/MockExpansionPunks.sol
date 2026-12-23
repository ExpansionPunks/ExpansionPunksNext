// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";

/// @title MockExpansionPunks
/// @notice Fake "old" Expansion Punks contract for testnet deployments.
///         Matches the real contract's name/symbol for realistic marketplace testing.
contract MockExpansionPunks is ERC721 {
    constructor() ERC721("ExpansionPunks", "xPUNK") {}

    /// @notice Mint a single token. Restricted to the valid Expansion Punks ID range.
    /// @param to Recipient address.
    /// @param tokenId Must be in [10000, 19999].
    function mint(address to, uint256 tokenId) external {
        require(tokenId >= 10000 && tokenId <= 19999, "Token ID out of range");
        _mint(to, tokenId);
    }

    /// @notice Batch mint convenience.
    /// @param to Recipient address for all minted tokens.
    /// @param tokenIds Array of token IDs, each must be in [10000, 19999].
    function mintBatch(address to, uint256[] calldata tokenIds) external {
        for (uint256 i; i < tokenIds.length; ++i) {
            require(tokenIds[i] >= 10000 && tokenIds[i] <= 19999, "Token ID out of range");
            _mint(to, tokenIds[i]);
        }
    }
}
