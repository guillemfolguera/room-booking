import { FieldError } from '../components/FieldError';
import { Modal } from '../components/Modal';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Cropper, { Area } from 'react-easy-crop';
import { Crop as CropIcon, ImagePlus, RotateCcw, Upload, X } from 'lucide-react';

export function Logo({ preview, change }: { preview?: string; change: (file: Blob | null) => void }) {
  const { t } = useTranslation();
  const picker = useRef<HTMLInputElement>(null);
  const [source, setSource] = useState<HTMLCanvasElement>();
  const [error, setError] = useState(false);
  async function open(file?: Blob) {
    if (!file) return;
    setError(false);
    try {
      if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 5 * 1024 ** 2) throw Error();
      const image = await createImageBitmap(file);
      // Transparent padding lets wide and tall marks fit inside a square at any offset.
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1600;
      const scale = 800 / Math.max(image.width, image.height);
      const w = image.width * scale, h = image.height * scale;
      canvas.getContext('2d')!.drawImage(image, (1600-w)/2, (1600-h)/2, w, h);
      image.close();
      setSource(canvas);
    } catch { setError(true); }
  }
  async function adjust(url: string) {
    try {
      const response = await fetch(url);
      if (!response.ok) throw Error();
      await open(await response.blob());
    } catch { setError(true); }
  }
  return <div className="flex flex-1 flex-col">
    <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 p-3 text-center bg-slate-50"
      onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); void open(e.dataTransfer.files[0]); }}>
      <div className="bg-white rounded-lg border w-16 h-16 flex items-center justify-center">
        {preview ? <img className="rounded-lg object-contain w-full h-full" src={preview} alt={t('admin.logo')}/> : <ImagePlus className="text-gray-400"/>}
      </div>
      <div>
        <button type="button" className="link inline-flex gap-2 items-center" onClick={() => picker.current?.click()}><Upload size={15}/>{t('admin.upload')}</button>
        <p className="hint mt-1">{t('admin.formats')}</p>
      </div>
      {preview && <div className="flex">
        <button className="icon" type="button" title={t('admin.crop')} aria-label={t('admin.crop')} onClick={() => adjust(preview)}><CropIcon/></button>
        <button className="icon" type="button" title={t('admin.remove')} aria-label={t('admin.remove')} onClick={() => change(null)}><X/></button>
      </div>}
      <input hidden ref={picker} type="file" accept="image/png,image/jpeg,image/webp" onChange={e => {
        void open(e.target.files?.[0]); e.target.value = '';
      }} />
    </div>
    <FieldError message={error ? t('admin.badImage') : undefined} />
    {source && <Crop source={source} cancel={() => setSource(undefined)} done={blob => {
      if (blob) change(blob); else setError(true);
      setSource(undefined);
    }} />}
  </div>;
}

function Crop({ source, cancel, done }: { source: HTMLCanvasElement; cancel: () => void; done: (blob: Blob | null) => void }) {
  const { t } = useTranslation();
  const [url] = useState(() => source.toDataURL());
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1.7);
  const output = useRef<HTMLCanvasElement>(null);
  const [empty, setEmpty] = useState(false);
  function render(_: Area, pixels: Area) {
    const ctx = output.current?.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0,0,512,512);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, pixels.x, pixels.y, pixels.width, pixels.height, 0,0,512,512);
    setEmpty(false);
  }
  function apply() {
    const canvas = output.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    const rgba = context.getImageData(0,0,512,512).data;
    if (!rgba.some((byte, i) => i % 4 === 3 && byte > 0)) return setEmpty(true);
    canvas.toBlob(done, 'image/png');
  }
  return <Modal title={t('admin.crop')} onClose={cancel} className="panel space-y-4 w-[min(94vw,480px)]">
    <p className="hint">{t('admin.pan')}</p>
    <div className="relative h-[min(38vh,320px)] overflow-hidden rounded-lg checker">
      <Cropper image={url} crop={crop} zoom={zoom} maxZoom={6} aspect={1}
        onCropChange={setCrop} onZoomChange={setZoom} onCropAreaChange={render} />
    </div>
    <div className="flex items-center gap-4">
      <canvas ref={output} width={512} height={512} className="w-16 h-16 rounded-lg border" aria-label={t('admin.preview')} />
      <label className="flex-1">{t('admin.zoom')}<input type="range" min="1" max="6" step=".01" value={zoom}
        onChange={e => setZoom(Number(e.target.value))} /></label>
      <button type="button" className="icon" aria-label={t('admin.center')} onClick={() => { setZoom(1.7); setCrop({ x:0, y:0 }); }}><RotateCcw/></button>
    </div>
    <FieldError message={empty ? t('admin.badImage') : undefined} />
    <div className="flex justify-end gap-3">
      <button type="button" className="btn" onClick={cancel}>{t('common.cancel')}</button>
      <button type="button" className="btn primary" onClick={apply}>{t('admin.apply')}</button>
    </div>
  </Modal>;
}
