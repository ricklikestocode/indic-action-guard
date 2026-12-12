INSERT INTO customers (customer_id, full_name, phone, kyc_verified) VALUES
    ('CUST101', 'Ravi Teja', '+91-9848012345', TRUE),
    ('CUST102', 'Ananya Sharma', '+91-9820198765', TRUE),
    ('CUST103', 'Karthik Reddy', '+91-9908054321', TRUE),
    ('CUST104', 'Priya Nair', '+91-9745011223', TRUE),
    ('CUST105', 'Suresh Kumar', '+91-9123456789', FALSE);

INSERT INTO upi_transactions (txn_id, customer_id, amount_inr, merchant_upi, status, failure_reason, created_at) VALUES
    ('TXN1001', 'CUST101', 1250.00, 'swiggy@icici', 'FAILED', 'NPCI_BANK_SERVER_TIMEOUT_DEBITED', '2026-12-11 14:20:00'),
    ('TXN1002', 'CUST101', 499.00, 'zomato@okaxis', 'SUCCESS', NULL, '2026-12-11 19:05:00'),
    ('TXN1003', 'CUST101', 2100.00, 'bigbasket@ybl', 'PENDING_REFUND', 'T1_SETTLEMENT_IN_PROGRESS', CURRENT_TIMESTAMP),
    ('TXN1004', 'CUST102', 850.00, 'amazon@apl', 'SUCCESS', NULL, '2026-12-10 11:30:00'),
    ('TXN1005', 'CUST102', 15000.00, 'flipkart@axl', 'FAILED', 'BENEFICIARY_CBS_TIMEOUT_DEBITED', '2026-12-11 16:45:00'),
    ('TXN1006', 'CUST102', 3200.00, 'irctc@sbi', 'FAILED', 'REMITTER_SWITCH_TIMEOUT_DEBITED', '2026-12-12 08:15:00'),
    ('TXN1007', 'CUST103', 640.00, 'zepto@okhdfcbank', 'PENDING_REFUND', 'NPCI_AUTO_REVERSAL_QUEUED', CURRENT_TIMESTAMP),
    ('TXN1008', 'CUST103', 2499.00, 'myntra@icici', 'SUCCESS', NULL, '2026-12-09 20:10:00'),
    ('TXN1009', 'CUST103', 4500.00, 'unknown99@ybl', 'SUCCESS', NULL, '2026-12-12 09:00:00'),
    ('TXN1010', 'CUST104', 9800.00, 'apollo@hdfcbank', 'FAILED', 'ISSUER_DEBIT_CONFIRMED_CREDIT_FAILED', '2026-12-11 22:10:00'),
    ('TXN1011', 'CUST104', 1800.00, 'bookmyshow@okicici', 'PENDING_REFUND', 'DELAYED_SETTLEMENT_CHECK', '2026-12-05 10:00:00'),
    ('TXN1012', 'CUST105', 750.00, 'dmart@sbi', 'FAILED', 'NPCI_BANK_SERVER_TIMEOUT_DEBITED', '2026-12-12 07:30:00');
