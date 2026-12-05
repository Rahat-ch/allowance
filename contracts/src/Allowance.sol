// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {EnumerableSet} from "@openzeppelin/contracts/utils/structs/EnumerableSet.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title Allowance
/// @notice One Owner's budget for exactly one Agent, in a single ERC-20 token, governed by one Policy.
///         The Agent can only ask to spend. Spends at or below the Auto Limit are paid at once;
///         spends above it wait for the Owner; anything that breaks the Policy reverts (Blocked).
/// @dev Rolling limits use hourly buckets. A spend reserves its amount against the Daily Cap the
///      moment it is Approved or Pending, so no mix of small, split or retried spends can exceed it.
contract Allowance is ReentrancyGuard {
    using SafeERC20 for IERC20;
    using EnumerableSet for EnumerableSet.Bytes32Set;

    // ---------------------------------------------------------------- types

    struct Policy {
        /// Most that Approved and Pending spends may reserve over any rolling 24 hours.
        uint128 dailyCap;
        /// Largest spend paid without the Owner.
        uint128 autoLimit;
        /// Largest single spend allowed at all, even with the Owner's approval.
        uint128 hardCeiling;
        /// Most Approved and Pending spends per rolling hour.
        uint32 velocityLimit;
    }

    enum Status {
        None,
        Pending, // waiting for the Owner; holds a Reservation
        Paid, // money left the Allowance
        Rejected, // Owner turned it down
        Expired, // nobody decided within PENDING_TTL
        Cancelled // ended by Revoke
    }

    struct Request {
        address payee;
        uint128 amount;
        uint64 requestedAt;
        uint64 reservedHour; // bucket holding its Reservation
        Status status;
        bytes32 memoHash;
    }

    // ---------------------------------------------------------------- constants

    uint256 public constant HOUR = 1 hours;
    /// Buckets in the Daily Cap window: this hour and the 24 before it.
    uint256 public constant DAY_BUCKETS = 25;
    /// Buckets in the Velocity window: this hour and the one before it.
    uint256 public constant VELOCITY_BUCKETS = 2;
    /// A Pending spend expires this long after it was requested.
    uint256 public constant PENDING_TTL = 24 hours;

    // ---------------------------------------------------------------- state

    address public immutable owner;
    IERC20 public immutable token;
    address public agent;
    /// Unix time after which the Agent can no longer spend: the Agent's access is temporary.
    uint64 public agentExpiry;

    Policy public policy;
    bool public paused;
    bool public revoked;

    mapping(address => bool) public isPayee;
    mapping(uint256 => uint256) public reservedIn; // hour => amount
    mapping(uint256 => uint256) public countIn; // hour => spends
    mapping(bytes32 => Request) internal _requests;
    EnumerableSet.Bytes32Set internal _open;

    /// Sum of Pending amounts: funds the Owner can't withdraw.
    uint256 public held;

    // ---------------------------------------------------------------- events

    event SpendPaid(bytes32 indexed requestId, address indexed payee, uint256 amount, bool byOwner);
    event SpendPending(
        bytes32 indexed requestId, address indexed payee, uint256 amount, uint256 expiresAt, string memo
    );
    event SpendClosed(bytes32 indexed requestId, Status status);
    event PolicySet(Policy policy);
    event PayeeSet(address indexed payee, bool allowed);
    event Paused(bool paused);
    event Revoked(uint256 cancelled);
    event AgentSet(address indexed agent, uint64 expiry);
    event Withdrawn(address indexed to, uint256 amount);

    // ---------------------------------------------------------------- errors (Blocked reasons)

    error NotOwner();
    error NotAgent();
    error IsPaused();
    error IsRevoked();
    error AgentExpired(uint256 expiredAt);
    error UnknownPayee(address payee);
    error OverHardCeiling(uint256 amount, uint256 hardCeiling);
    /// @param retryAfter unix time from which it fits; 0 if it never can.
    error DailyCapExceeded(uint256 used, uint256 cap, uint256 retryAfter);
    error VelocityExceeded(uint256 used, uint256 limit, uint256 retryAfter);
    error IdempotencyConflict(bytes32 requestId);
    error InvalidRequest();
    error InvalidPolicy();
    error NotPending(bytes32 requestId, Status status);
    error InsufficientFree(uint256 requested, uint256 free);

    // ---------------------------------------------------------------- setup

    constructor(
        address owner_,
        address agent_,
        uint64 agentExpiry_,
        IERC20 token_,
        Policy memory policy_,
        address[] memory payees
    ) {
        if (owner_ == address(0) || agent_ == address(0) || address(token_) == address(0)) {
            revert InvalidRequest();
        }
        owner = owner_;
        token = token_;
        _setAgent(agent_, agentExpiry_);
        _setPolicy(policy_);
        for (uint256 i; i < payees.length; ++i) {
            isPayee[payees[i]] = true;
            emit PayeeSet(payees[i], true);
        }
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    // ---------------------------------------------------------------- agent

    /// @notice The Agent asks to pay `amount` to `payee`.
    /// @param requestId The Agent's idempotency key. An identical retry returns the current status
    ///        and never pays twice; a retry with different details reverts IdempotencyConflict.
    /// @return status Paid (at or below the Auto Limit) or Pending (waiting for the Owner).
    function spend(bytes32 requestId, address payee, uint256 amount, string calldata memo)
        external
        nonReentrant
        returns (Status status)
    {
        if (msg.sender != agent) revert NotAgent();
        if (requestId == bytes32(0) || amount == 0) revert InvalidRequest();

        Request storage r = _requests[requestId];
        if (r.status != Status.None) {
            if (r.payee != payee || r.amount != amount || r.memoHash != keccak256(bytes(memo))) {
                revert IdempotencyConflict(requestId);
            }
            _applyExpiry(requestId, r);
            return r.status;
        }

        _check(payee, amount);

        uint256 hour = block.timestamp / HOUR;
        reservedIn[hour] += amount;
        countIn[hour] += 1;

        r.payee = payee;
        r.amount = uint128(amount);
        r.requestedAt = uint64(block.timestamp);
        r.reservedHour = uint64(hour);
        r.memoHash = keccak256(bytes(memo));

        if (amount <= policy.autoLimit) {
            r.status = Status.Paid;
            token.safeTransfer(payee, amount);
            emit SpendPaid(requestId, payee, amount, false);
        } else {
            if (amount > _free()) revert InsufficientFree(amount, _free());
            r.status = Status.Pending;
            held += amount;
            _open.add(requestId);
            emit SpendPending(requestId, payee, amount, block.timestamp + PENDING_TTL, memo);
        }
        return r.status;
    }

    /// @notice What `spend` would do right now, without doing it. Reverts with the same Blocked error.
    function preview(address payee, uint256 amount) external view returns (Status) {
        _check(payee, amount);
        return amount <= policy.autoLimit ? Status.Paid : Status.Pending;
    }

    // ---------------------------------------------------------------- owner: decisions

    /// @notice Approve a Pending spend and pay it now. Allowlist and Hard Ceiling are re-checked.
    function approve(bytes32 requestId) external onlyOwner nonReentrant {
        Request storage r = _decidable(requestId);
        if (!isPayee[r.payee]) revert UnknownPayee(r.payee);
        if (r.amount > policy.hardCeiling) revert OverHardCeiling(r.amount, policy.hardCeiling);
        if (revoked) revert IsRevoked();

        // Move the Reservation to now so it counts for a full window from payment.
        uint256 hour = block.timestamp / HOUR;
        if (r.reservedHour != hour) {
            reservedIn[r.reservedHour] -= r.amount;
            reservedIn[hour] += r.amount;
            r.reservedHour = uint64(hour);
        }
        held -= r.amount;
        _open.remove(requestId);
        r.status = Status.Paid;
        token.safeTransfer(r.payee, r.amount);
        emit SpendPaid(requestId, r.payee, r.amount, true);
    }

    function reject(bytes32 requestId) external onlyOwner {
        Request storage r = _decidable(requestId);
        _close(requestId, r, Status.Rejected);
    }

    /// @notice Anyone may apply a due expiry, releasing its Reservation.
    function expire(bytes32 requestId) external returns (Status) {
        Request storage r = _requests[requestId];
        _applyExpiry(requestId, r);
        return r.status;
    }

    // ---------------------------------------------------------------- owner: controls

    function pause() external onlyOwner {
        paused = true;
        emit Paused(true);
    }

    function unpause() external onlyOwner {
        if (revoked) revert IsRevoked();
        paused = false;
        emit Paused(false);
    }

    /// @notice Permanently remove the Agent and cancel every open spend.
    function revoke() external onlyOwner {
        if (revoked) revert IsRevoked();
        revoked = true;
        uint256 n = _open.length();
        while (_open.length() > 0) {
            bytes32 id = _open.at(_open.length() - 1);
            _close(id, _requests[id], Status.Cancelled);
        }
        emit Revoked(n);
    }

    /// @notice Replace the Agent's key and/or extend or shorten its access.
    function setAgent(address newAgent, uint64 expiry) external onlyOwner {
        if (revoked) revert IsRevoked();
        _setAgent(newAgent, expiry);
    }

    function setPolicy(Policy calldata p) external onlyOwner {
        _setPolicy(p);
    }

    function setPayee(address payee, bool allowed) external onlyOwner {
        isPayee[payee] = allowed;
        emit PayeeSet(payee, allowed);
    }

    /// @notice Withdraw funds not held by Pending spends.
    function withdraw(address to, uint256 amount) external onlyOwner nonReentrant {
        uint256 avail = _free();
        if (amount > avail) revert InsufficientFree(amount, avail);
        token.safeTransfer(to, amount);
        emit Withdrawn(to, amount);
    }

    // ---------------------------------------------------------------- views

    function getRequest(bytes32 requestId) external view returns (Request memory r) {
        r = _requests[requestId];
        if (r.status == Status.Pending && block.timestamp >= r.requestedAt + PENDING_TTL) r.status = Status.Expired;
    }

    function openRequests() external view returns (bytes32[] memory) {
        return _open.values();
    }

    function usedInWindow() public view returns (uint256 used) {
        uint256 now_ = block.timestamp / HOUR;
        for (uint256 h = _windowStart(now_, DAY_BUCKETS); h <= now_; ++h) used += reservedIn[h];
    }

    function velocityUsed() public view returns (uint256 used) {
        uint256 now_ = block.timestamp / HOUR;
        for (uint256 h = _windowStart(now_, VELOCITY_BUCKETS); h <= now_; ++h) used += countIn[h];
    }

    /// @notice Daily Cap left right now.
    function available() external view returns (uint256) {
        uint256 used = usedInWindow();
        return used >= policy.dailyCap ? 0 : policy.dailyCap - used;
    }

    function free() external view returns (uint256) {
        return _free();
    }

    // ---------------------------------------------------------------- internal

    function _check(address payee, uint256 amount) internal view {
        if (revoked) revert IsRevoked();
        if (paused) revert IsPaused();
        if (block.timestamp >= agentExpiry) revert AgentExpired(agentExpiry);
        if (!isPayee[payee]) revert UnknownPayee(payee);
        Policy memory p = policy;
        if (amount > p.hardCeiling) revert OverHardCeiling(amount, p.hardCeiling);

        uint256 now_ = block.timestamp / HOUR;

        uint256 used = usedInWindow();
        if (used + amount > p.dailyCap) {
            uint256 retryAfter;
            if (amount <= p.dailyCap) {
                // Walk the window oldest first: bucket h leaves it when hour h + DAY_BUCKETS starts.
                uint256 still = used;
                for (uint256 h = _windowStart(now_, DAY_BUCKETS); h <= now_; ++h) {
                    still -= reservedIn[h];
                    if (still + amount <= p.dailyCap) {
                        retryAfter = (h + DAY_BUCKETS) * HOUR;
                        break;
                    }
                }
            }
            revert DailyCapExceeded(used, p.dailyCap, retryAfter);
        }

        uint256 vUsed = velocityUsed();
        if (vUsed >= p.velocityLimit) {
            uint256 retryAfter = countIn[now_] < p.velocityLimit ? (now_ + 1) * HOUR : (now_ + VELOCITY_BUCKETS) * HOUR;
            revert VelocityExceeded(vUsed, p.velocityLimit, retryAfter);
        }
    }

    function _decidable(bytes32 requestId) internal returns (Request storage r) {
        r = _requests[requestId];
        _applyExpiry(requestId, r);
        if (r.status != Status.Pending) revert NotPending(requestId, r.status);
    }

    function _applyExpiry(bytes32 requestId, Request storage r) internal {
        if (r.status == Status.Pending && block.timestamp >= r.requestedAt + PENDING_TTL) {
            _close(requestId, r, Status.Expired);
        }
    }

    /// Ends a Pending spend without paying: releases its Reservation (Velocity is never given back).
    function _close(bytes32 requestId, Request storage r, Status status) internal {
        reservedIn[r.reservedHour] -= r.amount;
        held -= r.amount;
        _open.remove(requestId);
        r.status = status;
        emit SpendClosed(requestId, status);
    }

    function _free() internal view returns (uint256) {
        uint256 bal = token.balanceOf(address(this));
        return bal > held ? bal - held : 0;
    }

    function _setPolicy(Policy memory p) internal {
        if (
            p.dailyCap == 0 || p.hardCeiling == 0 || p.velocityLimit == 0 || p.autoLimit > p.hardCeiling
                || p.autoLimit > p.dailyCap
        ) revert InvalidPolicy();
        policy = p;
        emit PolicySet(p);
    }

    function _setAgent(address agent_, uint64 expiry) internal {
        if (agent_ == address(0) || expiry <= block.timestamp) revert InvalidRequest();
        agent = agent_;
        agentExpiry = expiry;
        emit AgentSet(agent_, expiry);
    }

    function _windowStart(uint256 now_, uint256 buckets) internal pure returns (uint256) {
        return now_ >= buckets - 1 ? now_ - (buckets - 1) : 0;
    }
}
