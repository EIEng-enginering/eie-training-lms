type StatusBadgeProps = {
  label: string;
  variant?: "success" | "warning" | "danger" | "neutral";
};

export function StatusBadge({ label, variant = "neutral" }: StatusBadgeProps) {
  return (
    <span className="status-pill" data-variant={variant}>
      {label}
    </span>
  );
}
