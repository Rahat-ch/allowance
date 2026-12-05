// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {Allowance} from "../src/Allowance.sol";
import {AllowanceFactory} from "../src/AllowanceFactory.sol";
import {MockUSDC} from "../src/MockUSDC.sol";
import {MockToken} from "../src/MockToken.sol";
import {UniswapV4Swapper} from "../src/UniswapV4Swapper.sol";
import {PoolKey, IPoolManager, IPositionManager, V4Constants} from "../src/uniswap/IV4.sol";
import {V4Pool} from "../script/V4Pool.sol";

/// Real Uniswap v4 on a Sepolia fork. Skipped unless run against chain 11155111:
///   forge test --fork-url https://ethereum-sepolia-rpc.publicnode.com --match-contract AllowanceSwapFork -vv
contract AllowanceSwapForkTest is Test {
    MockUSDC usdc;
    MockToken weth;
    UniswapV4Swapper swapper;
    Allowance a;

    address owner = makeAddr("owner");
    address agent = makeAddr("agent");

    function setUp() public {
        if (block.chainid != 11155111) {
            vm.skip(true);
            return;
        }
        usdc = new MockUSDC();
        weth = new MockToken("Mock WETH", "mWETH", 18);

        // Pool: 300,000 USDC / 100 WETH (3000 USDC per WETH), 0.3% fee.
        usdc.mint(address(this), 300_000e6);
        weth.mint(address(this), 100e18);
        PoolKey memory key = V4Pool.keyFor(address(usdc), address(weth), 3000, 60);
        (uint256 usdcAmt, uint256 wethAmt) = (300_000e6, 100e18);
        (uint256 a0, uint256 a1) = key.currency0 == address(usdc) ? (usdcAmt, wethAmt) : (wethAmt, usdcAmt);
        V4Pool.createAndSeed(
            IPoolManager(V4Constants.SEPOLIA_POOL_MANAGER),
            IPositionManager(V4Constants.SEPOLIA_POSITION_MANAGER),
            key,
            a0,
            a1,
            address(this)
        );

        swapper = new UniswapV4Swapper(IPoolManager(V4Constants.SEPOLIA_POOL_MANAGER));
        AllowanceFactory factory = new AllowanceFactory();
        usdc.mint(owner, 2_000e6);
        vm.startPrank(owner);
        usdc.approve(address(factory), 2_000e6);
        a = factory.create(
            agent,
            uint64(block.timestamp + 7 days),
            usdc,
            Allowance.Policy({dailyCap: 1_500e6, autoLimit: 100e6, hardCeiling: 1_000e6, velocityLimit: 10}),
            new address[](0),
            2_000e6
        );
        a.setSwapper(address(swapper));
        a.setSwapPool(address(weth), 3000, 60, 0);
        vm.stopPrank();
    }

    function test_autoSwapOnV4() public {
        // 60 USDC ~ 0.02 WETH before the 0.3% fee and price impact.
        vm.prank(agent);
        Allowance.Status s = a.swap("auto", address(weth), 60e6, 0.0199e18, "buy a little WETH");
        assertEq(uint8(s), uint8(Allowance.Status.Paid));
        assertEq(usdc.balanceOf(address(a)), 1_940e6);
        assertGe(weth.balanceOf(address(a)), 0.0199e18);
        assertLt(weth.balanceOf(address(a)), 0.02e18);
    }

    function test_pendingSwapApprovedOnV4() public {
        vm.prank(agent);
        Allowance.Status s = a.swap("big", address(weth), 600e6, 0.19e18, "rebalance");
        assertEq(uint8(s), uint8(Allowance.Status.Pending));
        assertEq(weth.balanceOf(address(a)), 0);

        vm.prank(owner);
        a.approve("big");
        assertEq(uint8(a.getRequest("big").status), uint8(Allowance.Status.Paid));
        assertEq(usdc.balanceOf(address(a)), 1_400e6);
        assertGe(weth.balanceOf(address(a)), 0.19e18);
        assertEq(a.held(), 0);
    }

    function test_slippageGuardOnV4() public {
        vm.prank(agent);
        vm.expectRevert(); // swapper's TooLittleReceived fires first
        a.swap("greedy", address(weth), 60e6, 0.021e18, "");
    }
}
