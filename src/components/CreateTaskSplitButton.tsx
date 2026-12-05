import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import TablerIcon from './TablerIcon';

interface CreateTaskSplitButtonProps {
    onStartFromScratch: () => void;
    onCreateFromTemplate: () => void;
    compact?: boolean;
}

export default function CreateTaskSplitButton({ onStartFromScratch, onCreateFromTemplate, compact = false }: CreateTaskSplitButtonProps) {
    const [open, setOpen] = useState(false);
    const menuId = useId();
    const rootRef = useRef<HTMLDivElement>(null);
    const toggleRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const initialOption = useRef<'first' | 'last'>('first');

    const menuItems = () => Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);

    useEffect(() => {
        if (!open) return;
        const closeOnOutsidePress = (event: PointerEvent) => {
            if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
        };
        document.addEventListener('pointerdown', closeOnOutsidePress, true);
        const items = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);
        const target = initialOption.current === 'last' ? items[items.length - 1] : items[0];
        target?.focus();
        return () => document.removeEventListener('pointerdown', closeOnOutsidePress, true);
    }, [open]);

    const openAt = (option: 'first' | 'last') => {
        initialOption.current = option;
        setOpen(true);
    };

    const dismiss = () => {
        toggleRef.current?.focus();
        setOpen(false);
    };

    const choose = (action: () => void) => {
        dismiss();
        action();
    };

    const handleMenuKey = (event: KeyboardEvent<HTMLDivElement>) => {
        const items = menuItems();
        const index = items.indexOf(document.activeElement as HTMLButtonElement);
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            dismiss();
            return;
        }
        if (event.key === 'Tab') {
            // The hidden-from-tab-order menu must not swallow native Tab navigation.
            dismiss();
            return;
        }
        if (!items.length) return;
        const next = event.key === 'Home' ? 0
            : event.key === 'End' ? items.length - 1
            : event.key === 'ArrowDown' ? (index + 1) % items.length
            : event.key === 'ArrowUp' ? (index - 1 + items.length) % items.length
            : -1;
        if (next >= 0) {
            event.preventDefault();
            items[next]?.focus();
        }
    };

    return (
        <div
            ref={rootRef}
            className="create-task-split"
            onBlur={(event) => {
                if (!rootRef.current?.contains(event.relatedTarget)) setOpen(false);
            }}
        >
            <button type="button" onClick={onStartFromScratch} className="create-task-split-main" title="Create new Task (Alt/Option + N)">
                <TablerIcon name="add" className="text-base" /> {compact ? 'Create' : 'Create Task'}
            </button>
            <button
                ref={toggleRef}
                type="button"
                className="create-task-split-toggle"
                aria-label="More task creation options"
                aria-haspopup="menu"
                aria-expanded={open}
                aria-controls={open ? menuId : undefined}
                onClick={() => open ? setOpen(false) : openAt('first')}
                onKeyDown={(event) => {
                    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                        event.preventDefault();
                        openAt(event.key === 'ArrowUp' ? 'last' : 'first');
                    }
                }}
            >
                <TablerIcon name="expand_more" className={`text-base transition-transform ${open ? 'rotate-180' : ''}`} />
            </button>
            {open ? (
                <div ref={menuRef} id={menuId} className="create-task-split-menu" role="menu" aria-label="Create task options" onKeyDown={handleMenuKey}>
                    <button type="button" role="menuitem" tabIndex={-1} onClick={() => choose(onStartFromScratch)}>
                        <TablerIcon name="add" /> <span><strong>Start from scratch</strong><small>Open a blank Task</small></span>
                    </button>
                    <button type="button" role="menuitem" tabIndex={-1} onClick={() => choose(onCreateFromTemplate)}>
                        <TablerIcon name="shelves" /> <span><strong>Create from a template</strong><small>Browse Task templates</small></span>
                    </button>
                </div>
            ) : null}
        </div>
    );
}
