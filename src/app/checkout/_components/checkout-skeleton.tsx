import { CheckoutHeader } from "./checkout-header";

export function CheckoutSkeleton() {
  return (
    <div className="min-h-screen bg-[#FAF7F3] text-[#271719]">
      <CheckoutHeader />
      <div className="mx-auto max-w-[1160px] px-4 py-8 sm:px-6 lg:px-8">
        <div className="mb-8 space-y-2">
          <div className="h-8 w-52 animate-pulse rounded-lg bg-[#E9DCD5]/70" />
          <div className="h-4 w-64 animate-pulse rounded-lg bg-[#E9DCD5]/50" />
        </div>
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="h-[480px] animate-pulse rounded-2xl border border-[#E9DCD5] bg-white" />
          <div className="h-[360px] animate-pulse rounded-2xl border border-[#E9DCD5] bg-white" />
        </div>
      </div>
    </div>
  );
}
