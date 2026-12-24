import './homeHighlights.css';

/*
 * Home page highlights (hand-written, not generated from the theme):
 * "Trusted Partners" logo strip, "Our Core Services" cards and
 * "Unique Value Propositions". Edit the lists below to change the text.
 */

// Confirmed partners; keep this list to companies with a real partnership.
const PARTNERS = [
  { name: 'FedEx', src: '/uploads/2026/03/fedex.svg', className: 'fedex' },
  { name: 'DHL', src: '/uploads/2026/03/dhl.svg', className: 'dhl' },
  { name: 'UPS', src: '/uploads/2026/03/ups.svg', className: 'ups' },
  { name: 'Archer Western', src: '/uploads/2026/03/archerwestern.png', className: 'archer' },
  { name: 'Huffines Communities', src: '/uploads/2026/03/huffines-communities.jpg', className: 'huffines' },
];

const SERVICES = [
  {
    title: 'Air Freight',
    img: '/uploads/2026/02/p5.webp',
    icon: 'plane',
    href: '/services#air-freight',
    text: 'Fast, secure air cargo for time-critical shipments. Our air freight team books space, handles documents and keeps your cargo moving from airport to airport.',
  },
  {
    title: 'Sea Freight',
    img: '/uploads/2026/02/p2.webp',
    icon: 'ship',
    href: '/services#sea-freight',
    text: 'Cost-effective full container (FCL) and shared container (LCL) shipping on major ocean routes, with every stage of the voyage tracked online.',
  },
  {
    title: 'Road Freight & Trucking',
    img: '/uploads/2026/03/h4-5-wbx.webp',
    icon: 'truck',
    href: '/services#road-freight',
    text: 'Reliable full-truckload and part-load delivery across the United States, driven by experienced carriers and supported by our 24/7 operations team.',
  },
  {
    title: 'Live Cargo Tracking & Shipment Monitoring',
    img: '/uploads/2026/03/h2-3.webp',
    icon: 'pin',
    href: '/track',
    text: 'Follow your package on a live map from pickup to delivery. Every status change is recorded and sent to the sender and receiver by email.',
  },
  {
    title: 'Warehousing & Distribution',
    img: '/uploads/2026/02/p1.webp',
    icon: 'box',
    href: '/services',
    text: 'Safe storage, order handling and onward distribution, so your goods are ready to ship the moment you need them.',
  },
  {
    title: 'Customs Clearance & Door-to-Door Delivery',
    img: '/uploads/2026/03/h4-3.webp',
    icon: 'door',
    href: '/services#groupage',
    text: 'We prepare your paperwork, guide you through clearance requirements and deliver right to the receiver’s door, with delivery instructions you choose.',
  },
];

const VALUES = [
  {
    title: 'Tracked Every Step',
    text: 'Live map tracking and email updates show exactly where your shipment is, from pickup to the doorstep.',
    icon: 'pin',
  },
  {
    title: '24/7 Rapid Support',
    text: '24/7/365 customer support by live chat, phone, WhatsApp and email keeps you informed in real time.',
    icon: 'clock',
  },
  {
    title: 'Worldwide Coverage',
    text: 'Air, sea and road freight connect the United States with destinations around the world.',
    icon: 'globe',
  },
  {
    title: 'Secure & Transparent',
    text: 'Careful handling, clear invoices with QR code and barcode, and no hidden fees on any shipment.',
    icon: 'shield',
  },
];

const ICONS = {
  plane: 'M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z',
  ship: 'M3 18l2 3h14l2-3-9-4zM5 13V8h14v5M9 8V4h6v4M12 14v6',
  truck: 'M1 4h13v11H1zM14 8h4l4 4v3h-8zM5.5 18.5a2 2 0 1 0 0-.01M18.5 18.5a2 2 0 1 0 0-.01',
  pin: 'M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  box: 'M21 8l-9-5-9 5v8l9 5 9-5zM3 8l9 5 9-5M12 13v8',
  door: 'M4 21h16M6 21V3h12v18M14 12h.01',
  clock: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2',
  globe: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20',
  shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10zM9 12l2 2 4-4',
};

