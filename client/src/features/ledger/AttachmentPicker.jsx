import React, { useRef, useState } from 'react';
import { Camera, ImagePlus, Maximize2, Trash2, X } from 'lucide-react';
import { Button } from '../../components/Button.jsx';

async function compressImageFileToDataUrl(file, maxDim = 1024, quality = 0.72) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read selected image'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

export function AttachmentZoomModal({ imageUrl, title = 'Bill Attachment', onClose }) {
  if (!imageUrl) return null;
  return (
    <div
      className="ds-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="ds-modal ds-modal--wide">
        <div className="ds-modal-header">
          <h3 className="ds-modal-title">{title}</h3>
          <button type="button" className="ds-icon-close" onClick={onClose} aria-label="Close preview">
            <X size={18} />
          </button>
        </div>
        <div className="ds-attachment-zoom-body">
          <img src={imageUrl} alt={title} className="ds-attachment-zoom-img" />
        </div>
      </div>
    </div>
  );
}

export function AttachmentPicker({ value, onChange, disabled = false }) {
  const galleryRef = useRef(null);
  const cameraRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [zoomOpen, setZoomOpen] = useState(false);
  const [err, setErr] = useState('');

  async function handleFileSelect(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErr('Please choose an image file (JPG, PNG, WebP).');
      return;
    }
    setBusy(true);
    setErr('');
    try {
      const dataUrl = await compressImageFileToDataUrl(file);
      onChange?.(dataUrl);
    } catch (error) {
      setErr(error?.message || 'Failed to attach image');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ds-stack ds-stack--sm">
      <div className="ds-actions">
        <input
          ref={galleryRef}
          type="file"
          accept="image/*"
          onChange={handleFileSelect}
          style={{ display: 'none' }}
          disabled={disabled || busy}
        />
        <input
          ref={cameraRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleFileSelect}
          style={{ display: 'none' }}
          disabled={disabled || busy}
        />
        <Button
          variant="secondary"
          size="sm"
          disabled={disabled || busy}
          onClick={() => galleryRef.current?.click()}
        >
          <ImagePlus size={15} aria-hidden="true" />
          <span>{busy ? 'Compressing...' : value ? 'Replace Bill Photo' : 'Attach Bill / Receipt'}</span>
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={disabled || busy}
          onClick={() => cameraRef.current?.click()}
        >
          <Camera size={15} aria-hidden="true" />
          <span>Camera</span>
        </Button>
      </div>

      {err && <div className="ds-field-error">{err}</div>}

      {value && (
        <div className="ds-attachment-thumb-row">
          <img
            src={value}
            alt="Bill receipt preview"
            className="ds-attachment-thumb"
            onClick={() => setZoomOpen(true)}
          />
          <div className="ds-actions">
            <Button variant="secondary" size="sm" onClick={() => setZoomOpen(true)}>
              <Maximize2 size={14} aria-hidden="true" />
              <span>View / Zoom</span>
            </Button>
            <Button variant="danger" size="sm" disabled={disabled} onClick={() => onChange?.(null)}>
              <Trash2 size={14} aria-hidden="true" />
              <span>Remove</span>
            </Button>
          </div>
        </div>
      )}

      {zoomOpen && (
        <AttachmentZoomModal imageUrl={value} onClose={() => setZoomOpen(false)} />
      )}
    </div>
  );
}
