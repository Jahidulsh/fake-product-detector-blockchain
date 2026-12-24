// SPDX-License-Identifier: MIT
pragma solidity ^0.8.0;

interface IFPDToken {
    function mint(address to, uint256 amount) external;
}

/// @title ProductRegistry v2 - Fake Product Detector
/// @notice Approved manufacturers register products; anyone can verify for free.
///
/// What is new compared with v1:
///  1. Two-level storage. The details shared by a whole production batch (name, codes,
///     dates) are stored ONCE as a "model". Each physical item only stores 2 slots:
///     its secret-claim hash and its claim status. Registering many items is far cheaper.
///  2. Hidden claim code. Each item has a short code printed INSIDE the packaging. The
///     chain stores only keccak256(productId, code). Someone who photographs the QR on
///     the outside of the box cannot claim the item.
///  3. Verified manufacturer names. The owner records the company name of each approved
///     wallet, so a registrant cannot type somebody else's brand.
///  4. Failed-claim evidence. A claim with the wrong code is recorded, so a copied QR
///     code is flagged even before the genuine buyer claims.
///  5. Input checks (lengths, dates, category) found missing by the v1 abuse tests.
contract ProductRegistry {
    // category codes: 1 Food & Beverage, 2 Medicine, 3 Electronics / Tech, 4 Furniture,
    //                 5 Clothing & Fashion, 6 Cosmetics, 7 Other
    uint8 public constant MAX_CATEGORY = 7;
    uint256 public constant MAX_TEXT = 64;          // bytes, keeps registration cost bounded
    uint256 public constant MAX_BATCH = 200;        // items per registerItems call
    uint256 public constant CLAIM_REWARD = 10 ether; // 10 FPD (18 decimals)

    /// Manufacturer input. Dates are days since 1970-01-01 (0 = not set).
    struct ModelInfo {
        string name;
        uint8 category;
        string companyCode;
        string batchNo;
        uint16 mfgDay;
        uint16 expiryDay;
    }

    /// Shared details of one batch / product model.
    struct Model {
        string name;
        string companyCode;
        string batchNo;
        // ---- packed slot (240 bits) ----
        address maker;        // 160
        uint40 createdAt;     // 40
        uint16 mfgDay;        // 16
        uint16 expiryDay;     // 16
        uint8 category;       // 8
    }

    /// One physical item: exactly 2 storage slots.
    struct Item {
        bytes32 claimHash;    // slot 1: keccak256(abi.encodePacked(productId, claimCode))
        address claimedBy;    // slot 2: 160
        uint40 claimedAt;     //         40
        uint32 modelId;       //         32   (0 = item does not exist)
        uint16 serial;        //         16   position of the item inside its batch
        uint8 failedClaims;   //          8   wrong-code claim attempts (stops at 255)
    }

    /// What verifyProduct returns.
    struct Product {
        bool exists;
        string name;
        string manufacturer;  // verified company name set by the owner
        bool makerActive;     // false if the manufacturer was later removed
        uint8 category;
        string companyCode;
        string batchNo;
        uint16 mfgDay;
        uint16 expiryDay;
        uint256 registeredAt;
        address registeredBy;
        address claimedBy;
        uint256 claimedAt;
        uint32 modelId;
        uint16 serial;
        uint8 failedClaims;
    }

    address public immutable owner;
    IFPDToken public immutable token;

    mapping(address => bool) public isManufacturer;
    mapping(address => string) public manufacturerName;
    uint32 public modelCount;
    uint256 public itemCount;
    mapping(uint32 => Model) private models;
    mapping(bytes32 => Item) private items;

    event ManufacturerAdded(address indexed account, string name);
    event ManufacturerRemoved(address indexed account);
    event ModelCreated(uint32 indexed modelId, address indexed maker);
    event ProductRegistered(bytes32 indexed productId, uint32 indexed modelId);
    event ProductClaimed(bytes32 indexed productId, address indexed by);
    event ClaimFailed(bytes32 indexed productId, address indexed by, uint8 failedClaims);

    modifier onlyOwner() {
        require(msg.sender == owner, "Not owner");
        _;
    }

    modifier onlyManufacturer() {
        require(isManufacturer[msg.sender], "Not an approved manufacturer");
        _;
    }

    constructor(address tokenAddress, string memory ownerCompany) {
        require(tokenAddress != address(0), "Token address required");
        token = IFPDToken(tokenAddress);
        owner = msg.sender;
        _addManufacturer(msg.sender, ownerCompany);
    }

    // ------------------------------------------------------------------ admin
    function addManufacturer(address account, string calldata companyName) external onlyOwner {
        _addManufacturer(account, companyName);
    }

    function _addManufacturer(address account, string memory companyName) private {
        uint256 len = bytes(companyName).length;
        require(len > 0 && len <= MAX_TEXT, "Bad company name");
        isManufacturer[account] = true;
        manufacturerName[account] = companyName;
        emit ManufacturerAdded(account, companyName);
    }

    /// @notice Stops a wallet from registering. Its old items still verify, but the
    ///         verify page shows that the manufacturer is no longer approved.
    function removeManufacturer(address account) external onlyOwner {
        isManufacturer[account] = false;
        emit ManufacturerRemoved(account);
    }

    // ------------------------------------------------------------------ register
    /// @notice Store the shared details of a batch once. Returns the new model id.
    function createModel(ModelInfo calldata info) public onlyManufacturer returns (uint32 modelId) {
        uint256 n = bytes(info.name).length;
        require(n > 0 && n <= MAX_TEXT, "Bad name length");
        n = bytes(info.companyCode).length;
        require(n > 0 && n <= MAX_TEXT, "Bad company code");
        require(bytes(info.batchNo).length <= MAX_TEXT, "Batch number too long");
        require(info.category > 0 && info.category <= MAX_CATEGORY, "Bad category");
        require(info.expiryDay == 0 || info.expiryDay >= info.mfgDay, "Expiry before manufacture");

        modelId = ++modelCount;
        Model storage m = models[modelId];
        m.name = info.name;
        m.companyCode = info.companyCode;
        m.batchNo = info.batchNo;
        m.maker = msg.sender;
        m.createdAt = uint40(block.timestamp);
        m.mfgDay = info.mfgDay;
        m.expiryDay = info.expiryDay;
        m.category = info.category;
        emit ModelCreated(modelId, msg.sender);
    }

    /// @notice Register many physical items of one model in a single transaction.
    /// @param ids         random 32-byte product IDs made by the front-end (go in the QR)
    /// @param claimHashes keccak256(abi.encodePacked(id, claimCode)) for each item
    function registerItems(uint32 modelId, bytes32[] calldata ids, bytes32[] calldata claimHashes)
        public
        onlyManufacturer
    {
        require(models[modelId].maker == msg.sender, "Not your model");
        uint256 count = ids.length;
        require(count > 0 && count <= MAX_BATCH, "Batch size 1-200");
        require(claimHashes.length == count, "Length mismatch");
        for (uint256 i = 0; i < count; ) {
            _storeItem(ids[i], claimHashes[i], modelId, uint16(i + 1));
            unchecked { ++i; }
        }
        itemCount += count;
    }

    /// @notice Convenience: one model + one item in one transaction.
    function registerProduct(bytes32 productId, ModelInfo calldata info, bytes32 claimHash)
        external
        returns (uint32 modelId)
    {
        modelId = createModel(info); // checks onlyManufacturer
        _storeItem(productId, claimHash, modelId, 1);
        itemCount += 1;
    }

    function _storeItem(bytes32 id, bytes32 claimHash, uint32 modelId, uint16 serial) private {
        Item storage it = items[id];
        require(it.modelId == 0, "Product ID already registered");
        require(claimHash != bytes32(0), "Claim hash required");
        it.claimHash = claimHash;
        it.modelId = modelId;   // modelId and serial share one slot with claimedBy/claimedAt
        it.serial = serial;
        emit ProductRegistered(id, modelId);
    }

    // ------------------------------------------------------------------ verify / claim
    /// @notice Free read-only check. exists == false means fake or unregistered.
    function verifyProduct(bytes32 productId) external view returns (Product memory p) {
        Item storage it = items[productId];
        if (it.modelId == 0) return p;
        Model storage m = models[it.modelId];
        p.exists = true;
        p.name = m.name;
        p.manufacturer = manufacturerName[m.maker];
        p.makerActive = isManufacturer[m.maker];
        p.category = m.category;
        p.companyCode = m.companyCode;
        p.batchNo = m.batchNo;
        p.mfgDay = m.mfgDay;
        p.expiryDay = m.expiryDay;
        p.registeredAt = m.createdAt;
        p.registeredBy = m.maker;
        p.claimedBy = it.claimedBy;
        p.claimedAt = it.claimedAt;
        p.modelId = it.modelId;
        p.serial = it.serial;
        p.failedClaims = it.failedClaims;
    }

    /// @notice Buyer proves they hold the code from inside the box and becomes the owner
    ///         of the record. Later scans of the same QR show "already claimed", which
    ///         exposes copied QR codes. The buyer earns 10 FPD.
    ///         A WRONG code does not revert: it is counted on-chain (failedClaims), so the
    ///         next person who scans a copy of this QR code also sees a warning.
    /// @return success true if the item is now owned by the caller
    function claimProduct(bytes32 productId, string calldata claimCode) external returns (bool success) {
        Item storage it = items[productId];
        require(it.modelId != 0, "Product not registered");
        require(it.claimedBy == address(0), "Already claimed");
        require(msg.sender != models[it.modelId].maker, "Manufacturer cannot claim");
        if (keccak256(abi.encodePacked(productId, claimCode)) != it.claimHash) {
            if (it.failedClaims < type(uint8).max) it.failedClaims += 1;
            emit ClaimFailed(productId, msg.sender, it.failedClaims);
            return false;
        }
        it.claimedBy = msg.sender;
        it.claimedAt = uint40(block.timestamp);
        token.mint(msg.sender, CLAIM_REWARD);
        emit ProductClaimed(productId, msg.sender);
        return true;
    }
}
