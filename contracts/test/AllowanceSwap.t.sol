// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Allowance} from "../src/Allowance.sol";
import {AllowanceFactory} from "../src/AllowanceFactory.sol";
import {MockUSDC} from "../src/MockUSDC.sol";
import {MockToken} from "../src/MockToken.sol";
import {PoolKey, ISwapper} from "../src/uniswap/IV4.sol";

/// Pulls amountIn and mints `rate` tokenOut per unit in. Ignores minAmountOut so the Allowance's own check is tested.
contract MockSwapper is ISwapper {
    uint256 public rate = 1e12; // 1 USDC (6 dp) -> 1 token (18 dp)
    uint256 public calls;
    PoolKey public lastKey;
    bool public lastZeroForOne;

    function setRate(uint256 r) external {
        rate = r;
    }

    function swapExactIn(PoolKey calldata key, bool zeroForOne, uint256 amountIn, uint256, address recipient)
        external
        returns (uint256 out)
    {
        calls++;
        lastKey = key;
        lastZeroForOne = zeroForOne;
        (address cIn, address cOut) = zeroForOne ? (key.currency0, key.currency1) : (key.currency1, key.currency0);
        IERC20(cIn).transferFrom(msg.sender, address(this), amountIn);
        out = amountIn * rate;
        MockToken(cOut).mint(recipient, out);
    }
}

