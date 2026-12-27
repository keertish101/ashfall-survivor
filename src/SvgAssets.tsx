/**
 * Code-authored procedural SVG crests, character portraits, and element emblems.
 * Zero external photos or emoji primary icons.
 */
import type { ActiveSkillConfig } from '../game/config';

export function TitleEmblem() {
  return (
    <svg viewBox="0 0 64 64" className="w-10 h-10 shrink-0" aria-hidden="true">
      <path d="M32 4 L56 16 V36 C56 49 44 57 32 60 C20 57 8 49 8 36 V16 Z" fill="#141114" stroke="#d96b38" strokeWidth="2.2" />
      <path d="M32 10 L50 19 V35 C50 45 41 51 32 54 C23 51 14 45 14 35 V19 Z" fill="none" stroke="rgba(236,233,228,0.2)" strokeWidth="1" />
      <path d="M32 16 L36 30 L48 32 L36 36 L32 50 L28 36 L16 32 L28 30 Z" fill="#c22e3d" />
      <circle cx="32" cy="32" r="4.5" fill="#ece9e4" />
    </svg>
  );
}

export function KeeroPortrait({ className = 'w-11 h-11' }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <rect width="48" height="48" rx="4" fill="#1a1414" />
      <circle cx="24" cy="24" r="20" fill="#2c1b18" />
      {/* Dark warrior hair buns */}
      <circle cx="24" cy="10" r="5" fill="#141316" />
      <circle cx="15" cy="13" r="3.6" fill="#141316" />
      <circle cx="33" cy="13" r="3.6" fill="#141316" />
      {/* Shoulders & armor */}
      <path d="M6 46 Q10 33 24 33 Q38 33 42 46 Z" fill="#31353d" stroke="#d96b38" strokeWidth="1" />
      {/* Jaw & sculpted face */}
      <path d="M16 18 C16 12 32 12 32 18 L31 28 Q24 34 17 28 Z" fill="#b98567" />
      <path d="M16 18 Q24 11 32 18 L31 15 Q24 10 17 15 Z" fill="#141316" />
      {/* Diagonal scar */}
      <path d="M19 20 L27 29" stroke="#7a3228" strokeWidth="1.6" strokeLinecap="round" />
      {/* Glowing ember eyes */}
      <rect x="19" y="21" width="3.5" height="1.8" rx="0.5" fill="#f0823c" />
      <rect x="25.5" y="21" width="3.5" height="1.8" rx="0.5" fill="#f0823c" />
    </svg>
  );
}

export function AnnuPortrait({ className = 'w-11 h-11' }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <rect width="48" height="48" rx="4" fill="#17131f" />
      <circle cx="24" cy="24" r="20" fill="#281a30" />
      {/* Gothic cape */}
      <path d="M8 46 Q14 34 24 34 Q34 34 40 46 Z" fill="#23182b" stroke="#e86ca8" strokeWidth="1" />
      {/* Twin locks */}
      <path d="M14 21 L11 38 L17 34 Z" fill="#14111c" />
      <path d="M34 21 L37 38 L31 34 Z" fill="#14111c" />
      {/* Face */}
      <circle cx="24" cy="24" r="7.5" fill="#e3cfc8" />
      {/* Pink charm eyes */}
      <circle cx="21.2" cy="24.2" r="1.45" fill="#e86ca8" />
      <circle cx="26.8" cy="24.2" r="1.45" fill="#e86ca8" />
      {/* Wide gothic witch hat */}
      <ellipse cx="24" cy="18.5" rx="16.5" ry="3.8" fill="#1a1422" />
      <path d="M16 18 L25 4 L32 18 Z" fill="#1e1729" />
      <path d="M16.5 17.6 Q24 19.8 31.5 17.6" fill="none" stroke="#e86ca8" strokeWidth="2" />
    </svg>
  );
}

export function SkillIcon({
  element,
  color,
  className = 'w-4 h-4',
}: {
  element: ActiveSkillConfig['element'];
  color: string;
  className?: string;
}) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      {element === 'kinetic' && <path d="M4 16 C4 8 10 4 19 5 C12 8 10 12 10 19 Z" fill="none" stroke={color} strokeWidth="2.1" strokeLinejoin="round" />}
      {element === 'frost' && <path d="M12 2 L15 9 L22 12 L15 15 L12 22 L9 15 L2 12 L9 9 Z" fill="none" stroke={color} strokeWidth="2" />}
      {element === 'wind' && <path d="M4 9 H16 A3 3 0 1 0 13 6 M4 14 H19 A2.5 2.5 0 1 1 16.5 16.5 M7 19 H12" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" />}
      {element === 'arcane' && <><circle cx="12" cy="12" r="8" fill="none" stroke={color} strokeWidth="1.9" /><path d="M12 6 L16 12 L12 18 L8 12 Z" fill={color} /></>}
      {element === 'storm' && <path d="M13 2 L5 13 H11 L10 22 L19 10 H13 Z" fill={color} />}
      {element === 'fire' && <path d="M12 3 C14 7 19 9 19 14 A7 7 0 0 1 5 14 C5 10 8 8 9 6 C9.5 9 12 9 12 3 Z" fill={color} />}
      {element === 'venom' && <path d="M12 3 C16 9 19 12 19 15 A7 7 0 0 1 5 15 C5 12 8 9 12 3 Z" fill="none" stroke={color} strokeWidth="2.1" />}
      {element === 'shadow' && <path d="M4 18 L19 5 M19 5 H12 M19 5 V12" fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  );
}
