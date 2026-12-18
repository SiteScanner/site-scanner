import { Check, Clock, Loader2, X } from "lucide-react";
import type {
  Confidence,
  FindingStatus,
  RiskGrade,
  ScanProfile,
  ScanStatus,
  Severity,
} from "@/lib/types";
import { cn } from "@/lib/utils";

const SEVERITY_MAP: Record<
  Severity,
  { cls: string; dot: string; label: string }
> = {
  critical: {
    cls: "bg-[#fef2f2] text-[#b91c1c] border-[#fecaca]",
    dot: "bg-[#dc2626]",
    label: "Critical",
  },
  high: {
    cls: "bg-[#fff7ed] text-[#c2410c] border-[#fed7aa]",
    dot: "bg-[#ea580c]",
    label: "High",
  },
  medium: {
    cls: "bg-[#fffbeb] text-[#b45309] border-[#fde68a]",
    dot: "bg-[#d97706]",
    label: "Medium",
  },
  low: {
    cls: "bg-[#fcf4f1] text-[#d95d39] border-[#ecc5b8]",
    dot: "bg-[#e27252]",
    label: "Low",
  },
  info: {
    cls: "bg-[#f9f9fb] text-[#475569] border-[#e4e6ec]",
    dot: "bg-[#60646c]",
    label: "Info",
  },
};

export function SeverityBadge({
  severity,
  className,
}: {
  severity: Severity;
  className?: string;
}) {
  const s = SEVERITY_MAP[severity];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-semibold leading-4",
        s.cls,
        className
      )}
    >
      <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", s.dot)} />
      {s.label}
    </span>
  );
}

export function ConfidenceBadge({ confidence }: { confidence: Confidence }) {
  if (confidence === "confirmed") {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-[#bbf7d0] bg-[#f0fdf4] px-2 py-0.5 text-[11px] font-medium leading-4 text-[#15803d]">
        <Check className="h-3 w-3 stroke-[2.5]" />
        Confirmed
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-md border border-[#fde68a] bg-[#fffbeb] px-2 py-0.5 text-[11px] font-medium leading-4 text-[#b45309]">
      <Clock className="h-3 w-3" />
      Likely
    </span>
  );
}

const GRADE_STYLES: Record<RiskGrade, string> = {
  A: "border-[#bbf7d0] bg-[#f0fdf4] text-[#15803d]",
  B: "border-[#ecc5b8] bg-[#fcf4f1] text-[#d95d39]",
  C: "border-[#fde68a] bg-[#fffbeb] text-[#b45309]",
  D: "border-[#fed7aa] bg-[#fff7ed] text-[#c2410c]",
  F: "border-[#fecaca] bg-[#fef2f2] text-[#b91c1c]",
};

export function RiskGradeBadge({
  grade,
  size = "sm",
}: {
  grade: RiskGrade | null | undefined;
  size?: "sm" | "lg";
}) {
  if (!grade) {
    return (
      <span
        className={cn(
          "inline-flex items-center justify-center rounded-lg border border-[#e4e6ec] bg-[#f9f9fb] font-mono font-semibold text-[#60646c]",
          size === "lg" ? "h-11 w-11 text-lg" : "h-7 w-7 text-xs"
        )}
      >
        —
      </span>
    );
  }
  return (
    <span
      className={cn(
        "inline-flex items-center justify-center rounded-lg border font-bold",
        GRADE_STYLES[grade],
        size === "lg" ? "h-11 w-11 text-lg" : "h-7 w-7 text-xs"
      )}
    >
      {grade}
    </span>
  );
}

export function ScanStatusBadge({ status }: { status: ScanStatus }) {
  const map: Record<
    ScanStatus,
    { label: string; cls: string; icon?: React.ReactNode }
  > = {
    queued: {
      label: "Queued",
      cls: "border-[#e4e6ec] bg-[#f9f9fb] text-[#475569]",
      icon: <Clock className="h-3 w-3" />,
    },
    running: {
      label: "Running",
      cls: "border-[#ecc5b8] bg-[#fcf4f1] text-[#d95d39]",
      icon: <Loader2 className="h-3 w-3 animate-spin" />,
    },
    completed: {
      label: "Completed",
      cls: "border-[#bbf7d0] bg-[#f0fdf4] text-[#15803d]",
      icon: <Check className="h-3 w-3 stroke-[2.5]" />,
    },
    failed: {
      label: "Failed",
      cls: "border-[#fecaca] bg-[#fef2f2] text-[#b91c1c]",
      icon: <X className="h-3 w-3" />,
    },
    cancelled: {
      label: "Canceled",
      cls: "border-[#e4e6ec] bg-[#f9f9fb] text-[#60646c]",
    },
  };
  const item = map[status];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium leading-4",
        item.cls
      )}
    >
      {item.icon}
      {item.label}
    </span>
  );
}

export function ProfileBadge({ profile }: { profile: ScanProfile }) {
  const label =
    profile === "ai_full"
      ? "Full AI Audit"
      : profile === "deep"
        ? "Deep scan"
        : profile === "standard"
          ? "Standard"
          : "Safe recon";
  return (
    <span
      className={
        profile === "ai_full"
          ? "inline-flex items-center rounded-md border border-[#f2d6cc] bg-[#fcf4f1] px-2 py-0.5 text-[11px] font-semibold leading-4 text-[#d95d39]"
          : "inline-flex items-center rounded-md border border-[#e4e6ec] bg-[#f9f9fb] px-2 py-0.5 text-[11px] font-medium leading-4 text-[#334155]"
      }
    >
      {label}
    </span>
  );
}

export function FindingStatusBadge({ status }: { status: FindingStatus }) {
  const map: Record<FindingStatus, { label: string; cls: string; dot: string }> = {
    open: {
      label: "Open",
      cls: "border-[#e4e6ec] bg-white text-[#15191e]",
      dot: "bg-[#dc2626]",
    },
    in_progress: {
      label: "In review",
      cls: "border-[#fde68a] bg-[#fffbeb] text-[#92400e]",
      dot: "bg-[#d97706]",
    },
    fixed: {
      label: "Resolved",
      cls: "border-[#bbf7d0] bg-[#f0fdf4] text-[#15803d]",
      dot: "bg-[#16a34a]",
    },
    accepted_risk: {
      label: "Accepted",
      cls: "border-[#e4e6ec] bg-[#f9f9fb] text-[#475569]",
      dot: "bg-[#60646c]",
    },
    false_positive: {
      label: "Dismissed",
      cls: "border-[#e4e6ec] bg-[#f9f9fb] text-[#60646c]",
      dot: "bg-[#8b8d98]",
    },
  };
  const item = map[status];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium leading-4",
        item.cls
      )}
    >
      <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", item.dot)} />
      {item.label}
    </span>
  );
}

export function VerificationBadge({ verified }: { verified: boolean }) {
  return verified ? (
    <span className="inline-flex items-center gap-1 rounded-md border border-[#bbf7d0] bg-[#f0fdf4] px-2 py-0.5 text-[11px] font-medium leading-4 text-[#15803d]">
      <Check className="h-3 w-3 stroke-[2.5]" />
      Verified
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 rounded-md border border-[#fde68a] bg-[#fffbeb] px-2 py-0.5 text-[11px] font-medium leading-4 text-[#b45309]">
      <Clock className="h-3 w-3" />
      Pending
    </span>
  );
}
