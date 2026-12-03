import './securityServices.css';

const PHOTO_NOTE = 'Illustrative stock photography from Pexels. The people pictured are not affiliated with First Responder Protective Services.';

function Mark() {
  return (
    <span className="security-mark" aria-hidden="true">
      <svg viewBox="0 0 32 36" fill="none">
        <path d="M16 2 29 7v9c0 8-5.3 14.2-13 18C8.3 30.2 3 24 3 16V7l13-5Z" fill="currentColor" />
        <path d="M10 12c2-3 8-3 11 0 2 2 1 4-2 5l-5 2c-2 1-2 3 0 4 2 1 5 1 7-1" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" />
      </svg>
      <span />
    </span>
  );
}

function Photo({ src, alt, className = '' }) {
  return <img className={`security-photo ${className}`} src={src} alt={alt} loading="lazy" decoding="async" />;
}

export default function SecurityServices() {
  return (
    <div className="security-page">
      <section className="security-hero" aria-labelledby="security-hero-title">
        <div className="security-container security-hero__grid">
          <div className="security-hero__visual">
            <Photo
              src="/uploads/2026/03/security-patrol.jpg"
              alt="Uniformed police officers on patrol along a city street"
              className="security-hero__image security-hero__image--main"
            />
            <Photo
              src="/uploads/2026/03/security-officer-duty.jpg"
              alt="A uniformed police officer standing on duty"
              className="security-hero__image security-hero__image--inset"
            />
            <div className="security-client-badge">
              <strong>Over 1000 Clients</strong>
              <span>Served Across Texas And The U.S.</span>
            </div>
          </div>
          <div className="security-hero__copy">
            <Mark />
            <p className="security-eyebrow">We Provide commissioned,</p>
            <h1 id="security-hero-title">
              Active-Duty Police <strong>Officers</strong> For Your Private Security Needs.
            </h1>
            <p className="security-lede">
              First Responder Protective Services (FRPS) is a Texas-founded security firm led by law enforcement and firefighting professionals, delivering reliable protection services for businesses and communities.
            </p>
            <a className="security-button" href="/contact">
              Learn More <span aria-hidden="true">⟶</span>
            </a>
          </div>
        </div>
      </section>

      <section className="security-founded" aria-labelledby="security-founded-title">
        <div className="security-container security-founded__grid">
          <div className="security-founded__copy">
            <Mark />
            <h2 id="security-founded-title">FRPS Founded In 2019</h2>
            <p>
              First Responder Protective Services (FRPS) was founded by a team of experienced law enforcement executives to provide highly trained, commissioned off-duty police officers in Dallas and throughout Texas for private security needs. Over the years, FRPS has grown into a national security services provider, delivering professional solutions including off-duty police security, armed and unarmed security officers, high-value cargo escorts, and mobile surveillance platforms.
            </p>
            <p>
              Our team manages every aspect of the security process—from recruiting and vetting qualified officers to scheduling, supervision, insurance coverage, and federal contractor compliance. FRPS carries comprehensive insurance coverage to protect our clients and their operations.
            </p>
            <p>
              Whether you need off-duty police officers, event security, construction site protection, or high-value cargo escort services, our team handles all operational details. Simply tell us when and where security services are needed, and FRPS will coordinate the rest.
            </p>
            <p>
              We are a fully licensed and insured company that prides ourselves in providing the highest level of protection and service to our clients. All of our officers are covered under our $1,000,000 workers compensation policy and we carry a $1,000,000 general liability policy to reduce your liability.
            </p>
            <div className="security-contact">
              <a className="security-button" href="/contact">Contact Us Today</a>
              <span className="security-contact__phone" aria-hidden="true">☎</span>
              <span>
                <span className="security-contact__label">Call for help</span>
                <a href="tel:+18007573301">(800) 757-3301</a>
              </span>
            </div>
          </div>
          <div className="security-founded__visual">
            <Photo
              src="/uploads/2026/03/security-officers.jpg"
              alt="Uniformed police officers standing together outdoors"
              className="security-founded__image"
            />
            <aside className="security-about-card">
              <span className="security-about-card__seal" aria-hidden="true">
                <svg viewBox="0 0 48 48" fill="none">
                  <path d="M24 3 42 10v12c0 11-7.3 19.5-18 24C13.3 41.5 6 33 6 22V10l18-7Z" fill="currentColor" />
                  <path d="m15 24 6 6 13-14" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
              <span>
                <strong>About Us</strong>
                <span>Our founders have over 40 years of experience in protecting critical infrastructure, combating transnational criminal organizations, mitigating risks, and providing the highest level of safety and security to corporations and communities.</span>
              </span>
            </aside>
          </div>
        </div>
      </section>

      <section className="security-service-area" aria-label="Private security services">
        <div className="security-container security-service-area__grid">
          <article className="security-feature">
            <div className="security-feature__copy">
              <Mark />
              <h2>Where Public Service <strong>Meets Private Security</strong></h2>
              <p>
                Secure your most valuable assets by hiring our off-duty police officers for your security and traffic control needs. A Police Officer&apos;s presence is a visible deterrent to crime. All of our Police Officers are active &quot;full-time&quot;, commissioned Police Officers and have full authority to enforce state and local laws. Because of this, they provide much more than just security for your company. Our police officers provide an immediate response to address threats and criminal activity.
              </p>
            </div>
            <Photo
              src="/uploads/2026/03/security-officer-portrait.jpg"
              alt="A real uniformed police officer standing outdoors"
              className="security-feature__image"
            />
          </article>
          <article className="security-feature security-feature--reverse">
            <Photo
              src="/uploads/2026/03/security-patrol.jpg"
              alt="A team of uniformed officers serving their community"
              className="security-feature__image"
            />
            <div className="security-feature__copy">
              <Mark />
              <h2>State-Certified <strong>Police Officers You Can Trust</strong></h2>
              <p>
                First Responder Protective Services uses off-duty police officers to provide armed security across the United States. All our off duty police officers are highly trained, state-certified police officers who are actively employed by local, county, and state law enforcement agencies.
              </p>
            </div>
          </article>
          <p className="security-photo-note">{PHOTO_NOTE}</p>
        </div>
      </section>
    </div>
  );
}
