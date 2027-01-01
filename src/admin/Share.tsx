import { Modal } from '../components/Modal';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Copy, Download, ExternalLink, Link2, QrCode } from 'lucide-react';
import { QRCodeCanvas } from 'qrcode.react';
import type { Company } from './model';

export function Share({ company, close }: { company: Company; close: () => void }) {
  const { t } = useTranslation();
  const url = location.origin + '/calendar/' + company.booking_token;
  const input = useRef<HTMLInputElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [notice, setNotice] = useState<'copied' | 'manual'>();
  const copied = notice === 'copied';
  async function copy() {
    input.current?.select();
    try {
      await navigator.clipboard.writeText(url);
      setNotice('copied');
    } catch { setNotice('manual'); }
  }
  function download() {
    if (!canvas.current) return;
    const link = document.createElement('a');
    link.download = 'calendar-qr.png';
    link.href = canvas.current.toDataURL('image/png');
    link.click();
  }
  return <Modal title={t('admin.shareBookingCalendar')} heading="h1" onClose={close} closeOnBackdrop className="panel layout-modal share-modal">
    <p className="hint mt-2 mb-7">{t('admin.invite')}</p>
    <div className="grid md:grid-cols-[1.65fr_1fr] gap-5">
      <section className="min-w-0 flex flex-col gap-5">
        <h2><Link2 />{t('admin.url')}</h2>
        <input className="cursor-text" aria-label={t('admin.url')} readOnly value={url} ref={input}
          onClick={copy} onFocus={e => e.currentTarget.select()}
          onKeyDown={event => {
            if (event.key === 'Enter') void copy();
          }} />
        <div className="flex flex-wrap gap-3">
          <button type="button" className="btn primary" onClick={copy}>
            {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            <span className="share-copy-label">
              <span className={copied ? 'invisible' : undefined}>{t('admin.copy')}</span>
              <span className={copied ? undefined : 'invisible'}>{t('admin.copied')}</span>
            </span>
          </button>
          <a className="btn" href={url} target="_blank" rel="noreferrer">
            <ExternalLink aria-hidden="true" />{t('admin.view')}
          </a>
        </div>
        <p role="status" className={notice === 'manual' ? undefined : 'sr-only'}>
          {notice && t(`admin.${notice}`)}
        </p>
        <p className="hint">{t('admin.warning')}</p>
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
