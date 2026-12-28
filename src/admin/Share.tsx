import { Modal } from '../components/Modal';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Copy, Download, ExternalLink, Link2, QrCode, Share2, Users } from 'lucide-react';
import { QRCodeCanvas } from 'qrcode.react';
import { baseUrl, Company } from './model';

export function Share({ company, close }: { company: Company; close: () => void }) {
  const { t } = useTranslation();
  const url = baseUrl + '#/book/' + company.booking_token;
  const input = useRef<HTMLInputElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [notice, setNotice] = useState<'copied' | 'manual' | 'failed'>();
  async function copy() {
    input.current?.select();
    try {
      await navigator.clipboard.writeText(url);
      setNotice('copied');
    } catch { setNotice('manual'); }
  }
  async function share() {
    if (!navigator.share) {
      location.href = 'mailto:?subject=' + encodeURIComponent(company.company_name) + '&body=' + encodeURIComponent(url);
      return;
    }
    try { await navigator.share({ title: company.company_name, url }); }
    catch (error) { if ((error as Error).name !== 'AbortError') setNotice('failed'); }
  }
  function download() {
    if (!canvas.current) return;
    const link = document.createElement('a');
    link.download = 'calendar-qr.png';
    link.href = canvas.current.toDataURL('image/png');
    link.click();
  }
  return <Modal title={t('admin.shareTab')} heading="h1" onClose={close} closeOnBackdrop className="panel share-modal">
    <p className="hint mt-2 mb-7">{t('admin.invite')}</p>
    <div className="grid md:grid-cols-[1.65fr_1fr] gap-5">
      <section className="min-w-0 flex flex-col gap-5">
        <h2><Link2 />{t('admin.url')}</h2>
        <input aria-label={t('admin.url')} readOnly value={url} ref={input}
          onClick={e => e.currentTarget.select()} onFocus={e => e.currentTarget.select()} />
        <div className="flex flex-wrap gap-3">
          <button className="btn primary" onClick={copy}>{notice === 'copied' ? <Check /> : <Copy />}{t('admin.copy')}</button>
          <button className="btn" onClick={share}><Share2 />{t(typeof navigator.share === 'function' ? 'admin.share' : 'admin.byEmail')}</button>
        </div>
        {notice && <p role="status">{t(`admin.${notice}`)}</p>}
        <p className="hint flex gap-2"><Users className="shrink-0" size={18}/>{t('admin.warning')}</p>
        <a className="link mt-auto pt-5 border-t flex items-center gap-2" href={url} target="_blank" rel="noreferrer">{t('admin.view')} <ExternalLink size={16}/></a>
      </section>
      <section className="min-w-0 flex flex-col items-center gap-5">
        <h2 className="self-start"><QrCode />{t('admin.qr')}</h2>
        <QRCodeCanvas ref={canvas} title={t('admin.qr')} value={url} size={1024} level="M" marginSize={4}
          style={{ width:'100%', height:'auto', maxWidth:196 }} />
        <button className="btn w-full" onClick={download}><Download />{t('admin.download')}</button>
      </section>
    </div>
  </Modal>;
}
