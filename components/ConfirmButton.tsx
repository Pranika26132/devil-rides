"use client";

import { useFormStatus } from "react-dom";

/** A submit button that asks "are you sure?" first. */
export default function ConfirmButton({
  message,
  children,
  className = "btn-secondary",
  pendingText = "Working…",
}: {
  message?: string;
  children: React.ReactNode;
  className?: string;
  pendingText?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      className={className}
      disabled={pending}
      onClick={(e) => {
        if (message && !window.confirm(message)) e.preventDefault();
      }}
    >
      {pending ? pendingText : children}
    </button>
  );
}
