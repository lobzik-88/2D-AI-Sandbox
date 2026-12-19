import { useEffect, useState } from 'react';

/**
 * Reusable wrapper that animates its children from the centre outward.
 *
 * When `open` flips to true the wrapper starts at scale(0.05) + opacity: 0
 * and transitions to scale(1) + opacity: 1 over ~250 ms ease-out.
 *
 * Pure CSS + Tailwind — no external deps, no shop-specific code.
 */
export default function ExpandFromCenter({
  open,
  children,
  className = '',
}: {
  open: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    if (open) {
      setMounted(true);
    }
  }, [open]);

  if (!open) return null;

  return (
    <div
      className={`overflow-hidden transition-all duration-250 ease-out ${className}`}
      style={{
        transform: mounted ? 'scale(1)' : 'scale(0.05)',
        opacity: mounted ? 1 : 0,
        transformOrigin: 'center center',
      }}
    >
      {children}
    </div>
  );
}
