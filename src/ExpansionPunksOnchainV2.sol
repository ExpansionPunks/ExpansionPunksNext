// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

interface IRenderer {
    function tokenURI(uint256 tokenId) external view returns (string memory);
}

interface IRewards {
    function onMigrate(address migrator, uint256 count) external;
    function token() external view returns (address);
}

/// @title Expansion Punks Onchain V2
/// @notice Fully onchain ERC721 with burn-to-mint migration from the original Expansion Punks contract.
///         No admin keys, no upgradeability, no royalties. Notifies an immutable rewards
///         distributor on migration (best-effort, can never block a migration). Immutable once deployed.
contract ExpansionPunksOnchainV2 is ERC721, ReentrancyGuard {
    /// @notice The dead address used to "burn" old tokens (transfer sink).
    address constant DEAD = 0x000000000000000000000000000000000000dEaD;

    uint256 public constant REWARDS_CALL_GAS_LIMIT = 250_000;
    uint256 public constant MAX_BATCH_SIZE = 25;
    uint256 private constant REWARDS_FAILURE_RESERVE = 50_000;

    /// @notice The renderer contract that produces fully onchain tokenURI data.
    IRenderer public immutable renderer;

    /// @notice The original Expansion Punks ERC721 contract.
    IERC721 public immutable oldContract;

    /// @notice Rewards distributor notified once per migration transaction.
    IRewards public immutable rewards;
    /// @notice Runtime codehash commitment for the rewards distributor.
    bytes32 public immutable rewardsCodehash;

    /// @notice Running count of tokens that have been migrated.
    uint256 private _migrated;

    /// @notice Emitted when a punk is migrated from the old contract to onchain.
    event Migrated(address indexed owner, uint256 indexed tokenId);
    /// @notice The rewards hook reverted. The migration stands; these tokens earn no reward.
    event RewardsHookFailed(address indexed migrator, uint256 count);

    error InvalidRenderer();
    error InvalidOldContract();
    error InvalidRewards();
    error BatchTooLarge();
    error RewardsNotInitialized();

    /// @notice Reverts a migration whose caller did not provision enough gas to run
    ///         the reward hook. Depends only on caller-supplied gas, never on the
    ///         rewards contract -- so a broken/malicious hook still cannot block.
    error InsufficientGasForRewardHook();

    /// @param _renderer  Address of the deployed Renderer contract.
    /// @param _oldContract Address of the existing Expansion Punks ERC721 contract.
    /// @param _rewards Address of the RewardsDistributor.
    /// @param _rewardsCodehash Exact runtime codehash of the rewards contract.
    constructor(address _renderer, address _oldContract, address _rewards, bytes32 _rewardsCodehash)
        ERC721("Expansion Punks Onchain", "xPUNK")
    {
        if (_renderer.code.length == 0) revert InvalidRenderer();
        if (_oldContract.code.length == 0) revert InvalidOldContract();
        if (_rewards.code.length == 0 || _rewards.codehash != _rewardsCodehash) revert InvalidRewards();

        renderer = IRenderer(_renderer);
        oldContract = IERC721(_oldContract);
        rewards = IRewards(_rewards);
        rewardsCodehash = _rewardsCodehash;
    }

    // -------------------------------------------------------------------------
    // Migration
    // -------------------------------------------------------------------------

    /// @notice Migrate a single punk. Burns the old token and mints the onchain version
    ///         with the same token ID. Caller must own the old token and have approved
    ///         this contract (or set approval for all) on the old contract.
    /// @param tokenId The punk ID to migrate (10000-19999).
    function migrate(uint256 tokenId) external nonReentrant {
        _requireRewardsReady();
        _migrate(tokenId);
        _notifyRewards(msg.sender, 1);
    }

    /// @notice Migrate multiple punks in a single transaction.
    /// @param tokenIds Array of punk IDs to migrate (each 10000-19999).
    function migrateBatch(uint256[] calldata tokenIds) external nonReentrant {
        if (tokenIds.length > MAX_BATCH_SIZE) revert BatchTooLarge();
        _requireRewardsReady();
        for (uint256 i; i < tokenIds.length; ++i) {
            _migrate(tokenIds[i]);
        }
        _notifyRewards(msg.sender, tokenIds.length);
    }

    /// @dev Requires enough caller-supplied gas for the bounded reward hook so
    ///      estimateGas cannot silently starve it. A hook failure is final: there is
    ///      deliberately no retry, because a replayable count in token storage is a
    ///      route to distributor ETH for any clone with seeded storage.
    function _notifyRewards(address migrator, uint256 count) private {
        if (count == 0) return;
        if (gasleft() < REWARDS_CALL_GAS_LIMIT + REWARDS_CALL_GAS_LIMIT / 63 + REWARDS_FAILURE_RESERVE) {
            revert InsufficientGasForRewardHook();
        }

        (bool ok,) =
            address(rewards).call{gas: REWARDS_CALL_GAS_LIMIT}(abi.encodeCall(IRewards.onMigrate, (migrator, count)));
        if (!ok) emit RewardsHookFailed(migrator, count);
    }

    /// @dev No legacy NFT can move until the committed distributor has atomically
    ///      received funding and bound itself back to this token. Its code was
    ///      checked against `rewardsCodehash` at construction and cannot change.
    function _requireRewardsReady() private view {
        if (rewards.token() != address(this)) revert RewardsNotInitialized();
    }

    /// @dev Internal migration logic shared by migrate() and migrateBatch().
    function _migrate(uint256 tokenId) private {
        require(tokenId >= 10000 && tokenId <= 19999, "Invalid token ID");
        require(oldContract.ownerOf(tokenId) == msg.sender, "Not owner of old token");

        // Transfer old token to the dead address (permanent burn).
        // Caller must have approved this contract on the old contract beforehand.
        oldContract.transferFrom(msg.sender, DEAD, tokenId);

        // Mint the new onchain token with the same ID.
        _mint(msg.sender, tokenId);

        unchecked {
            _migrated++;
        }

        emit Migrated(msg.sender, tokenId);
    }

    // -------------------------------------------------------------------------
    // Metadata
    // -------------------------------------------------------------------------

    /// @notice Returns a fully onchain data URI with JSON metadata and embedded artwork.
    /// @param tokenId The punk ID (must be a migrated token).
    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        _requireOwned(tokenId);
        return renderer.tokenURI(tokenId);
    }

    // -------------------------------------------------------------------------
    // View helpers
    // -------------------------------------------------------------------------

    /// @notice Returns the total number of punks that have been migrated so far.
    function totalMigrated() external view returns (uint256) {
        return _migrated;
    }

    /// @notice Returns whether a given token ID has been migrated (i.e., exists on this contract).
    /// @param tokenId The punk ID to check.
    function isMigrated(uint256 tokenId) external view returns (bool) {
        return _ownerOf(tokenId) != address(0);
    }
}
