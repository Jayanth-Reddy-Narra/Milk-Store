-- Migration 001: role-based security + atomic sales
-- Run this in the Supabase SQL Editor AFTER supabase_schema.sql (safe to run on an existing database).
--
-- What it does:
--   * Staff can no longer promote themselves to admin or write to tables directly.
--   * Only admins can manage products/suppliers, delete/restore sales and reset data.
--   * Sales are created, deleted and restored by database functions that run as a single
--     transaction (all-or-nothing) and lock stock rows, so concurrent sales can't oversell.
--   * Prices for a sale are taken from the products table, not from the browser.
--   * Deleting a sale is a soft delete, so "Undo" restores the original sale (same ID and date).
--   * Stock and quantities can be fractional (e.g. 2.5 kg).

-- ---------------------------------------------------------------------------
-- 1. Schema changes
-- ---------------------------------------------------------------------------
ALTER TABLE products ALTER COLUMN stock_quantity TYPE NUMERIC(12,3);
ALTER TABLE products ALTER COLUMN low_stock_threshold TYPE NUMERIC(12,3);
ALTER TABLE sale_items ALTER COLUMN quantity TYPE NUMERIC(12,3);

ALTER TABLE products DROP CONSTRAINT IF EXISTS products_stock_non_negative;
ALTER TABLE sale_items DROP CONSTRAINT IF EXISTS sale_items_quantity_positive;
ALTER TABLE products ADD CONSTRAINT products_stock_non_negative CHECK (stock_quantity >= 0) NOT VALID;
ALTER TABLE sale_items ADD CONSTRAINT sale_items_quantity_positive CHECK (quantity > 0) NOT VALID;

ALTER TABLE sales ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE sales ADD COLUMN IF NOT EXISTS deleted_by UUID REFERENCES profiles(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS sales_created_at_idx ON sales (created_at DESC) WHERE deleted_at IS NULL;

-- Pin search_path on the sign-up trigger function (SECURITY DEFINER best practice)
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, role)
  VALUES (new.id, new.email, 'staff'); -- New users are staff. Promote your first user to admin manually.
  RETURN new;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Helper
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role = 'admin');
$$;

-- ---------------------------------------------------------------------------
-- 3. Row Level Security policies
-- ---------------------------------------------------------------------------
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE sale_items ENABLE ROW LEVEL SECURITY;

-- Remove the old "everyone can do everything" policies
DROP POLICY IF EXISTS "Allow authenticated users full access to profiles" ON profiles;
DROP POLICY IF EXISTS "Allow authenticated users full access to suppliers" ON suppliers;
DROP POLICY IF EXISTS "Allow authenticated users full access to products" ON products;
DROP POLICY IF EXISTS "Allow authenticated users full access to sales" ON sales;
DROP POLICY IF EXISTS "Allow authenticated users full access to sale_items" ON sale_items;

-- Re-runnable: drop the policies this migration creates
DROP POLICY IF EXISTS "profiles_select_own_or_admin" ON profiles;
DROP POLICY IF EXISTS "profiles_update_admin" ON profiles;
DROP POLICY IF EXISTS "suppliers_select" ON suppliers;
DROP POLICY IF EXISTS "suppliers_insert_admin" ON suppliers;
DROP POLICY IF EXISTS "suppliers_update_admin" ON suppliers;
DROP POLICY IF EXISTS "suppliers_delete_admin" ON suppliers;
DROP POLICY IF EXISTS "products_select" ON products;
DROP POLICY IF EXISTS "products_insert_admin" ON products;
DROP POLICY IF EXISTS "products_update_admin" ON products;
DROP POLICY IF EXISTS "products_delete_admin" ON products;
DROP POLICY IF EXISTS "sales_select" ON sales;
DROP POLICY IF EXISTS "sale_items_select" ON sale_items;

-- Profiles: see your own (admins see all). Only admins can change roles. No client inserts/deletes.
CREATE POLICY "profiles_select_own_or_admin" ON profiles FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.is_admin());
CREATE POLICY "profiles_update_admin" ON profiles FOR UPDATE TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Suppliers & products: everyone logged in can read, only admins can write.
CREATE POLICY "suppliers_select" ON suppliers FOR SELECT TO authenticated USING (true);
CREATE POLICY "suppliers_insert_admin" ON suppliers FOR INSERT TO authenticated WITH CHECK (public.is_admin());
CREATE POLICY "suppliers_update_admin" ON suppliers FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "suppliers_delete_admin" ON suppliers FOR DELETE TO authenticated USING (public.is_admin());

