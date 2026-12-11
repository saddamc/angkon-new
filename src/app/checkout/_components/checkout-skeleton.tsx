import { CheckoutHeader } from "./checkout-header";

export function CheckoutSkeleton() {
  return (
    <div className="min-h-screen bg-[#FAF7F3] text-[#271719]">
      <CheckoutHeader />
      <div className="mx-auto max-w-[1160px] px-4 py-6 sm:px-6 sm:py-8 lg:px-8 lg:py-10">
        <div className="mx-auto mb-7 h-8 w-80 animate-pulse rounded-full bg-[#E9DCD5]/60" />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-8 xl:grid-cols-[minmax(0,1fr)_380px]">
          <div className="h-[480px] animate-pulse rounded-xl border border-[#E9DCD5] bg-white" />
          <div className="h-[400px] animate-pulse rounded-xl border border-[#E9DCD5] bg-white" />
        </div>
      </div>
    </div>
  );
}
