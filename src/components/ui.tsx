import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from 'react';
import { Icon } from './Icon';

// ---------- Window (desktop-style panel) ----------
export function Window({
  title,
  icon,
  children,
  actions,
  className = '',
  headingLevel = 2,
  id,
}: {
  title: ReactNode;
  icon?: string;
  children: ReactNode;
  actions?: ReactNode;
  className?: string;
  headingLevel?: 1 | 2 | 3;
  id?: string;
}) {
  const H = `h${headingLevel}` as 'h2';
  return (
    <section className={`window ${className}`} aria-labelledby={id}>
      <div className="titlebar">
        <span className="titlebar-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        {icon && <Icon name={icon} size={16} />}
        <H className="titlebar-title" id={id}>
          {title}
        </H>
        {actions && <div className="titlebar-actions">{actions}</div>}
      </div>
      <div className="window-body">{children}</div>
    </section>
  );
}

// ---------- Buttons ----------
type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  icon?: string;
  size?: 'md' | 'sm';
};

export function Button({ variant = 'secondary', icon, size = 'md', className = '', children, type = 'button', ...rest }: BtnProps) {
  return (
    <button type={type} className={`btn btn-${variant} btn-${size} ${className}`} {...rest}>
      {icon && <Icon name={icon} size={size === 'sm' ? 16 : 18} />}
      {children && <span>{children}</span>}
    </button>
  );
}

