'use client';

import Link from 'next/link';
import CancellationForm from './CancellationForm';
import React, { useState, useEffect } from 'react';
import { FiExternalLink, FiCheck } from 'react-icons/fi';
import { formatAmount, useCustomerSection } from '@/lib/customer-portal';

export default function OrdersPage() {
  const { rows: orders, loading, loadError } = useCustomerSection('orders');
  const [timelineAnimated, setTimelineAnimated] = useState(false);
  useEffect(() => {
    if (loading) return;
    const timer = setTimeout(() => setTimelineAnimated(true), 150);
    return () => clearTimeout(timer);
  }, [loading]);
  if (loading) return <p role="status">Loading orders...</p>;
  if (loadError || orders === null) return <p role="alert">{loadError || 'Unable to load orders.'}</p>;
  if (!orders.length) return <p className="text-center py-20 text-slate-400">No orders found.</p>;
  return (
      <div className="space-y-6 animate-fade-in">
        <Link href="/customerportal/returns" className="inline-block border rounded-lg px-4 py-2 text-sm font-semibold">Returns and order support</Link>
        {orders.map((order) => {
          const milestones = order.milestones;
          const fillPercent = order.currentStep ? ((order.currentStep - 1) / (milestones.length - 1)) * 100 : 0;
          return (
            <div key={order.id} className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm hover:shadow-md transition-shadow">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                <div>
                  <p className="font-bold text-slate-900 ">{order.number} <span className="text-xs font-semibold text-slate-400 ml-1 ">&middot; Placed {order.placedDate}</span></p>
                  <p className="text-sm font-medium text-slate-500 mt-0.5">{order.product}</p>
                  <p className="text-sm font-bold text-slate-900 mt-1">{formatAmount(order.total, order.currency)}</p>
                </div>
                <div className="text-left sm:text-right">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-400">{order.domestic ? 'Domestic delivery' : 'Delivery tracking'}</p>
                  {order.courierUrl ? <a href={order.courierUrl} rel="noreferrer" className="text-sm font-black text-green-700 hover:underline inline-flex items-center gap-1 mt-0.5">
                    {order.tracking || 'Track order'} <FiExternalLink />
                  </a> : <p className="text-sm text-slate-500">{order.tracking || 'Tracking unavailable'}</p>}
                  <p className="text-xs font-medium text-slate-400 mt-0.5">{order.courier ? `via ${order.courier}` : 'Courier unavailable'}</p>
                </div>
              </div>

              <p className="text-xs text-slate-500">Recorded status: {order.status || 'Unavailable'}</p>
              {order.currentStep === 0 && <p className="text-xs text-slate-500">Tracking progress unavailable.</p>}
              {['placed','pending','confirmed','processing'].includes(order.status)&&<CancellationForm orderId={order.id}/>}
              {/* Timeline */}
              <div className="relative pt-4 pb-2">
                <div className="absolute top-7 left-0 right-0 h-1 bg-slate-100 rounded-full z-0" />
                <div 
                  className="absolute top-7 left-0 h-1 bg-green-600 rounded-full z-0 transition-all duration-1000 ease-out" 
                  style={{ width: timelineAnimated ? `${fillPercent}%` : '0%' }}
                />
                <div className="overflow-x-auto -mx-5 px-5 ">
                  <div className="flex relative z-10 min-w-max justify-between">
                    {milestones.map((step, idx) => {
                      const stepNum = idx + 1;
                      const isDone = stepNum < order.currentStep;
                      const isCurrent = stepNum === order.currentStep;
                      return (
                        <div key={step} className="flex flex-col items-center flex-shrink-0 min-w-[80px]">
                          <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm transition-all ${isDone ? 'bg-green-600 text-white' : isCurrent ? 'bg-white border-2 border-green-600 text-green-600 shadow-sm scale-110' : 'bg-slate-100 text-slate-300'}`}>
                            {isDone ? <FiCheck strokeWidth={3} /> : stepNum}
                          </div>
                          <p className={`text-[11px] sm:text-xs font-bold text-center mt-3 max-w-[80px] leading-tight ${isCurrent ? 'text-slate-900 font-extrabold' : isDone ? 'text-slate-600' : 'text-slate-300'}`}>
                            {step}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
}
