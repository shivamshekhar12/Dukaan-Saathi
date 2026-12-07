import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Archive, ArrowDown, ArrowUp, Boxes, Pencil, Plus, Search, X } from 'lucide-react';
import { Badge } from '../../components/Badge.jsx';
import { Button } from '../../components/Button.jsx';
import { Card } from '../../components/Card.jsx';
import { FormField } from '../../components/FormField.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import { SubPageHeader } from '../../components/SubPageHeader.jsx';
import {
  archiveProduct,
  loadBusinessData,
  recordStockMovement,
  saveProduct,
} from '../../services/businessStore.js';
import { formatPaiseToRupees } from '../../services/commandService.js';
import { formatIstDateTime } from '../../services/dateTimeUtils.js';

export function InventoryView({ user, store, onBack }) {
  const [products, setProducts] = useState([]);
  const [movements, setMovements] = useState([]);
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState('all'); // 'all' | 'low' | 'out'
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editId, setEditId] = useState(null);
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [category, setCategory] = useState('General');
  const [unit, setUnit] = useState('pcs');
  const [purchaseRupees, setPurchaseRupees] = useState('');
  const [sellingRupees, setSellingRupees] = useState('');
  const [stockQty, setStockQty] = useState('0');
  const [lowThreshold, setLowThreshold] = useState('5');
  const [desc, setDesc] = useState('');

  const [stockModal, setStockModal] = useState(null); // { product, direction: 'in' | 'out' }
  const [moveQty, setMoveQty] = useState('1');
  const [moveNotes, setMoveNotes] = useState('');
  const [busy, setBusy] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const biz = await loadBusinessData(user?.id, store?.id);
      setProducts((biz.products || []).filter((p) => !p.archivedAt));
      setMovements(biz.inventoryMovements || []);
    } catch (err) {
      setError(err?.message || 'Failed to load inventory');
    } finally {
      setLoading(false);
    }
  }, [user?.id, store?.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  function openNewProduct() {
    setEditId(null);
    setName('');
    setSku('');
    setCategory('General');
    setUnit('pcs');
    setPurchaseRupees('');
    setSellingRupees('');
    setStockQty('0');
    setLowThreshold('5');
    setDesc('');
    setFormOpen(true);
  }

  function openEditProduct(p) {
    setEditId(p.id);
    setName(p.name);
    setSku(p.sku || '');
    setCategory(p.category || 'General');
    setUnit(p.unit || 'pcs');
    setPurchaseRupees(p.purchasePricePaise ? String(p.purchasePricePaise / 100) : '');
    setSellingRupees(p.sellingPricePaise ? String(p.sellingPricePaise / 100) : '');
    setStockQty(String(p.currentStock ?? 0));
    setLowThreshold(String(p.lowStockThreshold ?? 5));
    setDesc(p.description || '');
    setFormOpen(true);
  }

  async function handleSaveProduct(e) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await saveProduct(user?.id, store?.id, {
        id: editId,
        name,
        sku,
        category,
        unit,
        purchasePricePaise: Math.round((Number(purchaseRupees) || 0) * 100),
        sellingPricePaise: Math.round((Number(sellingRupees) || 0) * 100),
        currentStock: Number(stockQty) || 0,
        lowStockThreshold: Number(lowThreshold) || 0,
        description: desc,
      });
      setFormOpen(false);
      setNotice(editId ? 'Product updated.' : 'Product added to inventory.');
      await loadData();
    } catch (err) {
      setError(err?.message || 'Failed to save product');
    } finally {
      setBusy(false);
    }
  }

  async function handleStockMove(e) {
    e.preventDefault();
    if (!stockModal) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await recordStockMovement(user?.id, store?.id, {
        productId: stockModal.product.id,
        direction: stockModal.direction,
        qty: Number(moveQty),
        notes: moveNotes,
      });
      setStockModal(null);
      setMoveQty('1');
      setMoveNotes('');
      setNotice(`Stock ${stockModal.direction === 'in' ? 'added' : 'reduced'} for ${stockModal.product.name}.`);
      await loadData();
    } catch (err) {
      setError(err?.message || 'Stock adjustment failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleArchive(prod) {
    setBusy(true);
    try {
      await archiveProduct(user?.id, store?.id, prod.id);
      setNotice(`"${prod.name}" moved to Recycle Bin.`);
      await loadData();
    } catch (err) {
      setError(err?.message || 'Archive failed');
    } finally {
      setBusy(false);
    }
  }

  const stats = useMemo(() => {
    const totalQty = products.reduce((s, p) => s + Number(p.currentStock || 0), 0);
    const lowStock = products.filter((p) => p.currentStock > 0 && p.currentStock <= p.lowStockThreshold);
    const outOfStock = products.filter((p) => p.currentStock <= 0);
    const q = search.trim().toLowerCase();
    const filtered = products.filter((p) => {
      if (filterMode === 'low' && !(p.currentStock > 0 && p.currentStock <= p.lowStockThreshold)) return false;
      if (filterMode === 'out' && p.currentStock > 0) return false;
      if (q && !`${p.name} ${p.sku} ${p.category}`.toLowerCase().includes(q)) return false;
      return true;
    });
    return { totalQty, lowCount: lowStock.length, outCount: outOfStock.length, filtered };
  }, [products, search, filterMode]);

  return (
    <section className="ds-stack" aria-label="Inventory and Product Stock">
      <SubPageHeader
        title="Stock & Inventory"
        subtitle="Maal ki ginti, low-stock alert aur stock-in / out"
        onBack={onBack}
      />
      <Card
        title={
          <span className="ds-actions">
            <Boxes size={20} color="var(--ds-primary)" aria-hidden="true" />
            <span>Inventory &amp; Stock Manager</span>
          </span>
        }
        actions={
          <Button variant="primary" size="sm" onClick={openNewProduct}>
            <Plus size={15} aria-hidden="true" />
            <span>Add Product</span>
          </Button>
        }
      >
        <div className="ds-stack">
          {error && <StateBanner kind="error" message={error} />}
          {notice && <StateBanner kind="success" message={notice} />}

          <div className="ds-kpi-grid">
            <div className="ds-kpi">
              <div className="ds-kpi-label">Total Products</div>
              <div className="ds-kpi-value">{products.length}</div>
            </div>
            <div className="ds-kpi">
              <div className="ds-kpi-label">Total Stock Units</div>
              <div className="ds-kpi-value">{stats.totalQty}</div>
            </div>
            <div className="ds-kpi ds-tx--orange">
              <div className="ds-kpi-label">Low Stock Alerts</div>
              <div className="ds-kpi-value ds-tx-amount--orange">{stats.lowCount}</div>
            </div>
            <div className="ds-kpi ds-tx--red">
              <div className="ds-kpi-label">Out of Stock</div>
              <div className="ds-kpi-value ds-tx-amount--red">{stats.outCount}</div>
            </div>
          </div>

          <div className="ds-filter-bar">
            <div className="ds-search-box">
              <Search size={16} className="ds-search-box-icon" aria-hidden="true" />
              <input
                type="search"
                className="ds-input"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search products by name, SKU, or category..."
                aria-label="Search products"
              />
            </div>
            <div className="ds-filter-controls">
              <select
                className="ds-select ds-select--filter"
                aria-label="Filter stock status"
                value={filterMode}
                onChange={(e) => setFilterMode(e.target.value)}
              >
                <option value="all">All Stock</option>
                <option value="low">Low Stock Only</option>
                <option value="out">Out of Stock</option>
              </select>
            </div>
          </div>

          {loading ? (
            <StateBanner kind="loading" message="Loading inventory..." />
          ) : stats.filtered.length === 0 ? (
            <StateBanner kind="empty" message="No products added yet. Tap Add Product or say '10 packet Maggi add karo'." />
          ) : (
            <ul className="ds-list">
              {stats.filtered.map((p) => {
                const isOut = p.currentStock <= 0;
                const isLow = !isOut && p.currentStock <= p.lowStockThreshold;
                return (
                  <li key={p.id} className={`ds-list-item ${isOut ? 'ds-tx--red' : isLow ? 'ds-tx--orange' : ''}`}>
                    <div>
                      <div className="ds-actions">
                        <strong>{p.name}</strong>
                        <Badge tone="neutral">{p.category}</Badge>
                        {isOut && <Badge tone="error">Out of Stock</Badge>}
                        {isLow && (
                          <Badge tone="warning">
                            <AlertTriangle size={11} style={{ marginRight: '0.2rem' }} />
                            Low Stock
                          </Badge>
                        )}
                      </div>
                      <div className="ds-muted">
                        Buy: {formatPaiseToRupees(p.purchasePricePaise)} &middot; Sell: {formatPaiseToRupees(p.sellingPricePaise)}
                        {p.sku ? ` · SKU: ${p.sku}` : ''}
                      </div>
                    </div>

                    <div className="ds-actions">
                      <span className="ds-amount">
                        {p.currentStock} {p.unit}
                      </span>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => { setStockModal({ product: p, direction: 'in' }); setMoveQty('1'); }}
                      >
                        <ArrowDown size={13} aria-hidden="true" />
                        <span>In</span>
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => { setStockModal({ product: p, direction: 'out' }); setMoveQty('1'); }}
                      >
                        <ArrowUp size={13} aria-hidden="true" />
                        <span>Out</span>
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => openEditProduct(p)} aria-label={`Edit ${p.name}`}>
                        <Pencil size={14} aria-hidden="true" />
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => handleArchive(p)} aria-label={`Archive ${p.name}`}>
                        <Archive size={14} aria-hidden="true" />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {movements.length > 0 && (
            <div className="ds-stack ds-stack--sm">
              <strong>Recent Stock Movements</strong>
              <ul className="ds-list">
                {movements.slice(0, 8).map((m) => (
                  <li key={m.id} className="ds-list-item">
                    <span>
                      <Badge tone={m.direction === 'in' ? 'success' : 'warning'}>
                        {m.direction === 'in' ? 'Stock In' : 'Stock Out'}
                      </Badge>{' '}
                      <strong>{m.productName}</strong> ({m.qty} {m.unit})
                      {m.notes ? ` — ${m.notes}` : ''}
                    </span>
                    <span className="ds-muted">{formatIstDateTime(m.occurredAt)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </Card>

      {formOpen && (
        <div className="ds-modal-backdrop" role="dialog" aria-modal="true" aria-label="Product Form">
          <div className="ds-modal ds-stack">
            <div className="ds-modal-header">
              <h3 className="ds-modal-title">{editId ? 'Edit Product' : 'Add Product'}</h3>
              <button type="button" className="ds-icon-close" onClick={() => setFormOpen(false)}>
                <X size={18} />
              </button>
            </div>
            <form className="ds-stack ds-stack--sm" onSubmit={handleSaveProduct}>
              <div className="ds-grid-2">
                <FormField id="inv-name" label="Product Name *">
                  <input id="inv-name" className="ds-input" value={name} onChange={(e) => setName(e.target.value)} required />
                </FormField>
                <FormField id="inv-sku" label="SKU / Code (Optional)">
                  <input id="inv-sku" className="ds-input" value={sku} onChange={(e) => setSku(e.target.value)} />
                </FormField>
                <FormField id="inv-cat" label="Category">
                  <input id="inv-cat" className="ds-input" value={category} onChange={(e) => setCategory(e.target.value)} />
                </FormField>
                <FormField id="inv-unit" label="Unit">
                  <input id="inv-unit" className="ds-input" value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="pcs / kg / pkt" />
                </FormField>
                <FormField id="inv-buy" label="Purchase Price (₹)">
                  <input id="inv-buy" type="number" step="0.01" className="ds-input" value={purchaseRupees} onChange={(e) => setPurchaseRupees(e.target.value)} />
                </FormField>
                <FormField id="inv-sell" label="Selling Price (₹)">
                  <input id="inv-sell" type="number" step="0.01" className="ds-input" value={sellingRupees} onChange={(e) => setSellingRupees(e.target.value)} />
                </FormField>
                <FormField id="inv-qty" label="Current Stock">
                  <input id="inv-qty" type="number" step="0.01" className="ds-input" value={stockQty} onChange={(e) => setStockQty(e.target.value)} />
                </FormField>
                <FormField id="inv-low" label="Low-Stock Alert Threshold">
                  <input id="inv-low" type="number" step="1" className="ds-input" value={lowThreshold} onChange={(e) => setLowThreshold(e.target.value)} />
                </FormField>
              </div>
              <FormField id="inv-desc" label="Description (Optional)">
                <input id="inv-desc" className="ds-input" value={desc} onChange={(e) => setDesc(e.target.value)} />
              </FormField>
              <div className="ds-actions">
                <Button type="submit" variant="primary" loading={busy}>Save Product</Button>
                <Button variant="secondary" onClick={() => setFormOpen(false)}>Cancel</Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {stockModal && (
        <div className="ds-modal-backdrop" role="dialog" aria-modal="true" aria-label="Adjust Stock">
          <div className="ds-modal ds-stack">
            <div className="ds-modal-header">
              <h3 className="ds-modal-title">
                {stockModal.direction === 'in' ? 'Stock In' : 'Stock Out'} — {stockModal.product.name}
              </h3>
              <button type="button" className="ds-icon-close" onClick={() => setStockModal(null)}>
                <X size={18} />
              </button>
            </div>
            <form className="ds-stack ds-stack--sm" onSubmit={handleStockMove}>
              <FormField id="stk-qty" label={`Quantity (${stockModal.product.unit}) *`}>
                <input id="stk-qty" type="number" step="0.01" min="0.01" className="ds-input" value={moveQty} onChange={(e) => setMoveQty(e.target.value)} required />
              </FormField>
              <FormField id="stk-notes" label="Notes / Supplier (Optional)">
                <input id="stk-notes" className="ds-input" value={moveNotes} onChange={(e) => setMoveNotes(e.target.value)} />
              </FormField>
              <div className="ds-actions">
                <Button type="submit" variant="primary" loading={busy}>
                  Confirm {stockModal.direction === 'in' ? 'Stock In' : 'Stock Out'}
                </Button>
                <Button variant="secondary" onClick={() => setStockModal(null)}>Cancel</Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
