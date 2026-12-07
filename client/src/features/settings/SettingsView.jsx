import React, { useCallback, useEffect, useState } from 'react';
import {
  BellRing,
  Building2,
  Download,
  Globe,
  HelpCircle,
  Info,
  Lock,
  LogOut,
  Pencil,
  RotateCcw,
  Sparkles,
  Store,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';
import { Badge } from '../../components/Badge.jsx';
import { Button } from '../../components/Button.jsx';
import { Card } from '../../components/Card.jsx';
import { FormField } from '../../components/FormField.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import { authService } from '../../services/authService.js';
import {
  disableAppLockPin,
  exportBusinessBackup,
  importBusinessBackup,
  loadBusinessData,
  permanentlyDeleteFromRecycleBin,
  restoreFromRecycleBin,
  setAppLockPin,
} from '../../services/businessStore.js';
import { formatPaiseToRupees } from '../../services/commandService.js';
import { formatIstDateTime } from '../../services/dateTimeUtils.js';
import {
  getSessionGeminiKey,
  isBrowserGeminiConfigured,
  setSessionGeminiKey,
} from '../../services/geminiKeyStorage.js';
import { FUTURE_REGIONAL_LANGUAGES } from '../../services/i18n.js';
import { updateSpeechSettings } from '../../services/speechService.js';
import { transactionService } from '../../services/transactionService.js';
import { upgradeService } from '../../services/upgradeService.js';
import { downloadBlob } from '../../utils/exportUtils.js';

export function SettingsView({
  user,
  store,
  health,
  speechStatus,
  onStatusUpdated,
  onProfileUpdated,
  onOpenBusinessSwitcher,
  onOpenTools,
  onDataChanged,
  onLogout,
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [savedMsg, setSavedMsg] = useState('');
  const [geminiKeyInput, setGeminiKeyInput] = useState(() => getSessionGeminiKey());
  const [geminiConnected, setGeminiConnected] = useState(() => isBrowserGeminiConfigured());
  const [geminiMsg, setGeminiMsg] = useState('');

  const [editingProfile, setEditingProfile] = useState(false);
  const [profileName, setProfileName] = useState(user?.name || '');
  const [shopName, setShopName] = useState(store?.name || '');
  const [profilePhone, setProfilePhone] = useState(user?.phone || '');
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileError, setProfileError] = useState('');
  const [profileSavedMsg, setProfileSavedMsg] = useState('');

  const [confirmingLogout, setConfirmingLogout] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  // Security & Data / Backup / Recycle Bin state
  const [bizData, setBizData] = useState(null);
  const [archivedCustomers, setArchivedCustomers] = useState([]);
  const [pinInput, setPinInput] = useState('');
  const [secMsg, setSecMsg] = useState('');
  const [secErr, setSecErr] = useState('');
  const [dataMsg, setDataMsg] = useState('');
  const [dataErr, setDataErr] = useState('');
  const [confirmPermItem, setConfirmPermItem] = useState(null);

  // Automatic Udhaar Reminders state
  const [reminderEnabled, setReminderEnabled] = useState(false);
  const [reminderIntervalDays, setReminderIntervalDays] = useState('3');
  const [reminderChannel, setReminderChannel] = useState('sms');
  const [messagingStatus, setMessagingStatus] = useState(null);
  const [reminderLogs, setReminderLogs] = useState([]);
  const [reminderSaving, setReminderSaving] = useState(false);
  const [reminderRunning, setReminderRunning] = useState(false);
  const [reminderMsg, setReminderMsg] = useState('');
  const [reminderErr, setReminderErr] = useState('');

  const loadSettingsExtras = useCallback(async () => {
    try {
      const [b, custRes, remSettingsRes, remLogsRes] = await Promise.all([
        loadBusinessData(user?.id, store?.id),
        transactionService.listCustomers({ includeArchived: true, limit: 100 }).catch(() => ({ customers: [] })),
        upgradeService.getReminderSettings({ uid: user?.id, storeId: store?.id }).catch(() => null),
        upgradeService.getReminderLogs({ uid: user?.id, storeId: store?.id }).catch(() => ({ logs: [] })),
      ]);
      setBizData(b);
      setArchivedCustomers((custRes?.customers || []).filter((c) => Boolean(c.archivedAt)));
      if (remSettingsRes?.settings) {
        setReminderEnabled(Boolean(remSettingsRes.settings.enabled));
        setReminderIntervalDays(String(remSettingsRes.settings.intervalDays || 3));
        setReminderChannel(remSettingsRes.settings.channel || 'sms');
      }
      if (remSettingsRes?.messaging) {
        setMessagingStatus(remSettingsRes.messaging);
      }
      setReminderLogs(remLogsRes?.logs || []);
    } catch {
      // Ignore background extras load failure
    }
  }, [user?.id, store?.id]);

  useEffect(() => {
    loadSettingsExtras();
  }, [loadSettingsExtras]);

  async function handleUpdate(nextValues) {
    if (saving || !speechStatus) return;
    setSaving(true);
    setError('');
    setSavedMsg('');
    try {
      const res = await updateSpeechSettings(nextValues);
      onStatusUpdated({
        ...speechStatus,
        voiceEnabled: res.settings.voiceEnabled,
        language: res.settings.language,
      });
      setSavedMsg('Language and voice settings saved.');
    } catch (err) {
      setError(err?.message || 'Failed to update settings');
    } finally {
      setSaving(false);
    }
  }

  const thresholdPaise = speechStatus?.largeAmountThresholdPaise ?? 1_000_000;

  return (
    <section className="ds-stack" aria-label="Store and Voice Settings">
      <Card
        title={
          <span className="ds-actions">
            <Globe size={18} aria-hidden="true" />
            <span>Language &amp; Voice Preferences</span>
          </span>
        }
        subtitle="Select your preferred assistant language and spoken read-back behavior."
        actions={
          speechStatus ? (
            <Badge tone={speechStatus.configured ? 'success' : 'warning'}>
              {speechStatus.configured ? 'TTS Ready' : 'TTS Not Configured'}
            </Badge>
          ) : null
        }
      >
        {!speechStatus ? (
          <StateBanner kind="loading" message="Loading voice and language settings..." />
        ) : (
          <div className="ds-stack">
            {!speechStatus.configured && (
              <StateBanner
                kind="warning"
                title="Voice read-back unavailable"
                message="Text-to-speech credentials are not configured. Typed and voice-to-text transactions continue normally."
              />
            )}

            <FormField
              id="settings-language"
              label="Preferred Language"
              hint="Used for voice capture hints and spoken confirmation read-back."
            >
              <select
                id="settings-language"
                className="ds-select"
                value={speechStatus.language}
                disabled={saving}
                onChange={(e) => handleUpdate({ language: e.target.value })}
              >
                <option value="en">English</option>
                <option value="hi">Hindi (हिन्दी)</option>
                <option value="hinglish">Hinglish</option>
              </select>
            </FormField>

            <div className="ds-row">
              <div className="ds-actions">
                <Volume2 size={18} color="var(--ds-primary)" aria-hidden="true" />
                <div>
                  <div className="ds-field-label">Text-to-Speech Read-Back</div>
                  <p className="ds-muted" style={{ margin: 0 }}>
                    {speechStatus.voiceEnabled
                      ? 'Spoken confirmation and query read-back enabled.'
                      : 'Voice output is muted.'}
                  </p>
                </div>
              </div>
              <Button
                variant={speechStatus.voiceEnabled ? 'secondary' : 'primary'}
                loading={saving}
                onClick={() => handleUpdate({ voiceEnabled: !speechStatus.voiceEnabled })}
              >
                {speechStatus.voiceEnabled ? 'Disable Voice' : 'Enable Voice'}
              </Button>
            </div>

            {savedMsg && <StateBanner kind="success" message={savedMsg} />}
            {error && <StateBanner kind="error" message={error} />}
          </div>
        )}
      </Card>

      <Card
        title={
          <span className="ds-actions">
            <Sparkles size={18} color="var(--ds-primary)" aria-hidden="true" />
            <span>AI Multilingual Engine (Gemini API)</span>
          </span>
        }
        subtitle="Connect your Gemini API key (stored in browser session only) to understand all Indian regional & global languages."
        actions={
          <Badge tone={geminiConnected ? 'success' : 'neutral'}>
            {geminiConnected ? 'Gemini Connected' : 'Offline NLU Mode'}
          </Badge>
        }
      >
        <form
          className="ds-stack ds-stack--sm"
          onSubmit={(e) => {
            e.preventDefault();
            setSessionGeminiKey(geminiKeyInput);
            const active = isBrowserGeminiConfigured();
            setGeminiConnected(active);
            setGeminiMsg(
              active
                ? 'Gemini multilingual intelligence enabled for this browser session.'
                : 'Gemini key cleared. Using offline multilingual NLU.'
            );
          }}
        >
          <FormField
            id="settings-gemini-key"
            label="Gemini API Key (Session Only)"
            hint="Enables Marathi, Gujarati, Tamil, Telugu, Bengali, Kannada, Malayalam, Punjabi, Urdu, Spanish, French, Arabic & more."
          >
            <input
              id="settings-gemini-key"
              type="password"
              className="ds-input"
              value={geminiKeyInput}
              onChange={(e) => setGeminiKeyInput(e.target.value)}
              placeholder="Paste Gemini API key (never saved to disk)"
              autoComplete="off"
            />
          </FormField>
          <div className="ds-actions">
            <Button type="submit" variant="primary" size="sm">
              Save Key
            </Button>
            {geminiConnected && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setGeminiKeyInput('');
                  setSessionGeminiKey('');
                  setGeminiConnected(false);
                  setGeminiMsg('Gemini key cleared from this session.');
                }}
              >
                Clear Key
              </Button>
            )}
          </div>
          {geminiMsg && <StateBanner kind="success" message={geminiMsg} />}
        </form>
      </Card>

      <Card
        title={
          <span className="ds-actions">
            <Store size={18} aria-hidden="true" />
            <span>Account &amp; Shop Profile</span>
          </span>
        }
        subtitle="Manage your personal name, shop name, and contact details."
        actions={
          !editingProfile && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setProfileName(user?.name || '');
                setShopName(store?.name || '');
                setProfilePhone(user?.phone || '');
                setProfileError('');
                setProfileSavedMsg('');
                setEditingProfile(true);
              }}
            >
              <Pencil size={14} aria-hidden="true" />
              <span>Edit Profile</span>
            </Button>
          )
        }
      >
        {editingProfile ? (
          <form
            className="ds-stack ds-stack--sm"
            onSubmit={async (e) => {
              e.preventDefault();
              if (profileSaving) return;
              setProfileError('');
              setProfileSavedMsg('');

              const cleanName = profileName.trim();
              const cleanShop = shopName.trim();
              const cleanPhone = profilePhone.trim();
              if (!cleanName) {
                setProfileError('Full name is required.');
                return;
              }
              if (!cleanShop) {
                setProfileError('Shop / business name is required.');
                return;
              }
              if (cleanPhone && !/^\+?[\d\s-]{7,18}$/.test(cleanPhone)) {
                setProfileError('Enter a valid phone number (7–18 digits).');
                return;
              }

              setProfileSaving(true);
              try {
                const res = await authService.updateProfile({
                  name: cleanName,
                  shopName: cleanShop,
                  phone: cleanPhone,
                });
                onProfileUpdated?.(res);
                setEditingProfile(false);
                setProfileSavedMsg('Profile and shop details updated.');
              } catch (err) {
                setProfileError(err?.message || 'Failed to update profile.');
              } finally {
                setProfileSaving(false);
              }
            }}
          >
            <div className="ds-grid-2">
              <FormField id="profile-full-name" label="Full Name *">
                <input
                  id="profile-full-name"
                  type="text"
                  className="ds-input"
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  disabled={profileSaving}
                  required
                />
              </FormField>

              <FormField id="profile-shop-name" label="Shop / Business Name *">
                <input
                  id="profile-shop-name"
                  type="text"
                  className="ds-input"
                  value={shopName}
                  onChange={(e) => setShopName(e.target.value)}
                  disabled={profileSaving}
                  required
                />
              </FormField>
            </div>

            <div className="ds-grid-2">
              <FormField id="profile-phone" label="Phone Number (Optional)">
                <input
                  id="profile-phone"
                  type="tel"
                  className="ds-input"
                  value={profilePhone}
                  onChange={(e) => setProfilePhone(e.target.value)}
                  placeholder="e.g. 9876543210"
                  disabled={profileSaving}
                />
              </FormField>

              <FormField
                id="profile-email"
                label="Email Address"
                hint="Authentication identifier (read-only)."
              >
                <input
                  id="profile-email"
                  type="email"
                  className="ds-input"
                  value={user?.email || ''}
                  disabled
                  readOnly
                />
              </FormField>
            </div>

            {profileError && <StateBanner kind="error" message={profileError} />}

            <div className="ds-actions">
              <Button type="submit" variant="primary" size="sm" loading={profileSaving}>
                {profileSaving ? 'Saving...' : 'Save'}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setEditingProfile(false);
                  setProfileError('');
                }}
                disabled={profileSaving}
              >
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <div className="ds-stack ds-stack--sm">
            {profileSavedMsg && <StateBanner kind="success" message={profileSavedMsg} />}
            <dl className="ds-dl">
              <dt>Full Name</dt>
              <dd>{user?.name || '—'}</dd>

              <dt>Shop Name</dt>
              <dd>{store?.name || '—'}</dd>

              <dt>Phone</dt>
              <dd>{user?.phone || 'Not added'}</dd>

              <dt>Email</dt>
              <dd>{user?.email || '—'}</dd>

              <dt>Role</dt>
              <dd>{store?.role || '—'}</dd>

              <dt>Large Amount Guard</dt>
              <dd className="ds-amount">
                Extra verification required at or above {formatPaiseToRupees(thresholdPaise)}
              </dd>
            </dl>
          </div>
        )}
      </Card>

      <Card
        title={
          <span className="ds-actions">
            <BellRing size={18} color="var(--ds-primary)" aria-hidden="true" />
            <span>Automatic Udhaar Reminders</span>
          </span>
        }
        subtitle="Automatically remind customers about baaki Udhaar after configured days. Full jama hote hi reminder band ho jayega."
        actions={
          <Badge tone={reminderEnabled ? 'success' : 'neutral'}>
            {reminderEnabled ? 'ON' : 'OFF'}
          </Badge>
        }
      >
        <div className="ds-stack ds-stack--sm">
          {messagingStatus && !messagingStatus.configured && (
            <StateBanner
              kind="warning"
              title="SMS / WhatsApp Provider Not Configured"
              message="Twilio SMS/WhatsApp credentials (.env mein TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_SMS_FROM) set karne par hi real auto-SMS jayega. Tab tak manual WhatsApp/SMS Vasooli page se bhej sakte hain."
            />
          )}

          <div className="ds-row">
            <div>
              <div className="ds-field-label">Auto Udhaar Reminder</div>
              <p className="ds-muted" style={{ margin: 0 }}>
                {reminderEnabled
                  ? `Har ${reminderIntervalDays || 3} din mein baaki udhaar par automatic yaad dilana chalu hai.`
                  : 'Automatic udhaar reminder abhi band hai.'}
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant={reminderEnabled ? 'secondary' : 'primary'}
              disabled={reminderSaving}
              onClick={async () => {
                setReminderSaving(true);
                setReminderErr('');
                setReminderMsg('');
                try {
                  const next = !reminderEnabled;
                  const res = await upgradeService.updateReminderSettings({
                    uid: user?.id,
                    storeId: store?.id,
                    enabled: next,
                    intervalDays: Math.min(90, Math.max(1, Number(reminderIntervalDays) || 3)),
                    channel: reminderChannel,
                  });
                  setReminderEnabled(Boolean(res?.settings?.enabled ?? next));
                  setReminderMsg(next ? 'Auto Udhaar Reminder ON ho gaya.' : 'Auto Udhaar Reminder OFF ho gaya.');
                } catch (err) {
                  setReminderErr(err?.message || 'Unable to update reminder toggle');
                } finally {
                  setReminderSaving(false);
                }
              }}
            >
              {reminderEnabled ? 'Turn OFF' : 'Turn ON'}
            </Button>
          </div>

          <form
            className="ds-grid-2"
            onSubmit={async (e) => {
              e.preventDefault();
              setReminderSaving(true);
              setReminderErr('');
              setReminderMsg('');
              try {
                const days = Math.min(90, Math.max(1, Math.round(Number(reminderIntervalDays) || 3)));
                setReminderIntervalDays(String(days));
                const res = await upgradeService.updateReminderSettings({
                  uid: user?.id,
                  storeId: store?.id,
                  enabled: reminderEnabled,
                  intervalDays: days,
                  channel: reminderChannel,
                });
                if (res?.settings) {
                  setReminderIntervalDays(String(res.settings.intervalDays || 3));
                }
                setReminderMsg(`Reminder period (${days} days) aur channel save ho gaya.`);
              } catch (err) {
                setReminderErr(err?.message || 'Reminder settings save nahi ho sakin');
              } finally {
                setReminderSaving(false);
              }
            }}
          >
            <FormField id="reminder-interval-days" label="Reminder Period (Days, Default 3)">
              <input
                id="reminder-interval-days"
                type="number"
                min="1"
                max="90"
                className="ds-input"
                value={reminderIntervalDays}
                onChange={(e) => setReminderIntervalDays(e.target.value)}
              />
            </FormField>

            <FormField id="reminder-channel" label="Delivery Channel">
              <select
                id="reminder-channel"
                className="ds-select"
                value={reminderChannel}
                onChange={(e) => setReminderChannel(e.target.value)}
              >
                <option value="sms">SMS</option>
                <option value="whatsapp">WhatsApp</option>
              </select>
            </FormField>

            <div className="ds-actions" style={{ gridColumn: '1 / -1' }}>
              <Button type="submit" variant="primary" size="sm" loading={reminderSaving}>
                Save Reminder Settings
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                loading={reminderRunning}
                onClick={async () => {
                  setReminderRunning(true);
                  setReminderErr('');
                  setReminderMsg('');
                  try {
                    const res = await upgradeService.runReminders({ uid: user?.id, storeId: store?.id });
                    if (!res?.providerConfigured) {
                      setReminderErr(
                        'Messaging provider configured nahi hai — real SMS/WhatsApp nahi bheja gaya.'
                      );
                    } else {
                      setReminderMsg(
                        `Check complete: ${res.sentCount} reminders sent, ${res.skippedCount} skipped, ${res.failedCount} failed.`
                      );
                    }
                    await loadSettingsExtras();
                  } catch (err) {
                    setReminderErr(err?.message || 'Reminder run failed');
                  } finally {
                    setReminderRunning(false);
                  }
                }}
              >
                Check &amp; Send Due Reminders
              </Button>
            </div>
          </form>

          {reminderMsg && <StateBanner kind="success" message={reminderMsg} />}
          {reminderErr && <StateBanner kind="error" message={reminderErr} />}

          {reminderLogs.length > 0 && (
            <div className="ds-stack ds-stack--sm">
              <strong>Recent Reminder History</strong>
              {reminderLogs.slice(0, 5).map((log) => (
                <div key={log.id} className="ds-txn-row">
                  <div>
                    <div className="ds-txn-title">
                      {log.customerName} — {formatPaiseToRupees(log.duePaise)}
                    </div>
                    <div className="ds-muted">
                      {formatIstDateTime(log.sentAt)} • {log.channel?.toUpperCase()}
                      {log.cancelledAt ? ' • Cancelled (Paid in full)' : ''}
                    </div>
                  </div>
                  <Badge
                    tone={
                      log.cancelledAt
                        ? 'neutral'
                        : log.status === 'sent'
                        ? 'success'
                        : 'warning'
                    }
                  >
                    {log.cancelledAt ? 'Cancelled' : log.status}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </div>
      </Card>

      <Card
        title={
          <span className="ds-actions">
            <Info size={18} aria-hidden="true" />
            <span>Application Information</span>
          </span>
        }
      >
        <dl className="ds-dl">
          <dt>Application</dt>
          <dd>Dukaan Saathi — Digital Bahi-Khata</dd>

          <dt>Ledger Currency</dt>
          <dd>{store?.currency || 'INR'} (Integer Paise Precision)</dd>

          <dt>Timezone</dt>
          <dd>Asia/Kolkata (IST)</dd>

          <dt>Planned Regional UI</dt>
          <dd>{FUTURE_REGIONAL_LANGUAGES.slice(0, 5).map((l) => l.code.toUpperCase()).join(', ')} + more</dd>

          <dt>API Status</dt>
          <dd>{health?.message || 'Connected'}</dd>
        </dl>
      </Card>

      <Card
        title={
          <span className="ds-actions">
            <Building2 size={18} color="var(--ds-primary)" aria-hidden="true" />
            <span>Business &amp; Multi-Store</span>
          </span>
        }
        subtitle={`Active Store: ${store?.name || 'Default Store'}`}
      >
        <div className="ds-actions">
          {onOpenBusinessSwitcher && (
            <Button variant="secondary" size="sm" onClick={onOpenBusinessSwitcher}>
              <Building2 size={15} aria-hidden="true" />
              <span>Switch / Create Business</span>
            </Button>
          )}
          {onOpenTools && (
            <Button variant="secondary" size="sm" onClick={onOpenTools}>
              <HelpCircle size={15} aria-hidden="true" />
              <span>Help &amp; Business Calculators</span>
            </Button>
          )}
        </div>
      </Card>

      <Card
        title={
          <span className="ds-actions">
            <Lock size={18} color="var(--ds-primary)" aria-hidden="true" />
            <span>Security &amp; App Lock</span>
          </span>
        }
        subtitle="Protect store records with a 4–6 digit salted PIN lock (hashed with SHA-256, never stored in plaintext)."
        actions={
          <Badge tone={bizData?.appLock?.enabled ? 'success' : 'neutral'}>
            {bizData?.appLock?.enabled ? 'PIN Enabled' : 'Unlocked'}
          </Badge>
        }
      >
        <form
          className="ds-stack ds-stack--sm"
          onSubmit={async (e) => {
            e.preventDefault();
            setSecErr('');
            setSecMsg('');
            try {
              await setAppLockPin(user?.id, store?.id, pinInput);
              setPinInput('');
              setSecMsg('App Lock PIN enabled for this business.');
              await loadSettingsExtras();
            } catch (err) {
              setSecErr(err?.message || 'Could not save PIN');
            }
          }}
        >
          <div className="ds-toolbar">
            <div className="ds-toolbar-grow">
              <FormField id="settings-app-pin" label="Set / Update 4–6 Digit PIN">
                <input
                  id="settings-app-pin"
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  className="ds-input"
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value)}
                  placeholder="Enter 4–6 digit PIN"
                />
              </FormField>
            </div>
            <Button type="submit" variant="primary" size="sm" disabled={!pinInput.trim()}>
              {bizData?.appLock?.enabled ? 'Update PIN' : 'Enable PIN'}
            </Button>
            {bizData?.appLock?.enabled && (
              <Button
                variant="secondary"
                size="sm"
                onClick={async () => {
                  await disableAppLockPin(user?.id, store?.id);
                  setSecMsg('App Lock PIN disabled.');
                  await loadSettingsExtras();
                }}
              >
                Disable Lock
              </Button>
            )}
          </div>
          {secMsg && <StateBanner kind="success" message={secMsg} />}
          {secErr && <StateBanner kind="error" message={secErr} />}
        </form>
      </Card>

      <Card
        title={
          <span className="ds-actions">
            <RotateCcw size={18} color="var(--ds-primary)" aria-hidden="true" />
            <span>Backup, Restore &amp; Recycle Bin</span>
          </span>
        }
        subtitle={
          bizData?.backupMeta?.lastBackupAt
            ? `Last backup: ${formatIstDateTime(bizData.backupMeta.lastBackupAt)} IST`
            : 'Download a full local backup or recover archived customers, suppliers, products & staff.'
        }
      >
        <div className="ds-stack ds-stack--sm">
          <div className="ds-actions">
            <Button
              variant="primary"
              size="sm"
              onClick={async () => {
                setDataErr('');
                setDataMsg('');
                try {
                  const [custRes, txRes] = await Promise.all([
                    transactionService.listCustomers({ includeArchived: true, limit: 100 }),
                    transactionService.getAllTransactions(),
                  ]);
                  const backup = await exportBusinessBackup(user?.id, store?.id, {
                    customers: custRes?.customers || [],
                    transactions: txRes?.transactions || [],
                  });
                  downloadBlob(
                    `dukaan-saathi-backup-${new Date().toISOString().slice(0, 10)}.json`,
                    JSON.stringify(backup, null, 2),
                    'application/json'
                  );
                  setDataMsg('Full JSON backup downloaded.');
                  await loadSettingsExtras();
                } catch (err) {
                  setDataErr(err?.message || 'Backup export failed');
                }
              }}
            >
              <Download size={14} aria-hidden="true" />
              <span>Download Backup (JSON)</span>
            </Button>

            <label className="ds-btn ds-btn--secondary ds-btn--sm" style={{ cursor: 'pointer' }}>
              <Upload size={14} aria-hidden="true" />
              <span>Restore Backup</span>
              <input
                type="file"
                accept="application/json,.json"
                style={{ display: 'none' }}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  setDataErr('');
                  setDataMsg('');
                  if (file.size > 10 * 1024 * 1024) {
                    setDataErr('Backup file exceeds 10 MB safety limit.');
                    return;
                  }
                  try {
                    const parsed = JSON.parse(await file.text());
                    await importBusinessBackup(user?.id, store?.id, parsed);
                    setDataMsg('Business modules backup restored safely.');
                    await loadSettingsExtras();
                    onDataChanged?.();
                  } catch (err) {
                    setDataErr(err?.message || 'Invalid backup file');
                  }
                }}
              />
            </label>
          </div>

          {dataMsg && <StateBanner kind="success" message={dataMsg} />}
          {dataErr && <StateBanner kind="error" message={dataErr} />}

          <strong>Recycle Bin (Recoverable Records)</strong>
          {archivedCustomers.length === 0 && (bizData?.recycleBin || []).length === 0 ? (
            <p className="ds-muted" style={{ margin: 0 }}>
              Recycle Bin is empty. Archived customers, suppliers, products, and staff appear here.
            </p>
          ) : (
            <ul className="ds-list">
              {archivedCustomers.map((c) => (
                <li key={`cust-${c.id}`} className="ds-list-item">
                  <div>
                    <Badge tone="neutral">Customer</Badge>{' '}
                    <strong>{c.name}</strong>
                    <div className="ds-muted">Archived: {formatIstDateTime(c.archivedAt)} IST</div>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={async () => {
                      await transactionService.restoreCustomer(c.id);
                      setDataMsg(`Customer "${c.name}" restored.`);
                      await loadSettingsExtras();
                      onDataChanged?.();
                    }}
                  >
                    Restore
                  </Button>
                </li>
              ))}

              {(bizData?.recycleBin || []).map((item) => (
                <li key={item.id} className="ds-list-item">
                  <div>
                    <Badge tone="neutral">{item.entityType}</Badge>{' '}
                    <strong>{item.name}</strong>
                    <div className="ds-muted">Archived: {formatIstDateTime(item.deletedAt)} IST</div>
                  </div>
                  <div className="ds-actions">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={async () => {
                        await restoreFromRecycleBin(user?.id, store?.id, item.entityType, item.entityId);
                        setDataMsg(`Restored ${item.entityType} "${item.name}".`);
                        await loadSettingsExtras();
                      }}
                    >
                      Restore
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setConfirmPermItem(item)}
                      aria-label={`Permanently delete ${item.name}`}
                    >
                      <Trash2 size={14} />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {confirmPermItem && (
            <StateBanner
              kind="warning"
              title={`Permanently delete "${confirmPermItem.name}"?`}
              message="This removes the archived non-ledger record from Recycle Bin permanently."
              action={
                <div className="ds-actions">
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={async () => {
                      await permanentlyDeleteFromRecycleBin(
                        user?.id,
                        store?.id,
                        confirmPermItem.entityType,
                        confirmPermItem.entityId
                      );
                      setConfirmPermItem(null);
                      setDataMsg('Item permanently deleted.');
                      await loadSettingsExtras();
                    }}
                  >
                    Confirm Delete
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => setConfirmPermItem(null)}>
                    Cancel
                  </Button>
                </div>
              }
            />
          )}
        </div>
      </Card>

      {onLogout && (
        <Card
          title={
            <span className="ds-actions">
              <LogOut size={18} color="var(--ds-error)" aria-hidden="true" />
              <span>Sign Out</span>
            </span>
          }
          subtitle="End your active login session while keeping your saved business records intact."
        >
          {confirmingLogout ? (
            <div className="ds-stack ds-stack--sm">
              <StateBanner
                kind="warning"
                message="Are you sure you want to sign out? Your saved business records and offline cache will remain preserved."
              />
              <div className="ds-actions">
                <Button
                  variant="danger"
                  loading={loggingOut}
                  onClick={async () => {
                    if (loggingOut) return;
                    setLoggingOut(true);
                    try {
                      await onLogout();
                    } finally {
                      setLoggingOut(false);
                    }
                  }}
                >
                  <LogOut size={16} aria-hidden="true" />
                  <span>{loggingOut ? 'Signing Out...' : 'Confirm Sign Out'}</span>
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => setConfirmingLogout(false)}
                  disabled={loggingOut}
                >
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <div className="ds-actions">
              <Button variant="danger" onClick={() => setConfirmingLogout(true)}>
                <LogOut size={16} aria-hidden="true" />
                <span>Sign Out</span>
              </Button>
            </div>
          )}
        </Card>
      )}
    </section>
  );
}