contract AllowanceSwapTest is Test {
    MockUSDC usdc;
    MockToken weth;
    MockSwapper swapper;
    Allowance a;

    address owner = makeAddr("owner");
    address agent = makeAddr("agent");
    address shop = makeAddr("shop");

    Allowance.Policy policy = Allowance.Policy({dailyCap: 20e6, autoLimit: 5e6, hardCeiling: 15e6, velocityLimit: 10});

    function setUp() public {
        vm.warp(1_700_000_000);
        usdc = new MockUSDC();
        weth = new MockToken("Mock WETH", "mWETH", 18);
        swapper = new MockSwapper();
        AllowanceFactory factory = new AllowanceFactory();
        usdc.mint(owner, 100e6);

        address[] memory payees = new address[](1);
        payees[0] = shop;
        vm.startPrank(owner);
        usdc.approve(address(factory), 50e6);
        a = factory.create(agent, uint64(block.timestamp + 7 days), usdc, policy, payees, 50e6);
        a.setSwapper(address(swapper));
        a.setSwapPool(address(weth), 3000, 60, 0);
        vm.stopPrank();
    }

    function _swap(bytes32 id, uint256 amountIn, uint256 minOut) internal returns (Allowance.Status) {
        vm.prank(agent);
        return a.swap(id, address(weth), amountIn, minOut, "");
    }

    function test_autoSwapExecutes() public {
        assertEq(uint8(_swap("s1", 5e6, 5e18)), uint8(Allowance.Status.Paid));
        assertEq(weth.balanceOf(address(a)), 5e18);
        assertEq(usdc.balanceOf(address(a)), 45e6);
        assertEq(a.available(), 15e6);
        assertEq(usdc.allowance(address(a), address(swapper)), 0, "approval cleared");
        Allowance.Request memory r = a.getRequest("s1");
        assertEq(uint8(r.kind), uint8(Allowance.Kind.Swap));
        assertEq(r.payee, address(weth));
        assertEq(r.minAmountOut, 5e18);
    }

    function test_swapBuildsCorrectPoolKey() public {
        _swap("s1", 1e6, 0);
        (address c0, address c1, uint24 fee, int24 ts, address hooks) = swapper.lastKey();
        bool usdcIs0 = address(usdc) < address(weth);
        assertEq(c0, usdcIs0 ? address(usdc) : address(weth));
        assertEq(c1, usdcIs0 ? address(weth) : address(usdc));
        assertEq(fee, 3000);
        assertEq(ts, 60);
        assertEq(hooks, address(0));
        assertEq(swapper.lastZeroForOne(), usdcIs0);
    }

    function test_pendingSwapThenOwnerApproves() public {
        assertEq(uint8(_swap("s1", 10e6, 10e18)), uint8(Allowance.Status.Pending));
        assertEq(a.held(), 10e6);
        assertEq(a.available(), 10e6);
        assertEq(weth.balanceOf(address(a)), 0);

        vm.expectEmit(true, true, false, true);
        emit Allowance.SwapExecuted("s1", address(weth), 10e6, 10e18, true);
        vm.prank(owner);
        a.approve("s1");
        assertEq(weth.balanceOf(address(a)), 10e18);
        assertEq(a.held(), 0);
        assertEq(uint8(a.getRequest("s1").status), uint8(Allowance.Status.Paid));
    }

    function test_approveUsesStoredMinOut() public {
        _swap("s1", 10e6, 10e18);
        swapper.setRate(0.5e12); // price moved against us
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(Allowance.SwapSlippage.selector, 5e18, 10e18));
        a.approve("s1");
        vm.prank(owner);
        a.reject("s1");
        assertEq(a.available(), 20e6);
    }

    function test_autoSwapSlippageReverts() public {
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(Allowance.SwapSlippage.selector, 1e18, 2e18));
        a.swap("s1", address(weth), 1e6, 2e18, "");
        assertEq(a.available(), 20e6, "nothing reserved");
    }

    function test_blocksUnknownPool() public {
        MockToken other = new MockToken("X", "X", 18);
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(Allowance.UnknownSwapPool.selector, address(other)));
        a.swap("s1", address(other), 1e6, 0, "");
    }

    function test_approveRechecksPool() public {
        _swap("s1", 10e6, 0);
        vm.startPrank(owner);
        a.setSwapPool(address(weth), 0, 0, 0);
        vm.expectRevert(abi.encodeWithSelector(Allowance.UnknownSwapPool.selector, address(weth)));
        a.approve("s1");
        vm.stopPrank();
    }

    function test_swapOverHardCeiling() public {
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(Allowance.OverHardCeiling.selector, 16e6, 15e6));
        a.swap("s1", address(weth), 16e6, 0, "");
    }

    function test_swapsAndSpendsShareDailyCap() public {
        _swap("s1", 15e6, 0); // pending, reserves 15
        vm.prank(agent);
        a.spend("p1", shop, 5e6, ""); // 20 used
        vm.prank(agent);
        vm.expectPartialRevert(Allowance.DailyCapExceeded.selector);
        a.swap("s2", address(weth), 1e6, 0, "");
    }

    function test_swapVelocity() public {
        vm.prank(owner);
        a.setPolicy(Allowance.Policy({dailyCap: 20e6, autoLimit: 5e6, hardCeiling: 15e6, velocityLimit: 2}));
        _swap("a", 1e6, 0);
        vm.prank(agent);
        a.spend("b", shop, 1e6, "");
        vm.prank(agent);
        vm.expectPartialRevert(Allowance.VelocityExceeded.selector);
        a.swap("c", address(weth), 1e6, 0, "");
    }

    function test_swapPausedAndExpired() public {
        vm.prank(owner);
        a.pause();
        vm.prank(agent);
        vm.expectRevert(Allowance.IsPaused.selector);
        a.swap("s1", address(weth), 1e6, 0, "");
        vm.prank(owner);
        a.unpause();
        vm.warp(block.timestamp + 7 days);
        vm.prank(agent);
        vm.expectPartialRevert(Allowance.AgentExpired.selector);
        a.swap("s1", address(weth), 1e6, 0, "");
    }

    function test_swapRetryIsIdempotent() public {
        _swap("s1", 5e6, 1e18);
        assertEq(uint8(_swap("s1", 5e6, 1e18)), uint8(Allowance.Status.Paid));
        assertEq(swapper.calls(), 1, "swapped once");
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(Allowance.IdempotencyConflict.selector, bytes32("s1")));
        a.swap("s1", address(weth), 5e6, 2e18, "");
    }

    function test_spendAndSwapIdsDoNotCollide() public {
        vm.prank(agent);
        a.spend("x", shop, 1e6, "");
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(Allowance.IdempotencyConflict.selector, bytes32("x")));
        a.swap("x", address(weth), 1e6, 0, "");
    }

    function test_onlyAgentSwaps() public {
        vm.prank(owner);
        vm.expectRevert(Allowance.NotAgent.selector);
        a.swap("s1", address(weth), 1e6, 0, "");
    }

    function test_noSwapperReverts() public {
        vm.prank(owner);
        a.setSwapper(address(0));
        vm.prank(agent);
        vm.expectRevert(Allowance.NoSwapper.selector);
        a.swap("s1", address(weth), 1e6, 0, "");
    }

    function test_swapCannotUseHeldFunds() public {
        vm.prank(owner);
        a.setPolicy(Allowance.Policy({dailyCap: 100e6, autoLimit: 15e6, hardCeiling: 45e6, velocityLimit: 10}));
        _swap("big", 40e6, 0); // pending, holds 40 of 50
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(Allowance.InsufficientFree.selector, 15e6, 10e6));
        a.swap("s2", address(weth), 15e6, 0, "");
    }

    function test_ownerConfigAndWithdrawToken() public {
        vm.expectRevert(Allowance.NotOwner.selector);
        a.setSwapPool(address(weth), 500, 10, 0);
        vm.expectRevert(Allowance.NotOwner.selector);
        a.setSwapper(address(1));

        vm.startPrank(owner);
        vm.expectRevert(Allowance.InvalidRequest.selector);
        a.setSwapPool(address(usdc), 500, 10, 0);
        vm.stopPrank();

        _swap("s1", 2e6, 0);
        vm.startPrank(owner);
        vm.expectRevert(Allowance.InvalidRequest.selector);
        a.withdrawToken(usdc, owner, 1);
        a.withdrawToken(weth, owner, 2e18);
        vm.stopPrank();
        assertEq(weth.balanceOf(owner), 2e18);
    }

    function test_previewSwap() public view {
        assertEq(uint8(a.previewSwap(address(weth), 5e6)), uint8(Allowance.Status.Paid));
        assertEq(uint8(a.previewSwap(address(weth), 6e6)), uint8(Allowance.Status.Pending));
    }

    function test_ownerPriceFloorOverridesAgentMinOut() public {
        // Owner floor: at least 1 token (1e18) per 1 USDC (1e6) => 1e12 per base unit => wad 1e30.
        vm.prank(owner);
        a.setSwapPool(address(weth), 3000, 60, 1e30);
        swapper.setRate(1e11); // pool now pays 10x less
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(Allowance.SwapSlippage.selector, 5e17, 5e18));
        a.swap("s1", address(weth), 5e6, 0, ""); // agent asks for minOut 0
    }

    function test_priceFloorAllowsFairSwap() public {
        vm.prank(owner);
        a.setSwapPool(address(weth), 3000, 60, 9e29); // 0.9 token per USDC
        assertEq(uint8(_swap("s1", 5e6, 0)), uint8(Allowance.Status.Paid));
    }
}
