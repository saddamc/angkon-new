import { Check } from "lucide-react";

interface CheckoutStepIndicatorProps {
  currentStep: 1 | 2;
  onStepClick: (step: 1 | 2) => void;
}

export function CheckoutStepIndicator({
  currentStep,
  onStepClick,
}: CheckoutStepIndicatorProps) {
  const isStep1Complete = currentStep > 1;

  return (
    <nav aria-label="Checkout progress" className="mb-6 sm:mb-7">
      <div className="relative flex flex-col items-center justify-center gap-3 sm:flex-row">
        <ol className="flex w-full max-w-xl items-center justify-center gap-2 sm:gap-4">
          {/* Step 1: Shipping & Delivery */}
          <li className="flex items-center">
            <button
              type="button"
              onClick={() => {
                if (isStep1Complete) onStepClick(1);
              }}
              disabled={!isStep1Complete}
              aria-current={currentStep === 1 ? "step" : undefined}
              className={`group flex items-center gap-2.5 rounded-full py-1 pr-2 transition ${
                isStep1Complete ? "cursor-pointer" : "cursor-default"
              }`}
            >
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold transition-colors sm:h-8 sm:w-8 ${
                  isStep1Complete
                    ? "border border-[#781426]/40 bg-[#F9EBEA] text-[#781426] group-hover:bg-[#781426] group-hover:text-white"
                    : "bg-[#781426] text-white shadow-xs"
                }`}
              >
                {isStep1Complete ? (
                  <Check aria-hidden="true" className="h-3.5 w-3.5 stroke-[2.5]" />
                ) : (
                  "1"
                )}
              </span>
              <span
                className={`text-xs font-semibold tracking-tight sm:text-sm ${
                  currentStep === 1
                    ? "text-[#271719]"
                    : "text-[#4B0B18] group-hover:text-[#781426]"
                }`}
              >
                Shipping &amp; Delivery
              </span>
            </button>
          </li>

          {/* Connecting Rule */}
          <li aria-hidden="true" className="flex-1 max-w-[80px] sm:max-w-[140px]">
            <div
              className={`h-[1.5px] w-full rounded-full transition-colors duration-300 ${
                isStep1Complete ? "bg-[#781426]/70" : "bg-[#E2D4CC]"
              }`}
            />
          </li>

          {/* Step 2: Payment & Confirm */}
          <li className="flex items-center">
            <div
              aria-current={currentStep === 2 ? "step" : undefined}
              className="flex items-center gap-2.5 py-1 pl-1"
            >
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold transition-colors sm:h-8 sm:w-8 ${
                  currentStep === 2
                    ? "bg-[#E7BB65] text-[#271719] shadow-xs ring-2 ring-[#E7BB65]/30"
                    : "border border-[#E2D4CC] bg-[#EFE8E1] text-[#77716E]"
                }`}
              >
                2
              </span>
              <span
                className={`text-xs font-semibold tracking-tight sm:text-sm ${
                  currentStep === 2 ? "text-[#271719]" : "text-[#77716E]"
                }`}
              >
                Payment &amp; Confirm
              </span>
            </div>
          </li>
        </ol>

        {/* Right Step Counter Pill */}
        <span className="inline-flex items-center rounded-full border border-[#E7BB65]/60 bg-[#FAF3E1] px-3.5 py-1 text-[11px] font-semibold tracking-wide text-[#6C4308] sm:absolute sm:right-0">
          Step {currentStep} of 2
        </span>
      </div>
    </nav>
  );
}
