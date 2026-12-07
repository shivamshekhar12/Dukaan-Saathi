import React, { useMemo, useState } from 'react';
import { Calculator, HelpCircle, Landmark } from 'lucide-react';
import { Badge } from '../../components/Badge.jsx';
import { Button } from '../../components/Button.jsx';
import { Card } from '../../components/Card.jsx';
import { FormField } from '../../components/FormField.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import { SubPageHeader } from '../../components/SubPageHeader.jsx';

export function BusinessToolsView({ onBack }) {
  const [activeTab, setActiveTab] = useState('calculators'); // 'calculators' | 'help' | 'loans'

  // GST Calculator state
  const [gstAmount, setGstAmount] = useState('1000');
  const [gstRate, setGstRate] = useState(18);
  const [gstMode, setGstMode] = useState('exclusive'); // 'exclusive' | 'inclusive'

  // Interest & EMI Calculator state
  const [principal, setPrincipal] = useState('50000');
  const [annualRate, setAnnualRate] = useState('12');
  const [months, setMonths] = useState('12');

  const gstCalc = useMemo(() => {
    const amt = Math.max(0, Number(gstAmount) || 0);
    const rate = Number(gstRate) || 0;
    if (gstMode === 'exclusive') {
      const gst = (amt * rate) / 100;
      return { base: amt, gst, total: amt + gst };
    }
    const base = amt / (1 + rate / 100);
    return { base, gst: amt - base, total: amt };
  }, [gstAmount, gstRate, gstMode]);

  const financeCalc = useMemo(() => {
    const p = Math.max(0, Number(principal) || 0);
    const r = Math.max(0, Number(annualRate) || 0);
    const n = Math.max(1, Math.round(Number(months) || 1));
    const simpleInterest = (p * r * (n / 12)) / 100;
    const monthlyRate = r / 12 / 100;
    const emi =
      monthlyRate === 0
        ? p / n
        : (p * monthlyRate * Math.pow(1 + monthlyRate, n)) / (Math.pow(1 + monthlyRate, n) - 1);
    return { simpleInterest, totalSimple: p + simpleInterest, emi, totalEmi: emi * n };
  }, [principal, annualRate, months]);

  return (
    <section className="ds-stack" aria-label="Business Tools and Help">
      {onBack && (
        <SubPageHeader
          title="Business Tools & Help"
          subtitle="GST calculator, EMI calculator, aur Dukaan Saathi FAQ"
          onBack={onBack}
        />
      )}
      <Card
        title={
          <span className="ds-actions">
            <Calculator size={20} color="var(--ds-primary)" aria-hidden="true" />
            <span>Business Tools &amp; Help</span>
          </span>
        }
        actions={
          <div className="ds-actions">
            <Button variant={activeTab === 'calculators' ? 'primary' : 'secondary'} size="sm" onClick={() => setActiveTab('calculators')}>
              Calculators
            </Button>
            <Button variant={activeTab === 'help' ? 'primary' : 'secondary'} size="sm" onClick={() => setActiveTab('help')}>
              <HelpCircle size={14} /> <span>Help &amp; FAQ</span>
            </Button>
            <Button variant={activeTab === 'loans' ? 'primary' : 'secondary'} size="sm" onClick={() => setActiveTab('loans')}>
              <Landmark size={14} /> <span>Business Loans</span>
            </Button>
          </div>
        }
      >
        {activeTab === 'calculators' && (
          <div className="ds-grid-2">
            <Card tone="subtle" title="GST Calculator">
              <div className="ds-stack ds-stack--sm">
                <FormField id="tool-gst-amt" label="Amount (₹)">
                  <input id="tool-gst-amt" type="number" className="ds-input" value={gstAmount} onChange={(e) => setGstAmount(e.target.value)} />
                </FormField>
                <div className="ds-grid-2">
                  <FormField id="tool-gst-rate" label="GST Rate (%)">
                    <input
                      id="tool-gst-rate"
                      type="number"
                      min="0"
                      max="100"
                      step="0.5"
                      className="ds-input"
                      value={gstRate}
                      onChange={(e) => setGstRate(Math.min(100, Math.max(0, Number(e.target.value) || 0)))}
                    />
                  </FormField>
                  <FormField id="tool-gst-mode" label="Mode">
                    <select id="tool-gst-mode" className="ds-select" value={gstMode} onChange={(e) => setGstMode(e.target.value)}>
                      <option value="exclusive">+ Add GST</option>
                      <option value="inclusive">Extract GST</option>
                    </select>
                  </FormField>
                </div>
                <div className="ds-kpi">
                  <div>Base Price: <strong>₹{gstCalc.base.toFixed(2)}</strong></div>
                  <div>GST ({gstRate}%): <strong>₹{gstCalc.gst.toFixed(2)}</strong></div>
                  <div>Final Total: <strong>₹{gstCalc.total.toFixed(2)}</strong></div>
                </div>
              </div>
            </Card>

            <Card tone="subtle" title="Simple Interest & EMI Calculator">
              <div className="ds-stack ds-stack--sm">
                <FormField id="tool-prin" label="Principal Amount (₹)">
                  <input id="tool-prin" type="number" className="ds-input" value={principal} onChange={(e) => setPrincipal(e.target.value)} />
                </FormField>
                <div className="ds-grid-2">
                  <FormField id="tool-rate" label="Annual Rate (%)">
                    <input id="tool-rate" type="number" step="0.1" className="ds-input" value={annualRate} onChange={(e) => setAnnualRate(e.target.value)} />
                  </FormField>
                  <FormField id="tool-mon" label="Tenure (Months)">
                    <input id="tool-mon" type="number" min="1" className="ds-input" value={months} onChange={(e) => setMonths(e.target.value)} />
                  </FormField>
                </div>
                <div className="ds-kpi">
                  <div>Monthly EMI: <strong>₹{financeCalc.emi.toFixed(2)}/mo</strong></div>
                  <div>Simple Interest: <strong>₹{financeCalc.simpleInterest.toFixed(2)}</strong></div>
                  <div>Total Payable (Simple): <strong>₹{financeCalc.totalSimple.toFixed(2)}</strong></div>
                </div>
              </div>
            </Card>
          </div>
        )}

        {activeTab === 'help' && (
          <div className="ds-stack">
            <StateBanner
              kind="info"
              title="Voice Assistant Commands (Hindi, Hinglish & English)"
              message='Try saying: "Ramesh ko 500 rupaye udhaar diya", "Ramesh ne 300 rupaye wapas diye", "Aaj 2000 ki cash sale hui", "10 packet Maggi stock mein add karo", or "Cash in hand kitna hai?"'
            />
            <div className="ds-stack ds-stack--sm">
              <strong>Frequently Asked Questions</strong>
              <p className="ds-muted" style={{ margin: 0 }}>
                <strong>1. Are edited or deleted entries safely audited?</strong> Yes. Financial entries use linked reversal + replacement entries so history is never silently erased.
              </p>
              <p className="ds-muted" style={{ margin: 0 }}>
                <strong>2. Does Cashbook mix UPI and Udhaar?</strong> No. Cashbook strictly counts physical cash movements (Cash sales, Cash repayments, Cash expenses, Galla entries).
              </p>
              <p className="ds-muted" style={{ margin: 0 }}>
                <strong>3. How do backups work?</strong> Open Settings → Data Backup &amp; Recycle Bin to download a JSON backup or restore archived customers, suppliers, products, and staff.
              </p>
            </div>
          </div>
        )}

        {activeTab === 'loans' && (
          <Card tone="subtle">
            <div className="ds-stack ds-stack--sm">
              <div className="ds-actions">
                <strong>Business Loan Information</strong>
                <Badge tone="neutral">Future Module · Inactive</Badge>
              </div>
              <StateBanner
                kind="warning"
                message="No RBI-registered lending partner is currently integrated with this build. Dukaan Saathi never displays fabricated loan offers or simulated loan applications. Official partner terms, APR, and eligibility will appear here only after a verified lender API is connected."
              />
            </div>
          </Card>
        )}
      </Card>
    </section>
  );
}
