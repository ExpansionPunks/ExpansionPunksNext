// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {console} from "forge-std/Test.sol";
import {ForkBase} from "./ForkBase.sol";

interface IERC20Like {
    function balanceOf(address) external view returns (uint256);
    function approve(address spender, uint256 amount) external returns (bool);
    function transfer(address to, uint256 amount) external returns (bool);
}

interface ISwapRouter02 {
    struct ExactInputSingleParams {
        address tokenIn;
        address tokenOut;
        uint24 fee;
        address recipient;
        uint256 amountIn;
        uint256 amountOutMinimum;
        uint160 sqrtPriceLimitX96;
    }

    function exactInputSingle(ExactInputSingleParams calldata params) external payable returns (uint256 amountOut);
}

interface IQuoterV2 {
    struct QuoteExactInputSingleParams {
        address tokenIn;
        address tokenOut;
        uint256 amountIn;
        uint24 fee;
        uint160 sqrtPriceLimitX96;
    }

    function quoteExactInputSingle(QuoteExactInputSingleParams memory params)
        external
        returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate);
}

/// @notice Measures what a sandwich attacker can extract from the treasury's
///         USDC -> WETH consolidation swap, as a function of the slippage
///         tolerance the Safe signs.
/// @dev `docs/safe-phase-a-consolidation.md` says slippage "is a decision, not a
///      number to copy" and asks for the reasoning to be written down. This
///      supplies the attacker's side of that reasoning: for each candidate
///      tolerance, the maximum profit available to a sandwich, found by scanning
///      front-run sizes.
///
///      The constraint that makes tight tolerances self-defending: if the
///      attacker pushes the price far enough that the victim's
///      `amountOutMinimum` reverts, the victim transaction fails and the attacker
///      earns nothing. So the attacker must stay just inside the tolerance.
contract MevEnvelopeTest is ForkBase {
    address internal constant WETH = 0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2;
    address internal constant USDC = 0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48;
    address internal constant ROUTER = 0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45;
    address internal constant QUOTER = 0x61fFE014bA17989E743c5F6cB21bF9697530B21e;
    address internal constant USDC_WHALE = 0x55FE002aefF02F77364de339a1292923A15844B8;
    uint24 internal constant POOL_FEE = 500;

    /// @dev A sandwich is two swaps plus bundle overhead. Priced at 20 gwei as a
    ///      reference point; scale linearly for other gas prices.
    uint256 internal constant SANDWICH_GAS = 260_000;
    uint256 internal constant REFERENCE_GAS_PRICE = 20 gwei;

    address internal attacker = address(0xA77ACE);
    uint256 internal victimUsdc;

    function setUp() public {
        _forkMainnet();
        victimUsdc = IERC20Like(USDC).balanceOf(TREASURY_SAFE);
    }

    function test_mevEnvelopeAcrossSlippageTolerances() public {
        if (victimUsdc == 0) {
            console.log("Safe holds no USDC at this block - nothing to sandwich.");
            return;
        }

        uint256 baseline = _quote(victimUsdc);
        uint256 gasCostWei = SANDWICH_GAS * REFERENCE_GAS_PRICE;

        console.log("");
        console.log("=== MEV envelope for the consolidation swap ===");
        console.log("victim USDC (base units):", victimUsdc);
        console.log("unsandwiched quote (WETH wei):", baseline);
        console.log("attacker gas cost at 20 gwei (wei):", gasCostWei);
        console.log("");
        console.log("tolerance | victim minOut | best attacker profit (USDC) | profitable?");

        uint16[6] memory toleranceBps = [uint16(10), 25, 50, 100, 200, 500];

        for (uint256 i; i < toleranceBps.length; i++) {
            uint256 minOut = (baseline * (10_000 - toleranceBps[i])) / 10_000;
            (int256 bestNet, uint256 bestSize, uint256 breachSize) = _bestSandwich(minOut);

            // Convert the attacker's gas cost into USDC at the pool's rate so the
            // comparison is like for like.
            uint256 gasCostUsdc = (gasCostWei * victimUsdc) / baseline;
            bool profitable = bestNet > int256(gasCostUsdc);

            console.log("");
            console.log("  tolerance (bps):          ", toleranceBps[i]);
            console.log("  victim minOut (wei):      ", minOut);
            console.log("  best front-run (USDC 1e6):", bestSize);
            if (bestNet >= 0) {
                console.log("  attacker BEST net (+USDC):", uint256(bestNet));
            } else {
                console.log("  attacker BEST net (-USDC):", uint256(-bestNet));
            }
            console.log("  gas cost (USDC equiv):    ", gasCostUsdc);
            console.log("  breached at front-run:    ", breachSize);
            console.log("  profitable to attack:     ", profitable);
            assertFalse(profitable, "sandwich became profitable - revisit the slippage tolerance");
        }

        console.log("");
        console.log("");
        console.log("A negative best net means the round-trip pool fee (2 x 0.05%) exceeds");
        console.log("the price impact of the victim's swap: the sandwich loses money at");
        console.log("every size that leaves the victim's swap alive.");
        console.log("Figures are valid for this block's tick layout and this trade size only.");
    }

    /// @dev Scans front-run sizes and returns the best profit the attacker can
    ///      take while still letting the victim's swap succeed.
    function _bestSandwich(uint256 victimMinOut)
        internal
        returns (int256 bestNet, uint256 bestSize, uint256 breachSize)
    {
        bestNet = type(int256).min;
        uint256[9] memory sizes = [
            uint256(1_000e6),
            5_000e6,
            10_000e6,
            25_000e6,
            50_000e6,
            100_000e6,
            250_000e6,
            500_000e6,
            1_000_000e6
        ];

        for (uint256 i; i < sizes.length; i++) {
            uint256 snapshot = vm.snapshotState();
            (bool victimSurvived, int256 net) = _runSandwich(sizes[i], victimMinOut);
            vm.revertToState(snapshot);

            if (!victimSurvived) {
                // Pushing harder only makes the victim revert sooner, and a
                // reverted victim pays the attacker nothing.
                breachSize = sizes[i];
                break;
            }
            if (net > bestNet) {
                bestNet = net;
                bestSize = sizes[i];
            }
        }
        if (bestNet == type(int256).min) bestNet = 0;
    }

    function _runSandwich(uint256 frontRunUsdc, uint256 victimMinOut)
        internal
        returns (bool victimSurvived, int256 net)
    {
        _fundAttacker(frontRunUsdc);

        // 1. Front-run: attacker buys WETH, worsening the victim's rate.
        vm.startPrank(attacker);
        IERC20Like(USDC).approve(ROUTER, frontRunUsdc);
        uint256 wethBought = ISwapRouter02(ROUTER).exactInputSingle(
            ISwapRouter02.ExactInputSingleParams({
                tokenIn: USDC,
                tokenOut: WETH,
                fee: POOL_FEE,
                recipient: attacker,
                amountIn: frontRunUsdc,
                amountOutMinimum: 0,
                sqrtPriceLimitX96: 0
            })
        );
        vm.stopPrank();

        // 2. Victim: the Safe's swap, carrying the signed tolerance.
        vm.startPrank(TREASURY_SAFE);
        IERC20Like(USDC).approve(ROUTER, victimUsdc);
        try ISwapRouter02(ROUTER).exactInputSingle(
            ISwapRouter02.ExactInputSingleParams({
                tokenIn: USDC,
                tokenOut: WETH,
                fee: POOL_FEE,
                recipient: TREASURY_SAFE,
                amountIn: victimUsdc,
                amountOutMinimum: victimMinOut,
                sqrtPriceLimitX96: 0
            })
        ) {
            victimSurvived = true;
        } catch {
            victimSurvived = false;
        }
        vm.stopPrank();

        if (!victimSurvived) return (false, 0);

        // 3. Back-run: attacker sells the WETH back into the moved pool.
        vm.startPrank(attacker);
        IERC20Like(WETH).approve(ROUTER, wethBought);
        uint256 usdcBack = ISwapRouter02(ROUTER).exactInputSingle(
            ISwapRouter02.ExactInputSingleParams({
                tokenIn: WETH,
                tokenOut: USDC,
                fee: POOL_FEE,
                recipient: attacker,
                amountIn: wethBought,
                amountOutMinimum: 0,
                sqrtPriceLimitX96: 0
            })
        );
        vm.stopPrank();

        net = int256(usdcBack) - int256(frontRunUsdc);
    }

    function _fundAttacker(uint256 amount) internal {
        vm.prank(USDC_WHALE);
        IERC20Like(USDC).transfer(attacker, amount);
    }

    function _quote(uint256 amountIn) internal returns (uint256 amountOut) {
        (amountOut,,,) = IQuoterV2(QUOTER).quoteExactInputSingle(
            IQuoterV2.QuoteExactInputSingleParams({
                tokenIn: USDC,
                tokenOut: WETH,
                amountIn: amountIn,
                fee: POOL_FEE,
                sqrtPriceLimitX96: 0
            })
        );
    }
}
