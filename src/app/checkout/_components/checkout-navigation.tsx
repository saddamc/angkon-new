import Link from "next/link";
import { ArrowLeft, ArrowRight, Loader2, Lock } from "lucide-react";

interface CheckoutNavigationProps {
  backHref?: string;
  backLabel: string;
  onBack?: () => void;
  primaryLabel: string;
  loadingLabel?: string;
  onPrimary: () => void;
  primaryTone?: "burgundy" | "gold";
  showArrow?: boolean;
  showLock?: boolean;
  loading?: boolean;
  disabled?: boolean;
}

export function CheckoutNavigation({
  backHref,
  backLabel,
  onBack,
  primaryLabel,
  loadingLabel = "Processing…",
  onPrimary,
  primaryTone = "burgundy",
  showArrow = false,
  showLock = false,
  loading = false,
  disabled = false,
}: CheckoutNavigationProps) {
  const primaryClasses =
    primaryTone === "gold"
      ? "bg-[#E7BB65] text-[#271719] hover:bg-[#dcb057] focus-visible:ring-[#781426]"
      : "bg-[#781426] text-white hover:bg-[#4B0B18] focus-visible:ring-[#E7BB65]";

  return (
    <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
      {backHref ? (
        <Link
          href={backHref}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-2 py-2.5 text-sm font-medium text-[#77716E] transition hover:text-[#781426] sm:justify-start"
        >
          <ArrowLeft aria-hidden="true" className="h-4 w-4" />
          <span>{backLabel}</span>
        </Link>
      ) : (
        <button
          type="button"
          onClick={onBack}
          disabled={loading}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-2 py-2.5 text-sm font-medium text-[#77716E] transition hover:text-[#781426] disabled:opacity-50 cursor-pointer sm:justify-start"
        >
          <ArrowLeft aria-hidden="true" className="h-4 w-4" />
          <span>{backLabel}</span>
        </button>
      )}

      <button
        type="button"
        onClick={onPrimary}
        disabled={disabled || loading}
        className={`inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full px-7 py-3 text-sm font-bold shadow-xs transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-55 cursor-pointer sm:w-auto sm:rounded-xl ${primaryClasses}`}
      >
        {loading ? (
          <>
            <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
            <span>{loadingLabel}</span>
          </>
        ) : (
          <>
            {showLock && <Lock aria-hidden="true" className="h-4 w-4" />}
            <span>{primaryLabel}</span>
            {showArrow && <ArrowRight aria-hidden="true" className="h-4 w-4" />}
          </>
        )}
      </button>
    </div>
  );
}
