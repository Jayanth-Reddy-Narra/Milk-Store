/**
 * Core Application Logic for Reddyagency (Supabase Cloud POS Edition)
 */

const VIEWS = ['dashboard', 'checkout', 'products', 'suppliers', 'reports', 'settings'];
const ADMIN_VIEWS = ['settings', 'suppliers'];

let posCart = [];
let posProducts = [];          // active products shown in checkout
let productsViewCache = [];    // products page (search filters this without refetching)
let suppliersViewCache = { suppliers: [], products: [] };
let reportTab = 'sales';
let lastTrendDays = [];

document.addEventListener('DOMContentLoaded', async () => {
    initNavigation();
    initSettings();
    initProductsView();
    initSuppliersView();
    initPOS();
    initReports();
    initModals();
    initConnectivity();

    await initAuthFlow();
});

// --- AUTH ---
async function initAuthFlow() {
    const loginError = document.getElementById('login-error');

    document.getElementById('login-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = document.getElementById('login-email').value.trim();
        const pass = document.getElementById('login-password').value;
        const btn = document.getElementById('btn-login-submit');

        btn.textContent = 'Logging in...';
        btn.disabled = true;
        loginError.hidden = true;

        const { error } = await DB.login(email, pass);

        btn.textContent = 'Login';
        btn.disabled = false;

        if (error) {
            loginError.textContent = error.message;
            loginError.hidden = false;
        } else {
            document.getElementById('login-email').value = '';
            document.getElementById('login-password').value = '';
            await DB.initAuth(); // refresh profile
            await startApp();
        }
    });

    // Session expired or signed out in another tab: go back to the login screen
    window.addEventListener('auth:signedout', () => window.location.reload());

    document.getElementById('btn-logout').addEventListener('click', async () => {
        await DB.logout();
        window.location.reload();
    });

    const session = await DB.initAuth();
    if (session) {
        await startApp();
    } else {
        document.getElementById('login-email').focus();
    }
}

async function startApp() {
    document.getElementById('view-login').classList.remove('active');

    await DB.loadStoreSettings();
    applySettings();

    // Role-based UI (the database enforces the same rules)
    const isAdmin = DB.isAdmin();
    document.querySelectorAll('.admin-only').forEach(el => { el.hidden = !isAdmin; });
    if (!isAdmin) {
        document.querySelectorAll('.nav-link').forEach(n => {
            if (ADMIN_VIEWS.includes(n.dataset.target)) n.closest('li').hidden = true;
        });
        document.querySelectorAll('.nav-btn').forEach(n => {
            if (ADMIN_VIEWS.includes(n.dataset.target)) n.hidden = true;
        });
        Array.from(document.getElementById('quick-nav-select').options).forEach(opt => {
            if (ADMIN_VIEWS.includes(opt.value)) opt.remove();
        });
    }

    const hashTarget = window.location.hash.substring(1);
    navigateTo(VIEWS.includes(hashTarget) ? hashTarget : 'dashboard', false);
}

// --- SETTINGS ---
function formatAmt(num) {
    return formatCurrency(num, DB.getSettings().currency);
}

function applySettings() {
    const settings = DB.getSettings();
    document.title = settings.businessName || 'Reddyagency';
    document.querySelector('#sidebar .brand-name').textContent = settings.businessName || 'Reddyagency';
    document.body.classList.toggle('privacy', settings.privacyMode);
    applyTheme();

    document.getElementById('setting-business-name').value = settings.businessName;
    document.getElementById('setting-currency').value = settings.currency;
    document.getElementById('setting-tax').value = settings.taxPercent;
    document.getElementById('setting-privacy').checked = settings.privacyMode;
}

const THEME_META_COLOR = { glass: '#0A0A0F', milk: '#EEF4FB' };
const THEME_LABEL = { glass: 'Night Glass', milk: 'Milk Store' };

// Per-device theme: sets <html data-theme>, syncs the picker and header toggle, redraws the chart
function applyTheme() {
    const theme = DB.getSettings().theme;
    document.documentElement.setAttribute('data-theme', theme);
    document.querySelector('meta[name="theme-color"]').setAttribute('content', THEME_META_COLOR[theme]);

    document.querySelectorAll('input[name="theme"]').forEach(r => { r.checked = r.value === theme; });
    const other = theme === 'milk' ? 'glass' : 'milk';
    document.getElementById('btn-theme').setAttribute('aria-label', `Switch to ${THEME_LABEL[other]} theme`);

    if (document.getElementById('view-dashboard').classList.contains('active')) drawTrendChart(lastTrendDays);
}

function setTheme(theme) {
    DB.saveDeviceSettings({ theme });
    applyTheme();
}

// --- NAVIGATION ---
function initNavigation() {
    document.querySelectorAll('.nav-link, .nav-btn').forEach(link => {
        link.addEventListener('click', (e) => {
            e.preventDefault();
            navigateTo(link.dataset.target, true);
        });
    });

    document.getElementById('quick-nav-select').addEventListener('change', (e) => {
        navigateTo(e.target.value, true);
    });

    // Floating "New Sale" button (mobile)
    document.getElementById('fab-checkout').addEventListener('click', () => navigateTo('checkout', true));

    document.getElementById('btn-back').addEventListener('click', () => window.history.back());

    window.addEventListener('popstate', (e) => {
        navigateTo(e.state && e.state.target ? e.state.target : 'dashboard', false);
    });

    // Redraw the chart at the new size
    let resizeTimer;
    window.addEventListener('resize', () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
            if (document.getElementById('view-dashboard').classList.contains('active')) drawTrendChart(lastTrendDays);
        }, 150);
    });
}

async function navigateTo(target, pushToHistory = true) {
    if (!VIEWS.includes(target)) target = 'dashboard';
    // Staff can't open admin pages (the database blocks their writes anyway)
    if (!DB.isAdmin() && ADMIN_VIEWS.includes(target)) target = 'dashboard';

    const link = document.querySelector(`.nav-link[data-target="${target}"]`);
    const titleText = link ? link.textContent : target.charAt(0).toUpperCase() + target.slice(1);

    document.querySelectorAll('.nav-link, .nav-btn').forEach(n => {
        const isCurrent = n.dataset.target === target;
        n.classList.toggle('active', isCurrent);
        if (isCurrent) n.setAttribute('aria-current', 'page');
        else n.removeAttribute('aria-current');
    });
    document.getElementById('quick-nav-select').value = target;

    document.querySelectorAll('.view-container').forEach(v => {
        if (v.id !== 'view-login') v.classList.toggle('active', v.id === `view-${target}`);
    });

    document.getElementById('current-view-title').textContent = titleText;
    document.getElementById('btn-back').hidden = target === 'dashboard';
    document.getElementById('fab-checkout').hidden = target === 'checkout';

    if (pushToHistory) {
        window.history.pushState({ target }, titleText, `#${target}`);
    }

    if (target === 'dashboard') await renderDashboard();
    if (target === 'products') await renderProducts();
    if (target === 'suppliers') await renderSuppliers();
    if (target === 'checkout') await renderPOSProducts();
    if (target === 'reports') await renderReports();
}

