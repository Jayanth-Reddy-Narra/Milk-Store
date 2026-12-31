// Supabase Setup
// REPLACE THESE with your actual Supabase project URL and anon key
const SUPABASE_URL = "https://jrvyzzikpfaohjkypvmz.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_I9NalIe1-cp_-G_ZszMhLg_AO66KUwI";

const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// Supabase returns at most 1000 rows per request; larger reads are paged
const PAGE_SIZE = 1000;

// State
let session = null;
let currentUserProfile = null;
let authListenerRegistered = false;

// Store settings (business name, currency, tax) live in Supabase and are shared by every device.
// Privacy mode is per device (localStorage).
const DEVICE_SETTINGS_KEY = 'milkStore:settings';
const DEFAULT_STORE_SETTINGS = { businessName: "Reddyagency", currency: "₹", taxPercent: 0 };
const THEMES = ['glass', 'milk'];
const DEFAULT_DEVICE_SETTINGS = { privacyMode: false, theme: 'glass' };

function loadDeviceSettings() {
    try {
        const saved = JSON.parse(localStorage.getItem(DEVICE_SETTINGS_KEY));
        if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
            return {
                privacyMode: saved.privacyMode === true,
                theme: THEMES.includes(saved.theme) ? saved.theme : DEFAULT_DEVICE_SETTINGS.theme
            };
        }
    } catch {
        // Corrupted or unavailable storage: fall back to defaults
    }
    return { ...DEFAULT_DEVICE_SETTINGS };
}

let storeSettings = { ...DEFAULT_STORE_SETTINGS };
let deviceSettings = loadDeviceSettings();

// Normalises Supabase write responses. `rows` is passed for update/delete calls,
// where Row Level Security silently matches 0 rows instead of returning an error.
function writeResult(error, rows) {
    if (error) return { success: false, message: error.message };
    if (rows && rows.length === 0) return { success: false, message: 'You do not have permission to do this.' };
    return { success: true };
}

// Runs a query builder factory page by page until all rows are read
async function fetchAllRows(buildQuery) {
    const rows = [];
    for (let from = 0; ; from += PAGE_SIZE) {
        const { data, error } = await buildQuery().range(from, from + PAGE_SIZE - 1);
        if (error) throw error;
        rows.push(...data);
        if (data.length < PAGE_SIZE) return rows;
    }
}

function mapProduct(p) {
    return {
        id: p.id,
        name: p.name,
        category: p.category,
        unit: p.unit,
        costPrice: parseFloat(p.cost_price),
        sellingPrice: parseFloat(p.selling_price),
        stockQuantity: parseFloat(p.stock_quantity),
        lowStockThreshold: p.low_stock_threshold === null ? null : parseFloat(p.low_stock_threshold),
        supplierId: p.supplier_id,
        isArchived: p.is_archived === true,
        createdAt: p.created_at,
        updatedAt: p.updated_at
    };
}

function mapSale(sale) {
    return {
        id: sale.id,
        totalAmount: parseFloat(sale.total_amount),
        totalProfit: parseFloat(sale.total_profit),
        taxAmount: parseFloat(sale.tax_amount ?? 0),
        taxPercent: parseFloat(sale.tax_percent ?? 0),
        paymentMethod: sale.payment_method,
        createdAt: sale.created_at,
        items: (sale.sale_items || []).map(i => ({
            productId: i.product_id,
            quantity: parseFloat(i.quantity),
            costPrice: parseFloat(i.cost_price),
            sellingPrice: parseFloat(i.selling_price)
        }))
    };
}

function productPayload(product) {
    const payload = {};
    if (product.name !== undefined) payload.name = product.name;
    if (product.category !== undefined) payload.category = product.category;
    if (product.unit !== undefined) payload.unit = product.unit;
    if (product.costPrice !== undefined) payload.cost_price = product.costPrice;
    if (product.sellingPrice !== undefined) payload.selling_price = product.sellingPrice;
    if (product.stockQuantity !== undefined) payload.stock_quantity = product.stockQuantity;
    if (product.lowStockThreshold !== undefined) payload.low_stock_threshold = product.lowStockThreshold;
    if (product.supplierId !== undefined) payload.supplier_id = product.supplierId;
    if (product.isArchived !== undefined) payload.is_archived = product.isArchived;
    return payload;
}

