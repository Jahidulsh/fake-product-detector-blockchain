// SPDX-License-Identifier: MIT
pragma solidity ^0.8.0;

interface IFPDToken {
    function mint(address to, uint256 amount) external;
}

/// @title ProductRegistry (gas-optimized)
/// @notice Approved manufacturers register products; anyone can verify for free.
/// Gas savings: small fields (wallet, timestamps, category, dates, flag) are packed into
/// ONE storage slot, dates are stored as day numbers, and owner/token are immutable.
contract ProductRegistryV1 {
    // category codes: 1 Food & Beverage, 2 Medicine, 3 Electronics / Tech, 4 Furniture,
    //                 5 Clothing & Fashion, 6 Cosmetics, 7 Other
    uint8 public constant MAX_CATEGORY = 7;

    /// Input from the manufacturer. Dates are days since 1970-01-01 (0 = not set).
    struct ProductInfo {
        string name;
        string manufacturer;
        uint8 category;
        string companyCode;
        string batchNo;
        uint16 mfgDay;
        uint16 expiryDay;
    }

    /// What verifyProduct returns (unpacked, easy to read).
    struct Product {
        bool exists;
        string name;
        string manufacturer;
        uint8 category;
        string companyCode;
        string batchNo;
        uint16 mfgDay;
        uint16 expiryDay;
        uint256 registeredAt;
        address registeredBy;
        address claimedBy;
        uint256 claimedAt;
    }

    /// How it is stored: 4 text slots + 2 packed slots (instead of ~12 slots).
    struct Record {
        string name;
        string manufacturer;
        string companyCode;
        string batchNo;
        // ---- packed slot 1 (248 bits) ----
        address registeredBy; // 160
        uint40 registeredAt;  // 40
        uint16 mfgDay;        // 16
        uint16 expiryDay;     // 16
        uint8 category;       // 8
        bool exists;          // 8
        // ---- packed slot 2 (200 bits) ----
        address claimedBy;    // 160
        uint40 claimedAt;     // 40
    }

    address public immutable owner;
    IFPDToken public immutable token;
    uint256 public constant CLAIM_REWARD = 10 ether; // 10 FPD (18 decimals)
    mapping(address => bool) public isManufacturer;
    mapping(bytes32 => Record) private records;

    event ManufacturerAdded(address indexed account);
    event ManufacturerRemoved(address indexed account);
    event ProductRegistered(bytes32 indexed productId, address indexed by);
    event ProductClaimed(bytes32 indexed productId, address indexed by);

    modifier onlyOwner() {
        require(msg.sender == owner, "Not owner");
        _;
    }

    modifier onlyManufacturer() {
        require(isManufacturer[msg.sender], "Not an approved manufacturer");
        _;
    }

    constructor(address tokenAddress) {
        require(tokenAddress != address(0), "Token address required");
        token = IFPDToken(tokenAddress);
        owner = msg.sender;
        isManufacturer[msg.sender] = true;
        emit ManufacturerAdded(msg.sender);
    }

    function addManufacturer(address account) external onlyOwner {
        isManufacturer[account] = true;
        emit ManufacturerAdded(account);
    }

    function removeManufacturer(address account) external onlyOwner {
        isManufacturer[account] = false;
        emit ManufacturerRemoved(account);
    }

    /// @notice Register one product. productId is a random bytes32 made by the front-end.
    function registerProduct(bytes32 productId, ProductInfo calldata info) external onlyManufacturer {
        Record storage r = records[productId];
        require(!r.exists, "Product ID already registered");
        require(bytes(info.name).length > 0, "Name required");
        require(info.category > 0 && info.category <= MAX_CATEGORY, "Bad category");
        require(bytes(info.companyCode).length > 0, "Company code required");

        r.name = info.name;
        r.manufacturer = info.manufacturer;
        r.companyCode = info.companyCode;
        r.batchNo = info.batchNo;
        // these six fields share one storage slot, so the compiler writes it once
        r.registeredBy = msg.sender;
        r.registeredAt = uint40(block.timestamp);
        r.mfgDay = info.mfgDay;
        r.expiryDay = info.expiryDay;
        r.category = info.category;
        r.exists = true;

        emit ProductRegistered(productId, msg.sender);
    }

    /// @notice Free read-only check. If exists == false the product is fake/unregistered.
    function verifyProduct(bytes32 productId) external view returns (Product memory p) {
        Record storage r = records[productId];
        p.exists = r.exists;
        if (!p.exists) return p;
        p.name = r.name;
        p.manufacturer = r.manufacturer;
        p.category = r.category;
        p.companyCode = r.companyCode;
        p.batchNo = r.batchNo;
        p.mfgDay = r.mfgDay;
        p.expiryDay = r.expiryDay;
        p.registeredAt = r.registeredAt;
        p.registeredBy = r.registeredBy;
        p.claimedBy = r.claimedBy;
        p.claimedAt = r.claimedAt;
    }

    /// @notice Buyer marks the product as theirs. A second scan then shows a warning,
    /// which exposes a QR code that was copied onto several boxes. The buyer earns 10 FPD.
    function claimProduct(bytes32 productId) external {
        Record storage r = records[productId];
        require(r.exists, "Product not registered");
        require(r.claimedBy == address(0), "Already claimed");
        r.claimedBy = msg.sender;
        r.claimedAt = uint40(block.timestamp);
        token.mint(msg.sender, CLAIM_REWARD);
        emit ProductClaimed(productId, msg.sender);
    }
}