// --- DASHBOARD ---
async function renderDashboard() {
    const now = new Date();
    const todayStart = startOfDay(now);
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const trendStart = startOfDay(now, -13);
    const from = trendStart < monthStart ? trendStart : monthStart;

    const [sales, products] = await Promise.all([DB.getSales({ from }), DB.getProducts()]);
    const productById = new Map(products.map(p => [p.id, p]));

    let todaySales = 0, todayProfit = 0, todayCount = 0;
    let monthSales = 0, monthProfit = 0, monthRevenueExTax = 0;
    const productSalesCount = {};
    const trend = new Map();
    for (let i = 13; i >= 0; i--) trend.set(dayKey(startOfDay(now, -i)), 0);

    sales.forEach(sale => {
        const d = new Date(sale.createdAt);
        if (d >= todayStart) {
            todaySales += sale.totalAmount;
            todayProfit += sale.totalProfit;
            todayCount++;
            sale.items.forEach(item => {
                productSalesCount[item.productId] = (productSalesCount[item.productId] || 0) + item.quantity;
            });
        }
        if (d >= monthStart) {
            monthSales += sale.totalAmount;
            monthProfit += sale.totalProfit;
            monthRevenueExTax += sale.totalAmount - sale.taxAmount;
        }
        const key = dayKey(d);
        if (trend.has(key)) trend.set(key, trend.get(key) + sale.totalAmount);
    });

    document.getElementById('dash-today-sales').textContent = formatAmt(todaySales);
    document.getElementById('dash-today-count').textContent = `${todayCount} sale${todayCount === 1 ? '' : 's'}`;
    document.getElementById('dash-today-profit').textContent = formatAmt(todayProfit);
    document.getElementById('dash-month-sales').textContent = formatAmt(monthSales);
    document.getElementById('dash-month-profit').textContent = formatAmt(monthProfit);
    document.getElementById('dash-month-margin').textContent =
        `Margin ${formatPercent(monthRevenueExTax ? monthProfit / monthRevenueExTax : NaN)}`;

    // Low stock
    const lowStockProducts = products.filter(p => !p.isArchived && p.stockQuantity <= (p.lowStockThreshold ?? 5));
    document.getElementById('dash-low-stock').innerHTML = lowStockProducts.length === 0
        ? '<li class="empty">No low stock items.</li>'
        : lowStockProducts.map(p => `
            <li>
                <span>${escapeHTML(p.name)}</span>
                <span class="badge badge-warning">${formatQty(p.stockQuantity)} ${escapeHTML(p.unit)}</span>
            </li>`).join('');

    // Top products today
    const sortedTop = Object.entries(productSalesCount)
        .filter(([id]) => productById.has(id))
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5);
    document.getElementById('dash-top-products').innerHTML = sortedTop.length === 0
        ? '<li class="empty">No sales yet today.</li>'
        : sortedTop.map(([id, qty]) => `
            <li>
                <span>${escapeHTML(productById.get(id).name)}</span>
                <span class="text-muted">${formatQty(qty)} sold</span>
            </li>`).join('');

    lastTrendDays = Array.from(trend, ([key, total]) => ({ key, total }));
    drawTrendChart(lastTrendDays);
}

// Bar chart of daily sales on a <canvas>, sized for the device pixel ratio
function drawTrendChart(days) {
    const canvas = document.getElementById('dash-trend-chart');
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !days.length) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);

    const css = getComputedStyle(document.documentElement);
    const accent = css.getPropertyValue('--chart-bar').trim();
    const accentBase = css.getPropertyValue('--chart-bar-base').trim();
    const muted = css.getPropertyValue('--text-secondary').trim();
    const border = css.getPropertyValue('--border-color').trim();

    const pad = { left: 8, right: 8, top: 22, bottom: 24 };
    const w = rect.width - pad.left - pad.right;
    const h = rect.height - pad.top - pad.bottom;
    const max = Math.max(...days.map(d => d.total), 0);
    const slot = w / days.length;
    const barW = Math.max(4, slot * 0.6);
    const labelEvery = slot >= 28 ? 1 : 2;

    ctx.strokeStyle = border;
    ctx.beginPath();
    ctx.moveTo(pad.left, pad.top + h + 0.5);
    ctx.lineTo(pad.left + w, pad.top + h + 0.5);
    ctx.stroke();

    ctx.font = '12px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = muted;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(max ? `Best day: ${formatAmt(max)}` : 'No sales in the last 14 days', pad.left, 0);

    // Bars fade from the accent colour to a translucent base, with rounded tops
    const barFill = ctx.createLinearGradient(0, pad.top, 0, pad.top + h);
    barFill.addColorStop(0, accent);
    barFill.addColorStop(1, accentBase);

    ctx.textAlign = 'center';
    days.forEach((d, i) => {
        const x = pad.left + i * slot + (slot - barW) / 2;
        const barH = max ? (d.total / max) * h : 0;
        if (barH > 0) {
            ctx.fillStyle = barFill;
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(x, pad.top + h - barH, barW, barH, [Math.min(6, barW / 2), Math.min(6, barW / 2), 0, 0]);
            else ctx.rect(x, pad.top + h - barH, barW, barH);
            ctx.fill();
        }
        if ((days.length - 1 - i) % labelEvery === 0) {
            ctx.fillStyle = muted;
            ctx.fillText(String(Number(d.key.slice(8))), x + barW / 2, pad.top + h + 6);
        }
    });

    // Text alternative for screen readers
    const total = days.reduce((s, d) => s + d.total, 0);
    const best = days.reduce((a, b) => (b.total > a.total ? b : a), days[0]);
    canvas.setAttribute('aria-label', max
        ? `Sales for the last 14 days: ${formatAmt(total)} in total. Best day ${formatDayKey(best.key)} with ${formatAmt(best.total)}.`
        : 'No sales in the last 14 days.');
}

