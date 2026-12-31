import { useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal } from '../components/Modal';
import { FieldError } from '../components/FieldError';
import { db, focusInvalidField } from './model';

export function AccountAccess({ canChangePassword, clientId, email }: {
  canChangePassword: boolean;
  clientId: string;
  email: string;
}) {
  const { t } = useTranslation();
  const [dialog, setDialog] = useState<'password' | 'delete'>();

  return <>
    <div className="flex flex-wrap items-center gap-4">
      {canChangePassword && <button type="button" className="btn" aria-haspopup="dialog"
        onClick={() => setDialog('password')}>{t('admin.changePassword')}</button>}
      <button type="button" className="btn account-delete" aria-haspopup="dialog"
        onClick={() => setDialog('delete')}>{t('admin.deleteAccount')}</button>
    </div>
    {canChangePassword && dialog === 'password' && <PasswordDialog close={() => setDialog(undefined)} />}
    {dialog === 'delete' && <DeleteAccountDialog clientId={clientId} email={email} close={() => setDialog(undefined)} />}
  </>;
}

function DeleteAccountDialog({ clientId, email, close }: { clientId: string; email: string; close: () => void }) {
  const { t } = useTranslation();
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const confirmed = Boolean(email) && confirmation.trim().toLowerCase() === email.toLowerCase();

  async function remove(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!confirmed || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const { error } = await db.rpc('delete_my_account', { p_client_id: clientId });
      if (error) throw error;
    } catch {
      setFailed(true);
      setBusy(false);
      return;
    }
    await db.auth.signOut({ scope: 'local' });
    location.replace('#/login');
  }

  return <Modal title={t('admin.deleteAccount')} onClose={close} busy={busy} focusHeading
    className="panel space-y-4 w-[min(94vw,480px)]">
    <form className="space-y-4" onSubmit={remove}>
      <p className="hint">{t('admin.deleteAccountImpact')}</p>
      <p className="hint">{t('admin.deleteAccountHistory')}</p>
      <label className="break-words">{t('admin.deleteAccountConfirm', { email })}
        <input type="text" inputMode="email" autoComplete="off" disabled={busy} value={confirmation}
          onChange={event => setConfirmation(event.target.value)} />
      </label>
      {failed && <p role="alert">{t('admin.failed')}</p>}
      <div className="flex flex-wrap justify-end gap-3">
        <button type="button" className="btn" onClick={close} disabled={busy}>{t('common.cancel')}</button>
        <button type="submit" className="btn danger" disabled={!confirmed || busy}>{t('admin.deleteAccount')}</button>
      </div>
    </form>
  </Modal>;
}

function PasswordDialog({ close }: { close: () => void }) {
  const { t } = useTranslation();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const errorId = useId();

  async function update(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setFailed(false);
    if (password.length < 8) {
      setInvalid(true);
      focusInvalidField(event.currentTarget);
      return;
    }
    setBusy(true);
    try {
      const { error } = await db.auth.updateUser({ password });
      if (error) setFailed(true);
      else close();
    } catch { setFailed(true); }
    finally { setBusy(false); }
  }

  return <Modal title={t('admin.changePassword')} onClose={close} busy={busy} focusHeading
    className="panel space-y-4 w-[min(94vw,480px)]">
    <form className="space-y-4" noValidate onSubmit={update}>
      <div>
        <label>{t('admin.reset')}<input type="password" autoComplete="new-password" minLength={8} required
          aria-invalid={invalid} aria-describedby={invalid ? errorId : undefined}
          disabled={busy} placeholder={t('admin.weak')} value={password}
          onChange={event => {
            setPassword(event.target.value);
            setFailed(false);
            if (event.target.value.length >= 8) setInvalid(false);
          }} /></label>
        <FieldError id={errorId} message={invalid ? t('admin.weak') : undefined} />
      </div>
      {failed && <p role="alert">{t('admin.failed')}</p>}
      <div className="flex justify-end gap-3">
        <button type="button" className="btn" onClick={close} disabled={busy}>{t('common.cancel')}</button>
        <button className="btn primary" disabled={busy}>{t(busy ? 'common.saving' : 'common.save')}</button>
      </div>
    </form>
  </Modal>;
}
