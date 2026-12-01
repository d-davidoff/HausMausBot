import { Play } from "lucide-react";
import { useEffect, useState } from "react";

export function Thumbnail({ src }: { src?: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  return src && !failed ? (
    <img src={src} alt="" referrerPolicy="no-referrer" loading="lazy" onError={() => setFailed(true)} className="aspect-square w-full object-cover" />
  ) : (
    <span className="grid aspect-square w-full place-items-center bg-inset text-ink-secondary"><Play size={24} aria-hidden="true" /></span>
  );
}
