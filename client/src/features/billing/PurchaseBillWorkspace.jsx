import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BarChart2,
  Camera,
  CheckCircle2,
  Download,
  FilePlus2,
  History,
  MapPin,
  Maximize2,
  Package,
  Phone,
  Plus,
  Printer,
  ReceiptText,
  RefreshCw,
  RotateCw,
  Search,
  Sparkles,
  Store,
  Trash2,
  Truck,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Badge } from '../../components/Badge.jsx';
import { Button } from '../../components/Button.jsx';
import { Card } from '../../components/Card.jsx';
import { FormField } from '../../components/FormField.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import { formatPaiseToRupees } from '../../services/commandService.js';
import { getTodayIstDate } from '../../services/dateTimeUtils.js';
import { purchaseReceiptService } from '../../services/purchaseReceiptService.js';
import { generateIdempotencyKey } from '../../services/transactionService.js';
import { downloadBlob, escapeCsvCell } from '../../utils/exportUtils.js';
import {
  computeLineTotalRupees,
  computeRateFromLineTotalRupees,
} from '../../utils/invoiceCalculator.js';
import { computePurchaseTotals } from '../../utils/purchaseVoucher.js';
import { PurchaseVoucherView } from './PurchaseVoucherView.jsx';

const UNIT_OPTIONS = ['pcs', 'kg', 'g', 'ltr', 'ml', 'pkt', 'box', 'bag', 'doz'];
const CATEGORY_SUGGESTIONS = [
  'General Purchase',
  'Grains & Pulses',
  'Oils & Ghee',
  'Spices & Masala',
  'Sugar & Salt',
  'Beverages & Snacks',
  'Dairy & Bakery',
  'Personal & Home Care',
];

const ALLOWED_PURCHASE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'application/pdf',
]);
const ALLOWED_PURCHASE_EXT_RE = /\.(jpe?g|png|webp|pdf)$/i;
const MAX_PURCHASE_FILE_BYTES = 10 * 1024 * 1024;

export function validatePurchaseUploadFile(file) {
  if (!file) {
    return { valid: false, error: 'Please select a bill image or PDF file.' };
  }
  const mime = String(file.type || '').toLowerCase();
  const name = String(file.name || '');
  const extOk = ALLOWED_PURCHASE_EXT_RE.test(name);
  if (mime && mime !== 'application/octet-stream' && !ALLOWED_PURCHASE_MIMES.has(mime)) {
    return {
      valid: false,
      error: `Unsupported file type (${mime}). Only JPG, JPEG, PNG, WebP, and PDF files are supported.`,
    };
  }
  const mimeOk = mime ? ALLOWED_PURCHASE_MIMES.has(mime) : false;
  if (!mimeOk && !extOk) {
    return {
      valid: false,
      error: `Unsupported file "${name || 'file'}". Please upload a JPG, JPEG, PNG, WebP, or PDF bill.`,
    };
  }
  if (file.size > MAX_PURCHASE_FILE_BYTES) {
    return {
      valid: false,
      error: 'File size exceeds 10 MB. Please choose a smaller bill image or PDF.',
    };
  }
  return { valid: true, error: '' };
}

function createEmptyPurchaseRow() {
  return {
    id: `prow_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`,
    name: '',
    category: 'General Purchase',
    hsn: '',
    qty: '1',
    unit: 'pcs',
    rateRupees: '',
    totalRupees: '',
    discountPercent: '0',
    gstPercent: '0',
    confidence: 1,
    needsCorrection: false,
    lastEdited: 'rate',
  };
}

function compute30DayRange(item) {
  const history = Array.isArray(item.priceHistory) ? item.priceHistory : [];
  if (history.length > 0) {
    const cutoff = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    const recent = history
      .filter((h) => !h.billDate || h.billDate >= cutoff)
      .map((h) => Number(h.ratePaise || 0));
    if (recent.length > 0) {
      return { min: Math.min(...recent), max: Math.max(...recent) };
    }
  }
  return {
    min: Number(item.minRatePaise ?? item.lastRatePaise ?? 0),
    max: Number(item.maxRatePaise ?? item.lastRatePaise ?? 0),
  };
}

const LABELS = {
  en: {
    uploadTab: 'Upload / Scan Bill',
    receiptsTab: 'Purchase Receipts',
    suppliersTab: 'Suppliers',
    catalogueTab: 'Item Catalog',
    analyticsTab: 'Spending Analysis',
    step1: '1. Add Receipt',
    step2: '2. 5-Second Review',
    step3: '3. Ledger Updated',
    cameraTitle: 'Take a Photo',
    cameraSub: 'Capture paper voucher or handwritten Mandi slip with camera',
    cameraBtn: 'Open Camera',
    uploadTitle: 'Upload Photo or PDF',
    uploadSub: 'JPG, JPEG, PNG, WebP or PDF (up to 10 MB)',
    uploadBtn: 'Browse Files',
    manualTitle: 'Manual Purchase Entry',
    manualSub: 'Quick item-wise entry for local slips without photo',
    manualBtn: 'Open Manual Form',
    confirmSave: 'Confirm & Save',
    discard: 'Discard',
    insufficientAnalytics:
      'No verified purchase bills yet. Confirm a purchase bill first to view real spending insights.',
  },
  hi: {
    uploadTab: 'Bill Upload / Scan',
    receiptsTab: 'Kharid Receipts',
    suppliersTab: 'Suppliers',
    catalogueTab: 'Item Catalog',
    analyticsTab: 'Kharch Analysis',
    step1: '1. Bill Upload',
    step2: '2. 5-Second Check',
    step3: '3. Khata Update',
    cameraTitle: 'Camera se Photo Lein',
    cameraSub: 'Haath se likhi parchi ya printed bill ki photo khichein',
    cameraBtn: 'Camera Kholein',
    uploadTitle: 'Photo / PDF Upload',
    uploadSub: 'JPG, JPEG, PNG, WebP ya PDF bill chunein (10 MB tak)',
    uploadBtn: 'File Chunein',
    manualTitle: 'Manual Bill Likhein',
    manualSub: 'Bina photo ke seedha item-wise kharid entry karein',
    manualBtn: 'Manual Form Kholein',
    confirmSave: 'Confirm & Save Karein',
    discard: 'Cancel',
    insufficientAnalytics:
      'Abhi koi verified kharid bill nahi hai. Real analysis dekhne ke liye pehle ek bill confirm karein.',
  },
};