// --- PRODUCTS ---
function initProductsView() {
    document.getElementById('btn-add-product').addEventListener('click', async () => {
        document.getElementById('product-form').reset();
        document.getElementById('prod-id').value = '';
        setStockFieldEditable(true);
        document.getElementById('modal-product-title').textContent = 'Add Product';
        await populateSupplierDropdown();
        openModal('modal-product');
    });

    document.getElementById('product-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const id = document.getElementById('prod-id').value;
        const submitBtn = e.target.querySelector('button[type="submit"]');

        const productData = {
            name: document.getElementById('prod-name').value.trim(),
            category: document.getElementById('prod-category').value.trim(),
            unit: document.getElementById('prod-unit').value,
            costPrice: parseFloat(document.getElementById('prod-cost').value),
            sellingPrice: parseFloat(document.getElementById('prod-selling').value),
            lowStockThreshold: parseOptionalNumber(document.getElementById('prod-threshold').value),
            supplierId: document.getElementById('prod-supplier').value || null
        };
        // Stock is set only when creating; afterwards it changes through sales and logged adjustments
        if (!id) productData.stockQuantity = parseFloat(document.getElementById('prod-stock').value);

        if (!productData.name || !productData.category) {
            showToast('Name and category are required.');
            return;
        }
        if (!(productData.costPrice > 0) || !(productData.sellingPrice > 0)) {
            showToast('Prices must be greater than 0.');
            return;
        }
        if (productData.sellingPrice < productData.costPrice) {
            const ok = await confirmDialog(
                `Selling price (${formatAmt(productData.sellingPrice)}) is below cost (${formatAmt(productData.costPrice)}). Every sale will lose money. Save anyway?`,
                'Save anyway');
            if (!ok) return;
        }

        submitBtn.disabled = true;
        const result = id ? await DB.updateProduct(id, productData) : await DB.addProduct(productData);
        submitBtn.disabled = false;
        if (!result.success) {
            showToast(result.message);
            return;
        }

        showToast(id ? 'Product updated' : 'Product added');
        closeModal('modal-product');
        await renderProducts();
    });

    document.getElementById('product-search').addEventListener('input', renderProductsTable);
    document.getElementById('product-show-archived').addEventListener('change', renderProductsTable);

    document.querySelector('#products-table tbody').addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-action]');
        if (!btn) return;
        const { action, id } = btn.dataset;
        if (action === 'edit') editProduct(id);
        if (action === 'adjust') openAdjustStock(id);
        if (action === 'delete') confirmDeleteProduct(id);
        if (action === 'unarchive') setProductArchived(id, false);
    });

    document.getElementById('adjust-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const id = document.getElementById('adj-id').value;
        const qty = parseFloat(document.getElementById('adj-qty').value);
        const direction = Number(document.getElementById('adj-direction').value);
        if (!(qty > 0)) {
            showToast('Quantity must be greater than 0.');
            return;
        }

        const btn = e.target.querySelector('button[type="submit"]');
        btn.disabled = true;
        const result = await DB.adjustStock(id, direction * qty,
            document.getElementById('adj-reason').value,
            document.getElementById('adj-note').value.trim());
        btn.disabled = false;
        if (!result.success) {
            showToast(result.message);
            return;
        }

        const product = productsViewCache.find(p => p.id === id);
        showToast(`Stock updated: ${formatQty(result.newStock)} ${product ? product.unit : ''}`.trim());
        closeModal('modal-adjust');
        await renderProducts();
    });

    // Default reason follows the direction
    document.getElementById('adj-direction').addEventListener('change', (e) => {
        document.getElementById('adj-reason').value = e.target.value === '1' ? 'received' : 'damaged';
    });
}

function setStockFieldEditable(editable) {
    const stock = document.getElementById('prod-stock');
    stock.disabled = !editable;
    stock.required = editable;
    document.getElementById('prod-stock-hint').hidden = editable;
}

async function renderProducts() {
    productsViewCache = await DB.getProducts();
    renderProductsTable();
}

function renderProductsTable() {
    const query = document.getElementById('product-search').value.trim().toLowerCase();
    const showArchived = document.getElementById('product-show-archived').checked;
    const isAdmin = DB.isAdmin();

    const filtered = productsViewCache.filter(p =>
        (showArchived || !p.isArchived) &&
        (p.name.toLowerCase().includes(query) || (p.category && p.category.toLowerCase().includes(query))));

    document.getElementById('products-empty').hidden = filtered.length > 0;
    document.querySelector('#products-table tbody').innerHTML = filtered.map(p => {
        const lowStock = p.stockQuantity <= (p.lowStockThreshold ?? 5);
        const status = p.isArchived
            ? '<span class="badge badge-muted">Archived</span>'
            : lowStock ? '<span class="badge badge-warning">Low Stock</span>' : '<span class="text-success small">Good</span>';
        const actions = !isAdmin ? '' : p.isArchived
            ? `<button class="btn btn-secondary btn-xs" data-action="unarchive" data-id="${p.id}">Restore</button>`
            : `<button class="btn btn-secondary btn-xs" data-action="edit" data-id="${p.id}">Edit</button>
               <button class="btn btn-secondary btn-xs" data-action="adjust" data-id="${p.id}">Adjust</button>
               <button class="btn btn-danger btn-xs" data-action="delete" data-id="${p.id}">Delete</button>`;
        return `
            <tr class="${p.isArchived ? 'archived' : ''}">
                <td>${escapeHTML(p.name)}</td>
                <td>${escapeHTML(p.category)}</td>
                <td><span class="profit-only">Cost: ${formatAmt(p.costPrice)}<br></span>Sell: ${formatAmt(p.sellingPrice)}</td>
                <td><b>${formatQty(p.stockQuantity)}</b> ${escapeHTML(p.unit)}</td>
                <td>${status}</td>
                <td><div class="row-actions">${actions}</div></td>
            </tr>`;
    }).join('');
}

async function editProduct(id) {
    const product = await DB.getProduct(id);
    if (!product) {
        showToast('Product not found.');
        return;
    }
    document.getElementById('prod-id').value = id;
    document.getElementById('prod-name').value = product.name ?? '';
    document.getElementById('prod-category').value = product.category ?? '';
    document.getElementById('prod-unit').value = product.unit ?? 'litre';
    document.getElementById('prod-cost').value = product.costPrice ?? '';
    document.getElementById('prod-selling').value = product.sellingPrice ?? '';
    document.getElementById('prod-stock').value = product.stockQuantity ?? 0;
    document.getElementById('prod-threshold').value = product.lowStockThreshold ?? 5;
    setStockFieldEditable(false);

    await populateSupplierDropdown();
    document.getElementById('prod-supplier').value = product.supplierId ?? '';

    document.getElementById('modal-product-title').textContent = 'Edit Product';
    openModal('modal-product');
}

function openAdjustStock(id) {
    const product = productsViewCache.find(p => p.id === id);
    if (!product) return;
    document.getElementById('adjust-form').reset();
    document.getElementById('adj-id').value = id;
    document.getElementById('modal-adjust-title').textContent = `Adjust Stock: ${product.name}`;
    document.getElementById('adj-current').textContent = `Current stock: ${formatQty(product.stockQuantity)} ${product.unit || ''}`;
    openModal('modal-adjust');
}

