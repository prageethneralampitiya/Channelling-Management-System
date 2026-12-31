'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Package } from 'lucide-react';
import { apiFetch } from '@/lib/api';

export function ReceptionStockWidget() {
  const [alerts, setAlerts] = useState<any>(null);

  useEffect(() => {
    apiFetch('/inventory/alerts')
      .then(setAlerts)
      .catch(() => setAlerts(null));
  }, []);

  if (!alerts || !alerts.inventoryEnabled || !alerts.receptionStockViewEnabled) {
    return null;
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Package className="h-4 w-4 text-teal-600" />
          <h2 className="text-sm font-bold text-slate-900">
            Reception Stock Overview{' '}
            {alerts.receptionStockUpdateEnabled ? '(View & Update Enabled)' : '(Read-Only)'}
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {alerts.receptionStockUpdateEnabled && (
            <Link
              href="/admin"
              className="rounded-lg bg-teal-600 px-2.5 py-1 font-semibold text-white hover:bg-teal-700"
            >
              Manage / Update Stock →
            </Link>
          )}
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-semibold text-slate-700">
            Items: {alerts.totalItems}
          </span>
          <span className="rounded-full bg-amber-100 px-2.5 py-0.5 font-semibold text-amber-800">
            Low Stock: {alerts.lowStockCount}
          </span>
          {alerts.outOfStockCount > 0 && (
            <span className="rounded-full bg-rose-100 px-2.5 py-0.5 font-semibold text-rose-800">
              Out of Stock: {alerts.outOfStockCount}
            </span>
          )}
          {alerts.expiringSoonCount > 0 && (
            <span className="rounded-full bg-orange-100 px-2.5 py-0.5 font-semibold text-orange-800">
              Expiring Soon: {alerts.expiringSoonCount}
            </span>
          )}
        </div>
      </div>

      {alerts.lowStockItems?.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
          {alerts.lowStockItems.slice(0, 6).map((item: any) => (
            <div
              key={item.id}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs ${
                item.isOutOfStock
                  ? 'border-rose-200 bg-rose-50 text-rose-800'
                  : 'border-amber-200 bg-amber-50 text-amber-900'
              }`}
            >
              <AlertTriangle className="h-3 w-3 shrink-0" />
              <span className="font-semibold">
                {item.name} {item.strength || ''}
              </span>
              <span>
                — {item.usableQty} {item.baseUnit}s left
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
