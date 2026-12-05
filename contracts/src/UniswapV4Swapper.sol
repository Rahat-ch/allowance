// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {PoolKey, SwapParams, IPoolManager, IUnlockCallback, ISwapper, V4Constants} from "./uniswap/IV4.sol";

/// @title UniswapV4Swapper
/// @notice Stateless exact-input single-pool swap straight against the v4 PoolManager (unlock callback).
///         Only ever spends the caller's own approved tokens, so anyone may use it. ERC-20 pairs only.
contract UniswapV4Swapper is ISwapper, IUnlockCallback {
    using SafeERC20 for IERC20;

    IPoolManager public immutable poolManager;

    error NotPoolManager();
    error NativeNotSupported();
    error TooLittleReceived(uint256 amountOut, uint256 minAmountOut);

    struct Job {
        PoolKey key;
        bool zeroForOne;
        uint256 amountIn;
        uint256 minAmountOut;
        address payer;
        address recipient;
    }

    constructor(IPoolManager poolManager_) {
        poolManager = poolManager_;
    }

    function swapExactIn(
        PoolKey calldata key,
        bool zeroForOne,
        uint256 amountIn,
        uint256 minAmountOut,
        address recipient
    ) external returns (uint256 amountOut) {
        if (key.currency0 == address(0)) revert NativeNotSupported();
        bytes memory res =
            poolManager.unlock(abi.encode(Job(key, zeroForOne, amountIn, minAmountOut, msg.sender, recipient)));
        amountOut = abi.decode(res, (uint256));
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != address(poolManager)) revert NotPoolManager();
        Job memory j = abi.decode(data, (Job));

        int256 delta = poolManager.swap(
            j.key,
            SwapParams({
                zeroForOne: j.zeroForOne,
                amountSpecified: -int256(j.amountIn),
                sqrtPriceLimitX96: j.zeroForOne ? V4Constants.MIN_SQRT_PRICE + 1 : V4Constants.MAX_SQRT_PRICE - 1
            }),
            ""
        );
        int128 d0 = int128(delta >> 128);
        int128 d1 = int128(delta);
        (int128 dIn, int128 dOut) = j.zeroForOne ? (d0, d1) : (d1, d0);
        (address cIn, address cOut) =
            j.zeroForOne ? (j.key.currency0, j.key.currency1) : (j.key.currency1, j.key.currency0);

        uint256 paid = uint256(uint128(-dIn));
        uint256 out = uint256(uint128(dOut));
        if (out < j.minAmountOut) revert TooLittleReceived(out, j.minAmountOut);

        // Pay what we owe: sync, transfer, settle.
        poolManager.sync(cIn);
        IERC20(cIn).safeTransferFrom(j.payer, address(poolManager), paid);
        poolManager.settle();
        // Collect what we're owed.
        poolManager.take(cOut, j.recipient, out);
        return abi.encode(out);
    }
}
