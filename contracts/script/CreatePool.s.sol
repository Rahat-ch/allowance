// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Script, console} from "forge-std/Script.sol";
import {PoolKey, IPoolManager, IPositionManager, V4Constants} from "../src/uniswap/IV4.sol";
import {MockToken} from "../src/MockToken.sol";
import {V4Pool} from "./V4Pool.sol";

interface IMintable {
    function mint(address to, uint256 amount) external;
}

/// @notice Creates a hookless USDC/<token> Uniswap v4 pool on Sepolia and seeds it with full-range liquidity.
///
///   USDC=0x... [TOKEN=0x...] [FEE=3000] [TICK_SPACING=60] [USDC_AMOUNT=300000000000] [TOKEN_AMOUNT=100e18] \
///   forge script script/CreatePool.s.sol --rpc-url $RPC_URL --private-key $PRIVATE_KEY --broadcast
///
/// If TOKEN is unset a fresh MockToken is deployed: NAME / SYMBOL / DECIMALS (default "Mock WETH", mWETH, 18). Both tokens must have an open
/// `mint(address,uint256)` (MockUSDC / MockToken do); the script mints the liquidity amounts to the sender.
/// Default price: 100 mWETH for 300,000 mUSDC = 3000 USDC per WETH.
contract CreatePool is Script {
    function run() external {
        address usdc = vm.envAddress("USDC");
        address other = vm.envOr("TOKEN", address(0));
        uint24 fee = uint24(vm.envOr("FEE", uint256(3000)));
        int24 tickSpacing = int24(int256(vm.envOr("TICK_SPACING", uint256(60))));
        uint256 usdcAmount = vm.envOr("USDC_AMOUNT", uint256(300_000e6));
        uint256 otherAmount = vm.envOr("TOKEN_AMOUNT", uint256(100e18));
        IPoolManager pm = IPoolManager(vm.envOr("POOL_MANAGER", V4Constants.SEPOLIA_POOL_MANAGER));
        IPositionManager posm = IPositionManager(vm.envOr("POSITION_MANAGER", V4Constants.SEPOLIA_POSITION_MANAGER));

        vm.startBroadcast();
        address me = msg.sender;
        if (other == address(0)) {
            other = address(
                new MockToken(
                    vm.envOr("NAME", string("Mock WETH")),
                    vm.envOr("SYMBOL", string("mWETH")),
                    uint8(vm.envOr("DECIMALS", uint256(18)))
                )
            );
        }
        IMintable(usdc).mint(me, usdcAmount);
        IMintable(other).mint(me, otherAmount);

        PoolKey memory key = V4Pool.keyFor(usdc, other, fee, tickSpacing);
        (uint256 a0, uint256 a1) = key.currency0 == usdc ? (usdcAmount, otherAmount) : (otherAmount, usdcAmount);
        uint256 tokenId = V4Pool.createAndSeed(pm, posm, key, a0, a1, me);
        vm.stopBroadcast();

        console.log("token (tokenOut)", other);
        console.log("currency0", key.currency0);
        console.log("currency1", key.currency1);
        console.log("fee", fee);
        console.log("tickSpacing", uint256(int256(tickSpacing)));
        console.log("position tokenId", tokenId);
        console.log(
            "Next: allowance.setSwapPool(token, fee, tickSpacing, minOutPerInWad) and allowance.setSwapper(swapper)"
        );
    }
}
