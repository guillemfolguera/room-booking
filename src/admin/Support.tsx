import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { TextField } from '../components/TextField';
import { Modal } from '../components/Modal';
import { db, focusInvalidField } from './model';

export function Support({ clientId, email, hidden }: { clientId: string; email: string; hidden: boolean }) {
  const { t } = useTranslation();
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [validated, setValidated] = useState(false);
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');
  const subjectError = validated && !subject.trim();
  const messageError = validated && !message.trim();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (status === 'sending') return;
    if (!subject.trim() || !message.trim()) {
      setValidated(true);
      focusInvalidField(event.currentTarget);
      return;
    }
    setStatus('sending');
    try {
      const { error } = await db.from('support_requests').insert({
        client_id: clientId, subject: subject.trim(), message: message.trim(),
      });
      if (error) {
        setStatus('failed');
        return;
      }
      setValidated(false);
      setSubject('');
      setMessage('');
      setStatus('sent');
    } catch {
      setStatus('failed');
    }
  }

  return <>
    <form className="panel" hidden={hidden} noValidate onSubmit={submit} onChange={() => setStatus('idle')}>
      <fieldset disabled={status === 'sending'} className="space-y-5">
        <TextField label={t('admin.supportSubject')} required maxLength={150} value={subject}
          onChange={event => setSubject(event.target.value)} placeholder={t('admin.supportSubjectPlaceholder')}
          error={subjectError ? t('admin.subjectRequired') : undefined} />
        <TextField multiline label={t('admin.supportMessage')} required rows={4} maxLength={5000} value={message}
          onChange={event => setMessage(event.target.value)} placeholder={t('admin.supportMessagePlaceholder')}
          error={messageError ? t('admin.messageRequired') : undefined} />
        {status === 'failed' && <p role="alert">{t('admin.failed')}</p>}
        <div className="flex flex-wrap items-center justify-end gap-3">
          {email && <p className="hint break-all">{t('admin.supportReply', { email })}</p>}
          <button type="submit" className="btn primary">
            {t(status === 'sending' ? 'admin.supportSending' : 'admin.supportSend')}
          </button>
        </div>
      </fieldset>
    </form>
    {!hidden && status === 'sent' && <Modal title={t('admin.supportSent')} onClose={() => setStatus('idle')}
      className="panel space-y-4 w-[min(94vw,480px)]">
      {email && <p className="hint">{t('admin.supportReply', { email })}</p>}
      <div className="flex justify-end">
        <button type="button" className="btn primary" onClick={() => setStatus('idle')}>{t('common.close')}</button>
      </div>
    </Modal>}
  </>;
}
