import React, { useCallback, useEffect, useState } from 'react';
import { Archive, IndianRupee, Plus, UserCheck, Users, X } from 'lucide-react';
import { Badge } from '../../components/Badge.jsx';
import { Button } from '../../components/Button.jsx';
import { Card } from '../../components/Card.jsx';
import { FormField } from '../../components/FormField.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import { SubPageHeader } from '../../components/SubPageHeader.jsx';
import {
  archiveStaffMember,
  DEFAULT_ROLE_PERMISSIONS,
  loadBusinessData,
  markStaffAttendance,
  recordSalaryPayment,
  saveStaffMember,
} from '../../services/businessStore.js';
import { formatPaiseToRupees, parseRupeesInputToPaise } from '../../services/commandService.js';
import { getTodayIstDate } from '../../services/dateTimeUtils.js';

const ALL_PERMISSIONS = [
  { id: 'view_dashboard', label: 'View Dashboard' },
  { id: 'view_customers', label: 'View Customers' },
  { id: 'add_transactions', label: 'Add Transactions' },
  { id: 'edit_transactions', label: 'Edit Transactions' },
  { id: 'manage_inventory', label: 'Manage Inventory' },
  { id: 'view_reports', label: 'View Reports' },
];

export function StaffView({ user, store, onBack }) {
  const [biz, setBiz] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [attDate, setAttDate] = useState(() => getTodayIstDate());

  const [formOpen, setFormOpen] = useState(false);
  const [editId, setEditId] = useState(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState('cashier');
  const [salaryRupees, setSalaryRupees] = useState('');
  const [perms, setPerms] = useState(DEFAULT_ROLE_PERMISSIONS.cashier);

  const [salaryStaff, setSalaryStaff] = useState(null);
  const [salaryPayAmt, setSalaryPayAmt] = useState('');
  const [salaryPayStatus, setSalaryPayStatus] = useState('paid');
  const [busy, setBusy] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const data = await loadBusinessData(user?.id, store?.id);
      setBiz(data);
    } catch (err) {
      setError(err?.message || 'Failed to load staff records');
    } finally {
      setLoading(false);
    }
  }, [user?.id, store?.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const activeStaff = (biz?.staff || []).filter((s) => !s.archivedAt);
  const attendanceMap = new Map(
    (biz?.attendance || [])
      .filter((a) => a.date === attDate)
      .map((a) => [a.staffId, a.status])
  );

  function openNewStaff() {
    setEditId(null);
    setName('');
    setPhone('');
    setRole('cashier');
    setSalaryRupees('');
    setPerms(DEFAULT_ROLE_PERMISSIONS.cashier);
    setFormOpen(true);
  }

  function openEditStaff(s) {
    setEditId(s.id);
    setName(s.name);
    setPhone(s.phone || '');
    setRole(s.role || 'cashier');
    setSalaryRupees(s.monthlySalaryPaise ? String(s.monthlySalaryPaise / 100) : '');
    setPerms(s.permissions || DEFAULT_ROLE_PERMISSIONS.cashier);
    setFormOpen(true);
  }

  async function handleSaveStaff(e) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setError('');
    try {
      await saveStaffMember(user?.id, store?.id, {
        id: editId,
        name,
        phone,
        role,
        monthlySalaryPaise: Math.round((Number(salaryRupees) || 0) * 100),
        permissions: perms,
      });
      setFormOpen(false);
      setNotice(editId ? 'Staff details updated.' : 'Staff member added.');
      await loadData();
    } catch (err) {
      setError(err?.message || 'Failed to save staff');
    } finally {
      setBusy(false);
    }
  }

  async function handleAttendance(staffId, status) {
    setBusy(true);
    try {
      await markStaffAttendance(user?.id, store?.id, { staffId, date: attDate, status });
      setNotice(`Attendance marked (${status}) for ${attDate}.`);
      await loadData();
    } catch (err) {
      setError(err?.message || 'Failed to mark attendance');
    } finally {
      setBusy(false);
    }
  }

  async function handleSalarySubmit(e) {
    e.preventDefault();
    if (!salaryStaff) return;
    const paise = parseRupeesInputToPaise(salaryPayAmt);
    if (!paise) {
      setError('Enter valid salary amount.');
      return;
    }
    setBusy(true);
    try {
      await recordSalaryPayment(user?.id, store?.id, {
        staffId: salaryStaff.id,
        amountPaise: paise,
        status: salaryPayStatus,
      });
      setSalaryStaff(null);
      setSalaryPayAmt('');
      setNotice('Salary record saved.');
      await loadData();
    } catch (err) {
      setError(err?.message || 'Failed to record salary');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="ds-stack" aria-label="Staff and Attendance Management">
      <SubPageHeader
        title="Staff & Salary Register"
        subtitle="Staff ki haziri (attendance) aur pagar (salary) track karein"
        onBack={onBack}
      />
      <Card
        title={
          <span className="ds-actions">
            <Users size={20} color="var(--ds-primary)" aria-hidden="true" />
            <span>Staff, Attendance &amp; Salary</span>
          </span>
        }
        subtitle="Owner retains full administrative control. Track daily attendance and salary payments."
        actions={
          <Button variant="primary" size="sm" onClick={openNewStaff}>
            <Plus size={15} /> <span>Add Staff</span>
          </Button>
        }
      >
        <div className="ds-stack">
          {error && <StateBanner kind="error" message={error} />}
          {notice && <StateBanner kind="success" message={notice} />}

          <div className="ds-row">
            <strong>Attendance Date (IST)</strong>
            <input type="date" className="ds-input" style={{ width: 'auto' }} value={attDate} onChange={(e) => setAttDate(e.target.value)} />
          </div>

          {loading ? (
            <StateBanner kind="loading" message="Loading staff list..." />
          ) : activeStaff.length === 0 ? (
            <StateBanner kind="empty" message="No staff members added yet." />
          ) : (
            <ul className="ds-list">
              {activeStaff.map((s) => {
                const statusToday = attendanceMap.get(s.id) || 'unmarked';
                return (
                  <li key={s.id} className="ds-list-item">
                    <div>
                      <div className="ds-actions">
                        <strong>{s.name}</strong>
                        <Badge tone="info">{s.role}</Badge>
                        <Badge tone={s.active ? 'success' : 'neutral'}>{s.active ? 'Active' : 'Disabled'}</Badge>
                      </div>
                      <div className="ds-muted">
                        {s.phone || 'No mobile'} &middot; Salary: {formatPaiseToRupees(s.monthlySalaryPaise || 0)}/mo
                      </div>
                    </div>

                    <div className="ds-actions">
                      <Button
                        variant={statusToday === 'present' ? 'primary' : 'secondary'}
                        size="sm"
                        disabled={busy}
                        onClick={() => handleAttendance(s.id, 'present')}
                      >
                        <UserCheck size={13} /> Present
                      </Button>
                      <Button
                        variant={statusToday === 'absent' ? 'danger' : 'secondary'}
                        size="sm"
                        disabled={busy}
                        onClick={() => handleAttendance(s.id, 'absent')}
                      >
                        Absent
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setSalaryStaff(s);
                          setSalaryPayAmt(s.monthlySalaryPaise ? String(s.monthlySalaryPaise / 100) : '');
                        }}
                      >
                        <IndianRupee size={13} /> Salary
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => openEditStaff(s)}>Edit</Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={async () => {
                          await archiveStaffMember(user?.id, store?.id, s.id);
                          await loadData();
                        }}
                        aria-label={`Archive ${s.name}`}
                      >
                        <Archive size={14} />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {(biz?.salaryRecords || []).length > 0 && (
            <div className="ds-stack ds-stack--sm">
              <strong>Recent Salary History</strong>
              <ul className="ds-list">
                {biz.salaryRecords.slice(0, 8).map((sr) => (
                  <li key={sr.id} className="ds-list-item">
                    <div>
                      <strong>{sr.staffName}</strong> &middot; {sr.paymentDate}
                    </div>
                    <div className="ds-actions">
                      <Badge tone={sr.status === 'paid' ? 'success' : 'warning'}>{sr.status.toUpperCase()}</Badge>
                      <span className="ds-amount">{formatPaiseToRupees(sr.amountPaise)}</span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </Card>

      {formOpen && (
        <div className="ds-modal-backdrop" role="dialog" aria-modal="true" aria-label="Staff Form">
          <div className="ds-modal ds-stack">
            <div className="ds-modal-header">
              <h3 className="ds-modal-title">{editId ? 'Edit Staff' : 'Add Staff'}</h3>
              <button type="button" className="ds-icon-close" onClick={() => setFormOpen(false)}><X size={18} /></button>
            </div>
            <form className="ds-stack ds-stack--sm" onSubmit={handleSaveStaff}>
              <div className="ds-grid-2">
                <FormField id="stf-name" label="Staff Name *">
                  <input id="stf-name" className="ds-input" value={name} onChange={(e) => setName(e.target.value)} required />
                </FormField>
                <FormField id="stf-phone" label="Contact Number">
                  <input id="stf-phone" type="tel" className="ds-input" value={phone} onChange={(e) => setPhone(e.target.value)} />
                </FormField>
                <FormField id="stf-role" label="Role">
                  <select
                    id="stf-role"
                    className="ds-select"
                    value={role}
                    onChange={(e) => {
                      const next = e.target.value;
                      setRole(next);
                      setPerms(DEFAULT_ROLE_PERMISSIONS[next] || []);
                    }}
                  >
                    <option value="manager">Manager</option>
                    <option value="cashier">Cashier</option>
                    <option value="helper">Helper</option>
                  </select>
                </FormField>
                <FormField id="stf-sal" label="Monthly Salary (₹)">
                  <input id="stf-sal" type="number" className="ds-input" value={salaryRupees} onChange={(e) => setSalaryRupees(e.target.value)} />
                </FormField>
              </div>
              <div className="ds-stack ds-stack--sm">
                <strong style={{ fontSize: 'var(--ds-text-sm)' }}>Role Permissions</strong>
                <div className="ds-actions">
                  {ALL_PERMISSIONS.map((p) => (
                    <label key={p.id} className="ds-checkbox">
                      <input
                        type="checkbox"
                        checked={perms.includes(p.id)}
                        onChange={(e) =>
                          setPerms((prev) =>
                            e.target.checked ? [...prev, p.id] : prev.filter((x) => x !== p.id)
                          )
                        }
                      />
                      <span>{p.label}</span>
                    </label>
                  ))}
                </div>
              </div>
              <div className="ds-actions">
                <Button type="submit" variant="primary" loading={busy}>Save Staff</Button>
                <Button variant="secondary" onClick={() => setFormOpen(false)}>Cancel</Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {salaryStaff && (
        <div className="ds-modal-backdrop" role="dialog" aria-modal="true" aria-label="Record Salary">
          <div className="ds-modal ds-stack">
            <div className="ds-modal-header">
              <h3 className="ds-modal-title">Salary Entry — {salaryStaff.name}</h3>
              <button type="button" className="ds-icon-close" onClick={() => setSalaryStaff(null)}><X size={18} /></button>
            </div>
            <form className="ds-stack ds-stack--sm" onSubmit={handleSalarySubmit}>
              <FormField id="sal-amt" label="Amount (₹) *">
                <input id="sal-amt" inputMode="decimal" className="ds-input" value={salaryPayAmt} onChange={(e) => setSalaryPayAmt(e.target.value)} required />
              </FormField>
              <FormField id="sal-status" label="Status">
                <select id="sal-status" className="ds-select" value={salaryPayStatus} onChange={(e) => setSalaryPayStatus(e.target.value)}>
                  <option value="paid">Paid</option>
                  <option value="pending">Pending</option>
                </select>
              </FormField>
              <div className="ds-actions">
                <Button type="submit" variant="primary" loading={busy}>Save Salary Record</Button>
                <Button variant="secondary" onClick={() => setSalaryStaff(null)}>Cancel</Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
