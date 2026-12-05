// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Allowance} from "./Allowance.sol";

/// @notice Deploys one Allowance per Owner and Agent, optionally funding it in the same call.
contract AllowanceFactory {
    using SafeERC20 for IERC20;

    event AllowanceCreated(address indexed owner, address indexed agent, address allowance, address token);

    mapping(address => address[]) internal _byOwner;

    /// @param funding Tokens pulled from the caller into the new Allowance (needs prior ERC-20 approval).
    function create(
        address agent,
        uint64 agentExpiry,
        IERC20 token,
        Allowance.Policy calldata policy,
        address[] calldata payees,
        uint256 funding
    ) external returns (Allowance a) {
        a = new Allowance(msg.sender, agent, agentExpiry, token, policy, payees);
        _byOwner[msg.sender].push(address(a));
        if (funding > 0) token.safeTransferFrom(msg.sender, address(a), funding);
        emit AllowanceCreated(msg.sender, agent, address(a), address(token));
    }

    function allowancesOf(address owner) external view returns (address[] memory) {
        return _byOwner[owner];
    }
}
