// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

interface IRewardedMigrationToken {
    function rewards() external view returns (address);
    function rewardsCodehash() external view returns (bytes32);
    function oldContract() external view returns (address);
}

/// @title RewardsDistributor
/// @notice Holds the XIP 25 base + participation reward pools (ETH only) and pays
///         them out under a single 12/24-month clock:
///         - Reward phase (start .. +365d): migrating pays the base reward inline
///           (via the token's onMigrate hook); participation Merkle claims open,
///           gated on having migrated at least one punk.
///         - Latch phase (+365d .. +730d): first-year migrators claim a pro-rata
///           (per punk migrated) share of the entire remaining balance.
///         - Terminal (>= +730d): anyone can sweep the residue to a fixed address.
///         No admin functions beyond a one-shot Safe-only payable initialize.
contract RewardsDistributor is ReentrancyGuard {
    /// @notice Full legacy collection capacity. All five reserves must be minted
    ///         before production deployment so every valid ID is accounted for.
    uint256 public constant MAX_SUPPLY = 10_000;
    uint256 public constant REWARD_WINDOW = 365 days;
    uint256 public constant LATCH_WINDOW = 730 days;
    uint256 public constant BASE_PUSH_GAS_LIMIT = 50_000;

    bytes32 public immutable merkleRoot;
    /// @notice Exact sum of all Merkle leaf amounts (wei).
    uint256 public immutable participationTotal;
    /// @notice Destination of the terminal sweep.
    address public immutable sweepAddress;
    /// @notice Exact value the initializer must supply atomically.
    uint256 public immutable fundingTarget;
    /// @notice Only address allowed to fund and initialize (the treasury Safe).
    address public immutable initializer;
    /// @notice Chain committed into every participation leaf.
    uint256 public immutable distributionChainId;
    /// @notice Legacy collection the migration token must reference.
    address public immutable expectedOldContract;

    /// @notice The ExpansionPunksOnchain contract; only caller of onMigrate. Set once at initialize.
    address public token;
    /// @notice Clock origin; all three phases are offsets from this. Set at initialize.
    uint256 public start;
    /// @notice Base reward per migrated punk, derived from the funded balance at initialize.
    uint256 public basePerPunk;

    /// @notice Punks migrated during the reward phase (latch denominator).
    uint256 public totalYear1;
    /// @notice Punks migrated after the reward phase (transparency only, no rewards).
    uint256 public totalLate;
    /// @notice Per-wallet punks migrated during the reward phase (latch numerator).
    mapping(address => uint256) public migratedCount;
    /// @notice Base rewards whose push failed; withdrawable until the reward phase ends.
    mapping(address => uint256) public pending;
    mapping(address => bool) public participationClaimed;
    mapping(address => bool) public latchClaimed;
    /// @notice Snapshot of the balance at the first latch claim.
    uint256 public latchPot;
    bool public latchPotSet;
    bool public swept;
    /// @notice Participation paid so far; never exceeds participationTotal.
    uint256 public participationPaid;

    event Initialized(address indexed token, uint256 basePerPunk, uint256 start);
    event BaseRewardPaid(address indexed migrator, uint256 count, uint256 amount);
    event BaseRewardPending(address indexed migrator, uint256 count, uint256 amount);
    event LateMigration(address indexed migrator, uint256 count);
    event ParticipationClaimed(address indexed wallet, address indexed to, uint256 amount);
    event PendingWithdrawn(address indexed wallet, address indexed to, uint256 amount);
    event LatchClaimed(address indexed wallet, address indexed to, uint256 count, uint256 amount);
    event Swept(address indexed to, uint256 amount);

    error NotInitializer();
    error AlreadyInitialized();
    error NotInitialized();
    error ZeroAddress();
    error IncorrectFunding();
    error OnlyToken();
    error WindowClosed();
    error LatchNotOpen();
    error SweepNotOpen();
    error NotMigrated();
    error AlreadyClaimed();
    error InvalidProof();
    error NothingPending();
    error TransferFailed();
    error AlreadySwept();
    error InvalidFundingTarget();
    error InvalidMigration();
    error WrongChain();
    error InvalidTokenCommitment();
    error ParticipationCapExceeded();

    constructor(
        bytes32 _merkleRoot,
        uint256 _participationTotal,
        address _sweepAddress,
        uint256 _fundingTarget,
        address _initializer,
        uint256 _distributionChainId,
        address _expectedOldContract
    ) {
        if (_sweepAddress == address(0) || _initializer == address(0) || _expectedOldContract == address(0)) {
            revert ZeroAddress();
        }
        if (block.chainid != _distributionChainId) revert WrongChain();
        if (_expectedOldContract.code.length == 0) revert InvalidTokenCommitment();
        // Require at least one wei of base allocation per mintable punk. The
        // project deployment supplies the much larger governance-approved target.
        if (_fundingTarget < _participationTotal) revert InvalidFundingTarget();
        if (_fundingTarget - _participationTotal < MAX_SUPPLY) revert InvalidFundingTarget();
        merkleRoot = _merkleRoot;
        participationTotal = _participationTotal;
        sweepAddress = _sweepAddress;
        fundingTarget = _fundingTarget;
        initializer = _initializer;
        distributionChainId = _distributionChainId;
        expectedOldContract = _expectedOldContract;
    }

    /// @notice One-shot initialization. The Safe supplies the full pool in this
    ///         call, after independently verifying the deployed system.
    function initialize(address _token, bytes32 _tokenCodehash) external payable {
        if (msg.sender != initializer) revert NotInitializer();
        if (token != address(0)) revert AlreadyInitialized();
        if (_token == address(0)) revert ZeroAddress();
        if (block.chainid != distributionChainId) revert WrongChain();
        if (msg.value != fundingTarget) revert IncorrectFunding();
        if (_tokenCodehash == bytes32(0) || _token.codehash != _tokenCodehash) {
            revert InvalidTokenCommitment();
        }

        IRewardedMigrationToken migrationToken = IRewardedMigrationToken(_token);
        if (
            migrationToken.rewards() != address(this) || migrationToken.rewardsCodehash() != address(this).codehash
                || migrationToken.oldContract() != expectedOldContract
        ) revert InvalidTokenCommitment();

        token = _token;
        start = block.timestamp;
        // Forced ETH and pre-initialization donations cannot change the approved
        // base economics. Any excess remains for the latch pot / terminal sweep.
        basePerPunk = (fundingTarget - participationTotal) / MAX_SUPPLY;

        emit Initialized(_token, basePerPunk, start);
    }

    /// @notice Open: stray ETH enriches the latch pot / sweep. ETH sent after the
    ///         one-shot terminal sweep is unrecoverable.
    receive() external payable {
        if (token == address(0)) revert NotInitialized();
        if (swept) revert AlreadySwept();
    }

    /// @notice Called by the token once per migration transaction, after minting.
    /// @dev No nonReentrant: counts are written before the push, and the token's own
    ///      guard rejects a migrate() re-entered from the migrator's receive(). Must
    ///      never revert on the payment path: the token records a failed hook as final
    ///      and the migrator would lose the reward and latch weight.
    function onMigrate(address migrator, uint256 count) external {
        if (msg.sender != token || token == address(0)) revert OnlyToken();
        uint256 migratedTotal = totalYear1 + totalLate;
        if (count > MAX_SUPPLY - migratedTotal) revert InvalidMigration();

        if (block.timestamp < start + REWARD_WINDOW) {
            migratedCount[migrator] += count;
            totalYear1 += count;
            uint256 amount = count * basePerPunk;
            bool ok;
            // Returndata is never copied, so a migrator cannot spend the hook's gas
            // on memory expansion here.
            assembly {
                ok := call(BASE_PUSH_GAS_LIMIT, migrator, amount, 0, 0, 0, 0)
            }
            if (ok) {
                emit BaseRewardPaid(migrator, count, amount);
            } else {
                pending[migrator] += amount;
                emit BaseRewardPending(migrator, count, amount);
            }
        } else {
            totalLate += count;
            emit LateMigration(migrator, count);
        }
    }

    /// @notice Retry a failed base-reward push, to any destination the wallet chooses
    ///         (a wallet that cannot receive ETH cannot receive a retry to itself).
    ///         Dead after the reward phase: forfeited credits become part of the
    ///         latch pot by virtue of staying in the balance.
    function withdrawPending(address to) external nonReentrant {
        if (to == address(0)) revert ZeroAddress();
        if (block.timestamp >= start + REWARD_WINDOW) revert WindowClosed();
        uint256 amount = pending[msg.sender];
        if (amount == 0) revert NothingPending();

        pending[msg.sender] = 0;
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert TransferFailed();

        emit PendingWithdrawn(msg.sender, to, amount);
    }

    /// @notice Claim the wallet's participation reward to `to`. Eligibility is
    ///         bound to msg.sender (the Merkle leaf); `to` only redirects the
    ///         payout so a wallet that cannot receive ETH itself is not stranded.
    /// @dev Leaf convention matches the offchain tree (merkletreejs, sorted pairs):
    ///      keccak256(abi.encodePacked(uint256 chainId, address wallet, uint256 amountWei)) — single hash.
    function claimParticipation(uint256 amount, bytes32[] calldata proof, address to) external nonReentrant {
        if (to == address(0)) revert ZeroAddress();
        if (token == address(0)) revert NotInitialized();
        if (block.timestamp >= start + REWARD_WINDOW) revert WindowClosed();
        if (migratedCount[msg.sender] == 0) revert NotMigrated();
        if (participationClaimed[msg.sender]) revert AlreadyClaimed();

        // Domain-bound leaf: chainId prevents cross-chain proof replay (F401).
        bytes32 leaf = keccak256(abi.encodePacked(distributionChainId, msg.sender, amount));
        if (!MerkleProof.verify(proof, merkleRoot, leaf)) revert InvalidProof();
        uint256 paid = participationPaid + amount;
        if (paid > participationTotal) revert ParticipationCapExceeded();

        participationPaid = paid;
        participationClaimed[msg.sender] = true;
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert TransferFailed();

        emit ParticipationClaimed(msg.sender, to, amount);
    }

    /// @notice Claim the wallet's pro-rata latch share to `to`. Eligibility is
    ///         bound to msg.sender's migratedCount; `to` only redirects the payout.
    /// @dev Open only during the latch phase (+12mo to +24mo); unclaimed shares are
    ///      forfeited to the terminal sweep.
    function claimLatch(address to) external nonReentrant {
        if (to == address(0)) revert ZeroAddress();
        if (token == address(0)) revert NotInitialized();
        if (block.timestamp < start + REWARD_WINDOW) revert LatchNotOpen();
        if (block.timestamp >= start + LATCH_WINDOW) revert WindowClosed();
        uint256 count = migratedCount[msg.sender];
        if (count == 0) revert NotMigrated();
        if (latchClaimed[msg.sender]) revert AlreadyClaimed();

        if (!latchPotSet) {
            latchPot = address(this).balance;
            latchPotSet = true;
        }

        latchClaimed[msg.sender] = true;
        uint256 share = Math.mulDiv(latchPot, count, totalYear1);
        (bool ok,) = to.call{value: share}("");
        if (!ok) revert TransferFailed();

        emit LatchClaimed(msg.sender, to, count, share);
    }

    /// @notice Terminal sweep: after month 24 anyone can send the full residue to
    ///         the fixed sweep address. Once. The contract ends provably empty.
    function sweep() external nonReentrant {
        if (token == address(0)) revert NotInitialized();
        if (block.timestamp < start + LATCH_WINDOW) revert SweepNotOpen();
        if (swept) revert AlreadySwept();

        swept = true;
        uint256 amount = address(this).balance;
        (bool ok,) = sweepAddress.call{value: amount}("");
        if (!ok) revert TransferFailed();

        emit Swept(sweepAddress, amount);
    }
}
