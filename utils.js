/**
 * Utility functions for formatting, validation, and DOM manipulation.
 */

const numberFormatter = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qtyFormatter = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 3 });
const percentFormatter = new Intl.NumberFormat('en-IN', { style: 'percent', maximumFractionDigits: 1 });

// Format currency with any symbol, e.g. "₹1,23,456.00" or "-₹5.00"
function formatCurrency(amount, currencySymbol = '₹') {
    const n = Number(amount) || 0;
    const sign = n < 0 && numberFormatter.format(Math.abs(n)) !== '0.00' ? '-' : '';
    return `${sign}${currencySymbol}${numberFormatter.format(Math.abs(n))}`;
}

// Format a quantity: up to 3 decimals, no trailing zeros
function formatQty(qty) {
    return qtyFormatter.format(Number(qty) || 0);
}

// Format a 0..1 ratio as a percentage, e.g. 0.125 -> "12.5%"
function formatPercent(ratio) {
    return Number.isFinite(ratio) ? percentFormatter.format(ratio) : '—';
}

// Format date
function formatDate(isoString) {
    if (!isoString) return '';
    return new Intl.DateTimeFormat('en-IN', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    }).format(new Date(isoString));
}

// Local-time keys used for grouping: "2026-12-30" and "2026-12"
function dayKey(date) {
    const d = new Date(date);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function monthKey(date) {
    return dayKey(date).slice(0, 7);
}

function formatDayKey(key) {
    const [y, m, d] = key.split('-').map(Number);
    return new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(y, m - 1, d));
}

function formatMonthKey(key) {
    const [y, m] = key.split('-').map(Number);
    return new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' }).format(new Date(y, m - 1, 1));
}

// Midnight (local) at the start of the given date, plus `offsetDays`
function startOfDay(date, offsetDays = 0) {
    const d = new Date(date);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + offsetDays);
}

// Show a toast message
let snackbarTimeout;
function showToast(message, allowUndo = false, undoCallback = null) {
    const snackbar = document.getElementById('snackbar');

    let html = escapeHTML(message);
    if (allowUndo) {
        html += ` <button id="btn-undo" class="snackbar-undo">UNDO</button>`;
    }

    snackbar.innerHTML = html;
    snackbar.className = "show";

    if (allowUndo && undoCallback) {
        document.getElementById('btn-undo').onclick = () => {
            undoCallback();
            snackbar.className = "";
            clearTimeout(snackbarTimeout);
        };
    }

    clearTimeout(snackbarTimeout);
    snackbarTimeout = setTimeout(function () { snackbar.className = snackbar.className.replace("show", ""); }, 5000);
}

// Escape HTML to prevent XSS
function escapeHTML(str) {
    if (str === null || str === undefined) return '';
    const span = document.createElement('span');
    span.textContent = str;
    return span.innerHTML;
}

// Empty input -> null, otherwise a number
function parseOptionalNumber(value) {
    return value === '' || value === null || value === undefined ? null : parseFloat(value);
}

// ---- CSV / downloads ----

// Quotes a CSV cell and neutralises spreadsheet formulas in text (=, +, -, @)
function csvCell(value) {
    if (value === null || value === undefined) return '';
    let s = String(value);
    if (typeof value === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    if (/[",\r\n]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
    return s;
}

function toCSV(rows) {
    return rows.map(row => row.map(csvCell).join(',')).join('\r\n');
}

function downloadFile(filename, content, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

// BOM so Excel opens UTF-8 (₹, local names) correctly
function downloadCSV(filename, rows) {
    downloadFile(filename, '﻿' + toCSV(rows), 'text/csv;charset=utf-8');
}

// Validate an imported backup file. Returns { errors, suppliers, products }.
function validateImport(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        return { errors: ['The file is not a Reddyagency backup.'] };
    }
    const suppliers = data.suppliers ?? [];
    const products = data.products ?? [];
    const errors = [];
    if (!Array.isArray(suppliers)) errors.push('"suppliers" must be a list.');
    if (!Array.isArray(products)) errors.push('"products" must be a list.');
    if (errors.length) return { errors };

    const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
    suppliers.forEach((s, i) => {
        if (!s || typeof s.name !== 'string' || !s.name.trim()) errors.push(`Supplier #${i + 1}: name is required.`);
    });
    products.forEach((p, i) => {
        const label = `Product #${i + 1}${p && typeof p.name === 'string' && p.name ? ` (${p.name})` : ''}`;
        if (!p || typeof p.name !== 'string' || !p.name.trim()) {
            errors.push(`${label}: name is required.`);
            return;
        }
        if (!isNum(p.costPrice) || p.costPrice <= 0) errors.push(`${label}: costPrice must be a number above 0.`);
        if (!isNum(p.sellingPrice) || p.sellingPrice <= 0) errors.push(`${label}: sellingPrice must be a number above 0.`);
        if (!isNum(p.stockQuantity) || p.stockQuantity < 0) errors.push(`${label}: stockQuantity must be 0 or more.`);
        if (p.lowStockThreshold != null && (!isNum(p.lowStockThreshold) || p.lowStockThreshold < 0)) {
            errors.push(`${label}: lowStockThreshold must be 0 or more.`);
        }
    });
    return { errors, suppliers, products };
}