/** Icon-only button. `label` is required: it becomes the accessible name and tooltip. */
export function IconButton({
  icon,
  label,
  pressed,
  className = '',
  filled,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { icon: string; label: string; pressed?: boolean; filled?: boolean }) {
  return (
    <button
      type="button"
      className={`icon-btn ${className}`}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      {...rest}
    >
      <Icon name={icon} filled={filled} />
    </button>
  );
}

export function Chip({
  selected,
  onClick,
  children,
  color,
}: {
  selected: boolean;
  onClick: () => void;
  children: ReactNode;
  color?: string;
}) {
  return (
    <button type="button" className="chip" aria-pressed={selected} onClick={onClick}>
      {selected && <Icon name="check" size={14} />}
      {color && <span className="swatch" style={{ background: color }} aria-hidden="true" />}
      <span>{children}</span>
    </button>
  );
}

// ---------- Dialog (native <dialog>: focus trap + Esc for free) ----------
export function Dialog({
  open,
  onClose,
  title,
  icon,
  children,
  footer,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  icon?: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      if (typeof d.showModal === 'function') d.showModal();
      else d.setAttribute('open', '');
    } else if (!open && d.open) {
      if (typeof d.close === 'function') d.close();
      else d.removeAttribute('open');
    }
  }, [open]);
  return (
    <dialog
      ref={ref}
      className={`dialog window ${wide ? 'dialog-wide' : ''}`}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      aria-label={title}
    >
      {open && (
        <>
          <div className="titlebar">
            {icon && <Icon name={icon} size={16} />}
            <h2 className="titlebar-title">{title}</h2>
            <button type="button" className="titlebar-close" aria-label="Close" onClick={onClose}>
              <Icon name="close" size={16} />
            </button>
          </div>
          <div className="window-body dialog-body">{children}</div>
          {footer && <div className="dialog-footer">{footer}</div>}
        </>
      )}
    </dialog>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  danger,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  message: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      icon={danger ? 'warning' : 'info'}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            onClick={() => {
              onConfirm();
              onClose();
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div>{message}</div>
    </Dialog>
  );
}

// ---------- Toasts (polite live region) ----------
interface Toast {
  id: number;
  message: string;
  tone: 'success' | 'info' | 'error';
  action?: { label: string; run: () => void };
}
const ToastCtx = createContext<(m: string, tone?: Toast['tone'], action?: Toast['action']) => void>(() => undefined);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const show = useCallback((message: string, tone: Toast['tone'] = 'success', action?: Toast['action']) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-2), { id, message, tone, action }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), action ? 6000 : 3200);
  }, []);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.tone}`}>
            <Icon name={t.tone === 'error' ? 'warning' : t.tone === 'info' ? 'info' : 'heart'} filled={t.tone === 'success'} size={18} />
            <span>{t.message}</span>
            {t.action && (
              <button
                type="button"
                className="toast-action"
                onClick={() => {
                  t.action!.run();
                  setToasts((x) => x.filter((y) => y.id !== t.id));
                }}
              >
                {t.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

// ---------- Empty state ----------
export function EmptyState({ title, body, art = 'wardrobe', children }: { title: string; body: string; art?: 'wardrobe' | 'rack' | 'calendar'; children?: ReactNode }) {
  return (
    <div className="empty">
      <EmptyArt kind={art} />
      <h3>{title}</h3>
      <p>{body}</p>
      {children && <div className="empty-actions">{children}</div>}
    </div>
  );
}

function EmptyArt({ kind }: { kind: string }) {
  if (kind === 'calendar')
    return (
      <svg className="empty-art" viewBox="0 0 120 90" aria-hidden="true">
        <rect x="20" y="16" width="80" height="64" rx="8" fill="var(--surface-raised)" stroke="var(--border-dark)" strokeWidth="3" />
        <rect x="20" y="16" width="80" height="16" rx="8" fill="var(--secondary)" />
        <PixelHeartShape x={52} y={46} s={2} />
      </svg>
    );
  return (
    <svg className="empty-art" viewBox="0 0 120 90" aria-hidden="true">
      <rect x="22" y="8" width="76" height="78" rx="6" fill="var(--surface-raised)" stroke="var(--border-dark)" strokeWidth="3" />
      <line x1="60" y1="8" x2="60" y2="86" stroke="var(--border-dark)" strokeWidth="3" />
      <line x1="28" y1="24" x2="92" y2="24" stroke="var(--border-dark)" strokeWidth="2" />
      <path d="M40 24v4l-8 8h16l-8-8" fill="none" stroke="var(--primary)" strokeWidth="2" strokeLinejoin="round" />
      <path d="M78 24v4l-8 8h16l-8-8" fill="none" stroke="var(--secondary)" strokeWidth="2" strokeLinejoin="round" />
      <circle cx="56" cy="56" r="2.5" fill="var(--border-dark)" />
      <circle cx="64" cy="56" r="2.5" fill="var(--border-dark)" />
      {kind === 'rack' && <PixelHeartShape x={84} y={62} s={1.5} />}
    </svg>
  );
}

// ---------- Original decorative pixel art ----------
const HEART = ['0110110', '1111111', '1111111', '0111110', '0011100', '0001000'];
function PixelHeartShape({ x, y, s, fill = 'var(--primary)' }: { x: number; y: number; s: number; fill?: string }) {
  return (
    <g transform={`translate(${x - 3.5 * s} ${y - 3 * s})`} shapeRendering="crispEdges">
      {HEART.flatMap((row, r) =>
        [...row].map((c, col) => (c === '1' ? <rect key={`${r}-${col}`} x={col * s} y={r * s} width={s} height={s} fill={fill} /> : null)),
      )}
      <rect x={s} y={s} width={s} height={s} fill="#fff" opacity="0.8" />
    </g>
  );
}

export function PixelHeart({ size = 20, className = '', fill }: { size?: number; className?: string; fill?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 7 7" aria-hidden="true">
      <PixelHeartShape x={3.5} y={3.5} s={1} fill={fill} />
    </svg>
  );
}

export function Butterfly({ size = 28, className = '' }: { size?: number; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
      <path d="M20 20C14 6 2 6 4 16c1 5 8 6 16 4z" fill="var(--secondary)" stroke="var(--border-dark)" strokeWidth="1.5" />
      <path d="M20 20C26 6 38 6 36 16c-1 5-8 6-16 4z" fill="var(--secondary)" stroke="var(--border-dark)" strokeWidth="1.5" />
      <path d="M20 20c-6 2-12 8-8 12 3 3 7-4 8-12zM20 20c6 2 12 8 8 12-3 3-7-4-8-12z" fill="var(--accent)" stroke="var(--border-dark)" strokeWidth="1.5" />
      <path d="M20 12v18" stroke="var(--border-dark)" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function Sparkle({ size = 16, className = '' }: { size?: number; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
      <path d="M8 0l1.6 6.4L16 8l-6.4 1.6L8 16l-1.6-6.4L0 8l6.4-1.6z" fill="var(--accent)" stroke="var(--border-dark)" strokeWidth="0.6" />
    </svg>
  );
}

export function Field({ label, hint, children, htmlFor }: { label: string; hint?: string; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="field">
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {hint && <p className="hint">{hint}</p>}
    </div>
  );
}
