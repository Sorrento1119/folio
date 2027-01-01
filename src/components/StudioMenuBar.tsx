import { useEffect, useRef, useState } from 'react';

export interface StudioMenuItem {
  id: string;
  label: string;
  shortcut?: string;
  disabled?: boolean;
  checked?: boolean;
  danger?: boolean;
  separatorBefore?: boolean;
  onSelect: () => void;
}

export interface StudioMenuGroup {
  id: string;
  label: string;
  items: StudioMenuItem[];
}

interface StudioMenuBarProps {
  menus: StudioMenuGroup[];
}

export function StudioMenuBar({ menus }: StudioMenuBarProps) {
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openMenuId) return;
    const onPointerDown = (e: PointerEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setOpenMenuId(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenuId(null);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenuId]);

  return (
    <div
      ref={barRef}
      role="menubar"
      aria-label="Studio menu bar"
      className="relative flex items-center gap-0.5"
    >
      {menus.map((menu) => {
        const isOpen = openMenuId === menu.id;
        return (
          <div key={menu.id} className="relative">
            <button
              type="button"
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={isOpen}
              onClick={() => setOpenMenuId((cur) => (cur === menu.id ? null : menu.id))}
              onMouseEnter={() => {
                if (openMenuId && openMenuId !== menu.id) {
                  setOpenMenuId(menu.id);
                }
              }}
              className={`btn-press whitespace-nowrap rounded px-2 py-1 text-[12px] font-medium transition-colors ${
                isOpen
                  ? 'bg-[#ECEEF1] text-[#111315]'
                  : 'text-[#4B525C] hover:bg-[#F1F2F5] hover:text-[#111315]'
              }`}
            >
              {menu.label}
            </button>

            {isOpen && (
              <div
                role="menu"
                aria-label={`${menu.label} menu`}
                className="animate-panel-in absolute left-0 top-[calc(100%+4px)] z-50 min-w-[228px] rounded-md border border-[#E2E5EA] bg-white py-1.5 shadow-xl"
              >
                {menu.items.map((item) => (
                  <div key={item.id}>
                    {item.separatorBefore && (
                      <div className="my-1 border-t border-[#E2E5EA]" role="separator" />
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      disabled={item.disabled}
                      onClick={() => {
                        setOpenMenuId(null);
                        item.onSelect();
                      }}
                      className={`flex w-full items-center justify-between gap-4 px-3 py-1.5 text-left text-[12px] transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                        item.danger
                          ? 'text-[#B42318] hover:bg-[#FEF3F2]'
                          : 'text-[#111315] hover:bg-[#F1F2F5]'
                      }`}
                    >
                      <span className="flex items-center gap-2 whitespace-nowrap">
                        <span
                          aria-hidden="true"
                          className="inline-block w-3 text-center text-[11px] font-semibold text-[#1D4ED8]"
                        >
                          {item.checked ? '✓' : ''}
                        </span>
                        {item.label}
                      </span>
                      {item.shortcut && (
                        <span className="whitespace-nowrap font-mono text-[10px] text-[#666E7A]">
                          {item.shortcut}
                        </span>
                      )}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
