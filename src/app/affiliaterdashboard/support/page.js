'use client';

import React, { useState } from 'react';
import {
  HelpCircle,
  MessageSquare,
  Mail,
  BookOpen,
  Send,
  ChevronDown
} from 'lucide-react';

const faqs = [
  {
    q: 'When and how are commissions paid?',
    a: 'Payouts require verified KYC and a cleared balance. The minimum and schedule await approval. Commissions are held for seven days after verified delivery and are subject to refund and eligibility checks.'
  },
  {
    q: 'How does SubID tracking work?',
    a: 'Use campaign SubIDs on generated affiliate links to identify traffic sources. Verified conversions and commissions depend on backend attribution.'
  },
  {
    q: 'What is the cookie duration?',
    a: 'The purchase attribution window has not yet been confirmed. A referral registration window is not necessarily the same as a purchase tracking cookie.'
  },
  {
    q: 'How are sales tracked via promo codes?',
    a: 'Promo codes must be valid at checkout. Commission attribution depends on verified order and coupon records.'
  },
  {
    q: 'How do I qualify for the Silver team bonus?',
    a: 'Monthly qualification and override relationships await approval. Recruiting a partner alone earns no commission.'
  }
];

export default function SupportPage() {
  const [openFaq, setOpenFaq] = useState(null);

  return (
    <div className="max-w-5xl mx-auto space-y-8 px-4 py-6 sm:px-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-black text-slate-900 tracking-tight">Help & Support</h1>
        <p className="text-xs text-slate-500 mt-1">
          Have questions or need assistance? We are here to help you maximize your earnings.
        </p>
      </div>

      {/* Quick Action Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <a
          href="#docs"
          className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-xs space-y-2 hover:border-purple-300 hover:shadow-sm transition-all group cursor-pointer block"
        >
          <div className="w-10 h-10 bg-purple-50 text-purple-600 rounded-xl flex items-center justify-center border border-purple-100 group-hover:bg-purple-600 group-hover:text-white transition-colors">
            <BookOpen className="w-5 h-5" />
          </div>
          <h3 className="text-sm font-bold text-slate-900">Affiliate Guide</h3>
          <p className="text-xs text-slate-500">Read frequently asked questions about the affiliate program.</p>
        </a>

        <a
          href="#support-form"
          className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-xs space-y-2 hover:border-emerald-300 hover:shadow-sm transition-all group cursor-pointer block"
        >
          <div className="w-10 h-10 bg-emerald-50 text-emerald-600 rounded-xl flex items-center justify-center border border-emerald-100 group-hover:bg-emerald-600 group-hover:text-white transition-colors">
            <MessageSquare className="w-5 h-5" />
          </div>
          <h3 className="text-sm font-bold text-slate-900">Live Manager Chat</h3>
          <p className="text-xs text-slate-500">Live chat is not currently connected.</p>
        </a>

        <a
          href="#support-form"
          className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-xs space-y-2 hover:border-blue-300 hover:shadow-sm transition-all group cursor-pointer block"
        >
          <div className="w-10 h-10 bg-blue-50 text-blue-600 rounded-xl flex items-center justify-center border border-blue-100 group-hover:bg-blue-600 group-hover:text-white transition-colors">
            <Mail className="w-5 h-5" />
          </div>
          <h3 className="text-sm font-bold text-slate-900">Email Support</h3>
          <p className="text-xs text-slate-500">Ticket submission is not currently connected.</p>
        </a>
      </div>

      {/* FAQ & Contact Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">

        {/* FAQs */}
        <div id="docs" className="space-y-4">
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <HelpCircle className="w-4 h-4 text-purple-600" /> Frequently Asked Questions
          </h2>

          <div className="space-y-3">
            {faqs.map((faq, index) => {
              const isOpen = openFaq === index;
              return (
                <div
                  key={index}
                  className="bg-white border border-slate-200/80 rounded-2xl overflow-hidden transition-all shadow-2xs"
                >
                  <button
                    onClick={() => setOpenFaq(isOpen ? null : index)}
                    aria-expanded={isOpen}
                    className="w-full text-left p-4 text-xs font-bold text-slate-800 flex items-center justify-between gap-2 hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    <span>{faq.q}</span>
                    <ChevronDown className={`w-4 h-4 text-slate-400 shrink-0 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} />
                  </button>
                  {isOpen && (
                    <div className="p-4 pt-0 text-xs text-slate-500 border-t border-slate-100 bg-slate-50/50 leading-relaxed">
                      {faq.a}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Contact Form */}
        <div id="support-form" className="bg-white border border-slate-200/80 rounded-2xl p-6 shadow-xs space-y-4 h-fit">
          <h2 className="text-base font-bold text-slate-900">Send Support Ticket</h2>

          <p role="status" className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-xl p-3">
            Ticket submission is temporarily unavailable until the support service is connected. No information will be sent.
          </p>

          <form onSubmit={e => e.preventDefault()} className="space-y-4 text-xs">
            <fieldset disabled className="space-y-4 opacity-60">
              <div>
                <label htmlFor="category" className="block font-semibold text-slate-700 mb-1">
                  Category
                </label>
                <select
                  id="category"
                  defaultValue="general"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 focus:outline-none focus:border-purple-600 focus:bg-white font-medium text-slate-800 transition-all cursor-pointer"
                >
                  <option value="general">General Inquiry</option>
                  <option value="payouts">Payout / Commission Issue</option>
                  <option value="tracking">Tracking / SubID Question</option>
                  <option value="technical">Technical Bug</option>
                </select>
              </div>

              <div>
                <label htmlFor="subject" className="block font-semibold text-slate-700 mb-1">
                  Subject
                </label>
                <input
                  id="subject"
                  type="text"
                  required
                  placeholder="e.g. Question regarding July Payout"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 focus:outline-none focus:border-purple-600 focus:bg-white text-slate-800 transition-all"
                />
              </div>

              <div>
                <label htmlFor="message" className="block font-semibold text-slate-700 mb-1">
                  Message
                </label>
                <textarea
                  id="message"
                  required
                  rows={4}
                  placeholder="Describe your issue in detail..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 focus:outline-none focus:border-purple-600 focus:bg-white text-slate-800 transition-all resize-none"
                />
              </div>

              <button
                type="submit"
                disabled
                className="w-full bg-purple-600 hover:bg-purple-700 active:bg-purple-800 text-white font-semibold py-2.5 rounded-xl flex items-center justify-center gap-2 transition-all cursor-pointer shadow-xs disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <Send className="w-3.5 h-3.5" /> Submit Ticket
              </button>
            </fieldset>
          </form>
        </div>

      </div>
    </div>
  );
}
