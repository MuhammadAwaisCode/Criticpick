const CONTACT_DETAILS = [
  { icon: 'fa-map-marker-alt', label: 'Corporate HQ', value: 'Address awaiting confirmation' },
  { icon: 'fa-phone-alt', label: 'Helpline Support Desk', value: 'Number awaiting confirmation' },
  { icon: 'fa-envelope', label: 'Official Inquiries', value: 'Email awaiting confirmation' },
];

export default function ContactPage() {
  return (
    <div className="flex flex-col min-h-screen bg-stone-50">
      <div className="flex-grow max-w-5xl w-full mx-auto px-4 py-12">
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-8 items-start">
          {/* ===============================================================
              CONTACT INFO PANEL
          =============================================================== */}
          <section className="bg-white rounded-lg shadow-sm p-6 md:p-8 lg:col-span-2 space-y-6 border border-stone-200">
            <div>
              <h2 className="text-2xl font-black text-purple-950">Get In Touch</h2>
              <p className="text-xs text-gray-500 mt-1">
                Support contact details are awaiting confirmation.
              </p>
            </div>

            <div className="border-t border-purple-100 pt-4 space-y-4">
              {CONTACT_DETAILS.map((detail) => (
                <div key={detail.label} className="flex gap-4 items-start">
                  <span className="w-10 h-10 rounded-xl bg-purple-100 flex items-center justify-center text-purple-600 shrink-0 shadow-inner">
                    <i className={`fas ${detail.icon} text-sm`} />
                  </span>
                  <div>
                    <h4 className="text-xs font-bold text-purple-900 uppercase tracking-wider">
                      {detail.label}
                    </h4>
                    <p className="text-sm text-gray-700 font-medium mt-0.5">{detail.value}</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="bg-purple-950/5 rounded-xl p-4 border border-purple-200/40 text-center">
              <p className="text-xs text-purple-900 font-bold">
                <i className="fas fa-clock mr-1" /> Support Hours
              </p>
              <p className="text-[11px] text-gray-500 mt-0.5">
                Hours awaiting confirmation.
              </p>
            </div>
          </section>

          {/* ===============================================================
              MESSAGE FORM
          =============================================================== */}
          <section className="bg-white rounded-lg shadow-sm overflow-hidden lg:col-span-3 border border-stone-200">
            <div className="h-1 bg-purple-800" />
            <div className="p-6 md:p-8">
              <h3 className="text-xl font-black text-purple-950 mb-1">Send a Message</h3>
              <p className="text-xs text-gray-500 mb-6">
                Message delivery is not connected yet. Please do not enter personal information here.
              </p>

              <fieldset disabled className="space-y-4" aria-label="Contact form unavailable">
                <div className="space-y-1.5">
                  <label
                    htmlFor="contact-name"
                    className="text-xs font-bold text-purple-900 uppercase tracking-wider block"
                  >
                    Full Name
                  </label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-purple-400">
                      <i className="fas fa-user text-xs" />
                    </span>
                    <input
                      id="contact-name"
                      type="text"
                      placeholder="John Doe"
                      className="w-full pl-9 pr-4 py-3 rounded-xl border focus:ring-2 focus:ring-purple-200 outline-none transition bg-white/60 text-sm font-medium text-gray-800 border-purple-200 focus:border-purple-500"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="contact-email"
                    className="text-xs font-bold text-purple-900 uppercase tracking-wider block"
                  >
                    Email Address
                  </label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-purple-400">
                      <i className="fas fa-envelope text-xs" />
                    </span>
                    <input
                      id="contact-email"
                      type="email"
                      placeholder="name@example.com"
                      className="w-full pl-9 pr-4 py-3 rounded-xl border focus:ring-2 focus:ring-purple-200 outline-none transition bg-white/60 text-sm font-medium text-gray-800 border-purple-200 focus:border-purple-500"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="contact-subject"
                    className="text-xs font-bold text-purple-900 uppercase tracking-wider block"
                  >
                    Subject Topic
                  </label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-purple-400">
                      <i className="fas fa-bookmark text-xs" />
                    </span>
                    <input
                      id="contact-subject"
                      type="text"
                      placeholder="Order Tracking, Partnership, Dispute Support"
                      className="w-full pl-9 pr-4 py-3 rounded-xl border focus:ring-2 focus:ring-purple-200 outline-none transition bg-white/60 text-sm font-medium text-gray-800 border-purple-200 focus:border-purple-500"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="contact-message"
                    className="text-xs font-bold text-purple-900 uppercase tracking-wider block"
                  >
                    Message Body
                  </label>
                  <div className="relative">
                    <span className="absolute top-3.5 left-0 flex items-start pl-3.5 text-purple-400">
                      <i className="fas fa-comment-alt text-xs" />
                    </span>
                    <textarea
                      id="contact-message"
                      rows={4}
                      placeholder="Explain your request details explicitly..."
                      className="w-full pl-9 pr-4 py-3 rounded-xl border focus:ring-2 focus:ring-purple-200 outline-none transition bg-white/60 text-sm font-medium text-gray-800 resize-none border-purple-200 focus:border-purple-500"
                    />
                  </div>
                </div>

                <div className="pt-2">
                  <button type="button" disabled className="w-full py-3 rounded-xl bg-gradient-to-r from-purple-600 to-pink-500 text-white font-bold shadow-lg opacity-60 cursor-not-allowed text-sm">Message delivery unavailable</button>
                </div>
              </fieldset>
            </div>
          </section>
        </div>
      </div>

    </div>
  );
}
