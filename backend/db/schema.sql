CREATE TABLE IF NOT EXISTS customers (
    customer_id VARCHAR(32) PRIMARY KEY,
    full_name VARCHAR(120) NOT NULL,
    phone VARCHAR(20) NOT NULL,
    kyc_verified BOOLEAN NOT NULL
);

CREATE TABLE IF NOT EXISTS upi_transactions (
    txn_id VARCHAR(32) PRIMARY KEY,
    customer_id VARCHAR(32) NOT NULL REFERENCES customers(customer_id),
    amount_inr NUMERIC(10, 2) NOT NULL,
    merchant_upi VARCHAR(120) NOT NULL,
    status VARCHAR(24) NOT NULL CHECK (status IN ('SUCCESS', 'FAILED', 'PENDING_REFUND', 'REFUNDED')),
    failure_reason VARCHAR(200),
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS dispute_tickets (
    ticket_id VARCHAR(36) PRIMARY KEY,
    txn_id VARCHAR(32) NOT NULL REFERENCES upi_transactions(txn_id),
    customer_id VARCHAR(32) NOT NULL REFERENCES customers(customer_id),
    detected_intent VARCHAR(32) NOT NULL,
    verification_status VARCHAR(32) NOT NULL,
    action_taken VARCHAR(200) NOT NULL,
    prev_hash VARCHAR(64) NOT NULL DEFAULT '',
    entry_hash VARCHAR(64) NOT NULL DEFAULT '',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
