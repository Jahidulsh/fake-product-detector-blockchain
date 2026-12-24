// SPDX-License-Identifier: MIT
pragma solidity ^0.8.0;

import "@openzeppelin/contracts@4.9.6/token/ERC20/extensions/ERC20Capped.sol";
import "@openzeppelin/contracts@4.9.6/access/Ownable.sol";

/// @title FPDToken - reward coin of the Fake Product Detector project
/// @notice ERC-20 with a hard supply cap. The minter (the ProductRegistry) can be set
///         only ONCE, so the owner cannot later point minting at another wallet.
contract FPDToken is ERC20Capped, Ownable {
    address public minter;

    event MinterSet(address indexed minter);

    constructor()
        ERC20("Fake Product Detector Coin", "FPD")
        ERC20Capped(10_000_000 * 10 ** 18)          // never more than 10 million FPD
    {
        _mint(msg.sender, 1_000_000 * 10 ** decimals()); // 1 million to the deployer
    }

    /// @notice Set the ProductRegistry address. Works one time only.
    function setMinter(address newMinter) external onlyOwner {
        require(minter == address(0), "Minter already set");
        require(newMinter != address(0), "Zero address");
        minter = newMinter;
        emit MinterSet(newMinter);
    }

    function mint(address to, uint256 amount) external {
        require(msg.sender == minter, "Not minter");
        _mint(to, amount); // ERC20Capped reverts above the cap
    }
}
