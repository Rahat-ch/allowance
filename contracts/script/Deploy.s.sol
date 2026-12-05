// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Script, console} from "forge-std/Script.sol";
import {AllowanceFactory} from "../src/AllowanceFactory.sol";
import {MockUSDC} from "../src/MockUSDC.sol";
import {UniswapV4Swapper} from "../src/UniswapV4Swapper.sol";
import {IPoolManager, V4Constants} from "../src/uniswap/IV4.sol";

/// forge script script/Deploy.s.sol --rpc-url $RPC_URL --private-key $PRIVATE_KEY --broadcast
/// Optional POOL_MANAGER (defaults to Sepolia's v4 PoolManager) for the UniswapV4Swapper.
contract Deploy is Script {
    function run() external {
        address pm = vm.envOr("POOL_MANAGER", V4Constants.SEPOLIA_POOL_MANAGER);
        vm.startBroadcast();
        MockUSDC usdc = new MockUSDC();
        AllowanceFactory factory = new AllowanceFactory();
        UniswapV4Swapper swapper = new UniswapV4Swapper(IPoolManager(pm));
        vm.stopBroadcast();
        console.log("MockUSDC", address(usdc));
        console.log("AllowanceFactory", address(factory));
        console.log("UniswapV4Swapper", address(swapper));
    }
}