export function PurchaseBillWorkspace({ user, store, onDataChanged }) {
  const [lang, setLang] = useState('en');
  const [subTab, setSubTab] = useState('upload'); // 'upload' | 'review' | 'receipts' | 'suppliers' | 'catalogue' | 'analytics'
  const [ocrStatus, setOcrStatus] = useState(null);

  // Scanning & Drag-Drop state
  const [scanning, setScanning] = useState(false);
  const [scanStage, setScanStage] = useState(0);
  const [scanError, setScanError] = useState('');
  const [isDragOver, setIsDragOver] = useState(false);
  const dragDepthRef = useRef(0);

  // Draft Review Workspace state
  const [draft, setDraft] = useState(null);
  const [viewerZoom, setViewerZoom] = useState(100);
  const [viewerRotate, setViewerRotate] = useState(0);
  const [fullscreenScan, setFullscreenScan] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [reviewErr, setReviewErr] = useState('');
  const [notice, setNotice] = useState('');

  // Lists & Filters
  const [receipts, setReceipts] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [catalogue, setCatalogue] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [loadingLists, setLoadingLists] = useState(false);

  const [searchQ, setSearchQ] = useState('');
  const [filterSupplierId, setFilterSupplierId] = useState('');
  const [filterPayStatus, setFilterPayStatus] = useState('');
  const [filterVerStatus, setFilterVerStatus] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Supplier Directory controls
  const [supSearch, setSupSearch] = useState('');
  const [supMarketFilter, setSupMarketFilter] = useState('all');
  const [supSort, setSupSort] = useState('spend_desc');
  const [supModalOpen, setSupModalOpen] = useState(false);

  // Item Catalog controls
  const [catSearch, setCatSearch] = useState('');
  const [catCategoryFilter, setCatCategoryFilter] = useState('all');
  const [catSupplierFilter, setCatSupplierFilter] = useState('all');
  const [catSort, setCatSort] = useState('name_asc');
  const [historyItem, setHistoryItem] = useState(null);

  // Spending Analysis controls
  const [periodPreset, setPeriodPreset] = useState('all'); // 'all' | 'this_month' | '30d' | '7d' | 'custom'
  const [chartGranularity, setChartGranularity] = useState('week'); // 'day' | 'week' | 'month'
  const [chartMetric, setChartMetric] = useState('spend'); // 'spend' | 'receipts'
  const [activeChartIdx, setActiveChartIdx] = useState(null);

  // Detail modal
  const [detailReceipt, setDetailReceipt] = useState(null);

  // Quick Add Supplier
  const [newSupName, setNewSupName] = useState('');
  const [newSupPhone, setNewSupPhone] = useState('');
  const [newSupGstin, setNewSupGstin] = useState('');
  const [newSupAddr, setNewSupAddr] = useState('');
  const [supSaving, setSupSaving] = useState(false);

  const cameraInputRef = useRef(null);
  const fileInputRef = useRef(null);
  const confirmLockRef = useRef(false);

  const L = LABELS[lang] || LABELS.en;

  const { effStartDate, effEndDate } = useMemo(() => {
    const today = getTodayIstDate();
    if (periodPreset === 'this_month') {
      return { effStartDate: `${today.slice(0, 7)}-01`, effEndDate: today };
    }
    if (periodPreset === '30d') {
      const s = new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10);
      return { effStartDate: s, effEndDate: today };
    }
    if (periodPreset === '7d') {
      const s = new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10);
      return { effStartDate: s, effEndDate: today };
    }
    if (periodPreset === 'custom') {
      return { effStartDate: startDate, effEndDate: endDate };
    }
    return { effStartDate: '', effEndDate: '' };
  }, [periodPreset, startDate, endDate]);

  const refreshAll = useCallback(async () => {
    setLoadingLists(true);
    try {
      const [recRes, supRes, catRes, anaRes, stRes] = await Promise.all([
        purchaseReceiptService
          .listReceipts({
            uid: user?.id,
            storeId: store?.id,
            filters: {
              search: searchQ,
              supplierId: filterSupplierId,
              paymentStatus: filterPayStatus,
              verificationStatus: filterVerStatus,
              startDate: effStartDate,
              endDate: effEndDate,
            },
          })
          .catch(() => ({ receipts: [] })),
        purchaseReceiptService
          .listSuppliers({ uid: user?.id, storeId: store?.id })
          .catch(() => ({ suppliers: [] })),
        purchaseReceiptService
          .listCatalogue({ uid: user?.id, storeId: store?.id })
          .catch(() => ({ catalogue: [] })),
        purchaseReceiptService
          .getAnalytics({
            uid: user?.id,
            storeId: store?.id,
            startDate: effStartDate,
            endDate: effEndDate,
            lang,
          })
          .catch(() => null),
        purchaseReceiptService.getOcrStatus().catch(() => null),
      ]);
      setReceipts(recRes?.receipts || []);
      setSuppliers(supRes?.suppliers || []);
      setCatalogue(catRes?.catalogue || []);
      setAnalytics(anaRes);
      if (stRes) setOcrStatus(stRes);
    } finally {
      setLoadingLists(false);
    }
  }, [
    user?.id,
    store?.id,
    searchQ,
    filterSupplierId,
    filterPayStatus,
    filterVerStatus,
    effStartDate,
    effEndDate,
    lang,
  ]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    if (!detailReceipt && !fullscreenScan && !supModalOpen && !historyItem) return undefined;
    function onKeyDown(e) {
      if (e.key === 'Escape') {
        if (historyItem) setHistoryItem(null);
        else if (supModalOpen) setSupModalOpen(false);
        else if (fullscreenScan) setFullscreenScan(false);
        else if (detailReceipt) setDetailReceipt(null);
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [detailReceipt, fullscreenScan, supModalOpen, historyItem]);

  function openManualDraft(prefillFile = null) {
    setViewerZoom(100);
    setViewerRotate(0);
    setReviewErr('');
    setDraft({
      idempotencyKey: generateIdempotencyKey(),
      supplierName: '',
      supplierPhone: '',
      supplierGstin: '',
      billNumber: '',
      billDate: getTodayIstDate(),
      paymentStatus: 'paid',
      paymentMethod: 'cash',
      paidRupees: '',
      items: [createEmptyPurchaseRow()],
      lowConfidenceFields: prefillFile ? ['supplierName', 'billDate'] : [],
      arithmeticWarnings: [],
      overallConfidence: null,
      previewUrl: prefillFile?.previewUrl || '',
      originalDataUrl: prefillFile?.originalDataUrl || '',
      filePath: prefillFile?.relativePath || null,
      fileMime: prefillFile?.mime || null,
      fileOriginalName: prefillFile?.originalName || null,
      ocrUnavailableMsg: prefillFile?.message || '',
    });
    setSubTab('review');
  }

  async function readDataUrl(file) {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => resolve('');
      reader.readAsDataURL(file);
    });
  }

  async function handleFileSelected(file) {
    if (!file) return;
    setScanError('');
    setNotice('');
    const check = validatePurchaseUploadFile(file);
    if (!check.valid) {
      setScanError(check.error);
      return;
    }

    const localDataUrl = await readDataUrl(file);
    setScanning(true);
    setScanStage(1);
    const stageTimer = setInterval(() => {
      setScanStage((s) => (s < 4 ? s + 1 : s));
    }, 650);

    try {
      const scanRes = await purchaseReceiptService.scanReceiptFile(file);
      clearInterval(stageTimer);
      setScanStage(5);

      if (!scanRes.extracted) {
        openManualDraft({
          previewUrl: scanRes.storedFile?.previewUrl || localDataUrl,
          originalDataUrl: localDataUrl,
          relativePath: scanRes.storedFile?.relativePath || null,
          mime: scanRes.storedFile?.mime || file.type,
          originalName: file.name,
          message:
            scanRes.message ||
            'Automatic OCR unavailable — enter items manually while viewing the bill.',
        });
        setScanning(false);
        return;
      }

      const ext = scanRes.extracted;
      const mappedItems =
        Array.isArray(ext.items) && ext.items.length > 0
          ? ext.items.map((it) => {
              const r = it.ratePaise != null ? Number((it.ratePaise / 100).toFixed(2)) : '';
              const q = it.qty != null ? String(it.qty) : '';
              const tot =
                it.lineTotalPaise != null
                  ? String((it.lineTotalPaise / 100).toFixed(2))
                  : r !== '' && q !== ''
                  ? String(
                      computeLineTotalRupees({
                        qty: q,
                        rateRupees: r,
                        discountPercent: it.discountPercent || 0,
                        gstPercent: it.gstPercent || 0,
                        invoiceType: 'gst_invoice',
                      })
                    )
                  : '';
              return {
                id: `prow_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`,
                name: it.name || '',
                category: it.category || 'General Purchase',
                hsn: it.hsn || '',
                qty: q || '1',
                unit: it.unit || 'pcs',
                rateRupees: r === '' ? '' : String(r),
                totalRupees: tot,
                discountPercent: String(it.discountPercent ?? 0),
                gstPercent: String(it.gstPercent ?? 0),
                confidence: Number(it.confidence ?? 0.6),
                needsCorrection: Boolean(it.needsCorrection),
                lastEdited: 'rate',
              };
            })
          : [createEmptyPurchaseRow()];

      setViewerZoom(100);
      setViewerRotate(0);
      setReviewErr('');
      setDraft({
        idempotencyKey: generateIdempotencyKey(),
        supplierName: ext.supplierName || '',
        supplierPhone: ext.supplierPhone || '',
        supplierGstin: ext.supplierGstin || '',
        billNumber: ext.billNumber || '',
        billDate: ext.billDate || getTodayIstDate(),
        paymentStatus: 'paid',
        paymentMethod: 'cash',
        paidRupees: '',
        items: mappedItems,
        lowConfidenceFields: scanRes.lowConfidenceFields || [],
        arithmeticWarnings: scanRes.arithmeticWarnings || [],
        overallConfidence: ext.overallConfidence ?? null,
        previewUrl: scanRes.storedFile?.previewUrl || localDataUrl,
        originalDataUrl: localDataUrl,
        filePath: scanRes.storedFile?.relativePath || null,
        fileMime: scanRes.storedFile?.mime || file.type,
        fileOriginalName: file.name,
        ocrUnavailableMsg: '',
      });
      setSubTab('review');
    } catch (err) {
      clearInterval(stageTimer);
      setScanError(err?.message || 'Bill scan failed. Try another image or use Manual Entry.');
    } finally {
      setScanning(false);
    }
  }

  function handleDropzoneDragEnter(e) {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    setIsDragOver(true);
  }

  function handleDropzoneDragOver(e) {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragOver) setIsDragOver(true);
  }

  function handleDropzoneDragLeave(e) {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragOver(false);
    }
  }

  function handleDropzoneDrop(e) {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragOver(false);
    const files = e.dataTransfer?.files;
    if (!files || files.length === 0) {
      setScanError('No file detected in drop. Please drop a JPG, JPEG, PNG, WebP, or PDF bill.');
      return;
    }
    const file = files[0];
    handleFileSelected(file);
  }

  function updateDraftItem(rowId, field, value) {
    setDraft((prev) => {
      if (!prev) return prev;
      const items = prev.items.map((row) => {
        if (row.id !== rowId) return row;
        const next = { ...row, [field]: value, needsCorrection: false };
        if (field === 'rateRupees') {
          next.lastEdited = 'rate';
          next.totalRupees =
            value === ''
              ? ''
              : String(
                  computeLineTotalRupees({
                    qty: next.qty,
                    rateRupees: value,
                    discountPercent: next.discountPercent,
                    gstPercent: next.gstPercent,
                    invoiceType: 'gst_invoice',
                  })
                );
        } else if (field === 'totalRupees') {
          next.lastEdited = 'total';
          next.rateRupees =
            value === ''
              ? ''
              : String(
                  computeRateFromLineTotalRupees({
                    qty: next.qty,
                    totalRupees: value,
                    discountPercent: next.discountPercent,
                    gstPercent: next.gstPercent,
                    invoiceType: 'gst_invoice',
                  })
                );
        } else if (field === 'qty' || field === 'discountPercent' || field === 'gstPercent') {
          if (next.lastEdited === 'total' && next.totalRupees !== '') {
            next.rateRupees = String(
              computeRateFromLineTotalRupees({
                qty: next.qty,
                totalRupees: next.totalRupees,
                discountPercent: next.discountPercent,
                gstPercent: next.gstPercent,
                invoiceType: 'gst_invoice',
              })
            );
          } else if (next.rateRupees !== '') {
            next.totalRupees = String(
              computeLineTotalRupees({
                qty: next.qty,
                rateRupees: next.rateRupees,
                discountPercent: next.discountPercent,
                gstPercent: next.gstPercent,
                invoiceType: 'gst_invoice',
              })
            );
          }
        }
        return next;
      });
      return { ...prev, items };
    });
  }

  const draftTotals = useMemo(() => {
    if (!draft) return null;
    return computePurchaseTotals({
      items: draft.items.map((it) => ({
        name: it.name || 'Item',
        qty: Number(it.qty) || 1,
        unit: it.unit || 'pcs',
        rateRupees: Number(it.rateRupees) || 0,
        discountPercent: Number(it.discountPercent) || 0,
        gstPercent: Number(it.gstPercent) || 0,
        confidence: it.confidence,
      })),
      paidRupees: draft.paymentStatus === 'partial' ? draft.paidRupees : null,
      paymentStatus: draft.paymentStatus,
    });
  }, [draft]);

  async function handleConfirmAndSave(e) {
    e.preventDefault();
    if (!draft || confirmLockRef.current || savingDraft) return;
    setReviewErr('');
    setNotice('');

    if (!draft.supplierName.trim()) {
      setReviewErr(lang === 'hi' ? 'Supplier ka naam daalein.' : 'Supplier name is required.');
      return;
    }

    const validItems = draft.items
      .filter((it) => it.name.trim())
      .map((it) => ({
        name: it.name.trim(),
        category: String(it.category || 'General Purchase').trim() || 'General Purchase',
        hsn: String(it.hsn || '').trim(),
        qty: Math.max(0.001, Number(it.qty) || 1),
        unit: it.unit || 'pcs',
        rate: Math.max(0, Number(it.rateRupees) || 0),
        discountPercent: Math.min(100, Math.max(0, Number(it.discountPercent) || 0)),
        gstPercent: Math.min(100, Math.max(0, Number(it.gstPercent) || 0)),
        confidence: it.confidence ?? 1,
      }));

    if (validItems.length === 0) {
      setReviewErr(lang === 'hi' ? 'Kam se kam 1 item daalein.' : 'Add at least 1 purchase item.');
      return;
    }

    confirmLockRef.current = true;
    setSavingDraft(true);
    try {
      const payload = {
        supplierName: draft.supplierName.trim(),
        supplierPhone: draft.supplierPhone?.trim() || null,
        supplierGstin: draft.supplierGstin?.trim().toUpperCase() || null,
        billNumber: draft.billNumber?.trim() || null,
        billDate: draft.billDate || getTodayIstDate(),
        items: validItems,
        paymentStatus: draft.paymentStatus,
        paymentMethod: draft.paymentMethod,
        paidPaise: draftTotals ? draftTotals.paidPaise : null,
        verificationStatus: 'verified',
        filePath: draft.filePath || null,
        fileMime: draft.fileMime || null,
        fileOriginalName: draft.fileOriginalName || null,
        originalDataUrl: draft.originalDataUrl || null,
        idempotencyKey: draft.idempotencyKey,
      };
      const res = await purchaseReceiptService.confirmAndSave({
        uid: user?.id,
        storeId: store?.id,
        payload,
      });
      setDraft(null);
      setDetailReceipt(res.receipt);
      setSubTab('receipts');
      setNotice(
        lang === 'hi'
          ? `Purchase Bill "${res.receipt.supplierName}" (${formatPaiseToRupees(res.receipt.grandTotalPaise)}) verify aur Khata mein save ho gaya!`
          : `Verified purchase bill from ${res.receipt.supplierName} (${formatPaiseToRupees(res.receipt.grandTotalPaise)}) saved to Khata & Item Catalog.`
      );
      await refreshAll();
      onDataChanged?.();
    } catch (err) {
      setReviewErr(err?.message || 'Failed to save purchase bill');
    } finally {
      confirmLockRef.current = false;
      setSavingDraft(false);
    }
  }

  async function handleSaveSupplier(e) {
    e.preventDefault();
    if (!newSupName.trim() || supSaving) return;
    setSupSaving(true);
    try {
      await purchaseReceiptService.upsertSupplier({
        uid: user?.id,
        storeId: store?.id,
        payload: {
          name: newSupName.trim(),
          phone: newSupPhone.trim() || null,
          gstin: newSupGstin.trim().toUpperCase() || null,
          address: newSupAddr.trim() || null,
        },
      });
      setNewSupName('');
      setNewSupPhone('');
      setNewSupGstin('');
      setNewSupAddr('');
      setSupModalOpen(false);
      setNotice('Supplier saved to directory.');
      await refreshAll();
    } finally {
      setSupSaving(false);
    }
  }

  // Supplier Directory derived lists
  const supplierMarkets = useMemo(() => {
    const set = new Set();
    for (const s of suppliers) {
      const addr = String(s.address || '').trim();
      if (addr) set.add(addr);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [suppliers]);

  const filteredSuppliers = useMemo(() => {
    const q = supSearch.trim().toLowerCase();
    const list = suppliers.filter((s) => {
      if (supMarketFilter !== 'all' && String(s.address || '').trim() !== supMarketFilter) {
        return false;
      }
      if (q) {
        const hay = `${s.name} ${s.phone || ''} ${s.address || ''} ${s.gstin || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    list.sort((a, b) => {
      if (supSort === 'bills_desc') return Number(b.billCount || 0) - Number(a.billCount || 0);
      if (supSort === 'name_asc') return a.name.localeCompare(b.name);
      return Number(b.totalSpendPaise || 0) - Number(a.totalSpendPaise || 0);
    });
    return list;
  }, [suppliers, supSearch, supMarketFilter, supSort]);

  // Master Item Catalog derived lists
  const catalogCategories = useMemo(() => {
    const set = new Set();
    for (const c of catalogue) {
      set.add(c.category || 'General Purchase');
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [catalogue]);

  const catalogSuppliers = useMemo(() => {
    const set = new Set();
    for (const c of catalogue) {
      if (c.lastSupplierName) set.add(c.lastSupplierName);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [catalogue]);

  const filteredCatalogue = useMemo(() => {
    const q = catSearch.trim().toLowerCase();
    const list = catalogue.filter((c) => {
      const cat = c.category || 'General Purchase';
      if (catCategoryFilter !== 'all' && cat !== catCategoryFilter) return false;
      if (catSupplierFilter !== 'all' && c.lastSupplierName !== catSupplierFilter) return false;
      if (q) {
        const hay = `${c.itemName} ${cat} ${c.hsn || ''} ${c.lastSupplierName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    list.sort((a, b) => {
      if (catSort === 'name_desc') return b.itemName.localeCompare(a.itemName);
      if (catSort === 'rate_desc') return Number(b.lastRatePaise || 0) - Number(a.lastRatePaise || 0);
      if (catSort === 'rate_asc') return Number(a.lastRatePaise || 0) - Number(b.lastRatePaise || 0);
      if (catSort === 'purchases_desc')
        return Number(b.purchaseCount || 0) - Number(a.purchaseCount || 0);
      return a.itemName.localeCompare(b.itemName);
    });
    return list;
  }, [catalogue, catSearch, catCategoryFilter, catSupplierFilter, catSort]);

  // Spending Analysis real-data calculations
  const verifiedReceiptsInPeriod = useMemo(
    () => receipts.filter((r) => r.verificationStatus === 'verified'),
    [receipts]
  );

  const spendingInsights = useMemo(() => {
    if (!analytics || analytics.insufficientData) return null;
    const totalSpend = Number(analytics.totalSpendPaise || 0);
    const topSup = analytics.topSuppliers?.[0] || null;
    const topSharePct =
      topSup && totalSpend > 0 ? Math.round((topSup.totalSpendPaise / totalSpend) * 100) : 0;

    // Real category distribution from verified receipts
    const catTotals = new Map();
    for (const r of verifiedReceiptsInPeriod) {
      for (const it of r.items || []) {
        const cat = it.category || 'General Purchase';
        catTotals.set(cat, (catTotals.get(cat) || 0) + Number(it.lineTotalPaise || 0));
      }
    }
    const sortedCats = Array.from(catTotals.entries()).sort((a, b) => b[1] - a[1]);
    const topCategory = sortedCats[0] ? sortedCats[0][0] : 'General Purchase';
    const topCategoryPct =
      sortedCats[0] && totalSpend > 0 ? Math.round((sortedCats[0][1] / totalSpend) * 100) : 100;

    // Real commodity rate shift from items purchased multiple times
    let shiftItem = null;
    for (const item of catalogue) {
      if (Number(item.maxRatePaise || 0) > Number(item.minRatePaise || 0)) {
        const diff = Number(item.maxRatePaise) - Number(item.minRatePaise);
        if (!shiftItem || diff > shiftItem.diffPaise) {
          shiftItem = {
            name: item.itemName,
            unit: item.unit || 'pcs',
            minPaise: item.minRatePaise,
            maxPaise: item.maxRatePaise,
            lastPaise: item.lastRatePaise,
            diffPaise: diff,
          };
        }
      }
    }
    const topItem = analytics.frequentItems?.[0] || null;

    return {
      topSup,
      topSharePct,
      supplierCount: analytics.topSuppliers?.length || 0,
      categoryCount: Math.max(1, sortedCats.length),
      topCategory,
      topCategoryPct,
      shiftItem,
      topItem,
    };
  }, [analytics, verifiedReceiptsInPeriod, catalogue]);

  const spendingSeries = useMemo(() => {
    const sourceReceipts =
      verifiedReceiptsInPeriod.length > 0
        ? verifiedReceiptsInPeriod
        : Array.isArray(analytics?.receipts)
        ? analytics.receipts
        : [];

    const buckets = new Map();
    for (const r of sourceReceipts) {
      const dateStr = String(r.billDate || '').slice(0, 10);
      if (!dateStr) continue;
      let key = dateStr;
      let label = dateStr.slice(5);
      if (chartGranularity === 'month') {
        key = dateStr.slice(0, 7);
        label = key;
      } else if (chartGranularity === 'week') {
        const dt = new Date(`${dateStr}T00:00:00Z`);
        if (!Number.isNaN(dt.getTime())) {
          const day = dt.getUTCDay();
          const diff = dt.getUTCDate() - day + (day === 0 ? -6 : 1);
          const mon = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), diff));
          key = mon.toISOString().slice(0, 10);
          label = `Wk ${key.slice(5)}`;
        }
      }
      const prev = buckets.get(key) || { key, label, spendPaise: 0, count: 0 };
      prev.spendPaise += Number(r.grandTotalPaise || 0);
      prev.count += 1;
      buckets.set(key, prev);
    }

    const sorted = Array.from(buckets.values()).sort((a, b) => a.key.localeCompare(b.key));
    const maxSpend = Math.max(1, ...sorted.map((b) => b.spendPaise));
    const maxCount = Math.max(1, ...sorted.map((b) => b.count));
    let peak = null;
    for (const b of sorted) {
      const val = chartMetric === 'spend' ? b.spendPaise : b.count;
      const peakVal = peak ? (chartMetric === 'spend' ? peak.spendPaise : peak.count) : -1;
      if (val > peakVal) peak = b;
    }
    return { items: sorted, maxSpend, maxCount, peak };
  }, [verifiedReceiptsInPeriod, analytics?.receipts, chartGranularity, chartMetric]);

  function handleExportSpendingCsv() {
    if (!verifiedReceiptsInPeriod.length) return;
    const header = ['Bill Date', 'Bill Number', 'Supplier', 'Payment Status', 'Items', 'Grand Total (INR)'];
    const rows = verifiedReceiptsInPeriod.map((r) => [
      escapeCsvCell(r.billDate),
      escapeCsvCell(r.billNumber || r.id?.slice(0, 8) || ''),
      escapeCsvCell(r.supplierName),
      escapeCsvCell(r.paymentStatus),
      escapeCsvCell((r.items || []).length),
      escapeCsvCell((Number(r.grandTotalPaise || 0) / 100).toFixed(2)),
    ]);
    const csv = [header.join(','), ...rows.map((row) => row.join(','))].join('\n');
    downloadBlob(
      `purchase-spending-${getTodayIstDate()}.csv`,
      new Blob([csv], { type: 'text/csv;charset=utf-8' })
    );
  }

  return (
    <div className="ds-stack">
      <div className="ds-purchase-topbar ds-no-print">
        <div className="ds-purchase-tabs" role="tablist" aria-label="Purchase Bill Sections">
          <Button
            type="button"
            size="sm"
            variant={subTab === 'upload' ? 'primary' : 'secondary'}
            onClick={() => setSubTab('upload')}
          >
            <Upload size={14} aria-hidden="true" />
            <span>{L.uploadTab}</span>
          </Button>
          {draft && (
            <Button
              type="button"
              size="sm"
              variant={subTab === 'review' ? 'primary' : 'secondary'}
              onClick={() => setSubTab('review')}
            >
              <Sparkles size={14} aria-hidden="true" />
              <span>Review Draft</span>
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant={subTab === 'receipts' ? 'primary' : 'secondary'}
            onClick={() => setSubTab('receipts')}
          >
            <ReceiptText size={14} aria-hidden="true" />
            <span>{L.receiptsTab} ({receipts.length})</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant={subTab === 'suppliers' ? 'primary' : 'secondary'}
            onClick={() => setSubTab('suppliers')}
          >
            <Truck size={14} aria-hidden="true" />
            <span>{L.suppliersTab} ({suppliers.length})</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant={subTab === 'catalogue' ? 'primary' : 'secondary'}
            onClick={() => setSubTab('catalogue')}
          >
            <Package size={14} aria-hidden="true" />
            <span>{L.catalogueTab}</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant={subTab === 'analytics' ? 'primary' : 'secondary'}
            onClick={() => setSubTab('analytics')}
          >
            <BarChart2 size={14} aria-hidden="true" />
            <span>{L.analyticsTab}</span>
          </Button>
        </div>

        <div className="ds-segmented ds-segmented--light" role="group" aria-label="Purchase UI Language">
          <button
            type="button"
            className={`ds-segmented-btn ${lang === 'en' ? 'ds-segmented-btn--active' : ''}`}
            onClick={() => setLang('en')}
          >
            EN
          </button>
          <button
            type="button"
            className={`ds-segmented-btn ${lang === 'hi' ? 'ds-segmented-btn--active' : ''}`}
            onClick={() => setLang('hi')}
          >
            हिन्दी
          </button>
        </div>
      </div>

      {notice && <StateBanner kind="success" message={notice} />}
      {scanError && <StateBanner kind="error" message={scanError} />}

      {/* ---------------- TAB 1: UPLOAD / SCAN BILL ---------------- */}
      {subTab === 'upload' && (
        <div className="ds-stack">
          <div className="ds-purchase-stepper">
            <span className="ds-step-pill ds-step-pill--active">{L.step1}</span>
            <span aria-hidden="true">→</span>
            <span className={`ds-step-pill ${draft ? 'ds-step-pill--active' : ''}`}>{L.step2}</span>
            <span aria-hidden="true">→</span>
            <span className="ds-step-pill">{L.step3}</span>
          </div>

          {scanning ? (
            <Card title="Scanning Purchase Bill (Gemini Vision AI)">
              <div className="ds-stack">
                <StateBanner
                  kind="info"
                  message="Extracting supplier details, items, quantities, rates, and GST securely..."
                />
                <ul className="ds-list">
                  {[
                    '1. Reading uploaded bill image / PDF',
                    '2. Finding supplier name & bill date',
                    '3. Identifying items, quantities & units',
                    '4. Checking rates, GST & arithmetic totals',
                    '5. Preparing 5-Second Review Workspace',
                  ].map((label, idx) => (
                    <li key={label} className="ds-list-item">
                      <span>{label}</span>
                      <Badge
                        tone={
                          scanStage > idx + 1 ? 'success' : scanStage === idx + 1 ? 'info' : 'neutral'
                        }
                      >
                        {scanStage > idx + 1
                          ? 'Done'
                          : scanStage === idx + 1
                          ? 'Running...'
                          : 'Pending'}
                      </Badge>
                    </li>
                  ))}
                </ul>
              </div>
            </Card>
          ) : (
            <>
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                capture="environment"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) handleFileSelected(f);
                }}
              />
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) handleFileSelected(f);
                }}
              />

              {/* Drag-and-Drop + File Browse Dropzone */}
              <div
                className={`ds-dropzone ${isDragOver ? 'ds-dropzone--active' : ''} ${
                  scanError ? 'ds-dropzone--error' : ''
                }`}
                role="button"
                tabIndex={0}
                aria-label="Drag & drop your bill here or browse files"
                onDragEnter={handleDropzoneDragEnter}
                onDragOver={handleDropzoneDragOver}
                onDragLeave={handleDropzoneDragLeave}
                onDrop={handleDropzoneDrop}
                onClick={() => fileInputRef.current?.click()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
              >
                <div className="ds-dropzone-icon">
                  <Upload size={26} aria-hidden="true" />
                </div>
                <div>
                  <p className="ds-dropzone-title">
                    {isDragOver
                      ? 'Drop bill file to start scanning'
                      : 'Drag & drop your bill here or browse files'}
                  </p>
                  <p className="ds-dropzone-sub">
                    Supports JPG, JPEG, PNG, WebP and PDF • Max 10 MB • Auto-extracts items &amp; rates
                  </p>
                </div>
                <div className="ds-actions" onClick={(e) => e.stopPropagation()}>
                  <Button
                    type="button"
                    variant="primary"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload size={16} aria-hidden="true" />
                    <span>{L.uploadBtn}</span>
                  </Button>
                  <Badge tone="info">Gemini Vision AI</Badge>
                </div>
              </div>

              <div className="ds-purchase-upload-grid">
                <Card
                  title={L.cameraTitle}
                  subtitle={L.cameraSub}
                  actions={<Badge tone="success">Camera</Badge>}
                >
                  <div className="ds-stack ds-stack--sm">
                    <div className="ds-muted">Supports printed GST bills &amp; handwritten slips</div>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => cameraInputRef.current?.click()}
                    >
                      <Camera size={16} aria-hidden="true" />
                      <span>{L.cameraBtn}</span>
                    </Button>
                  </div>
                </Card>

                <Card
                  title={L.manualTitle}
                  subtitle={L.manualSub}
                  actions={<Badge tone="neutral">Kachha Khata</Badge>}
                >
                  <div className="ds-stack ds-stack--sm">
                    <div className="ds-muted">No scan needed — fast tabular bill entry</div>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => openManualDraft(null)}
                    >
                      <FilePlus2 size={16} aria-hidden="true" />
                      <span>{L.manualBtn}</span>
                    </Button>
                  </div>
                </Card>
              </div>

              {ocrStatus && !ocrStatus.ocrConfigured && (
                <StateBanner
                  kind="warning"
                  title="Automatic OCR Unavailable"
                  message="Upload ke baad manual review khulega jahan aap photo dekh kar details bhar sakte hain."
                />
              )}
            </>
          )}
        </div>
      )}

      {/* ---------------- TAB 2: SPLIT-SCREEN HEADER + FULL-WIDTH EXTRACTED ITEMS ---------------- */}
      {subTab === 'review' && draft && draftTotals && (
        <form className="ds-stack" onSubmit={handleConfirmAndSave}>
          {draft.ocrUnavailableMsg && (
            <StateBanner kind="warning" message={draft.ocrUnavailableMsg} />
          )}

          {draft.overallConfidence !== null && (
            <StateBanner
              kind={
                draft.lowConfidenceFields.length > 0 || draft.items.some((i) => i.needsCorrection)
                  ? 'warning'
                  : 'info'
              }
              title={`AI Extraction Complete (${Math.round(draft.overallConfidence * 100)}% confidence)`}
              message="Please verify highlighted fields below before clicking Confirm & Save. Unverified OCR scans are never auto-saved to your ledger."
            />
          )}

          {draft.arithmeticWarnings?.length > 0 && (
            <StateBanner
              kind="warning"
              title="Arithmetic Mismatch Detected"
              message={draft.arithmeticWarnings.join(' • ')}
            />
          )}

          {reviewErr && <StateBanner kind="error" message={reviewErr} />}

          <div className="ds-purchase-header-split">
            {/* LEFT PANE: SOURCE SCAN VIEWER */}
            <Card
              title="Source Voucher Scan"
              actions={
                <div className="ds-actions">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label="Zoom out"
                    onClick={() => setViewerZoom((z) => Math.max(50, z - 25))}
                  >
                    <ZoomOut size={14} />
                  </Button>
                  <span className="ds-muted" style={{ fontSize: '0.8rem' }}>
                    {viewerZoom}%
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label="Zoom in"
                    onClick={() => setViewerZoom((z) => Math.min(250, z + 25))}
                  >
                    <ZoomIn size={14} />
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label="Rotate image 90 degrees"
                    onClick={() => setViewerRotate((r) => (r + 90) % 360)}
                  >
                    <RotateCw size={14} />
                  </Button>
                  {(draft.previewUrl || draft.originalDataUrl) && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label="Fullscreen scan view"
                      onClick={() => setFullscreenScan(true)}
                    >
                      <Maximize2 size={14} />
                    </Button>
                  )}
                </div>
              }
            >
              <div className="ds-scan-frame">
                {!(draft.previewUrl || draft.originalDataUrl) ? (
                  <div className="ds-muted" style={{ padding: '2rem', textAlign: 'center' }}>
                    Manual Entry Mode — no photo uploaded.
                  </div>
                ) : draft.fileMime === 'application/pdf' ? (
                  <iframe
                    src={draft.previewUrl || draft.originalDataUrl}
                    title="Uploaded Purchase PDF"
                    style={{ width: '100%', height: '380px', border: 0, borderRadius: '8px' }}
                  />
                ) : (
                  <div className="ds-scan-viewport">
                    <img
                      src={draft.originalDataUrl || draft.previewUrl}
                      alt="Uploaded purchase bill scan"
                      className="ds-scan-img"
                      style={{
                        transform: `scale(${viewerZoom / 100}) rotate(${viewerRotate}deg)`,
                      }}
                    />
                  </div>
                )}
              </div>
            </Card>

            {/* RIGHT PANE: BILL HEADER INFORMATION */}
            <Card title="Bill Header Information" subtitle="Verify supplier, bill number, date and payment mode">
              <div className="ds-stack ds-stack--sm">
                {suppliers.length > 0 && (
                  <FormField id="pur-sup-select" label="Choose Existing Supplier (Optional)">
                    <select
                      id="pur-sup-select"
                      className="ds-select"
                      value={
                        suppliers.find(
                          (s) => s.name.toLowerCase() === draft.supplierName.trim().toLowerCase()
                        )?.id || ''
                      }
                      onChange={(e) => {
                        const found = suppliers.find((s) => s.id === e.target.value);
                        if (found) {
                          setDraft((d) => ({
                            ...d,
                            supplierName: found.name,
                            supplierPhone: found.phone || d.supplierPhone,
                            supplierGstin: found.gstin || d.supplierGstin,
                          }));
                        }
                      }}
                    >
                      <option value="">-- Select saved supplier or type below --</option>
                      {suppliers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </FormField>
                )}

                <div className="ds-grid-2">
                  <FormField
                    id="pur-sup-name"
                    label="Bought From (Supplier Name) *"
                    hint={
                      draft.lowConfidenceFields.includes('supplierName')
                        ? 'Low confidence — please check spelling'
                        : undefined
                    }
                  >
                    <input
                      id="pur-sup-name"
                      type="text"
                      list="pur-suppliers-list"
                      className={`ds-input ${
                        draft.lowConfidenceFields.includes('supplierName') ||
                        !draft.supplierName.trim()
                          ? 'ds-input--warn'
                          : ''
                      }`}
                      placeholder="e.g. Gupta Wholesaler"
                      value={draft.supplierName}
                      onChange={(e) => setDraft((d) => ({ ...d, supplierName: e.target.value }))}
                      required
                    />
                    <datalist id="pur-suppliers-list">
                      {suppliers.map((s) => (
                        <option key={s.id} value={s.name} />
                      ))}
                    </datalist>
                  </FormField>

                  <FormField id="pur-bill-date" label="Bill Date (YYYY-MM-DD) *">
                    <input
                      id="pur-bill-date"
                      type="date"
                      className={`ds-input ${
                        draft.lowConfidenceFields.includes('billDate') ? 'ds-input--warn' : ''
                      }`}
                      value={draft.billDate}
                      onChange={(e) => setDraft((d) => ({ ...d, billDate: e.target.value }))}
                      required
                    />
                  </FormField>

                  <FormField id="pur-bill-no" label="Bill / Memo No.">
                    <input
                      id="pur-bill-no"
                      type="text"
                      className="ds-input"
                      placeholder="e.g. INV-402"
                      value={draft.billNumber}
                      onChange={(e) => setDraft((d) => ({ ...d, billNumber: e.target.value }))}
                    />
                  </FormField>

                  <FormField id="pur-sup-gstin" label="Supplier GSTIN (Optional)">
                    <input
                      id="pur-sup-gstin"
                      type="text"
                      maxLength={15}
                      className="ds-input"
                      placeholder="15-char GSTIN"
                      value={draft.supplierGstin}
                      onChange={(e) =>
                        setDraft((d) => ({ ...d, supplierGstin: e.target.value.toUpperCase() }))
                      }
                    />
                  </FormField>

                  <FormField id="pur-pay-status" label="Payment Status">
                    <select
                      id="pur-pay-status"
                      className="ds-select"
                      value={draft.paymentStatus}
                      onChange={(e) =>
                        setDraft((d) => ({ ...d, paymentStatus: e.target.value }))
                      }
                    >
                      <option value="paid">Paid (Full Chukta)</option>
                      <option value="partial">Partial (Kuch Jama)</option>
                      <option value="unpaid">Unpaid (Baaki)</option>
                    </select>
                  </FormField>

                  <FormField id="pur-pay-mode" label="Payment Mode">
                    <select
                      id="pur-pay-mode"
                      className="ds-select"
                      value={draft.paymentMethod}
                      onChange={(e) =>
                        setDraft((d) => ({ ...d, paymentMethod: e.target.value }))
                      }
                    >
                      <option value="cash">Cash (Galla)</option>
                      <option value="upi">UPI / GPay / PhonePe</option>
                      <option value="bank">Bank Transfer</option>
                      <option value="card">Card</option>
                    </select>
                  </FormField>
                </div>

                {draft.paymentStatus === 'partial' && (
                  <FormField id="pur-paid-rupees" label="Amount Paid Now (₹)">
                    <input
                      id="pur-paid-rupees"
                      type="number"
                      min="0"
                      step="any"
                      className="ds-input"
                      value={draft.paidRupees}
                      onChange={(e) => setDraft((d) => ({ ...d, paidRupees: e.target.value }))}
                    />
                  </FormField>
                )}
              </div>
            </Card>
          </div>

          {/* FULL-WIDTH EXTRACTED ITEMS TABLE */}
          <Card
            title={`Extracted Items (${draft.items.length})`}
            subtitle="Edit item names, categories, quantities, units, rates, or line totals cleanly"
            actions={
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() =>
                  setDraft((d) => ({ ...d, items: [...d.items, createEmptyPurchaseRow()] }))
                }
              >
                <Plus size={14} aria-hidden="true" />
                <span>Add Missing Item</span>
              </Button>
            }
          >
            <datalist id="pur-category-suggestions">
              {CATEGORY_SUGGESTIONS.map((cat) => (
                <option key={cat} value={cat} />
              ))}
            </datalist>

            <div className="ds-extracted-table">
              <div className="ds-extracted-head" aria-hidden="true">
                <span>Item Name</span>
                <span>Category</span>
                <span>Qty</span>
                <span>Unit</span>
                <span>Rate (₹)</span>
                <span>Disc %</span>
                <span>GST %</span>
                <span>Total (₹)</span>
                <span style={{ textAlign: 'right' }}>Actions</span>
              </div>

              {draft.items.map((row, idx) => {
                const isLow =
                  row.needsCorrection ||
                  row.confidence < 0.75 ||
                  !row.name.trim() ||
                  row.rateRupees === '';
                return (
                  <div
                    key={row.id}
                    className={`ds-extracted-row ${isLow ? 'ds-extracted-row--warn' : ''}`}
                  >
                    <div className="ds-extracted-cell ds-extracted-cell--wide">
                      <label htmlFor={`pi-name-${row.id}`} className="ds-extracted-mobile-label">
                        Item #{idx + 1} Name
                      </label>
                      <input
                        id={`pi-name-${row.id}`}
                        type="text"
                        className="ds-input"
                        placeholder="e.g. Arwa Chawal"
                        aria-label={`Item ${idx + 1} name`}
                        value={row.name}
                        onChange={(e) => updateDraftItem(row.id, 'name', e.target.value)}
                      />
                    </div>

                    <div className="ds-extracted-cell ds-extracted-cell--wide">
                      <label htmlFor={`pi-cat-${row.id}`} className="ds-extracted-mobile-label">
                        Category
                      </label>
                      <input
                        id={`pi-cat-${row.id}`}
                        type="text"
                        list="pur-category-suggestions"
                        className="ds-input"
                        placeholder="General Purchase"
                        aria-label={`Item ${idx + 1} category`}
                        value={row.category || ''}
                        onChange={(e) => updateDraftItem(row.id, 'category', e.target.value)}
                      />
                    </div>

                    <div className="ds-extracted-cell">
                      <label htmlFor={`pi-qty-${row.id}`} className="ds-extracted-mobile-label">
                        Qty
                      </label>
                      <input
                        id={`pi-qty-${row.id}`}
                        type="number"
                        min="0.001"
                        step="any"
                        className="ds-input"
                        aria-label={`Item ${idx + 1} quantity`}
                        value={row.qty}
                        onChange={(e) => updateDraftItem(row.id, 'qty', e.target.value)}
                      />
                    </div>

                    <div className="ds-extracted-cell">
                      <label htmlFor={`pi-unit-${row.id}`} className="ds-extracted-mobile-label">
                        Unit
                      </label>
                      <select
                        id={`pi-unit-${row.id}`}
                        className="ds-select"
                        aria-label={`Item ${idx + 1} unit`}
                        value={row.unit}
                        onChange={(e) => updateDraftItem(row.id, 'unit', e.target.value)}
                      >
                        {UNIT_OPTIONS.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="ds-extracted-cell">
                      <label htmlFor={`pi-rate-${row.id}`} className="ds-extracted-mobile-label">
                        Rate (₹)
                      </label>
                      <input
                        id={`pi-rate-${row.id}`}
                        type="number"
                        min="0"
                        step="any"
                        className="ds-input"
                        placeholder="0"
                        aria-label={`Item ${idx + 1} rate`}
                        value={row.rateRupees}
                        onChange={(e) => updateDraftItem(row.id, 'rateRupees', e.target.value)}
                      />
                    </div>

                    <div className="ds-extracted-cell">
                      <label htmlFor={`pi-disc-${row.id}`} className="ds-extracted-mobile-label">
                        Disc %
                      </label>
                      <input
                        id={`pi-disc-${row.id}`}
                        type="number"
                        min="0"
                        max="100"
                        step="0.5"
                        className="ds-input"
                        aria-label={`Item ${idx + 1} discount percent`}
                        value={row.discountPercent}
                        onChange={(e) => updateDraftItem(row.id, 'discountPercent', e.target.value)}
                      />
                    </div>

                    <div className="ds-extracted-cell">
                      <label htmlFor={`pi-gst-${row.id}`} className="ds-extracted-mobile-label">
                        GST %
                      </label>
                      <input
                        id={`pi-gst-${row.id}`}
                        type="number"
                        min="0"
                        max="100"
                        step="0.5"
                        className="ds-input"
                        aria-label={`Item ${idx + 1} GST percent`}
                        value={row.gstPercent}
                        onChange={(e) => updateDraftItem(row.id, 'gstPercent', e.target.value)}
                      />
                    </div>

                    <div className="ds-extracted-cell">
                      <label htmlFor={`pi-total-${row.id}`} className="ds-extracted-mobile-label">
                        Total (₹)
                      </label>
                      <input
                        id={`pi-total-${row.id}`}
                        type="number"
                        min="0"
                        step="any"
                        className="ds-input"
                        placeholder="0"
                        aria-label={`Item ${idx + 1} total`}
                        value={row.totalRupees}
                        onChange={(e) => updateDraftItem(row.id, 'totalRupees', e.target.value)}
                      />
                    </div>

                    <div className="ds-extracted-actions">
                      <Badge tone={isLow ? 'warning' : 'success'}>
                        {isLow ? 'Check' : `${Math.round((row.confidence ?? 1) * 100)}%`}
                      </Badge>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={draft.items.length <= 1}
                        aria-label="Delete item row"
                        onClick={() =>
                          setDraft((d) => ({
                            ...d,
                            items: d.items.filter((x) => x.id !== row.id),
                          }))
                        }
                      >
                        <Trash2 size={15} />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="ds-kpi ds-kpi--summary" style={{ marginTop: '1rem' }}>
              <div>
                <div className="ds-kpi-label">Subtotal</div>
                <div className="ds-amount">{formatPaiseToRupees(draftTotals.subtotalPaise)}</div>
              </div>
              <div>
                <div className="ds-kpi-label">Discount</div>
                <div className="ds-amount">-{formatPaiseToRupees(draftTotals.discountPaise)}</div>
              </div>
              <div>
                <div className="ds-kpi-label">GST Tax</div>
                <div className="ds-amount">{formatPaiseToRupees(draftTotals.taxPaise)}</div>
              </div>
              <div>
                <div className="ds-kpi-label">Grand Total</div>
                <div className="ds-amount" style={{ color: 'var(--ds-primary)', fontSize: '1.1rem' }}>
                  {formatPaiseToRupees(draftTotals.grandTotalPaise)}
                </div>
              </div>
            </div>

            <div className="ds-row" style={{ marginTop: '1rem' }}>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setDraft(null);
                  setSubTab('upload');
                }}
              >
                {L.discard}
              </Button>
              <Button type="submit" variant="primary" loading={savingDraft}>
                <CheckCircle2 size={16} aria-hidden="true" />
                <span>
                  {savingDraft
                    ? 'Saving...'
                    : `${L.confirmSave} (${formatPaiseToRupees(draftTotals.grandTotalPaise)})`}
                </span>
              </Button>
            </div>
          </Card>
        </form>
      )}

      {/* ---------------- TAB 3: RECEIPTS HISTORY ---------------- */}
      {subTab === 'receipts' && (
        <div className="ds-stack">
          <div className="ds-page-header">
            <div>
              <h2 className="ds-page-title">{L.receiptsTab}</h2>
              <p className="ds-page-subtitle">
                Search by supplier, bill number, payment status, and verification status.
              </p>
            </div>
            <Button
              type="button"
              variant="primary"
              className="ds-btn--pill"
              onClick={() => setSubTab('upload')}
            >
              <Upload size={15} aria-hidden="true" />
              <span>Upload Bill</span>
            </Button>
          </div>

          <div className="ds-filter-bar">
            <div className="ds-search-box">
              <Search size={16} className="ds-search-box-icon" aria-hidden="true" />
              <input
                type="search"
                className="ds-input"
                placeholder="Search supplier, bill # or item..."
                aria-label="Search purchase receipts"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
              />
            </div>

            <div className="ds-filter-controls">
              <select
                className="ds-select ds-select--filter"
                aria-label="Filter by supplier"
                value={filterSupplierId}
                onChange={(e) => setFilterSupplierId(e.target.value)}
              >
                <option value="">All Suppliers</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <select
                className="ds-select ds-select--filter"
                aria-label="Filter by payment status"
                value={filterPayStatus}
                onChange={(e) => setFilterPayStatus(e.target.value)}
              >
                <option value="">All Payment Statuses</option>
                <option value="paid">Paid</option>
                <option value="partial">Partial</option>
                <option value="unpaid">Unpaid</option>
              </select>
              <select
                className="ds-select ds-select--filter"
                aria-label="Filter by verification status"
                value={filterVerStatus}
                onChange={(e) => setFilterVerStatus(e.target.value)}
              >
                <option value="">All Verification</option>
                <option value="verified">Verified</option>
                <option value="needs_review">Needs Review</option>
              </select>
            </div>
          </div>

          {loadingLists ? (
            <StateBanner kind="loading" message="Loading purchase receipts..." />
          ) : receipts.length === 0 ? (
            <StateBanner
              kind="empty"
              message="Abhi tak koi purchase receipt save nahi hui hai. Upload / Scan Bill se bill add karein."
            />
          ) : (
            <div className="ds-stack ds-stack--sm">
              {receipts.map((r) => (
                <div
                  key={r.id}
                  className="ds-txn-row ds-bill-card-row"
                  role="button"
                  tabIndex={0}
                  onClick={() => setDetailReceipt(r)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setDetailReceipt(r);
                    }
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div className="ds-actions">
                      <strong style={{ overflowWrap: 'anywhere' }}>
                        {r.billNumber ? `#${r.billNumber}` : 'Voucher'} — {r.supplierName}
                      </strong>
                      <Badge
                        tone={
                          r.paymentStatus === 'paid'
                            ? 'success'
                            : r.paymentStatus === 'partial'
                            ? 'warning'
                            : 'error'
                        }
                      >
                        {r.paymentStatus}
                      </Badge>
                      <Badge tone={r.verificationStatus === 'verified' ? 'success' : 'warning'}>
                        {r.verificationStatus}
                      </Badge>
                    </div>
                    <div className="ds-muted" style={{ marginTop: '0.2rem' }}>
                      {r.billDate} • {(r.items || []).length} item(s)
                    </div>
                  </div>
                  <div className="ds-actions">
                    <span className="ds-amount" style={{ fontSize: '1.05rem' }}>
                      {formatPaiseToRupees(r.grandTotalPaise)}
                    </span>
                    <ArrowRight size={16} color="var(--ds-text-muted)" aria-hidden="true" />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ---------------- TAB 4: SUPPLIERS DIRECTORY ---------------- */}
      {subTab === 'suppliers' && (
        <div className="ds-stack">
          <div className="ds-page-header">
            <div>
              <h2 className="ds-page-title">Supplier Directory (Wholesale &amp; Mandi CRM)</h2>
              <p className="ds-page-subtitle">
                Manage wholesale vendors, mandi commission agents, contacts, and verified spend.
              </p>
            </div>
            <Button
              type="button"
              variant="primary"
              className="ds-btn--pill"
              onClick={() => setSupModalOpen(true)}
            >
              <Plus size={16} aria-hidden="true" />
              <span>+ Supplier</span>
            </Button>
          </div>

          <div className="ds-filter-bar">
            <div className="ds-search-box">
              <Search size={16} className="ds-search-box-icon" aria-hidden="true" />
              <input
                type="search"
                className="ds-input"
                placeholder="Search suppliers by name, market, phone, or GSTIN..."
                aria-label="Search suppliers"
                value={supSearch}
                onChange={(e) => setSupSearch(e.target.value)}
              />
            </div>

            <div className="ds-filter-controls">
              <select
                className="ds-select ds-select--filter"
                aria-label="Filter by mandi or market"
                value={supMarketFilter}
                onChange={(e) => setSupMarketFilter(e.target.value)}
              >
                <option value="all">All Mandi / Markets</option>
                {supplierMarkets.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>

              <select
                className="ds-select ds-select--filter"
                aria-label="Sort suppliers"
                value={supSort}
                onChange={(e) => setSupSort(e.target.value)}
              >
                <option value="spend_desc">Sort: Highest Spend</option>
                <option value="bills_desc">Sort: Most Bills</option>
                <option value="name_asc">Sort: Name (A–Z)</option>
              </select>
            </div>
          </div>

          {filteredSuppliers.length === 0 ? (
            <StateBanner
              kind="empty"
              message={
                suppliers.length === 0
                  ? 'No suppliers added yet. Click "+ Supplier" or confirm a purchase bill.'
                  : 'No suppliers match your search or market filter.'
              }
            />
          ) : (
            <div className="ds-supplier-grid">
              {filteredSuppliers.map((s) => (
                <article
                  key={s.id}
                  className="ds-supplier-card"
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    setFilterSupplierId(s.id);
                    setSubTab('receipts');
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setFilterSupplierId(s.id);
                      setSubTab('receipts');
                    }
                  }}
                >
                  <div className="ds-stack ds-stack--sm">
                    <div className="ds-supplier-card-top">
                      <div className="ds-supplier-card-id">
                        <div className="ds-supplier-icon">
                          <Store size={18} aria-hidden="true" />
                        </div>
                        <h3 className="ds-supplier-name" title={s.name}>
                          {s.name}
                        </h3>
                      </div>
                      <Badge tone="success">Active</Badge>
                    </div>

                    <div className="ds-supplier-meta">
                      <div className="ds-supplier-meta-line">
                        <MapPin size={14} aria-hidden="true" />
                        <span>{s.address || 'Local Mandi'}</span>
                      </div>
                      <div className="ds-supplier-meta-line">
                        <Phone size={14} aria-hidden="true" />
                        <span>{s.phone || 'No mobile number'}</span>
                      </div>
                    </div>
                  </div>

                  <div className="ds-supplier-footer">
                    <div>
                      <div className="ds-muted" style={{ fontSize: '0.72rem' }}>
                        {s.billCount || 0} verified bill{s.billCount === 1 ? '' : 's'}
                      </div>
                      <div className="ds-amount" style={{ fontSize: '1.1rem' }}>
                        {formatPaiseToRupees(s.totalSpendPaise)}
                      </div>
                    </div>
                    <span className="ds-supplier-ledger-link">
                      <span>View Ledger</span>
                      <ArrowRight size={14} aria-hidden="true" />
                    </span>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ---------------- TAB 5: MASTER ITEM CATALOG & RATES ---------------- */}
      {subTab === 'catalogue' && (
        <div className="ds-stack">
          <div className="ds-page-header">
            <div>
              <h2 className="ds-page-title">Master Item Catalog &amp; Rates</h2>
              <p className="ds-page-subtitle">
                Normalized SKU inventory across verified purchase bills, rate ranges, and supplier history.
              </p>
            </div>
            <Badge tone="success">{filteredCatalogue.length} Items</Badge>
          </div>

          <div className="ds-filter-bar">
            <div className="ds-search-box">
              <Search size={16} className="ds-search-box-icon" aria-hidden="true" />
              <input
                type="search"
                className="ds-input"
                placeholder="Search commodities by item name, HSN, category, or supplier..."
                aria-label="Search item catalog"
                value={catSearch}
                onChange={(e) => setCatSearch(e.target.value)}
              />
            </div>

            <div className="ds-filter-controls">
              <select
                className="ds-select ds-select--filter"
                aria-label="Filter by category"
                value={catCategoryFilter}
                onChange={(e) => setCatCategoryFilter(e.target.value)}
              >
                <option value="all">All Categories</option>
                {catalogCategories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>

              <select
                className="ds-select ds-select--filter"
                aria-label="Filter by supplier"
                value={catSupplierFilter}
                onChange={(e) => setCatSupplierFilter(e.target.value)}
              >
                <option value="all">All Suppliers</option>
                {catalogSuppliers.map((sup) => (
                  <option key={sup} value={sup}>
                    {sup}
                  </option>
                ))}
              </select>

              <select
                className="ds-select ds-select--filter"
                aria-label="Sort catalog items"
                value={catSort}
                onChange={(e) => setCatSort(e.target.value)}
              >
                <option value="name_asc">Sort: Name (A–Z)</option>
                <option value="name_desc">Sort: Name (Z–A)</option>
                <option value="rate_desc">Sort: Highest Rate</option>
                <option value="rate_asc">Sort: Lowest Rate</option>
                <option value="purchases_desc">Sort: Most Purchased</option>
              </select>
            </div>
          </div>

          {filteredCatalogue.length === 0 ? (
            <StateBanner
              kind="empty"
              message={
                catalogue.length === 0
                  ? 'Verified purchase bill save hone par items aur unke previous rates yahan dikhenge.'
                  : 'No items match your current search or filters.'
              }
            />
          ) : (
            <>
              {/* Desktop / Tablet Table */}
              <div className="ds-catalog-table-card">
                <div className="ds-table-wrap">
                  <table className="ds-catalog-table">
                    <thead>
                      <tr>
                        <th>Item / Commodity Description</th>
                        <th>Category</th>
                        <th>Primary Vendor</th>
                        <th>Latest Rate (₹)</th>
                        <th>30-Day Rate Range</th>
                        <th style={{ textAlign: 'right' }}>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredCatalogue.map((c) => {
                        const range = compute30DayRange(c);
                        return (
                          <tr key={c.id}>
                            <td>
                              <div className="ds-catalog-item-cell">
                                <div className="ds-catalog-icon">
                                  <Package size={16} aria-hidden="true" />
                                </div>
                                <div style={{ minWidth: 0 }}>
                                  <strong style={{ display: 'block', overflowWrap: 'anywhere' }}>
                                    {c.itemName}
                                  </strong>
                                  <span className="ds-muted" style={{ fontSize: '0.74rem' }}>
                                    HSN: {c.hsn || '—'}
                                  </span>
                                </div>
                              </div>
                            </td>
                            <td>
                              <Badge tone="success">{c.category || 'General Purchase'}</Badge>
                            </td>
                            <td>
                              <span className="ds-actions" style={{ gap: '0.4rem' }}>
                                <Store size={14} color="var(--ds-text-muted)" aria-hidden="true" />
                                <span style={{ overflowWrap: 'anywhere' }}>
                                  {c.lastSupplierName || '—'}
                                </span>
                              </span>
                            </td>
                            <td>
                              <span className="ds-amount">{formatPaiseToRupees(c.lastRatePaise)}</span>
                              <span className="ds-muted"> / {c.unit || 'pcs'}</span>
                            </td>
                            <td className="ds-muted" style={{ fontVariantNumeric: 'tabular-nums' }}>
                              {formatPaiseToRupees(range.min)} – {formatPaiseToRupees(range.max)}
                            </td>
                            <td style={{ textAlign: 'right' }}>
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                className="ds-btn--pill"
                                onClick={() => setHistoryItem(c)}
                              >
                                <span>History</span>
                                <ArrowRight size={13} aria-hidden="true" />
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Mobile Responsive Cards */}
              <div className="ds-catalog-mobile-list">
                {filteredCatalogue.map((c) => {
                  const range = compute30DayRange(c);
                  return (
                    <div key={c.id} className="ds-catalog-mobile-card">
                      <div className="ds-row">
                        <div className="ds-catalog-item-cell">
                          <div className="ds-catalog-icon">
                            <Package size={16} aria-hidden="true" />
                          </div>
                          <div>
                            <strong>{c.itemName}</strong>
                            <div className="ds-muted" style={{ fontSize: '0.74rem' }}>
                              HSN: {c.hsn || '—'}
                            </div>
                          </div>
                        </div>
                        <Badge tone="success">{c.category || 'General Purchase'}</Badge>
                      </div>

                      <div className="ds-row" style={{ fontSize: '0.82rem' }}>
                        <span className="ds-muted">{c.lastSupplierName || '—'}</span>
                        <span>
                          <strong className="ds-amount">{formatPaiseToRupees(c.lastRatePaise)}</strong>{' '}
                          <span className="ds-muted">/ {c.unit || 'pcs'}</span>
                        </span>
                      </div>

                      <div className="ds-row" style={{ borderTop: '1px solid var(--ds-border)', paddingTop: '0.55rem' }}>
                        <span className="ds-muted" style={{ fontSize: '0.76rem' }}>
                          30d: {formatPaiseToRupees(range.min)} – {formatPaiseToRupees(range.max)}
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          className="ds-btn--pill"
                          onClick={() => setHistoryItem(c)}
                        >
                          <span>History</span>
                          <ArrowRight size={13} aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* ---------------- TAB 6: SPENDING ANALYSIS ---------------- */}
      {subTab === 'analytics' && (
        <div className="ds-stack">
          <div className="ds-page-header">
            <div>
              <h2 className="ds-page-title">Understand your shop&apos;s purchases.</h2>
              <p className="ds-page-subtitle">
                See where your money goes, which wholesale items you buy most, and which suppliers you depend on.
              </p>
            </div>
            <div className="ds-actions ds-no-print">
              <Badge tone="success">
                {analytics?.receiptCount || 0} Confirmed Bills (Drafts isolated)
              </Badge>
              <Button type="button" size="sm" variant="secondary" onClick={() => window.print()}>
                <Printer size={14} aria-hidden="true" />
                <span>Print</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="primary"
                disabled={verifiedReceiptsInPeriod.length === 0}
                onClick={handleExportSpendingCsv}
              >
                <Download size={14} aria-hidden="true" />
                <span>Export Report</span>
              </Button>
            </div>
          </div>

          <div className="ds-filter-bar ds-no-print">
            <div className="ds-filter-controls" style={{ flex: '1 1 auto' }}>
              <select
                className="ds-select ds-select--filter"
                aria-label="Select spending analysis period"
                value={periodPreset}
                onChange={(e) => setPeriodPreset(e.target.value)}
              >
                <option value="all">All Confirmed Bills</option>
                <option value="this_month">This Month (Current)</option>
                <option value="30d">Last 30 Days</option>
                <option value="7d">Last 7 Days</option>
                <option value="custom">Custom Date Range</option>
              </select>

              {periodPreset === 'custom' && (
                <>
                  <input
                    type="date"
                    className="ds-input"
                    style={{ width: 'auto' }}
                    aria-label="From date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                  />
                  <input
                    type="date"
                    className="ds-input"
                    style={{ width: 'auto' }}
                    aria-label="To date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                  />
                </>
              )}

              <Badge tone="success">Confirmed Bills Only ({analytics?.receiptCount || 0})</Badge>
            </div>

            <Button type="button" size="sm" variant="ghost" onClick={refreshAll}>
              <RefreshCw size={14} aria-hidden="true" />
              <span>Refresh</span>
            </Button>

            <div
              style={{
                width: '100%',
                display: 'flex',
                flexWrap: 'wrap',
                gap: '0.5rem',
                paddingTop: '0.25rem',
                borderTop: '1px solid var(--ds-border)',
              }}
            >
              <Badge tone="neutral">
                {analytics?.receiptCount || 0} Confirmed bills (
                {formatPaiseToRupees(analytics?.totalSpendPaise || 0)} analyzed)
              </Badge>
              <Badge tone="neutral">
                Zero invented transactions • Strict arithmetic reconciliation
              </Badge>
            </div>
          </div>

          {!analytics || analytics.insufficientData ? (
            <StateBanner
              kind="info"
              title="Insufficient Verified Data"
              message={analytics?.summary || L.insufficientAnalytics}
            />
          ) : (
            <>
              {/* 4 KPI Cards */}
              <div className="ds-grid-4">
                <div className="ds-kpi-card">
                  <div className="ds-kpi-card-head">
                    <span>Total Wholesale Spend</span>
                  </div>
                  <div className="ds-kpi-card-val">
                    {formatPaiseToRupees(analytics.totalSpendPaise)}
                  </div>
                  <div className="ds-muted" style={{ fontSize: '0.76rem' }}>
                    Confirmed bills only
                  </div>
                </div>

                <div className="ds-kpi-card">
                  <div className="ds-kpi-card-head">
                    <span>Average Bill Value</span>
                  </div>
                  <div className="ds-kpi-card-val">
                    {formatPaiseToRupees(analytics.averageBillPaise)}
                  </div>
                  <div className="ds-muted" style={{ fontSize: '0.76rem' }}>
                    Across {analytics.receiptCount} order{analytics.receiptCount === 1 ? '' : 's'}
                  </div>
                </div>

                <div className="ds-kpi-card">
                  <div className="ds-kpi-card-head">
                    <span>Top Vendor Share</span>
                  </div>
                  <div className="ds-kpi-card-val">{spendingInsights?.topSharePct ?? 0}%</div>
                  <div
                    className="ds-muted"
                    style={{ fontSize: '0.76rem', overflowWrap: 'anywhere' }}
                  >
                    {spendingInsights?.topSup?.supplierName || '—'}
                  </div>
                </div>

                <div className="ds-kpi-card">
                  <div className="ds-kpi-card-head">
                    <span>Product Categories</span>
                  </div>
                  <div className="ds-kpi-card-val">
                    {spendingInsights?.categoryCount || 1}{' '}
                    {spendingInsights?.categoryCount === 1 ? 'Category' : 'Categories'}
                  </div>
                  <div className="ds-muted" style={{ fontSize: '0.76rem' }}>
                    {analytics.frequentItems?.length || 0} unique items
                  </div>
                </div>
              </div>

              {/* 3 Factual Insight Cards (strictly derived from real verified data) */}
              {spendingInsights && (
                <div className="ds-insight-grid">
                  <div className="ds-insight-card ds-insight-card--amber">
                    <span className="ds-insight-tag ds-insight-tag--amber">
                      {spendingInsights.shiftItem ? 'Commodity Rate Shift' : 'Top Purchased Item'}
                    </span>
                    <div>
                      {spendingInsights.shiftItem ? (
                        <>
                          <strong style={{ display: 'block', marginBottom: '0.3rem' }}>
                            {spendingInsights.shiftItem.name} ranged by{' '}
                            {formatPaiseToRupees(spendingInsights.shiftItem.diffPaise)}/
                            {spendingInsights.shiftItem.unit}
                          </strong>
                          <p className="ds-muted" style={{ margin: 0, fontSize: '0.8rem' }}>
                            Observed rates from{' '}
                            {formatPaiseToRupees(spendingInsights.shiftItem.minPaise)} to{' '}
                            {formatPaiseToRupees(spendingInsights.shiftItem.maxPaise)} (latest{' '}
                            {formatPaiseToRupees(spendingInsights.shiftItem.lastPaise)}).
                          </p>
                        </>
                      ) : (
                        <>
                          <strong style={{ display: 'block', marginBottom: '0.3rem' }}>
                            Highest item spend: {spendingInsights.topItem?.itemName || '—'}
                          </strong>
                          <p className="ds-muted" style={{ margin: 0, fontSize: '0.8rem' }}>
                            {spendingInsights.topItem
                              ? `${spendingInsights.topItem.totalQty} ${spendingInsights.topItem.unit} at ${formatPaiseToRupees(spendingInsights.topItem.lastRatePaise)}/${spendingInsights.topItem.unit}.`
                              : 'No line item shift recorded yet.'}
                          </p>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="ds-insight-card ds-insight-card--slate">
                    <span className="ds-insight-tag ds-insight-tag--slate">
                      Vendor Concentration
                    </span>
                    <div>
                      <strong style={{ display: 'block', marginBottom: '0.3rem' }}>
                        {spendingInsights.supplierCount === 1
                          ? `All bills from ${spendingInsights.topSup?.supplierName || '1 supplier'}`
                          : `Purchases split across ${spendingInsights.supplierCount} suppliers`}
                      </strong>
                      <p className="ds-muted" style={{ margin: 0, fontSize: '0.8rem' }}>
                        Top supplier {spendingInsights.topSup?.supplierName || '—'} accounts for{' '}
                        {spendingInsights.topSharePct}% (
                        {formatPaiseToRupees(spendingInsights.topSup?.totalSpendPaise || 0)}).
                      </p>
                    </div>
                  </div>

                  <div className="ds-insight-card ds-insight-card--green">
                    <span className="ds-insight-tag ds-insight-tag--green">
                      Category Concentration
                    </span>
                    <div>
                      <strong style={{ display: 'block', marginBottom: '0.3rem' }}>
                        Most spend in {spendingInsights.topCategory} (
                        {spendingInsights.topCategoryPct}%)
                      </strong>
                      <p className="ds-muted" style={{ margin: 0, fontSize: '0.8rem' }}>
                        Total {formatPaiseToRupees(analytics.totalSpendPaise)} across{' '}
                        {analytics.receiptCount} verified bill
                        {analytics.receiptCount === 1 ? '' : 's'}.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Purchase Spending Over Time Chart */}
              <Card
                title="Purchase Spending Over Time"
                subtitle="Computed strictly from verified purchase bills in the selected period"
                actions={
                  <div className="ds-actions">
                    <div className="ds-segmented ds-segmented--light" role="group" aria-label="Chart Period">
                      {[
                        { id: 'day', label: 'Day' },
                        { id: 'week', label: 'Week' },
                        { id: 'month', label: 'Month' },
                      ].map((g) => (
                        <button
                          key={g.id}
                          type="button"
                          className={`ds-segmented-btn ${
                            chartGranularity === g.id ? 'ds-segmented-btn--active' : ''
                          }`}
                          onClick={() => {
                            setChartGranularity(g.id);
                            setActiveChartIdx(null);
                          }}
                        >
                          {g.label}
                        </button>
                      ))}
                    </div>

                    <div className="ds-segmented" role="group" aria-label="Chart Metric">
                      <button
                        type="button"
                        className={`ds-segmented-btn ${
                          chartMetric === 'spend' ? 'ds-segmented-btn--active' : ''
                        }`}
                        onClick={() => setChartMetric('spend')}
                      >
                        Spend (₹)
                      </button>
                      <button
                        type="button"
                        className={`ds-segmented-btn ${
                          chartMetric === 'receipts' ? 'ds-segmented-btn--active' : ''
                        }`}
                        onClick={() => setChartMetric('receipts')}
                      >
                        Receipts
                      </button>
                    </div>
                  </div>
                }
              >
                <div className="ds-stack ds-stack--sm">
                  <div className="ds-row" style={{ fontSize: '0.82rem' }}>
                    <span className="ds-actions" style={{ gap: '0.45rem' }}>
                      <span
                        style={{
                          width: '10px',
                          height: '10px',
                          borderRadius: '9999px',
                          background: 'var(--ds-primary)',
                          display: 'inline-block',
                        }}
                      />
                      <strong>
                        {chartMetric === 'spend'
                          ? 'Current Period Outflow (₹)'
                          : 'Verified Purchase Bills'}
                      </strong>
                    </span>

                    {activeChartIdx !== null && spendingSeries.items[activeChartIdx] ? (
                      <span className="ds-chart-tooltip">
                        {spendingSeries.items[activeChartIdx].label}:{' '}
                        <strong>
                          {formatPaiseToRupees(spendingSeries.items[activeChartIdx].spendPaise)}
                        </strong>{' '}
                        ({spendingSeries.items[activeChartIdx].count} bill
                        {spendingSeries.items[activeChartIdx].count === 1 ? '' : 's'})
                      </span>
                    ) : spendingSeries.peak ? (
                      <span className="ds-muted">
                        Peak: <strong>{spendingSeries.peak.key}</strong> (
                        {chartMetric === 'spend'
                          ? formatPaiseToRupees(spendingSeries.peak.spendPaise)
                          : `${spendingSeries.peak.count} bill${
                              spendingSeries.peak.count === 1 ? '' : 's'
                            }`}
                        )
                      </span>
                    ) : null}
                  </div>

                  {spendingSeries.items.length === 0 ? (
                    <StateBanner kind="empty" message="No dated bills available for chart plotting." />
                  ) : (
                    <div className="ds-spend-chart-wrap">
                      <div
                        className="ds-spend-chart"
                        style={{
                          gridTemplateColumns: `repeat(${Math.max(
                            1,
                            spendingSeries.items.length
                          )}, minmax(48px, 1fr))`,
                        }}
                        role="img"
                        aria-label="Purchase spending over time bar chart"
                      >
                        {spendingSeries.items.map((pt, idx) => {
                          const pct =
                            chartMetric === 'spend'
                              ? Math.round((pt.spendPaise / spendingSeries.maxSpend) * 100)
                              : Math.round((pt.count / spendingSeries.maxCount) * 100);
                          const isActive = activeChartIdx === idx;
                          return (
                            <button
                              key={pt.key}
                              type="button"
                              className={`ds-spend-bar-col ${
                                isActive ? 'ds-spend-bar-col--active' : ''
                              }`}
                              onMouseEnter={() => setActiveChartIdx(idx)}
                              onFocus={() => setActiveChartIdx(idx)}
                              onClick={() => setActiveChartIdx(idx)}
                              aria-label={`${pt.key}: ${formatPaiseToRupees(pt.spendPaise)}, ${pt.count} bills`}
                            >
                              <div className="ds-spend-bar-track">
                                <div
                                  className="ds-spend-bar-fill"
                                  style={{ height: `${pct > 0 ? Math.max(8, pct) : 0}%` }}
                                />
                              </div>
                              <span className="ds-bar-label">{pt.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </Card>

              <div className="ds-grid-2">
                {analytics.topSuppliers?.length > 0 && (
                  <Card title="Top Suppliers by Verified Spend">
                    <div className="ds-stack ds-stack--sm">
                      {analytics.topSuppliers.map((s) => {
                        const share =
                          analytics.totalSpendPaise > 0
                            ? Math.round((s.totalSpendPaise / analytics.totalSpendPaise) * 100)
                            : 0;
                        return (
                          <div key={s.supplierName} className="ds-stack" style={{ gap: '0.3rem' }}>
                            <div className="ds-row" style={{ fontSize: '0.88rem' }}>
                              <span style={{ overflowWrap: 'anywhere' }}>
                                <strong>{s.supplierName}</strong> ({s.billCount} bill
                                {s.billCount === 1 ? '' : 's'})
                              </span>
                              <span className="ds-amount">
                                {formatPaiseToRupees(s.totalSpendPaise)} ({share}%)
                              </span>
                            </div>
                            <div className="ds-progress-track">
                              <div
                                className="ds-progress-fill ds-progress-fill--green"
                                style={{ width: `${Math.max(4, share)}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </Card>
                )}

                {analytics.frequentItems?.length > 0 && (
                  <Card title="Frequently Purchased Items & Latest Rates">
                    <div className="ds-stack ds-stack--sm">
                      {analytics.frequentItems.slice(0, 10).map((it) => (
                        <div key={it.itemName} className="ds-txn-row">
                          <div style={{ minWidth: 0 }}>
                            <strong style={{ overflowWrap: 'anywhere' }}>{it.itemName}</strong>{' '}
                            <span className="ds-muted">
                              ({it.purchaseCount}× • {it.totalQty} {it.unit})
                            </span>
                            <div className="ds-muted">
                              Latest rate: {formatPaiseToRupees(it.lastRatePaise)}
                            </div>
                          </div>
                          <span className="ds-amount">
                            {formatPaiseToRupees(it.totalSpendPaise)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </Card>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* ---------------- MODAL: ADD SUPPLIER ---------------- */}
      {supModalOpen && (
        <div
          className="ds-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Add Purchase Supplier"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSupModalOpen(false);
          }}
        >
          <div className="ds-modal ds-stack">
            <div className="ds-modal-header">
              <h3 className="ds-modal-title">Add / Update Purchase Supplier</h3>
              <button
                type="button"
                className="ds-icon-close"
                aria-label="Close supplier modal"
                onClick={() => setSupModalOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            <form className="ds-stack ds-stack--sm" onSubmit={handleSaveSupplier}>
              <div className="ds-grid-2">
                <FormField id="psup-name" label="Supplier Name *">
                  <input
                    id="psup-name"
                    className="ds-input"
                    value={newSupName}
                    onChange={(e) => setNewSupName(e.target.value)}
                    placeholder="e.g. Gupta Wholesaler"
                    required
                  />
                </FormField>
                <FormField id="psup-phone" label="Phone">
                  <input
                    id="psup-phone"
                    className="ds-input"
                    value={newSupPhone}
                    onChange={(e) => setNewSupPhone(e.target.value)}
                    placeholder="10-digit mobile"
                  />
                </FormField>
                <FormField id="psup-gstin" label="GSTIN (Optional)">
                  <input
                    id="psup-gstin"
                    className="ds-input"
                    value={newSupGstin}
                    onChange={(e) => setNewSupGstin(e.target.value.toUpperCase())}
                  />
                </FormField>
                <FormField id="psup-addr" label="Mandi / Address (Optional)">
                  <input
                    id="psup-addr"
                    className="ds-input"
                    value={newSupAddr}
                    onChange={(e) => setNewSupAddr(e.target.value)}
                    placeholder="e.g. Local Mandi"
                  />
                </FormField>
              </div>
              <div className="ds-actions">
                <Button type="submit" variant="primary" loading={supSaving}>
                  Save Supplier
                </Button>
                <Button type="button" variant="secondary" onClick={() => setSupModalOpen(false)}>
                  Cancel
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ---------------- MODAL: ITEM RATE HISTORY ---------------- */}
      {historyItem && (
        <div
          className="ds-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Item Rate History"
          onClick={(e) => {
            if (e.target === e.currentTarget) setHistoryItem(null);
          }}
        >
          <div className="ds-modal ds-stack">
            <div className="ds-modal-header">
              <div>
                <h3 className="ds-modal-title">
                  <History size={18} style={{ verticalAlign: 'middle', marginRight: '0.4rem' }} />
                  {historyItem.itemName} — Rate History
                </h3>
                <div className="ds-muted">
                  Latest: {formatPaiseToRupees(historyItem.lastRatePaise)} / {historyItem.unit} •{' '}
                  {historyItem.purchaseCount}× purchased
                </div>
              </div>
              <button
                type="button"
                className="ds-icon-close"
                aria-label="Close item history"
                onClick={() => setHistoryItem(null)}
              >
                <X size={18} />
              </button>
            </div>
            {(historyItem.priceHistory || []).length === 0 ? (
              <StateBanner kind="empty" message="No historical entries recorded yet." />
            ) : (
              <div className="ds-table-wrap">
                <table className="ds-invoice-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Supplier</th>
                      <th>Qty</th>
                      <th style={{ textAlign: 'right' }}>Rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {historyItem.priceHistory.map((h, idx) => (
                      <tr key={`${h.billDate}-${idx}`}>
                        <td>{h.billDate || '—'}</td>
                        <td>{h.supplierName || '—'}</td>
                        <td>
                          {h.qty} {h.unit || historyItem.unit}
                        </td>
                        <td style={{ textAlign: 'right' }} className="ds-amount">
                          {formatPaiseToRupees(h.ratePaise || 0)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ---------------- MODAL: SAVED RECEIPT DETAILS + VOUCHER ---------------- */}
      {detailReceipt && (
        <div
          className="ds-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Purchase Receipt Details"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDetailReceipt(null);
          }}
        >
          <div className="ds-modal ds-modal--wide ds-stack">
            <div className="ds-modal-header ds-no-print">
              <div className="ds-actions">
                <h3 className="ds-modal-title" style={{ overflowWrap: 'anywhere' }}>
                  {detailReceipt.supplierName} ({detailReceipt.billNumber || 'Voucher'})
                </h3>
                <Badge
                  tone={detailReceipt.verificationStatus === 'verified' ? 'success' : 'warning'}
                >
                  {detailReceipt.verificationStatus}
                </Badge>
              </div>
              <button
                type="button"
                className="ds-icon-close"
                aria-label="Close purchase receipt modal"
                onClick={() => setDetailReceipt(null)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="ds-purchase-split">
              <PurchaseVoucherView
                receipt={detailReceipt}
                storeName={store?.name || 'Dukaan Saathi'}
                lang={lang}
              />

              <Card title={`Verified Line Items (${(detailReceipt.items || []).length})`}>
                <div className="ds-table-wrap">
                  <table className="ds-invoice-table">
                    <thead>
                      <tr>
                        <th>Item</th>
                        <th>Qty</th>
                        <th>Rate</th>
                        <th style={{ textAlign: 'right' }}>Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(detailReceipt.items || []).map((it, idx) => (
                        <tr key={`${it.name}-${idx}`}>
                          <td>{it.name}</td>
                          <td>
                            {it.qty} {it.unit}
                          </td>
                          <td>{formatPaiseToRupees(it.ratePaise)}</td>
                          <td style={{ textAlign: 'right' }} className="ds-amount">
                            {formatPaiseToRupees(it.lineTotalPaise)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="ds-kpi ds-kpi--summary" style={{ marginTop: '0.75rem' }}>
                  <div>
                    Subtotal: <strong>{formatPaiseToRupees(detailReceipt.subtotalPaise)}</strong>
                  </div>
                  <div>
                    Tax: <strong>{formatPaiseToRupees(detailReceipt.taxPaise)}</strong>
                  </div>
                  <div>
                    Total: <strong>{formatPaiseToRupees(detailReceipt.grandTotalPaise)}</strong>
                  </div>
                  <div>
                    Paid: <strong>{formatPaiseToRupees(detailReceipt.paidPaise)}</strong>
                  </div>
                </div>
              </Card>
            </div>
          </div>
        </div>
      )}

      {/* ---------------- MODAL: FULLSCREEN SCAN VIEWER ---------------- */}
      {fullscreenScan && draft && (
        <div
          className="ds-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Fullscreen Scan Viewer"
          onClick={() => setFullscreenScan(false)}
        >
          <div className="ds-modal ds-modal--wide" onClick={(e) => e.stopPropagation()}>
            <div className="ds-modal-header">
              <h3 className="ds-modal-title">Full Resolution Purchase Bill Scan</h3>
              <button
                type="button"
                className="ds-icon-close"
                aria-label="Close fullscreen viewer"
                onClick={() => setFullscreenScan(false)}
              >
                <X size={18} />
              </button>
            </div>
            <img
              src={draft.originalDataUrl || draft.previewUrl}
              alt="Full resolution bill"
              style={{
                maxWidth: '100%',
                maxHeight: '75vh',
                objectFit: 'contain',
                display: 'block',
                margin: '1rem auto 0',
                transform: `rotate(${viewerRotate}deg)`,
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
