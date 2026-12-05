// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {PoolKey, IPoolManager, IPositionManager, IPermit2, V4Constants} from "../src/uniswap/IV4.sol";

/// @notice Helpers to create a hookless Uniswap v4 pool and seed it with a full-range position
///         through PositionManager (MINT_POSITION + SETTLE_PAIR, paid via Permit2). Runs in the caller's
///         context: the caller must hold both tokens.
library V4Pool {
    uint256 internal constant Q96 = 1 << 96;

    function keyFor(address tokenA, address tokenB, uint24 fee, int24 tickSpacing)
        internal
        pure
        returns (PoolKey memory)
    {
        (address c0, address c1) = tokenA < tokenB ? (tokenA, tokenB) : (tokenB, tokenA);
        return PoolKey({currency0: c0, currency1: c1, fee: fee, tickSpacing: tickSpacing, hooks: address(0)});
    }

    /// sqrt(amount1 / amount0) in Q64.96: the price at which the two amounts are equal value.
    function sqrtPriceX96(uint256 amount0, uint256 amount1) internal pure returns (uint160) {
        return uint160(Math.sqrt(Math.mulDiv(amount1, 1 << 192, amount0)));
    }

    /// Initializes `key` at the amounts' price and adds a full-range position owned by `recipient`.
    /// @dev amount0 is for key.currency0, amount1 for key.currency1.
    function createAndSeed(
        IPoolManager poolManager,
        IPositionManager posm,
        PoolKey memory key,
        uint256 amount0,
        uint256 amount1,
        address recipient
    ) internal returns (uint256 tokenId) {
        uint160 sqrtP = sqrtPriceX96(amount0, amount1);
        poolManager.initialize(key, sqrtP);
        tokenId = addFullRange(posm, key, sqrtP, amount0, amount1, recipient);
    }

    function addFullRange(
        IPositionManager posm,
        PoolKey memory key,
        uint160 sqrtP,
        uint256 amount0,
        uint256 amount1,
        address recipient
    ) internal returns (uint256 tokenId) {
        _permit(key.currency0, address(posm));
        _permit(key.currency1, address(posm));

        int24 lower = (V4Constants.MIN_TICK / key.tickSpacing) * key.tickSpacing;
        int24 upper = (V4Constants.MAX_TICK / key.tickSpacing) * key.tickSpacing;
        // Full range needs slightly less than L/sqrtP of token0 and L*sqrtP of token1; keep 0.1% slack.
        uint256 l0 = Math.mulDiv(amount0, sqrtP, Q96);
        uint256 l1 = Math.mulDiv(amount1, Q96, sqrtP);
        uint256 liquidity = Math.min(l0, l1) * 999 / 1000;

        bytes memory actions = abi.encodePacked(V4Constants.MINT_POSITION, V4Constants.SETTLE_PAIR);
        bytes[] memory params = new bytes[](2);
        params[0] = abi.encode(key, lower, upper, liquidity, uint128(amount0), uint128(amount1), recipient, bytes(""));
        params[1] = abi.encode(key.currency0, key.currency1);

        tokenId = posm.nextTokenId();
        posm.modifyLiquidities(abi.encode(actions, params), block.timestamp + 600);
    }

    function _permit(address token, address spender) private {
        IERC20(token).approve(V4Constants.PERMIT2, type(uint256).max);
        IPermit2(V4Constants.PERMIT2).approve(token, spender, type(uint160).max, type(uint48).max);
    }
}
