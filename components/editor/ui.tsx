"use client";

import * as Dialog from "@radix-ui/react-dialog";
import * as Dropdown from "@radix-ui/react-dropdown-menu";
import { ChevronRight, X } from "lucide-react";
import Link from "next/link";
import Image from "next/image";
import type { ButtonHTMLAttributes, ReactNode } from "react";

export function Brand({ href = "/start/" }: { href?: string }) {
  return (
    <Link href={href} className="brand">
      <span className="brand-mark">
        <Image
          src="/brand/icon-96.png"
          width={34}
          height={34}
          alt=""
          priority
        />
      </span>
      <span>PDFKit</span>
    </Link>
  );
}

export function IconButton({
  name,
  children,
  className = "",
  pressed,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  name: string;
  children: ReactNode;
  pressed?: boolean;
}) {
  return (
    <button
      type="button"
      className={`icon-button ${className}`}
      aria-label={name}
      title={name}
      aria-pressed={pressed}
      {...props}
    >
      {children}
    </button>
  );
}

type MenuEntry = {
  label: string;
  action: () => void;
  icon?: ReactNode;
  shortcut?: string;
  disabled?: boolean;
  separator?: boolean;
};
export function Menu({
  label,
  trigger,
  entries,
  align = "start",
}: {
  label: string;
  trigger: ReactNode;
  entries: MenuEntry[];
  align?: "start" | "end";
}) {
  return (
    <Dropdown.Root>
      <Dropdown.Trigger asChild>{trigger}</Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content
          className="menu"
          collisionPadding={12}
          sideOffset={6}
          align={align}
          aria-label={label}
        >
          {entries.map((entry) => (
            <div key={entry.label}>
              {entry.separator && (
                <Dropdown.Separator className="menu-divider" />
              )}
              <Dropdown.Item
                disabled={entry.disabled}
                onSelect={entry.action}
                className="menu-item"
              >
                {entry.icon}
                <span>{entry.label}</span>
                {entry.shortcut && <kbd>{entry.shortcut}</kbd>}
              </Dropdown.Item>
            </div>
          ))}
        </Dropdown.Content>
      </Dropdown.Portal>
    </Dropdown.Root>
  );
}

export function Modal({
  title,
  description,
  close,
  children,
  wide = false,
}: {
  title: string;
  description?: string;
  close: () => void;
  children?: ReactNode;
  wide?: boolean;
}) {
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content
          className={`dialog-content ${wide ? "dialog-wide" : ""}`}
          aria-describedby={description ? undefined : ""}
        >
          <div className="dialog-top">
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close asChild>
              <IconButton name="Close dialog">
                <X size={18} />
              </IconButton>
            </Dialog.Close>
          </div>
          {description && (
            <Dialog.Description className="dialog-description">
              {description}
            </Dialog.Description>
          )}
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function ActionRow({
  icon,
  children,
  onClick,
  disabled,
}: {
  icon: ReactNode;
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className="action-row"
      onClick={onClick}
      disabled={disabled}
    >
      {icon}
      <span>{children}</span>
      <ChevronRight size={15} className="action-chevron" />
    </button>
  );
}
