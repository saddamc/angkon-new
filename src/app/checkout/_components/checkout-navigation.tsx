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
  /**
   * Soft-disabled: the button looks muted and shows `blockedLabel`, but stays clickable
   * so the page can explain what is missing (for example the terms checkbox).
   */
  blocked?: boolean;
  blockedLabel?: string;
  /** Hide the primary button (it is rendered elsewhere, e.g. inside the order summary). */
  hidePrimary?: boolean;
  /** Show the primary button only below the lg breakpoint (desktop shows it in the order summary). */
  primaryMobileOnly?: boolean;
}

type PrimaryButtonProps = Pick<
  CheckoutNavigationProps,
  | "primaryLabel"
  | "loadingLabel"
  | "onPrimary"
  | "primaryTone"
  | "showArrow"
  | "showLock"
  | "loading"
  | "disabled"
  | "blocked"
  | "blockedLabel"
> & { fullWidth?: boolean };

export function CheckoutPrimaryButton({
  primaryLabel,
  loadingLabel = "Processing…",
  onPrimary,
  primaryTone = "burgundy",
  showArrow = false,
  showLock = false,
  loading = false,
  disabled = false,
  blocked = false,
  blockedLabel,
  fullWidth = false,
}: PrimaryButtonProps) {
  const primaryClasses = blocked
    ? "bg-[#E4DCD6] text-[#6B5B57] border border-dashed border-[#B9A8A0] hover:bg-[#DDD3CC]"
    : primaryTone === "gold"
      ? "bg-[#E7BB65] text-[#271719] hover:bg-[#dcb057] focus-visible:ring-[#781426]"
      : "bg-[#781426] text-white hover:bg-[#4B0B18] focus-visible:ring-[#E7BB65]";

  return (
    <button
      type="button"
      onClick={onPrimary}
      disabled={disabled || loading}
      aria-disabled={blocked || undefined}
      className={`inline-flex min-h-[48px] items-center justify-center gap-2 rounded-lg px-7 py-3 font-sans text-sm font-bold tabular-nums transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-55 cursor-pointer ${
        fullWidth ? "w-full" : "w-full sm:w-auto"
      } ${primaryClasses}`}
    >
      {loading ? (
        <>
          <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
          <span>{loadingLabel}</span>
        </>
      ) : (
        <>
          {showLock && <Lock aria-hidden="true" className="h-4 w-4" />}
          <span>{blocked && blockedLabel ? blockedLabel : primaryLabel}</span>
          {showArrow && <ArrowRight aria-hidden="true" className="h-4 w-4" />}
        </>
      )}
    </button>
  );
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
  blocked = false,
  blockedLabel,
  hidePrimary = false,
  primaryMobileOnly = false,
}: CheckoutNavigationProps) {
  return (
    <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
      {backHref ? (
        <Link
          href={backHref}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-2 py-2.5 text-sm font-medium text-[#77716E] transition hover:text-[#781426] sm:justify-start"
        >
          <ArrowLeft aria-hidden="true" className="h-4 w-4" />
          <span>{backLabel}</span>
        </Link>
      ) : (
        <button
          type="button"
          onClick={onBack}
          disabled={loading}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-2 py-2.5 text-sm font-medium text-[#77716E] transition hover:text-[#781426] disabled:opacity-50 cursor-pointer sm:justify-start"
        >
          <ArrowLeft aria-hidden="true" className="h-4 w-4" />
          <span>{backLabel}</span>
        </button>
      )}

      {!hidePrimary && (
        <div
          className={
            primaryMobileOnly
              ? "w-full sm:w-auto lg:hidden"
              : "w-full sm:w-auto"
          }
        >
          <CheckoutPrimaryButton
            primaryLabel={primaryLabel}
            loadingLabel={loadingLabel}
            onPrimary={onPrimary}
            primaryTone={primaryTone}
            showArrow={showArrow}
            showLock={showLock}
            loading={loading}
            disabled={disabled}
            blocked={blocked}
            blockedLabel={blockedLabel}
          />
        </div>
      )}
    </div>
  );
}
