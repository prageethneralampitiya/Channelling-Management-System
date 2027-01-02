'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  History,
  Package,
  Plus,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { MEDICINE_CATALOGUE, MedicineSuggestion } from '@/lib/medicineCatalogue';

interface Props {
  user: any;
  tenantKey: string;
}

type FilterKey = 'all' | 'low' | 'out' | 'soon' | 'expired' | 'reorder';
type UpdateMode = 'add' | 'use' | 'count';

interface AddFormState {
  name: string;
  unit: string;
  cat: string;
  batch: string;
  exp: string;
  perCard: string;
  perBox: string;
  boxes: string;
  cards: string;
  loose: string;
  reorder: string;
}

const BLANK_ADD_FORM: AddFormState = {
  name: '',
  unit: 'tablets',
  cat: 'Analgesics',
  batch: '',
  exp: '',
  perCard: '10',
  perBox: '100',
  boxes: '',
  cards: '',
  loose: '',
  reorder: '20',
};

const UNIT_OPTIONS = [
  'tablets',
  'capsules',
  'bottles',
  'inhalers',
  'sachets',
  'vials',
  'tubes',
  'pcs',
];

const CATEGORY_OPTIONS = [
  'Analgesics',
  'Antibiotics',
  'Antihistamines',
  'Respiratory',
  'Gastric',
  'Diabetes',
  'Cardiovascular',
  'Vitamins',
  'Other',
];

