import { X } from 'lucide-react';

interface ShortcutsModalProps {
  onClose: () => void;
}

const GROUPS = [
  {
    title: 'Selection',
    items: [
      { keys: 'Ctrl / ⌘ + A', desc: 'Select all photos in view' },
      { keys: 'Shift + Click', desc: 'Select a range of photos' },
      { keys: 'Ctrl / ⌘ + D', desc: 'Clear selection' },
      { keys: 'Esc', desc: 'Close dialog or clear selection' },
    ],
  },
  {
    title: 'Navigation',
    items: [
      { keys: '1', desc: 'Switch to Library' },
      { keys: '2', desc: 'Switch to Editor' },
      { keys: 'P', desc: 'Full-screen album preview' },
      { keys: '← / →', desc: 'Previous or next spread' },
      { keys: '+ / − / 0', desc: 'Zoom in, out, or reset' },
      { keys: 'G', desc: 'Toggle bleed and safe guides' },
    ],
  },
  {
    title: 'Editing',
    items: [
      { keys: 'Ctrl / ⌘ + Z', desc: 'Undo last change' },
      { keys: 'Ctrl / ⌘ + Shift + Z', desc: 'Redo change' },
      { keys: 'Ctrl / ⌘ + X', desc: 'Cut selected photo or element' },
      { keys: 'Ctrl / ⌘ + C', desc: 'Copy selected photo or element' },
      { keys: 'Ctrl / ⌘ + V', desc: 'Paste into current chapter or page' },
      { keys: 'L', desc: 'Lock or unlock element or page' },
      { keys: 'R', desc: 'Auto-adjust active page layout' },
      { keys: 'T', desc: 'Add text block' },
      { keys: 'F', desc: 'Toggle favorite' },
      { keys: 'H', desc: 'Toggle hero shot' },
      { keys: 'Delete', desc: 'Remove selected item' },
    ],
  },
  {
    title: 'File and layout',
    items: [
      { keys: 'Ctrl / ⌘ + S', desc: 'Save .folio project file' },
      { keys: 'Ctrl / ⌘ + I', desc: 'Import photos' },
      { keys: 'Ctrl / ⌘ + E', desc: 'Open export dialog' },
      { keys: 'Ctrl / ⌘ + ,', desc: 'Open album settings' },
      { keys: 'Drag border', desc: 'Resize sidebar or filmstrip' },
      { keys: 'Double-click border', desc: 'Reset panel size' },
      { keys: '?', desc: 'Show shortcuts' },
    ],
  },
];

export function ShortcutsModal({ onClose }: ShortcutsModalProps) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard shortcuts"
      className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-[#111315]/45 p-4 backdrop-blur-[2px] sm:p-6"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="animate-panel-in flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-[#E2E5EA] bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#E2E5EA] px-6 py-4">
          <div>
            <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-[#111315]">Keyboard shortcuts</h2>
            <p className="mt-0.5 text-[12px] text-[#666E7A]">Shortcuts pause while typing in a text field.</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shortcuts"
            className="btn-press rounded-md p-2 text-[#4B525C] hover:bg-[#F1F2F5] hover:text-[#111315]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="thin-scroll grid grid-cols-1 gap-6 overflow-y-auto p-6 sm:grid-cols-2">
          {GROUPS.map((group) => (
            <div key={group.title}>
              <h3 className="mb-2 text-[12px] font-semibold text-[#111315]">{group.title}</h3>
              <dl className="divide-y divide-[#E2E5EA] border-y border-[#E2E5EA]">
                {group.items.map((item) => (
                  <div key={item.keys} className="flex items-center justify-between gap-3 py-2 text-[12px]">
                    <dt className="text-[#4B525C]">{item.desc}</dt>
                    <dd className="shrink-0">
                      <kbd className="whitespace-nowrap rounded-[3px] border border-[#E2E5EA] bg-[#F7F8FA] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#111315]">
                        {item.keys}
                      </kbd>
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