function Icon({ name }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  );
}

export function TrustedPartners() {
  // the list twice, so the strip scrolls without a gap
  const row = [...PARTNERS, ...PARTNERS];
  return (
    <section className="wbxh wbxh-partners" aria-labelledby="wbxh-partners-title">
      <div className="wbxh-wrap">
        <div className="wbxh-partners__ornament" aria-hidden="true">
          <span />
          <svg viewBox="0 0 32 36" fill="none">
            <path d="M16 2 29 7v9c0 8-5.3 14.2-13 18C8.3 30.2 3 24 3 16V7l13-5Z" fill="#26307a" />
            <path d="M10 12c2-3 8-3 11 0 2 2 1 4-2 5l-5 2c-2 1-2 3 0 4 2 1 5 1 7-1" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" />
          </svg>
          <span />
        </div>
        <h2 id="wbxh-partners-title" className="wbxh-partners__title">
          Trusted <strong>Partners</strong>
        </h2>
        <div className="wbxh-marquee">
          <ul className="wbxh-marquee__track">
            {row.map((partner, i) => (
              <li key={i} aria-hidden={i >= PARTNERS.length ? 'true' : undefined}>
                {partner.className === 'huffines' ? (
                  <div className="huffines-partner-logo">
                    <img
                      src={partner.src}
                      alt={i >= PARTNERS.length ? '' : partner.name}
                      loading="lazy"
                      decoding="async"
                      width="200"
                      height="84"
                    />
                    <span aria-hidden="true">
                      HUFFINES
                      <small>communities</small>
                    </span>
                  </div>
                ) : (
                  <img
                    src={partner.src}
                    alt={i >= PARTNERS.length ? '' : partner.name}
                    className={`wbxh-marquee__logo--${partner.className}`}
                    loading="lazy"
                    decoding="async"
                    width="200"
                    height="72"
                  />
                )}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

export function CoreServices() {
  return (
    <section className="wbxh wbxh-services" aria-labelledby="wbxh-services-title">
      <div className="wbxh-wrap">
        <div className="wbxh-head">
          <span className="wbxh-ornament" aria-hidden="true">
            <Icon name="globe" />
          </span>
          <h2 id="wbxh-services-title">
            Our Core <strong>Services</strong>
          </h2>
        </div>
        <div className="wbxh-grid">
          {SERVICES.map((s) => (
            <article key={s.title} className="wbxh-card">
              <a className="wbxh-card__img" href={s.href} tabIndex={-1} aria-hidden="true">
                <img src={s.img} alt="" loading="lazy" />
              </a>
              <span className="wbxh-card__icon">
                <Icon name={s.icon} />
              </span>
              <div className="wbxh-card__body">
                <h3>
                  <a href={s.href}>{s.title}</a>
                </h3>
                <p>{s.text}</p>
                <a className="wbxh-more" href={s.href}>
                  Learn More <span aria-hidden="true">⟶</span>
                </a>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

export function ValueProps() {
  return (
    <section className="wbxh wbxh-values" aria-labelledby="wbxh-values-title">
      <div className="wbxh-wrap wbxh-values__inner">
        <div className="wbxh-values__text">
          <span className="wbxh-kicker wbxh-kicker--light">Why WorldBridgeXpress</span>
          <h2 id="wbxh-values-title">Unique Value Propositions</h2>
          <ul className="wbxh-values__list">
            {VALUES.map((v) => (
              <li key={v.title}>
                <span className="wbxh-values__icon">
                  <Icon name={v.icon} />
                </span>
                <div>
                  <h3>{v.title}</h3>
                  <p>{v.text}</p>
                </div>
              </li>
            ))}
          </ul>
          <a className="wbxh-btn" href="/contact">
            Get a Free Shipping Quote
          </a>
        </div>
        <div className="wbxh-values__media">
          <img src="/uploads/2026/02/h1-10.webp" alt="WorldBridgeXpress distribution centre with trucks at the loading bays" loading="lazy" />
          <div className="wbxh-values__badge">
            <strong>24/7</strong>
            <span>Live tracking &amp; support</span>
          </div>
        </div>
      </div>
    </section>
  );
}