// Data Access Object (Async)
const DB = {
    // ---- AUTH ----
    initAuth: async () => {
        if (!supabaseClient) return false;
        const { data } = await supabaseClient.auth.getSession();
        session = data.session;
        if (session) {
            await DB.fetchProfile(session.user.id);
        }

        if (!authListenerRegistered) {
            authListenerRegistered = true;
            supabaseClient.auth.onAuthStateChange((event, currentSession) => {
                const wasSignedIn = !!session;
                session = currentSession;
                if (!session) {
                    currentUserProfile = null;
                    if (wasSignedIn) window.dispatchEvent(new Event('auth:signedout'));
                }
            });
        }
        return session;
    },
    login: async (email, password) => {
        return await supabaseClient.auth.signInWithPassword({ email, password });
    },
    logout: async () => {
        await supabaseClient.auth.signOut();
    },
    fetchProfile: async (userId) => {
        const { data } = await supabaseClient.from('profiles').select('*').eq('id', userId).single();
        if (data) currentUserProfile = data;
        return data;
    },
    getProfile: () => currentUserProfile,
    isAdmin: () => !!currentUserProfile && currentUserProfile.role === 'admin',
    getSession: () => session,

    // ---- SETTINGS ----
    getSettings: () => ({ ...storeSettings, ...deviceSettings }),
    loadStoreSettings: async () => {
        const { data, error } = await supabaseClient.from('store_settings').select('*').eq('id', 1).maybeSingle();
        if (!error && data) {
            storeSettings = {
                businessName: data.business_name,
                currency: data.currency_symbol,
                taxPercent: parseFloat(data.tax_percent)
            };
        }
        return DB.getSettings();
    },
    saveStoreSettings: async ({ businessName, currency, taxPercent }) => {
        const { data, error } = await supabaseClient.from('store_settings')
            .update({ business_name: businessName, currency_symbol: currency, tax_percent: taxPercent, updated_at: new Date().toISOString() })
            .eq('id', 1)
            .select('id');
        const result = writeResult(error, data);
        if (result.success) storeSettings = { businessName, currency, taxPercent };
        return result;
    },
    saveDeviceSettings: (newSettings) => {
        deviceSettings = { ...deviceSettings, ...newSettings };
        try {
            localStorage.setItem(DEVICE_SETTINGS_KEY, JSON.stringify(deviceSettings));
        } catch {
            // Storage full or blocked: settings still apply for this session
        }
    },

    // ---- PRODUCTS ----
    // Includes archived products (needed for names in reports); views filter them out.
    getProducts: async () => {
        try {
            const rows = await fetchAllRows(() => supabaseClient.from('products').select('*').order('name').order('id'));
            return rows.map(mapProduct);
        } catch {
            return [];
        }
    },
    getProduct: async (id) => {
        const { data, error } = await supabaseClient.from('products').select('*').eq('id', id).single();
        if (error || !data) return null;
        return mapProduct(data);
    },
    addProduct: async (product) => {
        const { error } = await supabaseClient.from('products').insert([productPayload(product)]);
        return writeResult(error);
    },
    updateProduct: async (id, updates) => {
        const payload = productPayload(updates);
        payload.updated_at = new Date().toISOString();

        // .select() so a write blocked by RLS (0 rows) is reported instead of looking successful
        const { data, error } = await supabaseClient.from('products').update(payload).eq('id', id).select('id');
        return writeResult(error, data);
    },
    deleteProduct: async (id) => {
        const { data, error } = await supabaseClient.from('products').delete().eq('id', id).select('id');
        if (error && error.code === '23503') {
            return { success: false, hasSales: true, message: 'This product has sales history and cannot be deleted.' };
        }
        return writeResult(error, data);
    },
    // Manual stock correction, logged with a reason (see migrations/002). Admin only.
    adjustStock: async (id, delta, reason, note) => {
        const { data, error } = await supabaseClient.rpc('adjust_stock', {
            p_product_id: id, p_delta: delta, p_reason: reason, p_note: note || null
        });
        if (error) return { success: false, message: error.message };
        return { success: true, newStock: parseFloat(data) };
    },

    // ---- SALES ----
    // Sales are written only through database functions (see migrations/), which run as one
    // transaction, lock stock rows and use the current prices from the products table.
    // `from`/`to` are optional Dates (to is exclusive).
    getSales: async ({ from, to } = {}) => {
        try {
            const rows = await fetchAllRows(() => {
                let q = supabaseClient.from('sales').select('*, sale_items(*)').is('deleted_at', null);
                if (from) q = q.gte('created_at', from.toISOString());
                if (to) q = q.lt('created_at', to.toISOString());
                return q.order('created_at', { ascending: false }).order('id');
            });
            return rows.map(mapSale);
        } catch {
            return [];
        }
    },
    addSale: async (saleData) => {
        const { data, error } = await supabaseClient.rpc('create_sale', {
            p_items: saleData.items.map(i => ({ product_id: i.productId, quantity: i.quantity })),
            p_payment_method: saleData.paymentMethod
        });
        if (error) return { success: false, message: error.message };
        return { success: true, saleId: data };
    },
    deleteSale: async (id) => {
        const { error } = await supabaseClient.rpc('delete_sale', { p_sale_id: id });
        return writeResult(error);
    },
    undoDeleteSale: async (id) => {
        const { error } = await supabaseClient.rpc('restore_sale', { p_sale_id: id });
        return writeResult(error);
    },

    // ---- SUPPLIERS ----
    getSuppliers: async () => {
        const { data, error } = await supabaseClient.from('suppliers').select('*').order('name');
        return error ? [] : (data || []);
    },
    addSupplier: async (supplier) => {
        const { error } = await supabaseClient.from('suppliers').insert([supplier]);
        return writeResult(error);
    },
    updateSupplier: async (id, updates) => {
        const { data, error } = await supabaseClient.from('suppliers').update(updates).eq('id', id).select('id');
        return writeResult(error, data);
    },
    deleteSupplier: async (id) => {
        const { data, error } = await supabaseClient.from('suppliers').delete().eq('id', id).select('id');
        return writeResult(error, data);
    },

    // ---- DATA MANAGEMENT ----
    // Adds suppliers, then products (re-linking supplierId to the new supplier IDs). Admin only via RLS.
    importBackup: async (suppliers, products) => {
        const supplierIdMap = {};
        if (suppliers.length) {
            const rows = suppliers.map(s => ({
                name: s.name.trim(),
                phone: s.phone ?? null,
                address: s.address ?? null,
                notes: s.notes ?? null
            }));
            const { data, error } = await supabaseClient.from('suppliers').insert(rows).select('id');
            if (error) return { success: false, message: error.message };
            suppliers.forEach((s, i) => { if (s.id) supplierIdMap[s.id] = data[i].id; });
        }
        if (products.length) {
            const rows = products.map(p => productPayload({
                name: p.name.trim(),
                category: p.category ?? null,
                unit: p.unit ?? null,
                costPrice: p.costPrice,
                sellingPrice: p.sellingPrice,
                stockQuantity: p.stockQuantity,
                lowStockThreshold: p.lowStockThreshold ?? 5,
                supplierId: supplierIdMap[p.supplierId] ?? null,
                isArchived: p.isArchived === true
            }));
            const { error } = await supabaseClient.from('products').insert(rows);
            if (error) return { success: false, message: `Suppliers were imported, but products failed: ${error.message}` };
        }
        return { success: true };
    },
    clearData: async () => {
        const { error } = await supabaseClient.rpc('clear_all_data');
        return writeResult(error);
    }
};