async function confirmDeleteProduct(id) {
    if (!(await confirmDialog("Are you sure you want to delete this product?", "Delete"))) return;

    const result = await DB.deleteProduct(id);
    if (result.hasSales) {
        const archive = await confirmDialog(
            'This product has sales history, so it can\'t be deleted. Archive it instead? It will be hidden from checkout but kept in reports.',
            'Archive');
        if (archive) await setProductArchived(id, true);
        return;
    }
    if (!result.success) {
        showToast(result.message);
        return;
    }
    await renderProducts();
    showToast('Product deleted');
}

async function setProductArchived(id, isArchived) {
    const result = await DB.updateProduct(id, { isArchived });
    if (!result.success) {
        showToast(result.message);
        return;
    }
    showToast(isArchived ? 'Product archived' : 'Product restored');
    await renderProducts();
}

// --- SUPPLIERS ---
function initSuppliersView() {
    document.getElementById('btn-add-supplier').addEventListener('click', () => {
        document.getElementById('supplier-form').reset();
        document.getElementById('sup-id').value = '';
        document.getElementById('modal-supplier-title').textContent = 'Add Supplier';
        openModal('modal-supplier');
    });

    document.getElementById('supplier-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const id = document.getElementById('sup-id').value;
        const data = {
            name: document.getElementById('sup-name').value.trim(),
            phone: document.getElementById('sup-phone').value.trim(),
            address: document.getElementById('sup-address').value.trim(),
            notes: document.getElementById('sup-notes').value.trim()
        };
        if (!data.name) {
            showToast('Supplier name is required.');
            return;
        }

        const btn = e.target.querySelector('button[type="submit"]');
        btn.disabled = true;
        const result = id ? await DB.updateSupplier(id, data) : await DB.addSupplier(data);
        btn.disabled = false;
        if (!result.success) {
            showToast(result.message);
            return;
        }

        showToast(id ? 'Supplier updated' : 'Supplier added');
        closeModal('modal-supplier');
        await renderSuppliers();
    });

    document.getElementById('supplier-search').addEventListener('input', renderSuppliersTable);

    document.querySelector('#suppliers-table tbody').addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-action]');
        if (!btn) return;
        if (btn.dataset.action === 'edit') editSupplier(btn.dataset.id);
        if (btn.dataset.action === 'delete') confirmDeleteSupplier(btn.dataset.id);
    });
}

async function renderSuppliers() {
    const [suppliers, products] = await Promise.all([DB.getSuppliers(), DB.getProducts()]);
    suppliersViewCache = { suppliers, products };
    renderSuppliersTable();
}

function renderSuppliersTable() {
    const query = document.getElementById('supplier-search').value.trim().toLowerCase();
    const { suppliers, products } = suppliersViewCache;
    const filtered = suppliers.filter(s => s.name.toLowerCase().includes(query));

    document.getElementById('suppliers-empty').hidden = filtered.length > 0;
    document.querySelector('#suppliers-table tbody').innerHTML = filtered.map(s => {
        const linked = products.filter(p => p.supplierId === s.id && !p.isArchived);
        const productList = linked.length
            ? linked.map(p => escapeHTML(p.name)).join(', ')
            : '<span class="text-muted">None</span>';
        return `
            <tr>
                <td>${escapeHTML(s.name)}</td>
                <td>${escapeHTML(s.phone)}</td>
                <td>${escapeHTML(s.address)}</td>
                <td>${productList}</td>
                <td>${escapeHTML(s.notes)}</td>
                <td><div class="row-actions">
                    <button class="btn btn-secondary btn-xs" data-action="edit" data-id="${s.id}">Edit</button>
                    <button class="btn btn-danger btn-xs" data-action="delete" data-id="${s.id}">Delete</button>
                </div></td>
            </tr>`;
    }).join('');
}

function editSupplier(id) {
    const supplier = suppliersViewCache.suppliers.find(s => s.id === id);
    if (!supplier) return;
    document.getElementById('sup-id').value = id;
    document.getElementById('sup-name').value = supplier.name ?? '';
    document.getElementById('sup-phone').value = supplier.phone ?? '';
    document.getElementById('sup-address').value = supplier.address ?? '';
    document.getElementById('sup-notes').value = supplier.notes ?? '';
    document.getElementById('modal-supplier-title').textContent = 'Edit Supplier';
    openModal('modal-supplier');
}

async function confirmDeleteSupplier(id) {
    const linkedCount = suppliersViewCache.products.filter(p => p.supplierId === id).length;
    const message = linkedCount
        ? `Delete this supplier? ${linkedCount} product${linkedCount === 1 ? '' : 's'} will be unlinked (not deleted).`
        : 'Delete this supplier?';
    if (!(await confirmDialog(message, "Delete"))) return;

    const result = await DB.deleteSupplier(id);
    if (!result.success) {
        showToast(result.message);
        return;
    }
    await renderSuppliers();
    showToast('Supplier deleted');
}

async function populateSupplierDropdown() {
    const select = document.getElementById('prod-supplier');
    const suppliers = await DB.getSuppliers();
    select.innerHTML = '<option value="">None</option>' +
        suppliers.map(s => `<option value="${s.id}">${escapeHTML(s.name)}</option>`).join('');
}

// --- CHECKOUT / POS ---
function initPOS() {
    document.getElementById('pos-search').addEventListener('input', renderPOSGrid);

    document.getElementById('pos-products-grid').addEventListener('click', (e) => {
        const card = e.target.closest('button.pos-product');
        if (!card || card.disabled) return;
        const product = posProducts.find(p => p.id === card.dataset.id);
        if (product) addToCart(product);
    });

    document.getElementById('pos-cart-items').addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-action]');
        if (!btn) return;
        updateCartQty(btn.dataset.id, btn.dataset.action === 'inc' ? 1 : -1);
    });

    document.getElementById('btn-complete-sale').addEventListener('click', async () => {
        if (posCart.length === 0) return;
        if (!navigator.onLine) {
            showToast("You're offline. Reconnect to complete the sale.");
            return;
        }
        const btn = document.getElementById('btn-complete-sale');
        btn.disabled = true;
        btn.textContent = "Processing...";

        const result = await DB.addSale({
            items: posCart.map(item => ({ productId: item.productId, quantity: item.quantity })),
            paymentMethod: document.getElementById('pos-payment-method').value
        });

        btn.textContent = "Complete Sale";
        if (result.success) {
            showToast('Sale completed successfully');
            posCart = [];
            await renderPOSProducts();
        } else {
            showToast(result.message);
        }
        renderPOSCart();
    });

    renderPOSCart();
}

