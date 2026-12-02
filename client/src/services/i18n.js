const DICTIONARIES = {
  en: {
    nav_speak: 'Speak',
    nav_dashboard: 'Dashboard',
    nav_khata: 'Khata',
    nav_settings: 'Settings',
    customers_title: 'Customers',
    add_customer: 'Add Customer',
    you_gave: 'You Gave',
    you_got: 'You Got',
    outstanding: 'Outstanding',
    cash_in_hand: 'Cash in Hand',
    sales: 'Sales',
    purchases: 'Purchases',
    expenses: 'Expenses',
    payments: 'Payments',
    stock: 'Stock',
    suppliers: 'Suppliers',
    collections: 'Collections',
    reports: 'Reports',
    staff: 'Staff',
    tools_help: 'Tools & Help',
    sign_out: 'Sign Out',
  },
  hi: {
    nav_speak: 'बोलें',
    nav_dashboard: 'डैशबोर्ड',
    nav_khata: 'खाता',
    nav_settings: 'सेटिंग्स',
    customers_title: 'ग्राहक (Customers)',
    add_customer: 'नया ग्राहक जोड़ें',
    you_gave: 'आपने दिए (उधार)',
    you_got: 'आपको मिले (जमा)',
    outstanding: 'बाकी राशि',
    cash_in_hand: 'गल्ले में नकद (Cash in Hand)',
    sales: 'बिक्री (Sales)',
    purchases: 'खरीद (Purchases)',
    expenses: 'खर्च (Expenses)',
    payments: 'भुगतान (Payments)',
    stock: 'स्टॉक (Stock)',
    suppliers: 'सप्लायर',
    collections: 'वसूली (Collections)',
    reports: 'रिपोर्ट्स',
    staff: 'स्टाफ',
    tools_help: 'बिज़नेस टूल्स और मदद',
    sign_out: 'साइन आउट',
  },
  hinglish: {
    nav_speak: 'Bolo',
    nav_dashboard: 'Dashboard',
    nav_khata: 'Khata',
    nav_settings: 'Setting',
    customers_title: 'Customers (Grahak)',
    add_customer: 'Naya Customer Jodo',
    you_gave: 'Aapne Diye (Udhaar)',
    you_got: 'Aapko Mile (Jama)',
    outstanding: 'Baaki Amount',
    cash_in_hand: 'Cash in Hand (Galla)',
    sales: 'Bikri (Sales)',
    purchases: 'Kharid (Purchases)',
    expenses: 'Kharcha (Expenses)',
    payments: 'Payments',
    stock: 'Stock',
    suppliers: 'Suppliers',
    collections: 'Vasooli (Collections)',
    reports: 'Reports',
    staff: 'Staff',
    tools_help: 'Business Tools & Help',
    sign_out: 'Sign Out',
  },
};

export const FUTURE_REGIONAL_LANGUAGES = [
  { code: 'bn', label: 'Bengali (বাংলা)', status: 'planned' },
  { code: 'gu', label: 'Gujarati (ગુજરાતી)', status: 'planned' },
  { code: 'mr', label: 'Marathi (मराठी)', status: 'planned' },
  { code: 'pa', label: 'Punjabi (ਪੰਜਾਬੀ)', status: 'planned' },
  { code: 'ta', label: 'Tamil (தமிழ்)', status: 'planned' },
  { code: 'te', label: 'Telugu (తెలుగు)', status: 'planned' },
  { code: 'kn', label: 'Kannada (ಕನ್ನಡ)', status: 'planned' },
  { code: 'ml', label: 'Malayalam (മലയാളം)', status: 'planned' },
  { code: 'or', label: 'Odia (ଓଡ଼ିଆ)', status: 'planned' },
  { code: 'as', label: 'Assamese (অসমীয়া)', status: 'planned' },
];

export function t(key, language = 'hinglish') {
  const lang = DICTIONARIES[language] ? language : 'en';
  return DICTIONARIES[lang][key] || DICTIONARIES.en[key] || key;
}

export function formatInrFromPaise(paise, { includeSymbol = true } = {}) {
  const num = Number(paise || 0) / 100;
  const formatted = num.toLocaleString('en-IN', {
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return includeSymbol ? `₹${formatted}` : formatted;
}