function todayIso() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDateShort(iso?: string | null) {
  if (!iso) return 'No expiry';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return 'No expiry';
  return dt.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function getBatchExpIso(b: any) {
  if (!b?.expiryDate) return '';
  return new Date(b.expiryDate).toISOString().slice(0, 10);
}

function formatPacks(qty: number, perBox: number, perCard: number) {
  const parts: string[] = [];
  let left = Math.max(0, qty);
  if (perBox > 1) {
    const n = Math.floor(left / perBox);
    left -= n * perBox;
    if (n > 0) parts.push(`${n} ${n === 1 ? 'box' : 'boxes'}`);
  }
  if (perCard > 1) {
    const n = Math.floor(left / perCard);
    left -= n * perCard;
    if (n > 0) parts.push(`${n} ${n === 1 ? 'card' : 'cards'}`);
  }
  if (left > 0 && parts.length > 0) {
    parts.push(`${left} loose`);
  }
  return parts.join(' + ');
}

function displayItemName(item: any) {
  const n = (item.name || '').trim();
  const s = (item.strength || '').trim();
  if (!s || n.toLowerCase().includes(s.toLowerCase())) return n;
  return `${n} ${s}`;
}

export function InventoryTab({ user, tenantKey }: Props) {
  const roles: string[] = user?.roles || [];
  const isSuperAdmin = roles.includes('SUPER_ADMIN');
  const isOwnerOrSuper = isSuperAdmin || roles.includes('CLINIC_OWNER');
  const isPharmacist = roles.includes('PHARMACIST');

  const [entitlements, setEntitlements] = useState<any>(null);
  const canUpdateStock =
    isOwnerOrSuper || isPharmacist || Boolean(entitlements?.receptionStockUpdateEnabled);

  const [branches, setBranches] = useState<any[]>([]);
  const [selectedBranchId, setSelectedBranchId] = useState('');
  const [items, setItems] = useState<any[]>([]);
  const [movements, setMovements] = useState<any[]>([]);
  const [subView, setSubView] = useState<'catalogue' | 'ledger' | 'modules'>('catalogue');
  const [filter, setFilter] = useState<FilterKey>('all');
  const [search, setSearch] = useState('');

  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  // Slide-over Add Medicine drawer
  const [addingOpen, setAddingOpen] = useState(false);
  const [addForm, setAddForm] = useState<AddFormState>(BLANK_ADD_FORM);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [addError, setAddError] = useState('');
  const [savingAdd, setSavingAdd] = useState(false);

  // Check & Update Stock modal
  const [activeItem, setActiveItem] = useState<any | null>(null);
  const [updateMode, setUpdateMode] = useState<UpdateMode>('use');
  const [selectedBatchId, setSelectedBatchId] = useState('');
  const [packCounts, setPackCounts] = useState({ box: '', card: '', unit: '' });
  const [updateReason, setUpdateReason] = useState('');
  const [savingUpdate, setSavingUpdate] = useState(false);

  const loadAll = useCallback(async () => {
    setError('');
    try {
      const [ent, branchList] = await Promise.all([
        apiFetch('/inventory/entitlements'),
        apiFetch<any[]>('/branches'),
      ]);
      setEntitlements(ent);
      setBranches(branchList);

      const defaultBranch = selectedBranchId || branchList[0]?.id || '';
      if (!selectedBranchId && defaultBranch) {
        setSelectedBranchId(defaultBranch);
      }

      if (ent.inventoryEnabled) {
        const qs = new URLSearchParams();
        if (defaultBranch) qs.set('branchId', defaultBranch);

        const [itemList, moveList] = await Promise.all([
          apiFetch<any[]>(`/inventory/items?${qs.toString()}`),
          apiFetch<any[]>(
            `/inventory/movements${defaultBranch ? `?branchId=${defaultBranch}` : ''}`,
          ),
        ]);
        setItems(itemList);
        setMovements(moveList);
      } else {
        setItems([]);
        setMovements([]);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load inventory');
    }
  }, [selectedBranchId]);

  useEffect(() => {
    void loadAll();
  }, [tenantKey, loadAll]);

  async function toggleEntitlement(key: string, value: boolean) {
    setError('');
    setToast('');
    try {
      const updated = await apiFetch('/inventory/entitlements', {
        method: 'PATCH',
        body: JSON.stringify({ [key]: value }),
      });
      setEntitlements(updated);
      setToast('Module entitlement settings updated.');
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    }
  }

  // Enrich each item with status flags matching prototype
  const enrichedItems = useMemo(() => {
    const todayStr = todayIso();
    const todayMs = Date.parse(todayStr);

    return items.map((item) => {
      const batches: any[] = item.batches || [];
      const qty = Number(item.usableQty ?? 0);
      const reorder = Number(item.reorderLevel ?? 0);
      const perBox = Number(item.unitsPerPack ?? 0);
      const rawPerCard = Number(item.unitsPerCard ?? 0);
      const unitLower = String(item.baseUnit || 'tablets').toLowerCase();
      const isTabletOrCap = unitLower.includes('tablet') || unitLower.includes('capsule');
      // Default to 10 tablets/capsules per card (blister strip) if not explicitly configured yet
      const perCard =
        rawPerCard > 1
          ? rawPerCard
          : isTabletOrCap && (perBox === 0 || perBox > 10)
            ? 10
            : 0;
      const liveExpiries = batches
        .filter((b) => b.availableQty > 0 && b.expiryDate)
        .map((b) => getBatchExpIso(b))
        .filter(Boolean)
        .sort();
      const earliestExp = liveExpiries[0] || '';
      const daysToExp = earliestExp
        ? Math.round((Date.parse(earliestExp) - todayMs) / 86_400_000)
        : null;
      const out = qty === 0;
      const low = qty > 0 && qty <= reorder;
      const soon = daysToExp !== null && daysToExp > 0 && daysToExp <= 60;
      const expired = batches.some(
        (b) => b.availableQty > 0 && b.expiryDate && getBatchExpIso(b) <= todayStr,
      );

      return {
        item,
        fullName: displayItemName(item),
        cat: item.category?.name || 'Other',
        unit: item.baseUnit || 'tablets',
        qty,
        reorder,
        perBox,
        perCard,
        batches,
        earliestExp,
        daysToExp,
        out,
        low,
        soon,
        expired,
      };
    });
  }, [items]);

  const filterTests: Record<FilterKey, (x: (typeof enrichedItems)[number]) => boolean> = {
    all: () => true,
    low: (x) => x.low,
    out: (x) => x.out,
    soon: (x) => x.soon,
    expired: (x) => x.expired,
    reorder: (x) => x.low || x.out,
  };

  const reorderItems = useMemo(() => {
    return enrichedItems
      .filter((x) => x.low || x.out)
      .sort((a, b) => a.qty / (a.reorder || 1) - b.qty / (b.reorder || 1));
  }, [enrichedItems]);

  const visibleRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const rank = (x: (typeof enrichedItems)[number]) =>
      x.out ? 0 : x.low ? 1 : x.soon ? 2 : 3;

    return enrichedItems
      .filter(filterTests[filter])
      .filter((x) => {
        if (!q) return true;
        return (
          `${x.fullName} ${x.cat} ${x.item.sku || ''} ${x.item.genericName || ''}`
            .toLowerCase()
            .includes(q)
        );
      })
      .sort((a, b) => rank(a) - rank(b));
  }, [enrichedItems, filter, search]);

  // ---- Add Medicine Drawer logic ----

  const addTotal = useMemo(() => {
    const boxes = Number(addForm.boxes) || 0;
    const perBox = Number(addForm.perBox) || 0;
    const cards = Number(addForm.cards) || 0;
    const perCard = Number(addForm.perCard) || 0;
    const loose = Number(addForm.loose) || 0;
    return boxes * perBox + cards * perCard + loose;
  }, [addForm]);

  const existingMatchForAdd = useMemo(() => {
    const typed = addForm.name.trim().toLowerCase();
    if (!typed) return null;
    return enrichedItems.find((x) => x.fullName.toLowerCase() === typed) || null;
  }, [addForm.name, enrichedItems]);

  const medicineSuggestions = useMemo(() => {
    const typed = addForm.name.trim().toLowerCase();
    if (!typed) return [];

    const existingSuggestions: (MedicineSuggestion & { alreadyInList: boolean })[] =
      enrichedItems.map((x) => ({
        name: x.fullName,
        cat: x.cat,
        unit: x.unit,
        perCard: x.perCard,
        perBox: x.perBox,
        reorder: x.reorder,
        alreadyInList: true,
      }));

    const existingNames = new Set(existingSuggestions.map((s) => s.name.toLowerCase()));
    const builtIn: (MedicineSuggestion & { alreadyInList: boolean })[] = MEDICINE_CATALOGUE.filter(
      (c) => !existingNames.has(c.name.toLowerCase()),
    ).map((c) => ({ ...c, alreadyInList: false }));

    return existingSuggestions
      .concat(builtIn)
      .filter((g) => g.name.toLowerCase().includes(typed) || g.cat.toLowerCase().includes(typed))
      .slice(0, 7);
  }, [addForm.name, enrichedItems]);

  function openAddDrawer(prefill?: Partial<AddFormState>) {
    setAddForm({ ...BLANK_ADD_FORM, ...prefill });
    setShowSuggestions(false);
    setAddError('');
    setAddingOpen(true);
  }

  async function saveNewMedicine(keepOpenForAnother: boolean) {
    const name = addForm.name.trim();
    const batch = addForm.batch.trim();
    const todayStr = todayIso();

    if (!name) return setAddError('Enter the medicine name.');
    if (!batch) return setAddError('Enter the batch number.');
    if (!addForm.exp || addForm.exp <= todayStr) {
      return setAddError('Enter an expiry date after today.');
    }
    const nums = [addForm.boxes, addForm.perBox, addForm.perCard, addForm.cards, addForm.loose];
    if (!Number.isInteger(addTotal) || addTotal <= 0 || nums.some((v) => Number(v) < 0)) {
      return setAddError('Enter a whole quantity above zero.');
    }
    if (Number(addForm.cards) > 0 && !(Number(addForm.perCard) > 0)) {
      return setAddError('Enter how many units are on one card.');
    }
    if (Number(addForm.boxes) > 0 && !(Number(addForm.perBox) > 0)) {
      return setAddError('Enter how many units are in one box.');
    }

    const branchId = selectedBranchId || branches[0]?.id;
    if (!branchId) {
      return setAddError('No clinic branch found. Please add a branch first.');
    }

    setSavingAdd(true);
    setAddError('');
    setError('');
    try {
      let itemId = existingMatchForAdd?.item.id;
      let unitLabel = existingMatchForAdd?.unit || addForm.unit;

      if (!itemId) {
        const created = await apiFetch<any>('/inventory/items', {
          method: 'POST',
          body: JSON.stringify({
            name,
            kind: 'MEDICINE',
            categoryName: addForm.cat || 'Other',
            baseUnit: addForm.unit || 'tablets',
            packUnit: Number(addForm.perBox) > 0 ? 'box' : undefined,
            unitsPerPack: Number(addForm.perBox) || 0,
            unitsPerCard: Number(addForm.perCard) || 0,
            reorderLevel: Number(addForm.reorder) || 0,
          }),
        });
        itemId = created.id;
        unitLabel = created.baseUnit || addForm.unit;
      }

      await apiFetch('/inventory/receive', {
        method: 'POST',
        body: JSON.stringify({
          branchId,
          itemId,
          batchNumber: batch,
          expiryDate: `${addForm.exp}T00:00:00.000Z`,
          locationName: 'Main Store',
          quantity: addTotal,
          isPackQuantity: false,
          reason: existingMatchForAdd ? 'New batch received' : 'Initial medicine stock',
        }),
      });

      setToast(`Saved: ${addTotal} ${unitLabel} of ${name} (batch ${batch.toUpperCase()})`);
      setAddForm(BLANK_ADD_FORM);
      setShowSuggestions(false);
      setAddingOpen(keepOpenForAnother);
      setFilter('all');
      setSearch('');
      await loadAll();
    } catch (err: any) {
      setAddError(err.message || 'Failed to save medicine');
    } finally {
      setSavingAdd(false);
    }
  }

  // ---- Check & Update Stock Modal logic ----

  function openUpdateModal(row: (typeof enrichedItems)[number], mode: UpdateMode) {
    const todayStr = todayIso();
    const sortedBatches = [...row.batches].sort((a, b) =>
      (getBatchExpIso(a) || '9999-12-31').localeCompare(getBatchExpIso(b) || '9999-12-31'),
    );
    const nonExpired = sortedBatches.filter(
      (b) => !b.expiryDate || getBatchExpIso(b) > todayStr,
    );
    const best =
      nonExpired.find((b) => b.availableQty > 0) || nonExpired[0] || sortedBatches[0] || null;

    if (!best) {
      // No batches exist yet -> jump straight to Add Medicine drawer pre-filled with this medicine!
      openAddDrawer({
        name: row.fullName,
        unit: row.unit,
        cat: row.cat,
        perCard: String(row.perCard),
        perBox: String(row.perBox),
        reorder: String(row.reorder),
      });
      return;
    }

    setActiveItem(row);
    setUpdateMode(mode);
    setSelectedBatchId(best.id);
    setPackCounts({ box: '', card: '', unit: '' });
    setUpdateReason('');
    setToast('');
  }

  const modalBatches = useMemo(() => {
    if (!activeItem) return [];
    const sorted = [...activeItem.batches].sort((a: any, b: any) =>
      (getBatchExpIso(a) || '9999-12-31').localeCompare(getBatchExpIso(b) || '9999-12-31'),
    );
    if (updateMode === 'count' || updateMode === 'use') {
      return sorted.filter((b: any) => Number(b.availableQty || 0) > 0);
    }
    return sorted;
  }, [activeItem, updateMode]);

  useEffect(() => {
    if (!activeItem) return;
    if (modalBatches.length > 0 && !modalBatches.some((b: any) => b.id === selectedBatchId)) {
      setSelectedBatchId(modalBatches[0].id);
    }
  }, [activeItem, modalBatches, selectedBatchId]);

  const activeBatch = useMemo(() => {
    if (!activeItem) return null;
    return modalBatches.find((b: any) => b.id === selectedBatchId) || modalBatches[0] || null;
  }, [activeItem, modalBatches, selectedBatchId]);

  const packSizes = useMemo(() => {
    if (!activeItem) return [];
    const list: { key: 'box' | 'card' | 'unit'; label: string; size: number; note: string }[] = [];
    if (activeItem.perBox > 1) {
      list.push({
        key: 'box',
        label: 'Boxes',
        size: activeItem.perBox,
        note: `${activeItem.perBox} ${activeItem.unit} each`,
      });
    }
    if (activeItem.perCard > 1) {
      list.push({
        key: 'card',
        label: 'Cards',
        size: activeItem.perCard,
        note: `${activeItem.perCard} ${activeItem.unit} each`,
      });
    }
    list.push({
      key: 'unit',
      label: `Single ${activeItem.unit}`,
      size: 1,
      note: 'Loose',
    });
    return list;
  }, [activeItem]);

  const updateCalc = useMemo(() => {
    if (!activeItem || !activeBatch) {
      return { valid: false, n: 0, next: 0, preview: '', problem: '', isExpired: false };
    }
    const todayStr = todayIso();
    const isExpired = Boolean(
      activeBatch.expiryDate && getBatchExpIso(activeBatch) <= todayStr,
    );
    const entered = packSizes.some((p) => packCounts[p.key] !== '');
    const whole = packSizes.every(
      (p) =>
        packCounts[p.key] === '' ||
        (Number.isInteger(Number(packCounts[p.key])) && Number(packCounts[p.key]) >= 0),
    );
    const n = packSizes.reduce((acc, p) => acc + (Number(packCounts[p.key]) || 0) * p.size, 0);

    let problem = '';
    if (entered) {
      if (!whole) problem = 'Use whole numbers, 0 or more.';
      else if (updateMode === 'use' && n > activeBatch.availableQty) {
        problem = `Only ${activeBatch.availableQty} ${activeItem.unit} in this batch.`;
      } else if (updateMode === 'add' && isExpired) {
        problem = 'This batch has expired. Do not add to it.';
      }
    }

    const valid = entered && !problem && (updateMode === 'count' || n > 0);
    const next =
      updateMode === 'add'
        ? activeBatch.availableQty + n
        : updateMode === 'use'
          ? activeBatch.availableQty - n
          : n;

    let preview = `Enter boxes, cards or single ${activeItem.unit}.`;
    if (problem) {
      preview = problem;
    } else if (valid && updateMode === 'count') {
      const diff = n - activeBatch.availableQty;
      preview =
        diff === 0
          ? `Counted ${n} ${activeItem.unit}. Matches the system.`
          : `Counted ${n} ${activeItem.unit}. Difference: ${diff > 0 ? '+' : ''}${diff} (system says ${activeBatch.availableQty})`;
    } else if (valid) {
      preview = `${updateMode === 'add' ? 'Adding' : isExpired ? 'Writing off expired' : 'Taking out'} ${n} ${activeItem.unit}. This batch: ${activeBatch.availableQty} → ${next}`;
    }

    return { valid, n, next, preview, problem, isExpired };
  }, [activeItem, activeBatch, packSizes, packCounts, updateMode]);

  async function confirmStockUpdate() {
    if (!activeItem || !activeBatch || !updateCalc.valid) return;
    setSavingUpdate(true);
    setError('');
    try {
      if (updateMode === 'add') {
        await apiFetch('/inventory/adjust', {
          method: 'POST',
          body: JSON.stringify({
            batchId: activeBatch.id,
            type: 'ADJUSTMENT_IN',
            quantity: updateCalc.n,
            reason: updateReason.trim() || 'Stock added at counter',
          }),
        });
      } else if (updateMode === 'use') {
        await apiFetch('/inventory/adjust', {
          method: 'POST',
          body: JSON.stringify({
            batchId: activeBatch.id,
            type: updateCalc.isExpired ? 'EXPIRED_WRITE_OFF' : 'MANUAL_OUT',
            quantity: updateCalc.n,
            reason:
              updateReason.trim() ||
              (updateCalc.isExpired ? 'Expired stock removed' : 'Stock taken out for clinic use'),
          }),
        });
      } else {
        // Physical stock count
        const diff = updateCalc.n - activeBatch.availableQty;
        if (diff !== 0) {
          await apiFetch('/inventory/adjust', {
            method: 'POST',
            body: JSON.stringify({
              batchId: activeBatch.id,
              type: diff > 0 ? 'ADJUSTMENT_IN' : 'ADJUSTMENT_OUT',
              quantity: Math.abs(diff),
              reason:
                updateReason.trim() ||
                `Physical stock count (${diff > 0 ? '+' : ''}${diff} vs system)`,
            }),
          });
        }
      }

      setToast(`Updated: ${activeItem.fullName}, batch ${activeBatch.batchNumber}`);
      setActiveItem(null);
      await loadAll();
    } catch (err: any) {
      setError(err.message || 'Failed to update stock');
    } finally {
      setSavingUpdate(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Top Header: Medicine Inventory + Branch + "+ Add medicine" */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-bold text-[#131a2e] sm:text-lg">Medicine Inventory</h2>
          <p className="text-[11px] text-[#5b6478]">
            Stock &amp; FEFO batch tracking ·{' '}
            {canUpdateStock ? 'Updates enabled' : 'Read-only access'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {branches.length > 0 && (
            <select
              aria-label="Branch"
              value={selectedBranchId}
              onChange={(e) => setSelectedBranchId(e.target.value)}
              className="h-9 min-w-0 flex-1 rounded-lg border border-[#cbd5e1] bg-white px-2.5 text-xs font-semibold text-[#131a2e] sm:flex-none"
            >
              <option value="">All Branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          )}
          {entitlements?.inventoryEnabled && canUpdateStock && (
            <button
              type="button"
              onClick={() => openAddDrawer()}
              className="inline-flex h-9 shrink-0 items-center justify-center gap-1 rounded-lg bg-[#2f776f] px-3 text-xs font-bold text-white transition hover:bg-[#245e57] sm:px-3.5"
            >
              <Plus className="h-3.5 w-3.5" /> Add medicine
            </button>
          )}
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto border-b border-[#e2e8f0] pb-2.5 no-scrollbar">
        <button
          type="button"
          onClick={() => setSubView('catalogue')}
          className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition ${
            subView === 'catalogue'
              ? 'bg-[#131a2e] text-white'
              : 'border border-[#d5d9e2] bg-white text-[#131a2e] hover:bg-slate-50'
          }`}
        >
          <Package className="h-3.5 w-3.5" /> Stock &amp; Batches
        </button>
        <button
          type="button"
          onClick={() => setSubView('ledger')}
          className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition ${
            subView === 'ledger'
              ? 'bg-[#131a2e] text-white'
              : 'border border-[#d5d9e2] bg-white text-[#131a2e] hover:bg-slate-50'
          }`}
        >
          <History className="h-3.5 w-3.5" /> Stock Ledger
        </button>
        {isOwnerOrSuper && (
          <button
            type="button"
            onClick={() => setSubView('modules')}
            className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition ${
              subView === 'modules'
                ? 'bg-[#131a2e] text-white'
                : 'border border-[#d5d9e2] bg-white text-[#131a2e] hover:bg-slate-50'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" /> Module Controls
          </button>
        )}
      </div>

      {/* Error & Status Toast */}
      {error && (
        <div className="flex items-center justify-between rounded-[10px] border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-900">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {toast && (
        <div
          role="status"
          className="flex items-center justify-between rounded-[10px] bg-[#131a2e] px-4 py-3 text-xs font-semibold text-white"
        >
          <span>{toast}</span>
          <button type="button" onClick={() => setToast('')} className="text-white/70 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* ================= SUBVIEW 1: STOCK & BATCHES ================= */}
      {subView === 'catalogue' && entitlements?.inventoryEnabled && (
        <div className="space-y-4">
          {/* Amber Reorder Alert Banner */}
          {reorderItems.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#d99a2b] bg-[#fdefd2] px-4 py-3.5">
              <div>
                <div className="text-sm font-bold text-[#6d3b00]">
                  {reorderItems.length}{' '}
                  {reorderItems.length === 1 ? 'medicine needs' : 'medicines need'} reordering
                </div>
                <div className="mt-0.5 text-xs text-[#6d3b00]">
                  {reorderItems
                    .slice(0, 6)
                    .map((x) => `${x.fullName} (${x.qty} left)`)
                    .join(' · ')}
                  {reorderItems.length > 6 ? ` · +${reorderItems.length - 6} more` : ''}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setFilter('reorder');
                  setSearch('');
                }}
                className="min-h-[40px] rounded-[10px] border border-[#6d3b00] bg-white px-4 text-xs font-semibold text-[#6d3b00] hover:bg-amber-50"
              >
                Show these only
              </button>
            </div>
          )}

          {/* Filter Pills + Search Bar */}
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
              {(
                [
                  ['all', 'All'],
                  ['low', 'Low stock'],
                  ['out', 'Out of stock'],
                  ['soon', 'Expiring 60d'],
                  ['expired', 'Expired'],
                ] as [FilterKey, string][]
              ).map(([key, label]) => {
                const count = enrichedItems.filter(filterTests[key]).length;
                const active = filter === key;
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setFilter(key)}
                    className={`h-7 shrink-0 whitespace-nowrap rounded-full border px-2.5 text-[11px] font-semibold transition ${
                      active
                        ? 'border-[#131a2e] bg-[#131a2e] text-white'
                        : 'border-[#cbd5e1] bg-white text-[#334155] hover:bg-slate-50'
                    }`}
                  >
                    {label} · {count}
                  </button>
                );
              })}
            </div>

            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748b]" />
              <input
                type="search"
                aria-label="Search medicines by name or category"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name or category"
                className="compact-field h-9 w-full rounded-lg border border-[#cbd5e1] bg-white pl-8 pr-3 text-xs text-[#131a2e] focus:border-[#2f776f] focus:outline-none"
              />
            </div>
          </div>

          {/* Mobile Medicine Cards (< md) */}
          <div className="space-y-3 md:hidden">
            {visibleRows.map((row) => {
              const barPct = Math.min(
                100,
                Math.round((row.qty / ((row.reorder || 1) * 3)) * 100),
              );
              const packsText = formatPacks(row.qty, row.perBox, row.perCard);

              return (
                <div
                  key={row.item.id}
                  className="space-y-3 rounded-[14px] border border-[#e6e9ef] bg-white p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[15px] font-bold text-[#131a2e]">{row.fullName}</div>
                      <div className="text-xs text-[#5b6478]">
                        {row.cat} · {row.batches.length}{' '}
                        {row.batches.length === 1 ? 'batch' : 'batches'}
                      </div>
                    </div>
                    <span
                      className="shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold"
                      style={{
                        backgroundColor: row.out
                          ? '#a3122f'
                          : row.low
                            ? '#fdefd2'
                            : '#e3f4e8',
                        color: row.out ? '#ffffff' : row.low ? '#6d3b00' : '#14532d',
                      }}
                    >
                      {row.out ? 'Out of stock' : row.low ? 'Low stock' : 'In stock'}
                    </span>
                  </div>

                  <div className="flex items-end justify-between gap-3">
                    <div className="flex-1">
                      <div>
                        <span className="text-2xl font-bold text-[#131a2e]">{row.qty}</span>{' '}
                        <span className="text-xs text-[#5b6478]">{row.unit}</span>
                      </div>
                      <div className="my-1.5 h-1.5 max-w-[200px] rounded-full bg-[#e6e9ef]">
                        <div
                          className="h-1.5 rounded-full"
                          style={{
                            width: `${barPct}%`,
                            backgroundColor: row.low ? '#a86400' : '#2f776f',
                          }}
                        />
                      </div>
                      {packsText && <div className="text-xs text-[#5b6478]">{packsText}</div>}
                      <div className="text-xs text-[#5b6478]">Reorder at {row.reorder}</div>
                    </div>

                    <div className="text-right">
                      <div className="text-[11px] text-[#5b6478]">Earliest expiry</div>
                      <div className="text-xs font-semibold text-[#131a2e]">
                        {row.earliestExp ? formatDateShort(row.earliestExp) : 'No stock'}
                      </div>
                      {row.expired ? (
                        <div className="mt-0.5 text-[11px] font-semibold text-[#a3122f]">
                          Expired: remove
                        </div>
                      ) : row.soon ? (
                        <div className="mt-0.5 text-[11px] font-semibold text-[#8a3b00]">
                          In {row.daysToExp}d
                        </div>
                      ) : null}
                    </div>
                  </div>

                  {canUpdateStock && (
                    <div className="grid grid-cols-3 gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => openUpdateModal(row, 'add')}
                        className="min-h-[44px] rounded-[10px] border border-[#2f776f] bg-[#2f776f] px-2 text-xs font-semibold text-white hover:bg-[#245e57]"
                      >
                        + Add
                      </button>
                      <button
                        type="button"
                        onClick={() => openUpdateModal(row, 'use')}
                        className="min-h-[44px] rounded-[10px] border border-[#2f776f] bg-white px-2 text-xs font-semibold text-[#1f5f58] hover:bg-[#eefaf7]"
                      >
                        − Take out
                      </button>
                      <button
                        type="button"
                        onClick={() => openUpdateModal(row, 'count')}
                        className="min-h-[44px] rounded-[10px] border border-[#8a93a6] bg-white px-2 text-xs font-semibold text-[#131a2e] hover:bg-slate-50"
                      >
                        Count
                      </button>
                    </div>
                  )}
                </div>
              );
            })}

            {visibleRows.length === 0 && (
              <div className="rounded-[14px] border border-[#e6e9ef] bg-white px-4 py-10 text-center text-sm text-[#5b6478]">
                {items.length === 0
                  ? 'No medicines added yet. Tap "+ Add medicine" above to start.'
                  : 'No medicines match this view.'}
              </div>
            )}
          </div>

          {/* Desktop 5-Column Medicine Table (md+) */}
          <div className="hidden overflow-x-auto rounded-[14px] border border-[#e6e9ef] bg-white md:block">
            <table className="w-full min-w-[880px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#e6e9ef] text-xs font-semibold text-[#5b6478]">
                  <th className="w-[26%] px-4 py-3">Medicine</th>
                  <th className="w-[22%] px-4 py-3">Quantity in stock</th>
                  <th className="w-[13%] px-4 py-3">Status</th>
                  <th className="w-[13%] px-4 py-3">Earliest expiry</th>
                  <th className="w-[26%] px-4 py-3">Update count</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e6e9ef]">
                {visibleRows.map((row) => {
                  const barPct = Math.min(
                    100,
                    Math.round((row.qty / ((row.reorder || 1) * 3)) * 100),
                  );
                  const packsText = formatPacks(row.qty, row.perBox, row.perCard);

                  return (
                    <tr key={row.item.id} className="hover:bg-[#f8fafc]">
                      <td className="px-4 py-3 align-middle">
                        <div className="text-[15px] font-bold text-[#131a2e]">{row.fullName}</div>
                        <div className="text-xs text-[#5b6478]">
                          {row.cat} · {row.batches.length}{' '}
                          {row.batches.length === 1 ? 'batch' : 'batches'}
                        </div>
                      </td>

                      <td className="px-4 py-3 align-middle">
                        <div>
                          <span className="text-xl font-bold text-[#131a2e]">{row.qty}</span>{' '}
                          <span className="text-xs text-[#5b6478]">{row.unit}</span>
                        </div>
                        <div className="my-1.5 h-1.5 max-w-[180px] rounded-full bg-[#e6e9ef]">
                          <div
                            className="h-1.5 rounded-full"
                            style={{
                              width: `${barPct}%`,
                              backgroundColor: row.low ? '#a86400' : '#2f776f',
                            }}
                          />
                        </div>
                        {packsText && <div className="text-xs text-[#5b6478]">{packsText}</div>}
                        <div className="text-xs text-[#5b6478]">Reorder at {row.reorder}</div>
                      </td>

                      <td className="px-4 py-3 align-middle">
                        <span
                          className="inline-block rounded-full px-3 py-1 text-xs font-bold"
                          style={{
                            backgroundColor: row.out
                              ? '#a3122f'
                              : row.low
                                ? '#fdefd2'
                                : '#e3f4e8',
                            color: row.out ? '#ffffff' : row.low ? '#6d3b00' : '#14532d',
                          }}
                        >
                          {row.out ? 'Out of stock' : row.low ? 'Low stock' : 'In stock'}
                        </span>
                      </td>

                      <td className="px-4 py-3 align-middle">
                        <div className="text-xs font-semibold text-[#131a2e]">
                          {row.earliestExp ? formatDateShort(row.earliestExp) : 'No stock'}
                        </div>
                        {row.expired ? (
                          <div className="mt-0.5 text-xs font-semibold text-[#a3122f]">
                            Expired stock: remove it
                          </div>
                        ) : row.soon ? (
                          <div className="mt-0.5 text-xs font-semibold text-[#8a3b00]">
                            Expires in {row.daysToExp} days
                          </div>
                        ) : null}
                      </td>

                      <td className="px-4 py-3 align-middle">
                        {canUpdateStock ? (
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() => openUpdateModal(row, 'add')}
                              className="min-h-[40px] whitespace-nowrap rounded-[10px] border border-[#2f776f] bg-[#2f776f] px-3 text-xs font-semibold text-white hover:bg-[#245e57]"
                            >
                              + Add
                            </button>
                            <button
                              type="button"
                              onClick={() => openUpdateModal(row, 'use')}
                              className="min-h-[40px] whitespace-nowrap rounded-[10px] border border-[#2f776f] bg-white px-3 text-xs font-semibold text-[#1f5f58] hover:bg-[#eefaf7]"
                            >
                              − Take out
                            </button>
                            <button
                              type="button"
                              onClick={() => openUpdateModal(row, 'count')}
                              className="min-h-[40px] whitespace-nowrap rounded-[10px] border border-[#8a93a6] bg-white px-3 text-xs font-semibold text-[#131a2e] hover:bg-slate-50"
                            >
                              Count
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-[#5b6478]">Read-only</span>
                        )}
                      </td>
                    </tr>
                  );
                })}

                {visibleRows.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-sm text-[#5b6478]">
                      {items.length === 0
                        ? 'No medicines added yet. Click "+ Add medicine" above to start.'
                        : 'No medicines match this view.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================= SUBVIEW 2: STOCK LEDGER ================= */}
      {subView === 'ledger' && entitlements?.inventoryEnabled && (
        <section className="rounded-[14px] border border-[#e6e9ef] bg-white p-5">
          <h3 className="mb-3 text-sm font-bold text-[#131a2e]">
            Immutable Stock Movement Ledger (Latest 50)
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#e6e9ef] text-[11px] uppercase text-[#5b6478]">
                <tr>
                  <th className="py-2 pr-3">Time</th>
                  <th className="py-2 pr-3">Medicine / Batch</th>
                  <th className="py-2 pr-3">Type</th>
                  <th className="py-2 pr-3">Change</th>
                  <th className="py-2 pr-3">Balance</th>
                  <th className="py-2">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f1f5f9]">
                {movements.map((m) => (
                  <tr key={m.id}>
                    <td className="py-2.5 pr-3 text-[#5b6478]">
                      {new Date(m.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2.5 pr-3">
                      <div className="font-semibold text-[#131a2e]">{m.item.name}</div>
                      <div className="font-mono text-[10px] text-[#5b6478]">
                        {m.batch.batchNumber} · {m.branch.code}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 font-medium text-[#3b4458]">{m.type}</td>
                    <td className="py-2.5 pr-3 font-bold">
                      {m.quantityDelta > 0 ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700">
                          <ArrowUpCircle className="h-3.5 w-3.5" /> +{m.quantityDelta}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-rose-700">
                          <ArrowDownCircle className="h-3.5 w-3.5" /> {m.quantityDelta}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 font-semibold text-[#131a2e]">{m.balanceAfter}</td>
                    <td className="py-2.5 text-[#5b6478]">{m.reason || '—'}</td>
                  </tr>
                ))}
                {movements.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-[#5b6478]">
                      No stock movements recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* ================= SUBVIEW 3: MODULE CONTROLS ================= */}
      {(subView === 'modules' || (entitlements && !entitlements.inventoryEnabled)) &&
        entitlements && (
          <section className="space-y-4 rounded-[14px] border border-[#e6e9ef] bg-white p-5">
            <div>
              <h3 className="text-sm font-bold text-[#131a2e]">
                Subscription &amp; Module Controls (2-Level RBAC)
              </h3>
              <p className="text-xs text-[#5b6478]">
                Level 1 (Platform Super Admin) controls package entitlements. Level 2 (Clinic
                Owner) controls clinic-level access within entitled modules.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {[
                {
                  key: 'onlineBookingEnabled',
                  label: 'Online Customer Booking Portal (Super Admin)',
                  desc: 'Allow patients to view sessions and book online via public portal',
                  superOnly: true,
                },
                {
                  key: 'tvDisplayEnabled',
                  label: 'Waiting Room TV Display (Super Admin)',
                  desc: 'Enable live queue TV display screen for clinic waiting rooms',
                  superOnly: true,
                },
                {
                  key: 'inventoryEnabled',
                  label: 'Inventory & Stock Tracking (Super Admin)',
                  desc: 'Catalogue, batches, stock ledger, low-stock & expiry alerts',
                  superOnly: true,
                },
                {
                  key: 'pharmacyEnabled',
                  label: 'Pharmacy Billing & Pharmacist Role (Super Admin)',
                  desc: 'Optional module: prescriptions, FEFO dispensing, 80mm pharmacy receipts & reports (requires Inventory)',
                  superOnly: true,
                },
                {
                  key: 'batchExpiryEnabled',
                  label: 'Batch & Expiry FEFO Tracking (Super Admin)',
                  desc: 'Track batches, expiry alerts, and block expired dispensing',
                  superOnly: true,
                },
                {
                  key: 'receptionStockViewEnabled',
                  label: 'Reception Stock View Access (Owner / Super Admin)',
                  desc: 'Allow receptionists to view stock quantities and low-stock alerts',
                  superOnly: false,
                },
                {
                  key: 'receptionStockUpdateEnabled',
                  label: 'Reception Stock Update Access (Owner / Super Admin)',
                  desc: 'Allow receptionists to add items, receive stock, and post stock adjustments',
                  superOnly: false,
                },
                {
                  key: 'allowNegativeStock',
                  label: 'Allow Negative Stock Override (Owner / Super Admin)',
                  desc: 'Default OFF — blocks deductions beyond available batch balance',
                  superOnly: false,
                },
              ].map((item) => {
                const disabled = item.superOnly ? !isSuperAdmin : !isOwnerOrSuper;
                const checked = Boolean(entitlements[item.key]);
                return (
                  <label
                    key={item.key}
                    className={`flex items-start justify-between gap-3 rounded-xl border p-4 ${
                      disabled
                        ? 'border-slate-100 bg-slate-50 opacity-70'
                        : 'cursor-pointer border-[#e6e9ef] bg-white'
                    }`}
                  >
                    <div>
                      <div className="text-xs font-bold text-[#131a2e]">{item.label}</div>
                      <div className="mt-0.5 text-[11px] text-[#5b6478]">{item.desc}</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={disabled}
                      onChange={(e) => toggleEntitlement(item.key, e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-[#2f776f]"
                    />
                  </label>
                );
              })}
            </div>
          </section>
        )}

      {/* ================= SLIDE-OVER DRAWER: ADD MEDICINE ================= */}
      {addingOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-[#131a2e]/45">
          <div
            role="dialog"
            aria-label="Add medicine"
            className="flex h-full w-[500px] max-w-full flex-col gap-3.5 overflow-y-auto bg-white p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold text-[#131a2e]">Add medicine</h2>
              <button
                type="button"
                onClick={() => setAddingOpen(false)}
                className="min-h-[40px] rounded-lg px-2 text-sm font-semibold text-[#5b6478] hover:bg-slate-100 hover:text-[#131a2e]"
              >
                Close
              </button>
            </div>

            {/* Medicine Name with Auto-Suggest */}
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#3b4458]">
                Medicine name and strength
              </label>
              <input
                value={addForm.name}
                onChange={(e) => {
                  setAddForm((prev) => ({ ...prev, name: e.target.value }));
                  setShowSuggestions(true);
                  setAddError('');
                }}
                onFocus={() => setShowSuggestions(true)}
                autoComplete="off"
                placeholder="Start typing, e.g. Ibu, Para, Amox…"
                className="h-11 w-full rounded-[10px] border border-[#8a93a6] bg-white px-3 text-sm text-[#131a2e] focus:border-[#2f776f] focus:outline-none"
              />

              {showSuggestions && medicineSuggestions.length > 0 && (
                <div className="flex flex-col overflow-hidden rounded-[10px] border border-[#8a93a6] bg-white shadow-sm">
                  {medicineSuggestions.map((g) => (
                    <button
                      key={g.name}
                      type="button"
                      onClick={() => {
                        setAddForm((prev) => ({
                          ...prev,
                          name: g.name,
                          cat: CATEGORY_OPTIONS.includes(g.cat) ? g.cat : 'Other',
                          unit: UNIT_OPTIONS.includes(g.unit) ? g.unit : 'tablets',
                          perCard: String(g.perCard),
                          perBox: String(g.perBox),
                          reorder: g.reorder !== undefined ? String(g.reorder) : prev.reorder,
                        }));
                        setShowSuggestions(false);
                        setAddError('');
                      }}
                      className="flex min-h-[46px] flex-col justify-center border-b border-[#e6e9ef] px-3 py-1.5 text-left last:border-b-0 hover:bg-[#eefaf7]"
                    >
                      <span className="text-sm font-semibold text-[#131a2e]">{g.name}</span>
                      <span className="text-xs text-[#5b6478]">
                        {g.cat} · {g.unit}
                        {g.alreadyInList ? ' · already in your list' : ''}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Duplicate Prevention Banner */}
            {existingMatchForAdd && (
              <div className="rounded-[10px] bg-[#e5f0fb] px-3 py-2.5 text-xs font-medium text-[#123f6d]">
                Already in your list. Saving adds a new batch to it, so no duplicate is created.
              </div>
            )}

            {/* 2-Column Form Grid (1 col on very small phones) */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#3b4458]">
                Unit
                <select
                  value={addForm.unit}
                  onChange={(e) => setAddForm((p) => ({ ...p, unit: e.target.value }))}
                  className="h-11 rounded-[10px] border border-[#8a93a6] bg-white px-3 text-sm font-normal text-[#131a2e]"
                >
                  {UNIT_OPTIONS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#3b4458]">
                Category
                <select
                  value={addForm.cat}
                  onChange={(e) => setAddForm((p) => ({ ...p, cat: e.target.value }))}
                  className="h-11 rounded-[10px] border border-[#8a93a6] bg-white px-3 text-sm font-normal text-[#131a2e]"
                >
                  {CATEGORY_OPTIONS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#3b4458]">
                Batch number
                <input
                  value={addForm.batch}
                  onChange={(e) => {
                    setAddForm((p) => ({ ...p, batch: e.target.value }));
                    setAddError('');
                  }}
                  placeholder="e.g. BATCH-01"
                  className="h-11 rounded-[10px] border border-[#8a93a6] bg-white px-3 text-sm font-normal text-[#131a2e]"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#3b4458]">
                Expiry date
                <input
                  type="date"
                  value={addForm.exp}
                  onChange={(e) => {
                    setAddForm((p) => ({ ...p, exp: e.target.value }));
                    setAddError('');
                  }}
                  className="h-11 rounded-[10px] border border-[#8a93a6] bg-white px-3 text-sm font-normal text-[#131a2e]"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#3b4458]">
                Units per card (0 if none)
                <input
                  type="number"
                  min={0}
                  value={addForm.perCard}
                  onChange={(e) => setAddForm((p) => ({ ...p, perCard: e.target.value }))}
                  className="h-11 rounded-[10px] border border-[#8a93a6] bg-white px-3 text-sm font-normal text-[#131a2e]"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#3b4458]">
                Units per box
                <input
                  type="number"
                  min={0}
                  value={addForm.perBox}
                  onChange={(e) => setAddForm((p) => ({ ...p, perBox: e.target.value }))}
                  className="h-11 rounded-[10px] border border-[#8a93a6] bg-white px-3 text-sm font-normal text-[#131a2e]"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#3b4458]">
                Number of boxes
                <input
                  type="number"
                  min={0}
                  value={addForm.boxes}
                  onChange={(e) => {
                    setAddForm((p) => ({ ...p, boxes: e.target.value }));
                    setAddError('');
                  }}
                  placeholder="0"
                  className="h-11 rounded-[10px] border border-[#8a93a6] bg-white px-3 text-sm font-normal text-[#131a2e]"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#3b4458]">
                Extra cards
                <input
                  type="number"
                  min={0}
                  value={addForm.cards}
                  onChange={(e) => {
                    setAddForm((p) => ({ ...p, cards: e.target.value }));
                    setAddError('');
                  }}
                  placeholder="0"
                  className="h-11 rounded-[10px] border border-[#8a93a6] bg-white px-3 text-sm font-normal text-[#131a2e]"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#3b4458]">
                Loose units
                <input
                  type="number"
                  min={0}
                  value={addForm.loose}
                  onChange={(e) => {
                    setAddForm((p) => ({ ...p, loose: e.target.value }));
                    setAddError('');
                  }}
                  placeholder="0"
                  className="h-11 rounded-[10px] border border-[#8a93a6] bg-white px-3 text-sm font-normal text-[#131a2e]"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#3b4458]">
                Low stock alert at
                <input
                  type="number"
                  min={0}
                  value={addForm.reorder}
                  onChange={(e) => setAddForm((p) => ({ ...p, reorder: e.target.value }))}
                  className="h-11 rounded-[10px] border border-[#8a93a6] bg-white px-3 text-sm font-normal text-[#131a2e]"
                />
              </label>
            </div>

            {/* Total Summary */}
            <div className="rounded-[10px] bg-[#e6f2f0] px-3.5 py-3 text-base font-bold text-[#131a2e]">
              Total to add: {addTotal} {addForm.unit}
            </div>

            {addError && (
              <div role="alert" className="text-xs font-semibold text-[#a3122f]">
                {addError}
              </div>
            )}

            <div className="flex flex-wrap gap-2.5 pt-1">
              <button
                type="button"
                disabled={savingAdd}
                onClick={() => saveNewMedicine(false)}
                className="min-h-[48px] flex-1 rounded-[10px] bg-[#2f776f] text-sm font-bold text-white hover:bg-[#245e57] disabled:opacity-50"
              >
                {savingAdd ? 'Saving…' : 'Save'}
              </button>
              <button
                type="button"
                disabled={savingAdd}
                onClick={() => saveNewMedicine(true)}
                className="min-h-[48px] flex-1 rounded-[10px] border border-[#2f776f] bg-white text-sm font-bold text-[#1f5f58] hover:bg-[#eefaf7] disabled:opacity-50"
              >
                Save and add another
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= CENTERED MODAL: CHECK & UPDATE STOCK ================= */}
      {activeItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#131a2e]/45 p-4">
          <div
            role="dialog"
            aria-label="Check and update stock"
            className="flex max-h-full w-[480px] max-w-full flex-col gap-3.5 overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl"
          >
            <div>
              <h2 className="text-lg font-bold text-[#131a2e]">{activeItem.fullName}</h2>
              <p className="text-xs text-[#5b6478]">
                {activeItem.qty} {activeItem.unit} in stock
              </p>
            </div>

            {/* 3-Way Mode Switcher */}
            <div className="flex gap-2">
              {(
                [
                  ['add', '+ Add stock'],
                  ['use', '− Take out'],
                  ['count', 'Stock count'],
                ] as [UpdateMode, string][]
              ).map(([m, label]) => {
                const active = updateMode === m;
                return (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setUpdateMode(m);
                      setPackCounts({ box: '', card: '', unit: '' });
                    }}
                    className={`min-h-[42px] flex-1 rounded-[10px] border border-[#131a2e] text-xs font-semibold transition ${
                      active ? 'bg-[#131a2e] text-white' : 'bg-white text-[#131a2e]'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            {updateMode === 'count' ? (
              /* READ-ONLY BATCH-BY-BATCH STOCK BREAKDOWN (0-quantity batches hidden) */
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-[#131a2e]">
                    Available stock by batch ({modalBatches.length}{' '}
                    {modalBatches.length === 1 ? 'batch' : 'batches'})
                  </span>
                  <span className="text-[11px] text-[#64748b]">0-qty batches hidden</span>
                </div>

                {modalBatches.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#cbd5e1] bg-slate-50 p-5 text-center text-xs text-[#64748b]">
                    No active stock available in any batch (0 {activeItem.unit}).
                  </div>
                ) : (
                  <div className="max-h-[320px] space-y-2 overflow-y-auto pr-0.5">
                    {modalBatches.map((b: any) => {
                      const qty = Number(b.availableQty || 0);
                      const expIso = getBatchExpIso(b);
                      const todayStr = todayIso();
                      const isExp = Boolean(expIso && expIso <= todayStr);
                      const daysLeft = expIso
                        ? Math.ceil(
                            (new Date(`${expIso}T00:00:00`).getTime() -
                              new Date(`${todayStr}T00:00:00`).getTime()) /
                              86_400_000,
                          )
                        : null;
                      const isSoon = !isExp && daysLeft !== null && daysLeft <= 60;

                      let rem = qty;
                      const boxes = activeItem.perBox > 1 ? Math.floor(rem / activeItem.perBox) : 0;
                      if (activeItem.perBox > 1) rem -= boxes * activeItem.perBox;
                      const cards =
                        activeItem.perCard > 1 ? Math.floor(rem / activeItem.perCard) : 0;
                      if (activeItem.perCard > 1) rem -= cards * activeItem.perCard;
                      const loose = rem;

                      return (
                        <div
                          key={b.id}
                          className={`rounded-xl border p-3 text-xs ${
                            isExp
                              ? 'border-rose-200 bg-rose-50/60'
                              : isSoon
                                ? 'border-amber-200 bg-amber-50/50'
                                : 'border-[#e2e8f0] bg-[#f8fafc]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono font-bold text-[#131a2e]">
                                  {b.batchNumber}
                                </span>
                                {isExp && (
                                  <span className="rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                    EXPIRED
                                  </span>
                                )}
                                {isSoon && (
                                  <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                                    Exp in {daysLeft}d
                                  </span>
                                )}
                              </div>
                              <div className="mt-0.5 text-[11px] text-[#5b6478]">
                                Exp: {formatDateShort(b.expiryDate)}
                                {b.locationName ? ` · ${b.locationName}` : ''}
                              </div>
                            </div>
                            <div className="shrink-0 text-right">
                              <div className="text-base font-extrabold text-[#131a2e]">
                                {qty.toLocaleString()}
                              </div>
                              <div className="text-[10px] text-[#5b6478]">{activeItem.unit}</div>
                            </div>
                          </div>

                          <div className="mt-2 flex flex-wrap gap-1.5 border-t border-slate-200/70 pt-2">
                            {activeItem.perBox > 1 && (
                              <span className="rounded-md bg-white px-2 py-0.5 text-[11px] font-semibold text-[#131a2e] ring-1 ring-slate-200">
                                {boxes} {boxes === 1 ? 'box' : 'boxes'}{' '}
                                <span className="font-normal text-[#64748b]">
                                  ({activeItem.perBox}/box)
                                </span>
                              </span>
                            )}
                            {activeItem.perCard > 1 && (
                              <span className="rounded-md bg-white px-2 py-0.5 text-[11px] font-semibold text-[#131a2e] ring-1 ring-slate-200">
                                {cards} {cards === 1 ? 'card' : 'cards'}{' '}
                                <span className="font-normal text-[#64748b]">
                                  ({activeItem.perCard}/card)
                                </span>
                              </span>
                            )}
                            <span className="rounded-md bg-white px-2 py-0.5 text-[11px] font-semibold text-[#131a2e] ring-1 ring-slate-200">
                              {loose} loose
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="flex items-center justify-between rounded-xl bg-[#eefaf7] px-3.5 py-2.5 text-xs font-bold text-[#1d5c53]">
                  <span>Total across all batches</span>
                  <span>
                    {activeItem.qty.toLocaleString()} {activeItem.unit}
                    {formatPacks(activeItem.qty, activeItem.perBox, activeItem.perCard)
                      ? ` (${formatPacks(activeItem.qty, activeItem.perBox, activeItem.perCard)})`
                      : ''}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setActiveItem(null)}
                  className="min-h-[44px] w-full rounded-[10px] bg-[#131a2e] text-xs font-bold text-white hover:bg-slate-800"
                >
                  Close
                </button>
              </div>
            ) : (
              <>
                {/* Batch Selector (hides 0-quantity batches in Take out mode) */}
                <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#3b4458]">
                  Batch (check the number on the pack)
                  {modalBatches.length === 0 ? (
                    <div className="rounded-[10px] border border-dashed border-[#cbd5e1] bg-slate-50 px-3 py-2.5 text-xs font-medium text-[#64748b]">
                      No batches with stock remaining (0-quantity batches are hidden).
                    </div>
                  ) : (
                    <select
                      value={activeBatch?.id || ''}
                      onChange={(e) => {
                        setSelectedBatchId(e.target.value);
                        setPackCounts({ box: '', card: '', unit: '' });
                      }}
                      className="h-10 rounded-[10px] border border-[#8a93a6] bg-white px-3 text-xs font-medium text-[#131a2e]"
                    >
                      {modalBatches.map((b: any) => {
                        const expIso = getBatchExpIso(b);
                        const isExp = Boolean(expIso && expIso <= todayIso());
                        return (
                          <option key={b.id} value={b.id}>
                            {b.batchNumber} · {b.availableQty} · exp {formatDateShort(b.expiryDate)}
                            {isExp ? ' · EXPIRED, do not give out' : ''}
                          </option>
                        );
                      })}
                    </select>
                  )}
                </label>

                {/* Pack Stepper Rows */}
                <div className="text-xs font-bold text-[#131a2e]">
                  {updateMode === 'add' ? 'How much to add' : 'How much to take out'}
                </div>

                <div className="space-y-2">
                  {packSizes.map((row) => (
                    <div key={row.key} className="flex items-center gap-2">
                      <div className="flex-1">
                        <div className="text-sm font-semibold text-[#131a2e]">{row.label}</div>
                        <div className="text-xs text-[#5b6478]">{row.note}</div>
                      </div>
                      <button
                        type="button"
                        aria-label={`One less: ${row.label}`}
                        onClick={() =>
                          setPackCounts((prev) => ({
                            ...prev,
                            [row.key]: String(Math.max(0, (Number(prev[row.key]) || 0) - 1)),
                          }))
                        }
                        className="h-12 w-12 rounded-[10px] border border-[#8a93a6] bg-white text-xl font-semibold text-[#131a2e] hover:bg-slate-50"
                      >
                        −
                      </button>
                      <input
                        type="number"
                        min={0}
                        aria-label={row.label}
                        placeholder="0"
                        value={packCounts[row.key]}
                        onChange={(e) =>
                          setPackCounts((prev) => ({ ...prev, [row.key]: e.target.value }))
                        }
                        className="h-12 w-20 rounded-[10px] border border-[#8a93a6] text-center text-lg font-bold text-[#131a2e]"
                      />
                      <button
                        type="button"
                        aria-label={`One more: ${row.label}`}
                        onClick={() =>
                          setPackCounts((prev) => ({
                            ...prev,
                            [row.key]: String((Number(prev[row.key]) || 0) + 1),
                          }))
                        }
                        className="h-12 w-12 rounded-[10px] border border-[#8a93a6] bg-white text-xl font-semibold text-[#131a2e] hover:bg-slate-50"
                      >
                        +
                      </button>
                    </div>
                  ))}
                </div>

                {/* Optional Note */}
                <input
                  value={updateReason}
                  onChange={(e) => setUpdateReason(e.target.value)}
                  placeholder="Optional note (e.g. Clinic room usage, supplier delivery)"
                  className="h-10 rounded-[10px] border border-[#d5d9e2] px-3 text-xs text-[#131a2e]"
                />

                {/* Live Preview Box */}
                <div
                  className={`rounded-[10px] px-3.5 py-3 text-xs font-semibold ${
                    updateCalc.problem
                      ? 'bg-rose-50 text-[#a3122f]'
                      : 'bg-[#f0f2f5] text-[#131a2e]'
                  }`}
                >
                  {updateCalc.preview}
                </div>

                <button
                  type="button"
                  disabled={!updateCalc.valid || savingUpdate}
                  onClick={confirmStockUpdate}
                  className="min-h-[48px] rounded-[10px] bg-[#2f776f] text-sm font-bold text-white hover:bg-[#245e57] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {savingUpdate
                    ? 'Saving…'
                    : updateMode === 'add'
                      ? 'Add to stock'
                      : updateCalc.isExpired
                        ? 'Write off expired stock'
                        : 'Confirm take out'}
                </button>

                <div className="flex gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      const current = activeItem;
                      setActiveItem(null);
                      openAddDrawer({
                        name: current.fullName,
                        unit: current.unit,
                        cat: current.cat,
                        perCard: String(current.perCard),
                        perBox: String(current.perBox),
                        reorder: String(current.reorder),
                      });
                    }}
                    className="min-h-[44px] flex-1 rounded-[10px] border border-[#8a93a6] bg-white text-xs font-semibold text-[#131a2e] hover:bg-slate-50"
                  >
                    Receive new batch
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveItem(null)}
                    className="min-h-[44px] flex-1 rounded-[10px] border border-[#8a93a6] bg-white text-xs font-semibold text-[#131a2e] hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
