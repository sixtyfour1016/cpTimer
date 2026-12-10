import { useEffect, useState } from 'react';

export function PhonePairingQr({ url }: { url: string }) {
  const [image, setImage] = useState('');
  useEffect(() => {
    let cancelled = false;
    void import('qrcode').then(({ default: qr }) => qr.toDataURL(url, { width: 240, margin: 4 }))
      .then((data) => { if (!cancelled) setImage(data); }).catch(() => {});
    return () => { cancelled = true; };
  }, [url]);
  return <div className="camera-pairing">
    <p>Scan with your phone, then tap <strong>Share rear camera</strong>. Use the same Wi-Fi.</p>
    {image && <img src={image} alt="Phone camera pairing QR code" width={240} height={240} />}
    <a href={url} target="_blank" rel="noopener noreferrer">Open or copy pairing link</a>
    <p className="muted">This link is single-use and expires after 3 minutes.</p>
  </div>;
}