async function renderPOSProducts() {
    posProducts = (await DB.getProducts()).filter(p => !p.isArchived);
    // Drop cart lines for products that disappeared, and keep cart prices current
    posCart = posCart.filter(item => {
        const product = posProducts.find(p => p.id === item.productId);
        if (product) item.sellingPrice = product.sellingPrice;
        return !!product;
    });
    renderPOSGrid();
    renderPOSCart();
}

function renderPOSGrid() {
    const query = document.getElementById('pos-search').value.trim().toLowerCase();
    const filtered = posProducts.filter(p =>
        p.name.toLowerCase().includes(query) || (p.category && p.category.toLowerCase().includes(query)));

    document.getElementById('pos-empty').hidden = posProducts.length > 0;
    document.getElementById('pos-products-grid').innerHTML = filtered.map(p => {
        const cartItem = posCart.find(c => c.productId === p.id);
        const available = p.stockQuantity - (cartItem ? cartItem.quantity : 0);
        const canAdd = available >= 1;
        return `
            <button type="button" class="pos-product" data-id="${p.id}" ${canAdd ? '' : 'disabled'}
                aria-label="Add ${escapeHTML(p.name)}, ${formatAmt(p.sellingPrice)}, ${formatQty(available)} ${escapeHTML(p.unit)} in stock">
                <div class="pos-product-name">${escapeHTML(p.name)}</div>
                <div class="text-muted">${escapeHTML(p.category)}</div>
                <div class="pos-product-meta">
                    <span class="pos-product-price">${formatAmt(p.sellingPrice)}</span>
                    <span class="text-muted small">Stock: ${formatQty(available)} ${escapeHTML(p.unit)}</span>
                </div>
            </button>`;
    }).join('');
}

function addToCart(product) {
    const existing = posCart.find(c => c.productId === product.id);
    if (existing) {
        if (existing.quantity + 1 <= product.stockQuantity) existing.quantity++;
    } else if (product.stockQuantity >= 1) {
        posCart.push({
            productId: product.id,
            name: product.name,
            sellingPrice: product.sellingPrice,
            quantity: 1
        });
    }
    renderPOSCart();
    renderPOSGrid();
}

function updateCartQty(productId, delta) {
    const itemIndex = posCart.findIndex(c => c.productId === productId);
    if (itemIndex === -1) return;
    const product = posProducts.find(p => p.id === productId);
    if (delta > 0 && product && posCart[itemIndex].quantity + delta > product.stockQuantity) {
        showToast('Not enough stock.');
        return;
    }
    posCart[itemIndex].quantity += delta;
    if (posCart[itemIndex].quantity <= 0) posCart.splice(itemIndex, 1);
    renderPOSCart();
    renderPOSGrid();
}

function cartTotals() {
    const subtotal = posCart.reduce((sum, item) => sum + item.quantity * item.sellingPrice, 0);
    const taxPercent = DB.getSettings().taxPercent || 0;
    const tax = Math.round(subtotal * taxPercent) / 100;
    const items = posCart.reduce((sum, item) => sum + item.quantity, 0);
    return { subtotal, taxPercent, tax, total: subtotal + tax, items };
}

function renderPOSCart() {
    const container = document.getElementById('pos-cart-items');
    const { subtotal, taxPercent, tax, total, items } = cartTotals();

    container.innerHTML = posCart.length === 0
        ? '<div class="empty-state">Cart is empty</div>'
        : posCart.map(item => `
            <div class="cart-item">
                <div class="cart-item-info">
                    <div class="cart-item-name">${escapeHTML(item.name)}</div>
                    <div class="text-muted small">${formatAmt(item.sellingPrice)}/ea</div>
                </div>
                <div class="cart-qty">
                    <button class="btn btn-secondary btn-xs" data-action="dec" data-id="${item.productId}" aria-label="Remove one ${escapeHTML(item.name)}">−</button>
                    <span>${formatQty(item.quantity)}</span>
                    <button class="btn btn-secondary btn-xs" data-action="inc" data-id="${item.productId}" aria-label="Add one ${escapeHTML(item.name)}">+</button>
                </div>
                <div class="cart-line-total">${formatAmt(item.quantity * item.sellingPrice)}</div>
            </div>`).join('');

    document.getElementById('pos-total-items').textContent = formatQty(items);
    document.getElementById('pos-subtotal').textContent = formatAmt(subtotal);
    document.getElementById('pos-tax-row').hidden = !taxPercent;
    document.getElementById('pos-tax-label').textContent = `Tax (${taxPercent}%):`;
    document.getElementById('pos-tax-amount').textContent = formatAmt(tax);
    document.getElementById('pos-total-amount').textContent = formatAmt(total);
    document.getElementById('btn-complete-sale').disabled = posCart.length === 0 || !navigator.onLine;
}

// --- REPORTS ---
function initReports() {
    const filters = document.getElementById('report-filters');
    filters.addEventListener('change', (e) => {
        if (e.target.id === 'report-date-range') {
            const custom = e.target.value === 'custom';
            document.querySelectorAll('.custom-range').forEach(el => { el.hidden = !custom; });
            if (custom && !document.getElementById('report-from').value) {
                const today = dayKey(new Date());
                document.getElementById('report-from').value = today.slice(0, 8) + '01';
                document.getElementById('report-to').value = today;
            }
        }
        renderReports();
    });
    filters.addEventListener('submit', (e) => e.preventDefault());

    const tabs = Array.from(document.querySelectorAll('.tabs .tab'));
    const selectTab = (tab) => {
        tabs.forEach(t => {
            const selected = t === tab;
            t.classList.toggle('active', selected);
            t.setAttribute('aria-selected', String(selected));
            t.tabIndex = selected ? 0 : -1;
        });
        reportTab = tab.dataset.report;
        renderReports();
    };
    tabs.forEach((tab, i) => {
        tab.addEventListener('click', () => selectTab(tab));
        tab.addEventListener('keydown', (e) => {
            if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
            const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
            next.focus();
            selectTab(next);
        });
    });

    document.querySelector('#reports-table tbody').addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-action="delete-sale"]');
        if (btn) deleteSaleAction(btn.dataset.id);
    });
}

// Returns { from, to } (to is exclusive), or null if the custom range is invalid
function getReportRange() {
    const range = document.getElementById('report-date-range').value;
    const now = new Date();
    const today = startOfDay(now);
    switch (range) {
        case 'today': return { from: today };
        case 'yesterday': return { from: startOfDay(now, -1), to: today };
        case 'this_week': return { from: startOfDay(now, -now.getDay()) };
        case 'this_month': return { from: new Date(now.getFullYear(), now.getMonth(), 1) };
        case 'last_month': return { from: new Date(now.getFullYear(), now.getMonth() - 1, 1), to: new Date(now.getFullYear(), now.getMonth(), 1) };
        case 'custom': {
            const fromVal = document.getElementById('report-from').value;
            const toVal = document.getElementById('report-to').value;
            const from = fromVal ? new Date(`${fromVal}T00:00:00`) : undefined;
            const to = toVal ? startOfDay(new Date(`${toVal}T00:00:00`), 1) : undefined;
            if (from && to && from >= to) return null;
            return { from, to };
        }
        default: return {};
    }
}

