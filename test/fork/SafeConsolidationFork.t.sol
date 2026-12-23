// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {console} from "forge-std/Test.sol";
import {SafeExec} from "./SafeExec.sol";

interface IERC20Like {
    function balanceOf(address) external view returns (uint256);
    function allowance(address owner, address spender) external view returns (uint256);
    function approve(address spender, uint256 amount) external returns (bool);
    function transfer(address to, uint256 amount) external returns (bool);
    function decimals() external view returns (uint8);
    function symbol() external view returns (string memory);
}

interface IWETH9 is IERC20Like {
    function withdraw(uint256 wad) external;
    function deposit() external payable;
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
    function WETH9() external view returns (address);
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

/// @notice Rehearses docs/safe-phase-a-consolidation.md end to end through real
///         `execTransaction` calls against real Uniswap V3 liquidity.
/// @dev The load-bearing claim under test is step C. That document asserts the
///      WETH unwrap succeeds inside a warm `execTransaction` at 1829 gas against
///      WETH9's 2300-gas `transfer` stipend, and that a failing
///      `cast call --trace` is a simulation artifact. Nothing had executed it.
contract SafeConsolidationForkTest is SafeExec {
    address internal constant WETH = 0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2;
    address internal constant USDC = 0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48;
    address internal constant ROUTER = 0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45;
    address internal constant QUOTER = 0x61fFE014bA17989E743c5F6cB21bF9697530B21e;
    uint24 internal constant POOL_FEE = 500;

    function setUp() public {
        _forkMainnet();
    }

    // ---------------------------------------------------------------------
    // Address and selector verification, as the doc requires before signing
    // ---------------------------------------------------------------------

    function test_verifiedAddressesStillIdentifyThemselves() public view {
        assertEq(IERC20Like(WETH).symbol(), "WETH", "WETH symbol mismatch");
        assertEq(IERC20Like(WETH).decimals(), 18, "WETH decimals mismatch");
        assertEq(IERC20Like(USDC).symbol(), "USDC", "USDC symbol mismatch");
        assertEq(IERC20Like(USDC).decimals(), 6, "USDC decimals mismatch");
        assertEq(ISwapRouter02(ROUTER).WETH9(), WETH, "router is not bound to canonical WETH");
    }

    // ---------------------------------------------------------------------
    // Steps A, B, C through real Safe transactions
    // ---------------------------------------------------------------------

    function test_consolidationMechanicsEndToEnd() public {
        uint256 usdc = IERC20Like(USDC).balanceOf(TREASURY_SAFE);
        uint256 weth = IERC20Like(WETH).balanceOf(TREASURY_SAFE);
        uint256 eth = TREASURY_SAFE.balance;

        console.log("");
        console.log("=== starting state at fork block ===");
        console.log("ETH  (wei):      ", eth);
        console.log("WETH (wei):      ", weth);
        console.log("USDC (base):     ", usdc);
        console.log("router allowance:", IERC20Like(USDC).allowance(TREASURY_SAFE, ROUTER));

        if (usdc == 0 && weth == 0) {
            console.log("Safe already consolidated at this block - nothing to rehearse.");
            return;
        }

        uint256 quoted;
        if (usdc > 0) {
            // Step A: approve the exact tranche, never unlimited.
            assertTrue(
                _execFromSafe(USDC, 0, abi.encodeCall(IERC20Like.approve, (ROUTER, usdc))),
                "USDC approve failed"
            );
            assertEq(IERC20Like(USDC).allowance(TREASURY_SAFE, ROUTER), usdc, "allowance not set to the tranche");

            // Re-quote immediately before proposing, as the doc insists.
            (quoted,,,) = IQuoterV2(QUOTER).quoteExactInputSingle(
                IQuoterV2.QuoteExactInputSingleParams({
                    tokenIn: USDC,
                    tokenOut: WETH,
                    amountIn: usdc,
                    fee: POOL_FEE,
                    sqrtPriceLimitX96: 0
                })
            );
            console.log("quote for full USDC balance (WETH wei):", quoted);

            // Step B: swap with a 1% tolerance for the rehearsal.
            uint256 minOut = (quoted * 99) / 100;
            bytes memory swapData = abi.encodeCall(
                ISwapRouter02.exactInputSingle,
                (
                    ISwapRouter02.ExactInputSingleParams({
                        tokenIn: USDC,
                        tokenOut: WETH,
                        fee: POOL_FEE,
                        recipient: TREASURY_SAFE,
                        amountIn: usdc,
                        amountOutMinimum: minOut,
                        sqrtPriceLimitX96: 0
                    })
                )
            );
            assertEq(bytes4(swapData), bytes4(0x04e45aaf), "swap selector must be SwapRouter02 exactInputSingle");
            assertTrue(_execFromSafe(ROUTER, 0, swapData), "swap failed");

            assertEq(IERC20Like(USDC).balanceOf(TREASURY_SAFE), 0, "USDC must be fully swapped");
            uint256 realised = IERC20Like(WETH).balanceOf(TREASURY_SAFE) - weth;
            console.log("realised WETH out (wei):              ", realised);
            console.log("realised vs quote (wei):              ", quoted - realised);
            assertGe(realised, minOut, "realised output below the accepted minimum");
        }

        // Step C: unwrap the full WETH balance. This is the 2300-gas stipend test.
        uint256 wad = IERC20Like(WETH).balanceOf(TREASURY_SAFE);
        uint256 ethBeforeUnwrap = TREASURY_SAFE.balance;
        assertGt(wad, 0, "nothing to unwrap");

        bytes memory unwrapData = abi.encodeCall(IWETH9.withdraw, (wad));
        assertEq(bytes4(unwrapData), bytes4(0x2e1a7d4d), "unwrap selector must be WETH9.withdraw");
        bool unwrapped = _execFromSafe(WETH, 0, unwrapData);

        console.log("");
        console.log("=== step C: WETH unwrap through execTransaction ===");
        console.log("wad (wei):        ", wad);
        console.log("succeeded:        ", unwrapped);
        console.log("ETH gained (wei): ", TREASURY_SAFE.balance - ethBeforeUnwrap);

        assertTrue(unwrapped, "WETH unwrap failed inside execTransaction");
        assertEq(IERC20Like(WETH).balanceOf(TREASURY_SAFE), 0, "WETH must be fully unwrapped");
        assertEq(
            TREASURY_SAFE.balance - ethBeforeUnwrap, wad, "ETH must increase by exactly the unwrapped amount"
        );

        // Post-execution verification from the doc.
        assertEq(IERC20Like(USDC).balanceOf(TREASURY_SAFE), 0, "USDC remains");
        assertEq(IERC20Like(WETH).balanceOf(TREASURY_SAFE), 0, "WETH remains");
        assertEq(IERC20Like(USDC).allowance(TREASURY_SAFE, ROUTER), 0, "router allowance must be consumed");

        console.log("");
        console.log("consolidated ETH balance (wei):", TREASURY_SAFE.balance);
        console.log("feeds the fork rehearsal funding target; NOT an authoritative snapshot.");
    }

    /// @dev Isolates the stipend question. WETH9 pays out with
    ///      `msg.sender.transfer(wad)`, forwarding only 2300 gas. The
    ///      consolidation doc claims the Safe's receive completes in 1829 gas
    ///      once warm. This measures the cold and warm cases separately.
    function test_wethUnwrapStipendColdVersusWarm() public {
        // Give the Safe some WETH to unwrap without depending on its live balance.
        vm.deal(address(this), 2 ether);
        IWETH9(WETH).deposit{value: 1 ether}();
        IERC20Like(WETH).transfer(TREASURY_SAFE, 1 ether);

        Stipend stipend = new Stipend();
        vm.deal(address(stipend), 1 ether);

        uint256 cold = stipend.minimumGas(TREASURY_SAFE, 1 wei);
        uint256 warm = stipend.minimumGas(TREASURY_SAFE, 1 wei); // storage now warm

        console.log("");
        console.log("=== Safe receive cost vs WETH9's 2300-gas stipend ===");
        console.log("cold minimum forwarded gas:", cold);
        console.log("warm minimum forwarded gas:", warm);
        console.log("WETH9 transfer stipend:    ", uint256(2300));

        // The real question, answered by execution rather than reasoning.
        bool ok = _execFromSafe(WETH, 0, abi.encodeCall(IWETH9.withdraw, (uint256(1 ether))));
        console.log("unwrap inside execTransaction succeeded:", ok);
        assertTrue(ok, "the doc's step C claim does not hold: unwrap reverted");
    }
}

contract Stipend {
    receive() external payable {}

    function minimumGas(address to, uint256 amount) external returns (uint256) {
        for (uint256 g = 100; g <= 60_000; g += 100) {
            (bool ok,) = to.call{value: amount, gas: g}("");
            if (ok) return g;
        }
        return 0;
    }
}
