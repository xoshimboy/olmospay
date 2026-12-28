import { Home, Gamepad2, Clock, User } from 'lucide-react';
import type { I18nDict } from '../data/i18n';
import type { PageId } from '../types';

interface BottomNavProps {
  activePage: PageId;
  t: I18nDict;
  onNavigate: (page: PageId) => void;
}

export function BottomNav({ activePage, t, onNavigate }: BottomNavProps) {
  const items: Array<{ id: PageId; label: string; icon: typeof Home }> = [
    { id: 'p-home', label: t.navHome, icon: Home },
    { id: 'p-games', label: t.navGames, icon: Gamepad2 },
    { id: 'p-history', label: t.navHistory, icon: Clock },
    { id: 'p-profile', label: t.navProfile, icon: User },
  ];

  return (
    <nav
      aria-label="Mobile navigation"
      className="ios-bottom-nav fixed z-40"
    >
      <div className="grid h-[66px] grid-cols-4 items-stretch gap-1">
        {items.map((item) => {
          const Icon = item.icon;
          const active = activePage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              aria-current={active ? 'page' : undefined}
              className={`ios-bottom-nav__item flex flex-col items-center justify-center gap-1 rounded-[25px] cursor-pointer ${
                active ? 'is-active' : ''
              }`}
            >
              <Icon size={21} strokeWidth={active ? 2.2 : 1.9} />
              <span className="text-[10.5px] font-bold leading-none whitespace-nowrap">{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
