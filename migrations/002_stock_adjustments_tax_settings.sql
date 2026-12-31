-- Migration 002: stock adjustments, tax, shared store settings, product archiving
-- Run this in the Supabase SQL Editor AFTER 001_security_and_atomic_sales.sql (safe to re-run).

-- ---------------------------------------------------------------------------
-- 1. Store settings (one row, shared by every device). Privacy mode stays per device.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS store_settings (
    id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    business_name TEXT NOT NULL DEFAULT 'Reddyagency',
    currency_symbol TEXT NOT NULL DEFAULT '₹',
    tax_percent NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (tax_percent >= 0 AND tax_percent <= 100),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);
INSERT INTO store_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

ALTER TABLE store_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "store_settings_select" ON store_settings;
DROP POLICY IF EXISTS "store_settings_update_admin" ON store_settings;
CREATE POLICY "store_settings_select" ON store_settings FOR SELECT TO authenticated USING (true);
CREATE POLICY "store_settings_update_admin" ON store_settings FOR UPDATE TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

-- ---------------------------------------------------------------------------
-- 2. Product archiving (products with sales history can't be deleted)
-- ---------------------------------------------------------------------------
ALTER TABLE products ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT false;

-- ---------------------------------------------------------------------------
-- 3. Tax on sales. total_amount = subtotal + tax_amount; total_profit excludes tax.
-- ---------------------------------------------------------------------------
ALTER TABLE sales ADD COLUMN IF NOT EXISTS tax_percent NUMERIC(5,2) NOT NULL DEFAULT 0;
ALTER TABLE sales ADD COLUMN IF NOT EXISTS tax_amount NUMERIC NOT NULL DEFAULT 0;

-- Same signature as in 001, now applies store tax and refuses archived products
CREATE OR REPLACE FUNCTION public.create_sale(p_items jsonb, p_payment_method text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_sale_id uuid;
  v_item record;
  v_product products%ROWTYPE;
  v_subtotal numeric := 0;
  v_profit numeric := 0;
  v_tax_percent numeric := 0;
  v_tax numeric := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF p_payment_method IS NULL OR p_payment_method NOT IN ('cash', 'upi', 'card', 'credit') THEN
    RAISE EXCEPTION 'Invalid payment method';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Sale has no items';
  END IF;

  SELECT COALESCE((SELECT tax_percent FROM store_settings WHERE id = 1), 0) INTO v_tax_percent;

  INSERT INTO sales (total_amount, total_profit, payment_method, created_by, tax_percent)
  VALUES (0, 0, p_payment_method, auth.uid(), v_tax_percent)
  RETURNING id INTO v_sale_id;

  -- Merge duplicate products and lock rows in a fixed order to avoid deadlocks
  FOR v_item IN
    SELECT (e->>'product_id')::uuid AS product_id, SUM((e->>'quantity')::numeric) AS quantity
    FROM jsonb_array_elements(p_items) AS e
    GROUP BY 1
    ORDER BY 1
  LOOP
    IF v_item.quantity IS NULL OR v_item.quantity <= 0 THEN
      RAISE EXCEPTION 'Invalid quantity';
    END IF;

    SELECT * INTO v_product FROM products WHERE id = v_item.product_id FOR UPDATE;
    IF NOT FOUND OR v_product.is_archived THEN
      RAISE EXCEPTION 'A product in this sale is no longer available';
    END IF;
    IF v_product.stock_quantity < v_item.quantity THEN
      RAISE EXCEPTION 'Insufficient stock for % (available: %)', v_product.name, v_product.stock_quantity;
    END IF;

    INSERT INTO sale_items (sale_id, product_id, quantity, cost_price, selling_price)
    VALUES (v_sale_id, v_product.id, v_item.quantity, v_product.cost_price, v_product.selling_price);

    UPDATE products
    SET stock_quantity = stock_quantity - v_item.quantity, updated_at = now()
    WHERE id = v_product.id;

    v_subtotal := v_subtotal + v_item.quantity * v_product.selling_price;
    v_profit := v_profit + v_item.quantity * (v_product.selling_price - v_product.cost_price);
  END LOOP;

  v_tax := ROUND(v_subtotal * v_tax_percent / 100, 2);
  UPDATE sales
  SET total_amount = v_subtotal + v_tax, total_profit = v_profit, tax_amount = v_tax
  WHERE id = v_sale_id;
  RETURN v_sale_id;
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Stock adjustments (manual corrections with a reason, kept as history)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS stock_adjustments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    delta NUMERIC(12,3) NOT NULL CHECK (delta <> 0),
    reason TEXT NOT NULL CHECK (reason IN ('received', 'damaged', 'expired', 'returned', 'correction')),
    note TEXT,
    stock_after NUMERIC(12,3) NOT NULL,
    created_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS stock_adjustments_product_idx ON stock_adjustments (product_id, created_at DESC);

ALTER TABLE stock_adjustments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "stock_adjustments_select_admin" ON stock_adjustments;
CREATE POLICY "stock_adjustments_select_admin" ON stock_adjustments FOR SELECT TO authenticated
  USING (public.is_admin());

-- Returns the new stock level. Admin only.
CREATE OR REPLACE FUNCTION public.adjust_stock(p_product_id uuid, p_delta numeric, p_reason text, p_note text DEFAULT NULL)
RETURNS numeric
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_new_stock numeric;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only admins can adjust stock';
  END IF;
  IF p_delta IS NULL OR p_delta = 0 THEN
    RAISE EXCEPTION 'Adjustment must not be zero';
  END IF;

  UPDATE products
  SET stock_quantity = stock_quantity + p_delta, updated_at = now()
  WHERE id = p_product_id AND stock_quantity + p_delta >= 0
  RETURNING stock_quantity INTO v_new_stock;

  IF NOT FOUND THEN
    IF NOT EXISTS (SELECT 1 FROM products WHERE id = p_product_id) THEN
      RAISE EXCEPTION 'Product not found';
    END IF;
    RAISE EXCEPTION 'Stock cannot go below zero';
  END IF;

  INSERT INTO stock_adjustments (product_id, delta, reason, note, stock_after, created_by)
  VALUES (p_product_id, p_delta, p_reason, NULLIF(TRIM(p_note), ''), v_new_stock, auth.uid());

  RETURN v_new_stock;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.adjust_stock(uuid, numeric, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.adjust_stock(uuid, numeric, text, text) TO authenticated;

-- clear_all_data also wipes the adjustment history
CREATE OR REPLACE FUNCTION public.clear_all_data()
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only admins can clear data';
  END IF;
  DELETE FROM stock_adjustments WHERE true;
  DELETE FROM sale_items WHERE true;
  DELETE FROM sales WHERE true;
  DELETE FROM products WHERE true;
  DELETE FROM suppliers WHERE true;
END;
$$;
