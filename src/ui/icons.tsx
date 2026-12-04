// Schlanke Linien-Icons (eigene SVGs, keine externen Abhängigkeiten).
type P = { size?: number };
const base = (size = 22) => ({ width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round' as const, 'stroke-linejoin': 'round' as const, 'aria-hidden': true });

export const IconMic = ({ size }: P) => (<svg {...base(size)}><rect x="9" y="3" width="6" height="12" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>);
export const IconList = ({ size }: P) => (<svg {...base(size)}><path d="M9 6h11M9 12h11M9 18h11" /><circle cx="4.5" cy="6" r="1" /><circle cx="4.5" cy="12" r="1" /><circle cx="4.5" cy="18" r="1" /></svg>);
export const IconPiggy = ({ size }: P) => (<svg {...base(size)}><path d="M19 10c.6-1.5 1.5-2 2-2-.2 1.2-.6 2-1 2.6.6.8 1 1.7 1 2.4v1h-2l-1 2.5V19h-3v-1.5h-4V19H8v-2c-2-1-3-3-3-5 0-3.5 3.5-6 7.5-6 2.5 0 5 1 6.5 4z" /><circle cx="16" cy="11" r=".6" fill="currentColor" /><path d="M3 9c0 1.5 1 2.5 2 2.5" /></svg>);
export const IconRoute = ({ size }: P) => (<svg {...base(size)}><circle cx="6" cy="19" r="2.5" /><circle cx="18" cy="5" r="2.5" /><path d="M8.5 19H16a3.5 3.5 0 0 0 0-7H8a3.5 3.5 0 0 1 0-7h7.5" /></svg>);
export const IconMore = ({ size }: P) => (<svg {...base(size)}><circle cx="12" cy="8" r="3.5" /><path d="M4.5 20a7.5 7.5 0 0 1 15 0" /></svg>);
export const IconPlus = ({ size }: P) => (<svg {...base(size)}><path d="M12 5v14M5 12h14" /></svg>);
export const IconMinus = ({ size }: P) => (<svg {...base(size)}><path d="M5 12h14" /></svg>);
export const IconTrash = ({ size }: P) => (<svg {...base(size)}><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>);
export const IconCheck = ({ size }: P) => (<svg {...base(size)}><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>);
export const IconSend = ({ size }: P) => (<svg {...base(size)}><path d="M5 12h14M13 6l6 6-6 6" /></svg>);
export const IconNav = ({ size }: P) => (<svg {...base(size)}><path d="M3 11l18-8-8 18-2-8-8-2z" /></svg>);
export const IconTag = ({ size }: P) => (<svg {...base(size)}><path d="M3 12V4h8l10 10-8 8L3 12z" /><circle cx="7.5" cy="8.5" r="1.3" /></svg>);
export const IconClose = ({ size }: P) => (<svg {...base(size)}><path d="M6 6l12 12M18 6L6 18" /></svg>);

export const Logo = () => (
  <svg width="64" height="64" viewBox="0 0 64 64" aria-hidden="true" class="logo">
    <rect width="64" height="64" rx="18" fill="var(--accent)" />
    <path d="M17 22h4l4 18h17l4-13H24" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" />
    <circle cx="27" cy="46" r="2.8" fill="#fff" /><circle cx="40" cy="46" r="2.8" fill="#fff" />
  </svg>
);
export const IconStar = ({ size }: P) => (<svg {...base(size)}><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" /></svg>);
export const IconReceipt = ({ size }: P) => (<svg {...base(size)}><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" /><path d="M9 8h6M9 12h6M9 16h4" /></svg>);
export const IconCamera = ({ size }: P) => (<svg {...base(size)}><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>);
export const IconPin = ({ size }: P) => (<svg {...base(size)}><path d="M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.5-6 11-6 11z" /><circle cx="12" cy="10" r="2.2" /></svg>);
export const IconCart = ({ size }: P) => (<svg {...base(size)}><path d="M3 4h2.5l2.2 11h10.6l2-8H6.6" /><circle cx="9" cy="19.5" r="1.4" /><circle cx="17" cy="19.5" r="1.4" /></svg>);
