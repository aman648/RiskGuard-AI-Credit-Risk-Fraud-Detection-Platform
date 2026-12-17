import { useMemo, useState } from 'react';
import { useAsync } from '../hooks/useAsync';
import { createCustomer, deleteAllCustomers, getCustomers, getCustomerLoans } from '../api/transactionApi';
import { PageHeader, Panel, Spinner, ErrorState, EmptyState, StatusPill } from '../components/common/UI';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Search, Plus, Eye, Landmark, Trash2 } from 'lucide-react';
import type { Customer, CustomerLoanRecord } from '../types';
import { date, money } from '../utils/format';

const schema = z.object({
  name: z.string().min(2, 'Enter a customer name'),
  email: z.string().email('Enter a valid email'),
});
type Form = z.infer<typeof schema>;

export default function Customers() {
  const { data, error, loading, refresh } = useAsync(() => getCustomers({}), []);
  const [query, setQuery] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [selected, setSelected] = useState<Customer | null>(null);
  const [loans, setLoans] = useState<CustomerLoanRecord[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [deletingAll, setDeletingAll] = useState(false);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const { register, handleSubmit, reset, formState: { errors } } = useForm<Form>({ resolver: zodResolver(schema) });
  const rows = useMemo(() => (data?.items || []).filter((customer) => [customer.id, customer.customer_id, customer.full_name, customer.name, customer.email].some((value) => String(value ?? '').toLowerCase().includes(query.toLowerCase()))), [data, query]);

  const submit = async (values: Form) => {
    setSaving(true);
    setFormError('');
    try {
      await createCustomer(values);
      reset();
      setShowForm(false);
      await refresh();
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'Customer creation failed');
    } finally {
      setSaving(false);
    }
  };

  const view = async (customer: Customer) => {
    setSelected(customer);
    setLoans([]);
    setDetailError('');
    const id = customer.id ?? customer.customer_id;
    if (id === undefined) return;
    setDetailLoading(true);
    try {
      setLoans(await getCustomerLoans(id));
    } catch (e) {
      setDetailError(e instanceof Error ? e.message : 'Unable to load customer loan records');
    } finally {
      setDetailLoading(false);
    }
  };

  const deleteAll = async () => {
    setDeletingAll(true);
    setDetailError('');
    try {
      await deleteAllCustomers();
      setConfirmDeleteAll(false);
      setSelected(null);
      await refresh();
    } catch (e) {
      setDetailError(e instanceof Error ? e.message : 'Could not delete customer records');
    } finally {
      setDeletingAll(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Customer management"
        subtitle="Search customer records and inspect their loan and credit-assessment history."
        action={
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-danger" type="button" disabled={loading || rows.length === 0} onClick={() => setConfirmDeleteAll(true)}>
              <Trash2 size={16} /> Delete all customers
            </button>
            <button className="btn btn-primary" type="button" onClick={() => setShowForm((value) => !value)}><Plus size={16} /> Add customer</button>
          </div>
        }
      />

      {showForm && (
        <Panel title="Add customer" subtitle="Add a customer record for credit assessment and transaction tracking.">
          <form className="form-grid compact-form" onSubmit={handleSubmit(submit)}>
            <label>Full name<input {...register('name')} placeholder="Customer name" />{errors.name && <small className="field-error">{errors.name.message}</small>}</label>
            <label>Email address<input type="email" {...register('email')} placeholder="customer@example.com" />{errors.email && <small className="field-error">{errors.email.message}</small>}</label>
            <div className="form-actions"><span /><button className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Create customer'}</button></div>
          </form>
          {formError && <div className="inline-error">{formError}</div>}
        </Panel>
      )}

      <Panel title="Customers" subtitle={`${rows.length} customer records`}>
        <div className="table-toolbar"><div className="search-box"><Search size={16} /><input placeholder="Search name, email or customer ID" value={query} onChange={(event) => setQuery(event.target.value)} /></div></div>
        {loading ? <Spinner /> : error ? <ErrorState message={error} onRetry={() => void refresh()} /> : rows.length ? (
          <div className="table-scroll"><table><thead><tr><th>Customer ID</th><th>Name</th><th>Email</th><th>Created</th><th /></tr></thead><tbody>
            {rows.map((customer, index) => <tr key={String(customer.id ?? customer.customer_id ?? index)}><td className="mono">{customer.customer_id ?? customer.id ?? '—'}</td><td>{customer.full_name ?? customer.name ?? '—'}</td><td>{customer.email ?? '—'}</td><td>{date(customer.created_at)}</td><td><button className="icon-btn" aria-label="View customer loans" onClick={() => void view(customer)}><Eye size={16} /></button></td></tr>)}
          </tbody></table></div>
        ) : <EmptyState message="No customers were returned by the API." />}
      </Panel>

      {selected && (
        <div className="modal-backdrop" onClick={() => setSelected(null)}>
          <div className="modal customer-loans-modal" onClick={(event) => event.stopPropagation()}>
            <div className="panel-head"><div><h3>{selected.full_name ?? selected.name ?? 'Customer profile'}</h3><p>{selected.email ?? 'No email'} · Customer ID {selected.id ?? selected.customer_id ?? '—'}</p></div><button className="icon-btn" aria-label="Close customer profile" onClick={() => setSelected(null)}>×</button></div>
            <section className="customer-loan-section">
              <div className="customer-loan-title"><Landmark size={18} /><div><h4>Loans and credit assessments</h4><p>Loan applications and manual or file-based credit evaluations for this customer.</p></div></div>
              {detailLoading ? <Spinner label="Loading loan records" /> : detailError ? <div className="inline-error">{detailError}</div> : loans.length ? (
                <div className="table-scroll"><table><thead><tr><th>Record</th><th>Loan amount</th><th>Risk</th><th>Decision</th><th>Source</th><th>Date</th></tr></thead><tbody>
                  {loans.map((loan) => <tr key={loan.id}><td>{loan.record_type === 'loan_application' ? 'Loan application' : 'Credit assessment'}</td><td>{loan.loan_amount == null ? '—' : money(loan.loan_amount)}</td><td>{loan.risk_level ? <StatusPill value={loan.risk_level} /> : '—'}</td><td>{loan.decision ?? '—'}</td><td>{loan.run_id ? `CSV run #${loan.run_id}` : 'Manual / application'}</td><td>{date(loan.created_at)}</td></tr>)}
                </tbody></table></div>
              ) : <EmptyState message="No loan applications or credit assessments found for this customer." />}
            </section>
          </div>
        </div>
      )}

      {confirmDeleteAll && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (!deletingAll && event.target === event.currentTarget) setConfirmDeleteAll(false); }}>
          <section className="modal run-delete-modal" role="alertdialog" aria-modal="true" aria-labelledby="delete-customers-title" aria-describedby="delete-customers-description">
            <div className="run-delete-icon"><Trash2 size={22} /></div>
            <div><h3 id="delete-customers-title">Delete all customers?</h3><p id="delete-customers-description">This will permanently remove all <strong>{rows.length} customer records</strong> from the database and the Customer Management page. This cannot be undone.</p></div>
            {detailError && <div className="inline-error" style={{ gridColumn: '1/-1' }}>{detailError}</div>}
            <div className="run-delete-actions"><button className="btn btn-secondary" type="button" disabled={deletingAll} onClick={() => setConfirmDeleteAll(false)}>Cancel</button><button className="btn btn-danger" type="button" disabled={deletingAll} onClick={() => void deleteAll()}>{deletingAll ? 'Deleting…' : 'Delete all customers'}</button></div>
          </section>
        </div>
      )}
    </>
  );
}
