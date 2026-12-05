// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Allowance} from "./Allowance.sol";

interface IMintable {
    function mint(address to, uint256 amount) external;
}

/// @notice Deploys one Allowance per Owner and Agent, optionally funding it in the same call.
contract AllowanceFactory {
    using SafeERC20 for IERC20;

    event AllowanceCreated(address indexed owner, address indexed agent, address allowance, address token);

    error AgentTaken(address agent, address allowance);
    error GasTransferFailed();

    mapping(address => address[]) internal _byOwner;
    /// The Allowance an Agent key spends from (one per Agent key).
    mapping(address => address) public allowanceOfAgent;

    struct Setup {
        address owner;
        address agent;
        uint64 agentExpiry;
        IERC20 token;
        Allowance.Policy policy;
        address[] payees;
        address swapper;
        Allowance.SwapInit[] pools;
    }

    /// @notice Create an Allowance owned by the caller (no swap setup).
    /// @param funding Tokens pulled from the caller into the new Allowance (needs prior ERC-20 approval).
    function create(
        address agent,
        uint64 agentExpiry,
        IERC20 token,
        Allowance.Policy calldata policy,
        address[] calldata payees,
        uint256 funding
    ) external returns (Allowance a) {
        a = _deploy(msg.sender, agent, agentExpiry, token, policy, payees, address(0), new Allowance.SwapInit[](0));
        if (funding > 0) token.safeTransferFrom(msg.sender, address(a), funding);
    }

    /// @notice One-transaction onboarding: deploy for `s.owner` (the caller or e.g. a governed account),
    ///         configure swaps, fund it, and forward `msg.value` to the Agent as gas.
    /// @param funding    Tokens pulled from the caller (needs prior ERC-20 approval).
    /// @param testMint   Testnet only: tokens minted straight into the Allowance (token must expose mint).
    function createFor(Setup calldata s, uint256 funding, uint256 testMint) external payable returns (Allowance a) {
        a = _deploy(s.owner, s.agent, s.agentExpiry, s.token, s.policy, s.payees, s.swapper, s.pools);
        if (funding > 0) s.token.safeTransferFrom(msg.sender, address(a), funding);
        if (testMint > 0) IMintable(address(s.token)).mint(address(a), testMint);
        if (msg.value > 0) {
            (bool ok,) = s.agent.call{value: msg.value}("");
            if (!ok) revert GasTransferFailed();
        }
    }

    function allowancesOf(address owner) external view returns (address[] memory) {
        return _byOwner[owner];
    }

    function _deploy(
        address owner,
        address agent,
        uint64 agentExpiry,
        IERC20 token,
        Allowance.Policy memory policy,
        address[] memory payees,
        address swapper,
        Allowance.SwapInit[] memory pools
    ) internal returns (Allowance a) {
        address existing = allowanceOfAgent[agent];
        if (existing != address(0)) revert AgentTaken(agent, existing);
        a = new Allowance(owner, agent, agentExpiry, token, policy, payees, swapper, pools);
        _byOwner[owner].push(address(a));
        allowanceOfAgent[agent] = address(a);
        emit AllowanceCreated(owner, agent, address(a), address(token));
    }
}
