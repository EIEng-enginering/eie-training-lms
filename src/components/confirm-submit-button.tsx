"use client";

import { useFormStatus } from "react-dom";
import { cn } from "@/lib/utils";

type ConfirmSubmitButtonProps = {
  label: string;
  pendingLabel?: string;
  confirmMessage: string;
  className?: string;
};

export function ConfirmSubmitButton({
  label,
  pendingLabel = "Working...",
  confirmMessage,
  className,
}: ConfirmSubmitButtonProps) {
  const { pending } = useFormStatus();

  return (
    <button
      type="submit"
      disabled={pending}
      onClick={(event) => {
        if (!window.confirm(confirmMessage)) {
          event.preventDefault();
        }
      }}
      className={cn(
        "inline-flex items-center justify-center rounded-full bg-[color:var(--danger)] px-5 py-3 text-sm font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-70",
        className,
      )}
    >
      {pending ? pendingLabel : label}
    </button>
  );
}
