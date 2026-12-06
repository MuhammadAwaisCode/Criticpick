export const metadata = { title: 'About Us', description: 'Discover Criticpick, a marketplace designed to help shoppers explore products and make informed choices.' };
const VALUE_PROPS = [
  ['fa-shield-alt','text-purple-600','Payment Safety','We aim to provide clear payment information and appropriate safeguards.'],
  ['fa-certificate','text-pink-600','Product Quality','Our goal is to support accurate product information and seller accountability.'],
  ['fa-shipping-fast','text-purple-600','Delivery Information','We aim to make delivery options and tracking information easy to understand.'],
  ['fa-headset','text-pink-600','Customer Support','We aim to help shoppers resolve order, payment and delivery concerns.'],
  ['fa-star','text-purple-600','Customer Reviews','Our goal is to support trustworthy, purchase-linked product feedback.'],
  ['fa-hand-holding-heart','text-pink-600','Fair Seller Ecosystem','We aim to support transparent policies for vendors, customers and affiliates.'],
];
export default function AboutPage() {
  return <div className="flex flex-col min-h-screen bg-stone-50"><div className="flex-grow max-w-5xl w-full mx-auto px-4 py-12">
    <section className="bg-white rounded-lg shadow-sm overflow-hidden mb-8 text-center relative p-8 md:p-12 border border-stone-200">
      <div className="absolute top-0 left-0 w-full h-1 bg-purple-800" />
      <h1 className="text-3xl md:text-5xl font-black text-purple-950 mb-4 tracking-tight">Discover <span className="text-purple-800">Criticpick</span></h1>
      <p className="text-gray-600 max-w-2xl mx-auto text-sm md:text-base leading-relaxed">Criticpick is a marketplace designed to help shoppers discover products, compare information and make informed purchasing choices.</p>
    </section>
    <section className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
      <div className="bg-white rounded-lg shadow-sm p-6 md:p-8 border border-stone-200"><div className="w-12 h-12 bg-purple-100 rounded-xl flex items-center justify-center text-purple-600 text-xl mb-4 shadow-inner"><i className="fas fa-bullseye" aria-hidden="true" /></div><h2 className="text-xl font-black text-purple-950 mb-2">Our Mission</h2><p className="text-gray-600 text-sm leading-relaxed">To simplify shopping through clear product information, transparency and customer care.</p></div>
      <div className="bg-white rounded-lg shadow-sm p-6 md:p-8 border border-stone-200"><div className="w-12 h-12 bg-pink-100 rounded-xl flex items-center justify-center text-pink-600 text-xl mb-4 shadow-inner"><i className="fas fa-eye" aria-hidden="true" /></div><h2 className="text-xl font-black text-purple-950 mb-2">Our Vision</h2><p className="text-gray-600 text-sm leading-relaxed">To build a trusted shopping experience with accountable sellers and informed customers.</p></div>
    </section>
    <section className="bg-white rounded-lg shadow-sm p-6 md:p-8 border border-stone-200"><h2 className="text-2xl font-black text-purple-950 text-center mb-8">What We Aim to Deliver</h2><div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">{VALUE_PROPS.map(([icon,color,title,description]) => <div key={title} className="flex items-start gap-4 p-3"><div className={`text-lg mt-1 ${color}`}><i className={`fas ${icon}`} aria-hidden="true" /></div><div><h3 className="font-bold text-gray-800 text-sm mb-1">{title}</h3><p className="text-xs text-gray-500 leading-normal">{description}</p></div></div>)}</div></section>
  </div></div>;
}
