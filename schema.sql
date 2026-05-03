-- ============================================================
--  PharmTrack  —  DBMS College Project
--  Student : Atishay Jain  |  Roll No : 1024170358
--  Database : MySQL 8.x
-- ============================================================

CREATE DATABASE IF NOT EXISTS pharmtrack_db;
USE pharmtrack_db;

-- ──────────────────────────────────────────────────────────
-- TABLE 1 : Medicines  (Inventory)
-- ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS Medicines (
    id        INT            AUTO_INCREMENT PRIMARY KEY,
    name      VARCHAR(150)   NOT NULL,
    category  VARCHAR(80)    DEFAULT 'General',
    price     DECIMAL(10,2)  NOT NULL CHECK (price >= 0),
    stock     INT            NOT NULL DEFAULT 0 CHECK (stock >= 0)
);

-- ──────────────────────────────────────────────────────────
-- TABLE 2 : Sales  (Invoice header — one row per bill)
-- ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS Sales (
    id             INT            AUTO_INCREMENT PRIMARY KEY,
    invoice_no     VARCHAR(30)    NOT NULL UNIQUE,
    patient_name   VARCHAR(150)   DEFAULT 'Walk-in',
    patient_phone  VARCHAR(20)    DEFAULT '',
    payment_mode   ENUM('CASH','UPI','CARD','CREDIT') DEFAULT 'CASH',
    subtotal       DECIMAL(12,2)  NOT NULL DEFAULT 0,
    discount_amt   DECIMAL(12,2)  NOT NULL DEFAULT 0,
    grand_total    DECIMAL(12,2)  NOT NULL DEFAULT 0,
    sale_date      DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ──────────────────────────────────────────────────────────
-- TABLE 3 : Sales_Items  (Line items — one row per medicine per bill)
-- ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS Sales_Items (
    id             INT            AUTO_INCREMENT PRIMARY KEY,
    sale_id        INT            NOT NULL,
    medicine_id    INT            NOT NULL,
    medicine_name  VARCHAR(150)   NOT NULL,
    unit_price     DECIMAL(10,2)  NOT NULL,
    quantity       INT            NOT NULL CHECK (quantity > 0),
    line_total     DECIMAL(12,2)  NOT NULL,

    FOREIGN KEY (sale_id)     REFERENCES Sales(id)     ON DELETE CASCADE,
    FOREIGN KEY (medicine_id) REFERENCES Medicines(id) ON DELETE RESTRICT
);

-- ──────────────────────────────────────────────────────────
-- TRIGGER : Auto-decrement stock after each line item insert
-- ──────────────────────────────────────────────────────────
DELIMITER $$

CREATE TRIGGER trg_decrement_stock
AFTER INSERT ON Sales_Items
FOR EACH ROW
BEGIN
    DECLARE v_stock INT;
    SELECT stock INTO v_stock FROM Medicines WHERE id = NEW.medicine_id;
    IF v_stock < NEW.quantity THEN
        SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Insufficient stock.';
    END IF;
    UPDATE Medicines SET stock = stock - NEW.quantity WHERE id = NEW.medicine_id;
END$$

DELIMITER ;

-- ──────────────────────────────────────────────────────────
-- SEED DATA
-- ──────────────────────────────────────────────────────────
INSERT INTO Medicines (name, category, price, stock) VALUES
    ('Paracetamol 500mg',  'Analgesic',     5.00,  200),
    ('Amoxicillin 250mg',  'Antibiotic',   22.00,   80),
    ('Metformin 500mg',    'Antidiabetic', 11.00,  150),
    ('Cetirizine 10mg',    'Antihistamine', 7.50,   60),
    ('ORS Sachet',         'Electrolyte',  15.00,   40),
    ('Omeprazole 20mg',    'Antacid',      18.00,  120),
    ('Azithromycin 500mg', 'Antibiotic',   45.00,   50);