CREATE POLICY "products_select" ON products FOR SELECT TO authenticated USING (true);
CREATE POLICY "products_insert_admin" ON products FOR INSERT TO authenticated WITH CHECK (public.is_admin());
CREATE POLICY "products_update_admin" ON products FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "products_delete_admin" ON products FOR DELETE TO authenticated USING (public.is_admin());

-- Sales & items: read-only for clients. All writes go through the functions below.
CREATE POLICY "sales_select" ON sales FOR SELECT TO authenticated USING (true);
CREATE POLICY "sale_items_select" ON sale_items FOR SELECT TO authenticated USING (true);

-- ---------------------------------------------------------------------------
-- 4. Sale functions (each runs as one transaction: any error rolls everything back)
-- ---------------------------------------------------------------------------

-- p_items: [{"product_id": "<uuid>", "quantity": 2}, ...]
CREATE OR REPLACE FUNCTION public.create_sale(p_items jsonb, p_payment_method text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_sale_id uuid;
  v_item record;
  v_product products%ROWTYPE;
  v_total numeric := 0;
  v_profit numeric := 0;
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

  INSERT INTO sales (total_amount, total_profit, payment_method, created_by)
  VALUES (0, 0, p_payment_method, auth.uid())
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
    IF NOT FOUND THEN
      RAISE EXCEPTION 'A product in this sale no longer exists';
    END IF;
    IF v_product.stock_quantity < v_item.quantity THEN
      RAISE EXCEPTION 'Insufficient stock for % (available: %)', v_product.name, v_product.stock_quantity;
    END IF;

    INSERT INTO sale_items (sale_id, product_id, quantity, cost_price, selling_price)
    VALUES (v_sale_id, v_product.id, v_item.quantity, v_product.cost_price, v_product.selling_price);

    UPDATE products
    SET stock_quantity = stock_quantity - v_item.quantity, updated_at = now()
    WHERE id = v_product.id;

    v_total := v_total + v_item.quantity * v_product.selling_price;
    v_profit := v_profit + v_item.quantity * (v_product.selling_price - v_product.cost_price);
  END LOOP;

  UPDATE sales SET total_amount = v_total, total_profit = v_profit WHERE id = v_sale_id;
  RETURN v_sale_id;
END;
$$;

-- Soft-deletes a sale and puts its stock back. Admin only.
CREATE OR REPLACE FUNCTION public.delete_sale(p_sale_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_item record;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only admins can delete sales';
  END IF;

  PERFORM 1 FROM sales WHERE id = p_sale_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sale not found or already deleted';
  END IF;

  FOR v_item IN
    SELECT product_id, SUM(quantity) AS quantity
    FROM sale_items WHERE sale_id = p_sale_id
    GROUP BY product_id ORDER BY product_id
  LOOP
    UPDATE products
    SET stock_quantity = stock_quantity + v_item.quantity, updated_at = now()
    WHERE id = v_item.product_id;
  END LOOP;

  UPDATE sales SET deleted_at = now(), deleted_by = auth.uid() WHERE id = p_sale_id;
END;
$$;

-- Undoes delete_sale: same sale ID and date, stock deducted again. Admin only.
CREATE OR REPLACE FUNCTION public.restore_sale(p_sale_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_item record;
  v_product products%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only admins can restore sales';
  END IF;

  PERFORM 1 FROM sales WHERE id = p_sale_id AND deleted_at IS NOT NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sale not found or not deleted';
  END IF;

  FOR v_item IN
    SELECT product_id, SUM(quantity) AS quantity
    FROM sale_items WHERE sale_id = p_sale_id
    GROUP BY product_id ORDER BY product_id
  LOOP
    SELECT * INTO v_product FROM products WHERE id = v_item.product_id FOR UPDATE;
    IF v_product.stock_quantity < v_item.quantity THEN
      RAISE EXCEPTION 'Cannot restore: not enough stock left for %', v_product.name;
    END IF;
    UPDATE products
    SET stock_quantity = stock_quantity - v_item.quantity, updated_at = now()
    WHERE id = v_item.product_id;
  END LOOP;

  UPDATE sales SET deleted_at = NULL, deleted_by = NULL WHERE id = p_sale_id;
END;
$$;

-- Wipes all business data (keeps user accounts). Admin only.
CREATE OR REPLACE FUNCTION public.clear_all_data()
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only admins can clear data';
  END IF;
  DELETE FROM sale_items WHERE true;
  DELETE FROM sales WHERE true;
  DELETE FROM products WHERE true;
  DELETE FROM suppliers WHERE true;
END;
$$;

-- Only logged-in users may call these functions
REVOKE EXECUTE ON FUNCTION public.create_sale(jsonb, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.delete_sale(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.restore_sale(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.clear_all_data() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_sale(jsonb, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_sale(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.restore_sale(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.clear_all_data() TO authenticated;
