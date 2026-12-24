// SPDX-License-Identifier: MIT
pragma solidity ^0.8.0;

import "@openzeppelin/contracts@4.9.6/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts@4.9.6/access/Ownable.sol";

/// @title FPDToken - the custom coin of the Fake Product Detector project
/// @notice Standard ERC-20 coin. Only the ProductRegistry (the "minter") can create reward coins.
contract FPDTokenV1 is ERC20, Ownable {
    address public minter;

    constructor() ERC20("Fake Product Detector Coin", "FPD") {
        // 1,000,000 FPD go to the deployer at the start
        _mint(msg.sender, 1_000_000 * 10 ** decimals());
    }

    /// @notice Owner sets which contract may mint reward coins (the ProductRegistry address).
    function setMinter(address newMinter) external onlyOwner {
        minter = newMinter;
    }

    function mint(address to, uint256 amount) external {
        require(msg.sender == minter, "Not minter");
        _mint(to, amount);
    }
}
