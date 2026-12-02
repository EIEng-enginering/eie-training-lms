"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type MenuItem = { label: string; text: string };
type MenuState = { x: number; y: number; items: MenuItem[] } | null;

const FIELD_SELECTOR = "input, textarea, select, [contenteditable='true']";
const PANEL_SELECTOR = "section, article, fieldset, dialog, [role='dialog'], [role='tabpanel'], .card, [class*='panel'], [class*='card']";

function clean(text: string) {
  return text.replace(/ /g, " ").replace(/[ \t]+\n/g, "\n").trim();
}

function cellText(cell: Element) {
  return clean((cell as HTMLElement).innerText ?? cell.textContent ?? "").replace(/\s*\n\s*/g, " ");
}

function rowToTsv(row: Element) {
  return Array.from(row.children).map(cellText).join("\t");
}

function tableToTsv(table: Element) {
  return Array.from(table.querySelectorAll("tr")).map(rowToTsv).join("\n");
}

function fieldLabel(field: HTMLElement) {
  const labelled = field.getAttribute("aria-label");
  if (labelled) return labelled;
  const id = field.getAttribute("id");
  const byFor = id ? document.querySelector(`label[for="${CSS.escape(id)}"]`) : null;
  const wrapping = field.closest("label");
  const label = byFor ?? wrapping;
  return label ? clean((label as HTMLElement).innerText).split("\n")[0] : field.getAttribute("name") ?? "";
}

function fieldValue(field: HTMLElement) {
  if (field instanceof HTMLSelectElement) return field.selectedOptions[0]?.text ?? field.value;
  if (field instanceof HTMLInputElement) {
    if (field.type === "checkbox" || field.type === "radio") return field.checked ? "yes" : "no";
    if (field.type === "password" || field.type === "hidden" || field.type === "file") return null;
  }
  return (field as HTMLInputElement).value ?? null;
}

/** Visible text of a panel plus the current values of any form fields inside it. */
function panelToText(panel: HTMLElement) {
  const fields = Array.from(panel.querySelectorAll<HTMLElement>(FIELD_SELECTOR))
    .map((field) => {
      const value = fieldValue(field);
      if (value === null || value === "") return null;
      const label = fieldLabel(field);
      return label ? `${label}: ${value}` : value;
    })
    .filter((line): line is string => line !== null);
  const text = clean(panel.innerText);
  return fields.length ? `${text}\n\nField values\n${fields.join("\n")}` : text;
}

function buildItems(target: HTMLElement): MenuItem[] {
  const items: MenuItem[] = [];
  const selection = window.getSelection()?.toString() ?? "";
  if (selection.trim()) items.push({ label: "Copy selection", text: selection });

  const cell = target.closest("td, th");
  const row = target.closest("tr");
  const table = target.closest("table");
  if (cell) items.push({ label: "Copy cell", text: cellText(cell) });
  if (row) items.push({ label: "Copy row", text: rowToTsv(row) });
  if (table) items.push({ label: "Copy table (paste into Excel)", text: tableToTsv(table) });

  const own = clean(target.innerText ?? "");
  if (!cell && own && own.length <= 500) items.push({ label: "Copy this text", text: own });

  const panel = target.closest<HTMLElement>(PANEL_SELECTOR);
  if (panel) items.push({ label: "Copy panel (text + field values)", text: panelToText(panel) });

  const main = document.querySelector<HTMLElement>("main");
  if (main) items.push({ label: "Copy whole page", text: panelToText(main) });
  return items.filter((item) => item.text.length > 0);
}

async function writeClipboard(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
}

/**
 * Right-click anywhere on a calculation screen to copy a value, row, table,
 * panel or page. Hold Shift for the browser's own menu; form fields keep it.
 */
export function CopyAnywhere() {
  const [menu, setMenu] = useState<MenuState>(null);
  const [toast, setToast] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const close = useCallback(() => setMenu(null), []);

  useEffect(() => {
    function onContextMenu(event: MouseEvent) {
      const target = event.target as HTMLElement | null;
      if (!target || event.shiftKey || target.closest(FIELD_SELECTOR)) return;
      const items = buildItems(target);
      if (items.length === 0) return;
      event.preventDefault();
      setMenu({
        x: Math.min(event.clientX, window.innerWidth - 280),
        y: Math.min(event.clientY, window.innerHeight - (items.length * 34 + 16)),
        items,
      });
    }
    function onPointerDown(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) close();
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") close();
    }
    document.addEventListener("contextmenu", onContextMenu);
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("contextmenu", onContextMenu);
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", close, true);
    };
  }, [close]);

  async function choose(item: MenuItem) {
    close();
    const ok = await writeClipboard(item.text);
    setToast(ok ? `${item.label.replace(/ \(.*\)/, "")} - copied` : "Copy failed");
    window.setTimeout(() => setToast(null), 1800);
  }

  return (
    <>
      {menu ? (
        <div
          ref={menuRef}
          role="menu"
          style={{
            position: "fixed",
            left: menu.x,
            top: menu.y,
            zIndex: 100000,
            minWidth: 260,
            padding: 4,
            background: "#fff",
            color: "#0f2742",
            border: "1px solid #c5d0dd",
            borderRadius: 8,
            boxShadow: "0 8px 24px rgba(15, 39, 66, 0.22)",
            font: "14px/1.2 system-ui, sans-serif",
          }}
        >
          {menu.items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              onClick={() => void choose(item)}
              style={{
                display: "block",
                width: "100%",
                padding: "8px 12px",
                textAlign: "left",
                background: "transparent",
                border: 0,
                borderRadius: 6,
                cursor: "pointer",
                color: "inherit",
                font: "inherit",
              }}
              onMouseEnter={(e) => (e.currentTarget.style.background = "#e8eff7")}
              onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
      {toast ? (
        <div
          role="status"
          style={{
            position: "fixed",
            right: 20,
            bottom: 20,
            zIndex: 100000,
            padding: "8px 14px",
            background: "#0f2742",
            color: "#fff",
            borderRadius: 8,
            font: "14px system-ui, sans-serif",
          }}
        >
          {toast}
        </div>
      ) : null}
    </>
  );
}