function fillSelect(select, options, placeholder) {
    const current = select.value;
    select.innerHTML = `<option value="">${placeholder}</option>` +
        options.map(o => `<option value="${escapeHTML(o.value)}">${escapeHTML(o.label)}</option>`).join('');
    select.value = options.some(o => o.value === current) ? current : '';
}

async function renderReports() {
    const range = getReportRange();
    if (!range) {
        showToast('"From" date must be on or before the "To" date.');
        return;
    }

    const [sales, products] = await Promise.all([DB.getSales(range), DB.getProducts()]);
    const productById = new Map(products.map(p => [p.id, p]));

    fillSelect(document.getElementById('report-product'),
        products.map(p => ({ value: p.id, label: p.isArchived ? `${p.name} (archived)` : p.name })), 'All products');
    const categories = [...new Set(products.map(p => p.category).filter(Boolean))].sort();
    fillSelect(document.getElementById('report-category'),
        categories.map(c => ({ value: c, label: c })), 'All categories');

    const productFilter = document.getElementById('report-product').value;
    const categoryFilter = document.getElementById('report-category').value;
    const paymentFilter = document.getElementById('report-payment').value;
    const itemFilterActive = !!(productFilter || categoryFilter);
    document.getElementById('report-filter-note').hidden = !itemFilterActive;

    const itemMatches = (item) => {
        if (productFilter && item.productId !== productFilter) return false;
        if (categoryFilter && productById.get(item.productId)?.category !== categoryFilter) return false;
        return true;
    };

    // Aggregate. Revenue is before tax; with a product/category filter only matching lines count.
    const rows = [];
    const daily = new Map(), monthly = new Map(), byCategory = new Map(), byProduct = new Map();
    const bump = (map, key, values) => {
        const acc = map.get(key) || { count: 0, qty: 0, revenue: 0, profit: 0, tax: 0 };
        for (const k in values) acc[k] += values[k];
        map.set(key, acc);
    };

    sales.forEach(sale => {
        if (paymentFilter && sale.paymentMethod !== paymentFilter) return;
        const lines = sale.items.filter(itemMatches);
        if (itemFilterActive && lines.length === 0) return;

        let qty = 0, revenue = 0, profit = 0;
        lines.forEach(item => {
            const lineRevenue = item.quantity * item.sellingPrice;
            const lineProfit = item.quantity * (item.sellingPrice - item.costPrice);
            qty += item.quantity;
            revenue += lineRevenue;
            profit += lineProfit;

            const product = productById.get(item.productId);
            bump(byCategory, product?.category || 'Uncategorised', { qty: item.quantity, revenue: lineRevenue, profit: lineProfit });
            bump(byProduct, item.productId, { qty: item.quantity, revenue: lineRevenue, profit: lineProfit });
        });
        const tax = itemFilterActive ? 0 : sale.taxAmount;

        rows.push({ sale, qty, revenue, profit, tax });
        const values = { count: 1, qty, revenue, profit, tax };
        bump(daily, dayKey(sale.createdAt), values);
        bump(monthly, monthKey(sale.createdAt), values);
    });

    const totals = rows.reduce((t, r) => ({
        qty: t.qty + r.qty, revenue: t.revenue + r.revenue, profit: t.profit + r.profit, tax: t.tax + r.tax
    }), { qty: 0, revenue: 0, profit: 0, tax: 0 });

    document.getElementById('report-sum-revenue').textContent = formatAmt(totals.revenue);
    document.getElementById('report-sum-tax').textContent = !itemFilterActive && totals.tax
        ? `+ ${formatAmt(totals.tax)} tax collected` : 'Before tax';
    document.getElementById('report-sum-profit').textContent = formatAmt(totals.profit);
    document.getElementById('report-sum-margin').textContent =
        `Margin ${formatPercent(totals.revenue ? totals.profit / totals.revenue : NaN)}`;
    document.getElementById('report-sum-items').textContent = formatQty(totals.qty);
    document.getElementById('report-sum-count').textContent = String(rows.length);

    const table = document.getElementById('reports-table');
    const empty = rows.length === 0;
    document.getElementById('reports-empty').hidden = !empty;
    table.hidden = empty;
    if (empty) return;

    const margin = (r) => formatPercent(r.revenue ? r.profit / r.revenue : NaN);
    const th = (label, cls = '') => `<th scope="col" class="${cls}">${label}</th>`;
    const P = 'num profit-only';
    let head, body, foot;

    if (reportTab === 'sales') {
        const isAdmin = DB.isAdmin();
        head = th('Date/Time') + th('Sale ID') + th('Items', 'num') + th('Method') + th('Tax', 'num') + th('Amount', 'num') + th('Profit', P) + th('<span class="sr-only">Actions</span>');
        body = rows.map(({ sale, qty, revenue, profit, tax }) => `
            <tr>
                <td>${formatDate(sale.createdAt)}</td>
                <td><code>${escapeHTML(sale.id.substring(0, 8))}</code></td>
                <td class="num">${formatQty(qty)}</td>
                <td><span class="badge badge-muted">${escapeHTML(sale.paymentMethod)}</span></td>
                <td class="num">${itemFilterActive ? '—' : formatAmt(tax)}</td>
                <td class="num"><b>${formatAmt(revenue + tax)}</b></td>
                <td class="${P} text-success">${formatAmt(profit)}</td>
                <td>${isAdmin ? `<button class="btn btn-danger btn-xs" data-action="delete-sale" data-id="${sale.id}" aria-label="Delete sale ${escapeHTML(sale.id.substring(0, 8))}">Del</button>` : ''}</td>
            </tr>`).join('');
        foot = `<td colspan="2">Totals</td><td class="num">${formatQty(totals.qty)}</td><td></td>
                <td class="num">${itemFilterActive ? '—' : formatAmt(totals.tax)}</td>
                <td class="num">${formatAmt(totals.revenue + totals.tax)}</td>
                <td class="${P}">${formatAmt(totals.profit)}</td><td></td>`;
    } else if (reportTab === 'daily' || reportTab === 'monthly') {
        const map = reportTab === 'daily' ? daily : monthly;
        const label = reportTab === 'daily' ? formatDayKey : formatMonthKey;
        head = th(reportTab === 'daily' ? 'Date' : 'Month') + th('Sales', 'num') + th('Items', 'num') + th('Revenue', 'num') + th('Tax', 'num') + th('Profit', P) + th('Margin', P);
        body = [...map.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([key, r]) => `
            <tr>
                <td>${label(key)}</td>
                <td class="num">${r.count}</td>
                <td class="num">${formatQty(r.qty)}</td>
                <td class="num">${formatAmt(r.revenue)}</td>
                <td class="num">${itemFilterActive ? '—' : formatAmt(r.tax)}</td>
                <td class="${P}">${formatAmt(r.profit)}</td>
                <td class="${P}">${margin(r)}</td>
            </tr>`).join('');
        foot = `<td>Totals</td><td class="num">${rows.length}</td><td class="num">${formatQty(totals.qty)}</td>
                <td class="num">${formatAmt(totals.revenue)}</td><td class="num">${itemFilterActive ? '—' : formatAmt(totals.tax)}</td>
                <td class="${P}">${formatAmt(totals.profit)}</td><td class="${P}">${margin(totals)}</td>`;
    } else if (reportTab === 'categories') {
        head = th('Category') + th('Items', 'num') + th('Revenue', 'num') + th('Profit', P) + th('Margin', P) + th('Share of Profit', P);
        body = [...byCategory.entries()].sort((a, b) => b[1].profit - a[1].profit).map(([cat, r]) => `
            <tr>
                <td>${escapeHTML(cat)}</td>
                <td class="num">${formatQty(r.qty)}</td>
                <td class="num">${formatAmt(r.revenue)}</td>
                <td class="${P}">${formatAmt(r.profit)}</td>
                <td class="${P}">${margin(r)}</td>
                <td class="${P}">${formatPercent(totals.profit ? r.profit / totals.profit : NaN)}</td>
            </tr>`).join('');
        foot = `<td>Totals</td><td class="num">${formatQty(totals.qty)}</td><td class="num">${formatAmt(totals.revenue)}</td>
                <td class="${P}">${formatAmt(totals.profit)}</td><td class="${P}">${margin(totals)}</td><td class="${P}"></td>`;
    } else {
        head = th('Product') + th('Category') + th('Qty Sold', 'num') + th('Revenue', 'num') + th('Profit', P) + th('Margin', P);
        body = [...byProduct.entries()].sort((a, b) => b[1].revenue - a[1].revenue).map(([id, r]) => {
            const product = productById.get(id);
            return `
            <tr>
                <td>${escapeHTML(product ? product.name : 'Deleted product')}</td>
                <td>${escapeHTML(product?.category)}</td>
                <td class="num">${formatQty(r.qty)} ${escapeHTML(product?.unit)}</td>
                <td class="num">${formatAmt(r.revenue)}</td>
                <td class="${P}">${formatAmt(r.profit)}</td>
                <td class="${P}">${margin(r)}</td>
            </tr>`;
        }).join('');
        foot = `<td colspan="2">Totals</td><td class="num">${formatQty(totals.qty)}</td><td class="num">${formatAmt(totals.revenue)}</td>
                <td class="${P}">${formatAmt(totals.profit)}</td><td class="${P}">${margin(totals)}</td>`;
    }

    table.tHead.innerHTML = `<tr>${head}</tr>`;
    table.tBodies[0].innerHTML = body;
    table.tFoot.innerHTML = `<tr>${foot}</tr>`;
}

