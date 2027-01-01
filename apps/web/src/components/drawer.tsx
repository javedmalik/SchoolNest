"use client";
import { useEffect, useRef, type ReactNode } from "react";
import { IconX } from "@tabler/icons-react";
export function Drawer({ open, title, id, edge, onClose, children }: {
  open: boolean; title: string; id: string; edge: "left" | "right"; onClose: () => void; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);
  return <dialog ref={ref} id={id} className="drawer" data-edge={edge} aria-labelledby={id + "-title"}
    onCancel={onClose} onClose={onClose} onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="drawer-inner">
      <div className="drawer-heading"><h2 id={id + "-title"}>{title}</h2><button className="icon-button" type="button" aria-label={"Close " + title} onClick={onClose}><IconX size={20} aria-hidden /></button></div>
      <div className="drawer-content">{children}</div>
    </div>
  </dialog>;
}
