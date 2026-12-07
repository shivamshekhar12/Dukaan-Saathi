import React from 'react';

export function DukaanSaathiLogo({ size = 48 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <rect width="48" height="48" rx="12" fill="#145338" />
      <rect x="11" y="10" width="26" height="28" rx="4" fill="#FFFFFF" fillOpacity="0.16" />
      <path
        d="M15 13.5C15 12.1193 16.1193 11 17.5 11H33V35H17.5C16.1193 35 15 33.8807 15 32.5V13.5Z"
        fill="#FFFFFF"
      />
      <path
        d="M15 32.5C15 31.1193 16.1193 30 17.5 30H33V35H17.5C16.1193 35 15 33.8807 15 32.5Z"
        fill="#DCFCE7"
      />
      <path
        d="M20.5 17H28.5M20.5 20.5H28.5M22.5 17C24.433 17 26 18.567 26 20.5C26 22.433 24.433 24 22.5 24H20.5L26.5 28"
        stroke="#145338"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function AuthLayout({ children }) {
  return (
    <div className="ds-auth-shell">
      <div className="ds-auth-wrapper">
        <header className="ds-auth-brand">
          <DukaanSaathiLogo size={52} />
          <div className="ds-auth-brand-text">
            <h1 className="ds-brand-title">Dukaan Saathi</h1>
            <p className="ds-brand-subtitle">Digital Bahi-Khata</p>
          </div>
        </header>

        <main id="main-content" className="ds-auth-card" aria-label="Dukaan Saathi Sign In">
          {children}
        </main>
      </div>
    </div>
  );
}