async function deleteSaleAction(saleId) {
    if (!(await confirmDialog("Are you sure you want to delete this sale? This will restore the stock.", "Delete"))) return;

    const result = await DB.deleteSale(saleId);
    if (!result.success) {
        showToast(result.message);
        return;
    }
    await renderReports();
    showToast('Sale deleted and stock restored.', true, async () => {
        const restored = await DB.undoDeleteSale(saleId);
        if (restored.success) {
            await renderReports();
            showToast('Sale restored successfully.');
        } else {
            showToast(`Could not restore sale: ${restored.message}`);
        }
    });
}

// --- SETTINGS & DATA TOOLS ---
function initSettings() {
    document.getElementById('settings-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const businessName = document.getElementById('setting-business-name').value.trim();
        const currency = document.getElementById('setting-currency').value.trim();
        const taxPercent = parseFloat(document.getElementById('setting-tax').value);
        if (!businessName || !currency) {
            showToast('Business name and currency symbol are required.');
            return;
        }
        if (!(taxPercent >= 0 && taxPercent <= 100)) {
            showToast('Tax must be between 0 and 100%.');
            return;
        }

        const btn = e.target.querySelector('button[type="submit"]');
        btn.disabled = true;
        const result = await DB.saveStoreSettings({ businessName, currency, taxPercent });
        btn.disabled = false;
        if (!result.success) {
            showToast(result.message);
            return;
        }
        applySettings();
        showToast('Store settings saved');
    });

    document.getElementById('setting-privacy').addEventListener('change', (e) => {
        DB.saveDeviceSettings({ privacyMode: e.target.checked });
        applySettings();
        showToast(e.target.checked ? 'Profit hidden on this device' : 'Profit visible on this device');
    });

    // Theme: picker in Settings and the header toggle (staff can't open Settings, so the toggle is always there)
    document.querySelectorAll('input[name="theme"]').forEach(radio => {
        radio.addEventListener('change', (e) => setTheme(e.target.value));
    });
    document.getElementById('btn-theme').addEventListener('click', () => {
        setTheme(DB.getSettings().theme === 'milk' ? 'glass' : 'milk');
    });
    applyTheme();

    const dateStamp = () => dayKey(new Date());
    const csvDateTime = (iso) => {
        const d = new Date(iso);
        return `${dayKey(d)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    };

    // Sales CSV: one row per item, with the sale's tax and total repeated for grouping
    document.getElementById('btn-export-sales-csv').addEventListener('click', async () => {
        const [sales, products] = await Promise.all([DB.getSales(), DB.getProducts()]);
        if (!sales.length) {
            showToast('No sales to export.');
            return;
        }
        const productById = new Map(products.map(p => [p.id, p]));
        const rows = [['Sale ID', 'Date', 'Payment Method', 'Product', 'Category', 'Unit', 'Quantity',
            'Unit Price', 'Unit Cost', 'Line Total', 'Line Profit', 'Sale Tax %', 'Sale Tax', 'Sale Total']];
        sales.slice().reverse().forEach(sale => {
            sale.items.forEach(item => {
                const p = productById.get(item.productId);
                rows.push([sale.id, csvDateTime(sale.createdAt), sale.paymentMethod,
                    p ? p.name : 'Deleted product', p?.category ?? '', p?.unit ?? '', item.quantity,
                    item.sellingPrice, item.costPrice,
                    round2(item.quantity * item.sellingPrice), round2(item.quantity * (item.sellingPrice - item.costPrice)),
                    sale.taxPercent, sale.taxAmount, sale.totalAmount]);
            });
        });
        downloadCSV(`reddyagency_sales_${dateStamp()}.csv`, rows);
    });

    document.getElementById('btn-export-inventory-csv').addEventListener('click', async () => {
        const [products, suppliers] = await Promise.all([DB.getProducts(), DB.getSuppliers()]);
        if (!products.length) {
            showToast('No products to export.');
            return;
        }
        const supplierById = new Map(suppliers.map(s => [s.id, s.name]));
        const rows = [['Name', 'Category', 'Unit', 'Cost Price', 'Selling Price', 'Stock', 'Low Stock Threshold',
            'Status', 'Supplier', 'Stock Value (at cost)']];
        products.forEach(p => {
            const status = p.isArchived ? 'Archived' : p.stockQuantity <= (p.lowStockThreshold ?? 5) ? 'Low stock' : 'OK';
            rows.push([p.name, p.category ?? '', p.unit ?? '', p.costPrice, p.sellingPrice, p.stockQuantity,
                p.lowStockThreshold ?? '', status, supplierById.get(p.supplierId) ?? '', round2(p.stockQuantity * p.costPrice)]);
        });
        downloadCSV(`reddyagency_inventory_${dateStamp()}.csv`, rows);
    });

    document.getElementById('btn-export-data').addEventListener('click', async () => {
        const [products, suppliers, sales] = await Promise.all([DB.getProducts(), DB.getSuppliers(), DB.getSales()]);
        const backup = { version: 1, exportedAt: new Date().toISOString(), products, suppliers, sales };
        downloadFile(`reddyagency_backup_${dateStamp()}.json`, JSON.stringify(backup, null, 2), 'application/json');
    });

    // Import products + suppliers from a backup file (sales are not imported, so stock history stays consistent)
    document.getElementById('input-import-data').addEventListener('change', async (e) => {
        const file = e.target.files[0];
        e.target.value = '';
        if (!file) return;

        let data;
        try {
            data = JSON.parse(await file.text());
        } catch {
            showToast('Import failed: the file is not valid JSON.');
            return;
        }

        const { errors, suppliers, products } = validateImport(data);
        if (errors.length) {
            const more = errors.length > 3 ? ` (+${errors.length - 3} more)` : '';
            showToast(`Import failed: ${errors.slice(0, 3).join(' ')}${more}`);
            return;
        }

        const ok = await confirmDialog(`Import ${products.length} products and ${suppliers.length} suppliers? They will be added to your existing data. Sales are not imported.`, 'Import');
        if (!ok) return;

        const result = await DB.importBackup(suppliers, products);
        showToast(result.success
            ? `Imported ${products.length} products and ${suppliers.length} suppliers.`
            : `Import failed: ${result.message}`);
    });

    document.getElementById('btn-clear-data').addEventListener('click', async () => {
        if (!(await confirmDialog("WARNING: This will delete ALL data from the cloud database permanently. Are you absolutely sure?", "Delete everything"))) return;
        const result = await DB.clearData();
        if (!result.success) {
            showToast(result.message);
            return;
        }
        showToast("All data cleared.");
        setTimeout(() => location.reload(), 1500);
    });
}

function round2(n) {
    return Math.round(n * 100) / 100;
}

// --- CONNECTIVITY ---
function initConnectivity() {
    const update = () => {
        document.getElementById('offline-banner').hidden = navigator.onLine;
        renderPOSCart();
    };
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    update();
}

// --- MODALS ---
// Stack of open modals so nested dialogs (e.g. a confirm over the product form) restore focus correctly
const modalStack = [];
let pendingConfirm = null;

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function initModals() {
    document.querySelectorAll('.close-modal').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const modal = e.target.closest('.modal-overlay');
            if (modal) closeModal(modal.id);
        });
    });

    // Click outside to close
    document.querySelectorAll('.modal-overlay').forEach(overlay => {
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) closeModal(overlay.id);
        });
    });

    // Esc closes the top modal; Tab stays inside it
    document.addEventListener('keydown', (e) => {
        const top = modalStack[modalStack.length - 1];
        if (!top) return;
        if (e.key === 'Escape') {
            e.preventDefault();
            closeModal(top.id);
            return;
        }
        if (e.key === 'Tab') {
            const focusable = Array.from(document.getElementById(top.id).querySelectorAll(FOCUSABLE))
                .filter(el => !el.closest('[hidden]'));
            if (!focusable.length) return;
            const first = focusable[0], last = focusable[focusable.length - 1];
            if (e.shiftKey && document.activeElement === first) {
                e.preventDefault();
                last.focus();
            } else if (!e.shiftKey && document.activeElement === last) {
                e.preventDefault();
                first.focus();
            }
        }
    });
}

function openModal(id, focusEl) {
    const modal = document.getElementById(id);
    modalStack.push({ id, returnFocus: document.activeElement });
    modal.inert = false;
    modal.classList.add('active');
    modal.setAttribute('aria-hidden', 'false');
    const target = focusEl || Array.from(modal.querySelectorAll(FOCUSABLE))
        .find(el => !el.classList.contains('close-modal') && !el.closest('[hidden]'));
    if (target) target.focus();
}

function closeModal(id) {
    const modal = document.getElementById(id);
    if (!modal.classList.contains('active')) return;
    modal.classList.remove('active');
    modal.setAttribute('aria-hidden', 'true');
    modal.inert = true;

    if (id === 'modal-confirm' && pendingConfirm) {
        const resolve = pendingConfirm;
        pendingConfirm = null;
        resolve(false);
    }

    const index = modalStack.findIndex(m => m.id === id);
    if (index !== -1) {
        const [entry] = modalStack.splice(index, 1);
        if (entry.returnFocus && document.contains(entry.returnFocus)) entry.returnFocus.focus();
    }
}

// Promise-based replacement for window.confirm() using #modal-confirm.
// Resolves false on Cancel, Esc or clicking outside.
function confirmDialog(message, okLabel = 'Yes, proceed') {
    if (pendingConfirm) closeModal('modal-confirm');
    return new Promise(resolve => {
        document.getElementById('modal-confirm-message').textContent = message;
        document.getElementById('confirm-ok').textContent = okLabel;
        pendingConfirm = resolve;

        const finish = (result) => {
            if (pendingConfirm !== resolve) return;
            pendingConfirm = null;
            closeModal('modal-confirm');
            resolve(result);
        };
        document.getElementById('confirm-ok').onclick = () => finish(true);
        document.getElementById('confirm-cancel').onclick = () => finish(false);

        openModal('modal-confirm', document.getElementById('confirm-cancel'));
    });
}
