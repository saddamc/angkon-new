"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertCircle } from "lucide-react";
import { useCheckoutFlow } from "./_hooks/use-checkout-flow";
import { CheckoutSkeleton } from "./_components/checkout-skeleton";
import { EmptyBagView } from "./_components/empty-bag-view";
import { OrderSuccessView } from "./_components/order-success-view";
import { CheckoutHeader, CheckoutTitle } from "./_components/checkout-header";
import { CheckoutStepIndicator } from "./_components/checkout-step-indicator";
import { ShippingBillingCard } from "./_components/shipping-billing-card";
import { PaymentDeliveryMethodsCard } from "./_components/payment-delivery-methods-card";
import {
  CheckoutSecurityNotice,
  CheckoutTrustStrip,
} from "./_components/checkout-security-notice";
import { CheckoutNavigation, CheckoutPrimaryButton } from "./_components/checkout-navigation";
import { StarTechOrderSummary } from "./_components/startech-order-summary";
import { AuthModal } from "@/components/checkout/auth-modal";
import { EmailVerifyDialog } from "@/components/checkout/email-verify-dialog";
import { CartStockNotice } from "@/components/cart/cart-stock-notice";
import type { CheckoutFormValues } from "./_types/checkout.types";

function formatBdt(amount: number): string {
  return `৳${Math.round(amount).toLocaleString("en-BD")}`;
}

export default function CheckoutPage() {
  const flow = useCheckoutFlow();
  const prevStepRef = useRef<1 | 2>(flow.checkoutStep);
  const policyRef = useRef<HTMLDivElement>(null);
  const [policyError, setPolicyError] = useState(false);

  useEffect(() => {
    if (prevStepRef.current !== flow.checkoutStep) {
      prevStepRef.current = flow.checkoutStep;
      if (typeof window !== "undefined") {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    }
  }, [flow.checkoutStep]);

  // 1. Hydration loading skeleton
  if (!flow.mounted) {
    return <CheckoutSkeleton />;
  }

  // 2. Order Success Screen
  if (flow.submitted) {
    return (
      <OrderSuccessView
        orderId={flow.orderId}
        paymentMethod={flow.paymentMethod}
        confirmedSubtotal={flow.confirmedSubtotal}
        confirmedShippingFee={flow.confirmedShippingFee}
        confirmedDiscount={flow.confirmedDiscount}
        confirmedPromoCode={flow.confirmedPromoCode}
        confirmedTotal={flow.confirmedTotal}
        confirmedCustomer={flow.confirmedCustomer}
        accountInfo={flow.accountInfo}
        isEmailVerified={flow.isEmailVerified}
        isGuestOrder={flow.isGuestOrder}
        guestEmail={flow.guestEmail}
      />
    );
  }

  // 3. Empty Bag Screen
  if (flow.items.length === 0) {
    return <EmptyBagView />;
  }

  const onlinePaymentAvailable =
    flow.checkoutConfig?.onlinePaymentAvailable === true;
  const supportedOnlineChannels =
    flow.checkoutConfig?.supportedOnlineChannels ?? [];
  const enablePromoCodes = flow.checkoutConfig?.enablePromoCodes !== false;

  const activePaymentMethod = onlinePaymentAvailable ? flow.paymentMethod : "cod";
  const formattedTotal = formatBdt(flow.finalTotal);
  const primaryConfirmLabel =
    activePaymentMethod === "sslcommerz"
      ? `Confirm & Pay · ${formattedTotal}`
      : `Confirm Order · ${formattedTotal}`;

  const handleOrderSubmit = async (data: CheckoutFormValues) => {
    await flow.onSubmit(data, false, activePaymentMethod);
  };

  const confirmOrder = () => {
    if (!flow.policyAccepted) {
      setPolicyError(true);
      policyRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    void flow.handleSubmit(handleOrderSubmit)();
  };

  return (
    <div className="min-h-screen bg-[#FAF7F3] text-[#271719]">
      <CheckoutHeader />

      <main className="mx-auto max-w-[1160px] px-4 py-6 sm:px-6 sm:py-8 lg:px-8 lg:py-10">
        <CheckoutTitle />

        <CheckoutStepIndicator
          currentStep={flow.checkoutStep}
          onStepClick={(step) => {
            if (step === 1 && flow.checkoutStep === 2) {
              flow.backToShipping();
            } else if (step === 2 && flow.checkoutStep === 1) {
              void flow.proceedToPayment();
            }
          }}
        />

        {/* Responsive Two-Column Layout (~68% Left Wizard / ~32% Right Order Summary) */}
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-8 xl:grid-cols-[minmax(0,1fr)_380px]">
          {/* Left Column: Active Step */}
          <div className="order-2 min-w-0 lg:order-1">
            {flow.checkoutStep === 1 ? (
              <div>
                <ShippingBillingCard
                  register={flow.register}
                  errors={flow.errors}
                  setValue={flow.setValue}
                  getValues={flow.getValues}
                  isLoggedIn={flow.isLoggedIn}
                  isEmailVerified={flow.isEmailVerified}
                  onOpenLogin={() => {
                    flow.setAuthModalView("login");
                    flow.setAuthModalOpen(true);
                  }}
                />

                <CheckoutNavigation
                  backHref="/cart"
                  backLabel="Back to Cart"
                  primaryLabel="Continue to Payment"
                  primaryTone="burgundy"
                  showArrow
                  primaryMobileOnly
                  onPrimary={() => {
                    void flow.proceedToPayment();
                  }}
                />
              </div>
            ) : (
              <div>
                <PaymentDeliveryMethodsCard
                  paymentMethod={flow.paymentMethod}
                  setPaymentMethod={flow.setPaymentMethod}
                  onlinePaymentAvailable={onlinePaymentAvailable}
                  availabilityLoading={!flow.checkoutConfig}
                  supportedOnlineChannels={supportedOnlineChannels}
                >
                  <CheckoutSecurityNotice onlinePaymentAvailable={onlinePaymentAvailable} />

                  {/* Policy Agreement */}
                  <div
                    ref={policyRef}
                    className={`rounded-lg border px-4 py-3.5 transition-colors sm:px-5 ${
                      policyError && !flow.policyAccepted
                        ? "border-red-500 bg-red-50"
                        : flow.policyAccepted
                          ? "border-[#CBE2D1] bg-[#F5FBF6]"
                          : "border-[#E7BB65] bg-[#FFFAF0]"
                    }`}
                  >
                    <label className="flex cursor-pointer items-start gap-3">
                      <input
                        type="checkbox"
                        checked={flow.policyAccepted}
                        onChange={(e) => {
                          flow.setPolicyAccepted(e.target.checked);
                          if (e.target.checked) setPolicyError(false);
                        }}
                        aria-describedby={policyError ? "policy-error" : undefined}
                        className="mt-0.5 h-5 w-5 shrink-0 rounded border-[#8A7570] accent-[#781426] cursor-pointer"
                      />
                      <span className="text-[13.5px] font-medium leading-relaxed text-[#271719]">
                        I have read and agree to the{" "}
                        <Link
                          href="/terms-and-conditions"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-semibold text-[#781426] underline underline-offset-2 hover:text-[#4B0B18]"
                        >
                          Terms &amp; Conditions
                        </Link>
                        ,{" "}
                        <Link
                          href="/privacy-policy"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-semibold text-[#781426] underline underline-offset-2 hover:text-[#4B0B18]"
                        >
                          Privacy Policy
                        </Link>
                        , and{" "}
                        <Link
                          href="/return-refund-policy"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-semibold text-[#781426] underline underline-offset-2 hover:text-[#4B0B18]"
                        >
                          Refund &amp; Return Policy
                        </Link>
                        .
                      </span>
                    </label>
                    {!flow.policyAccepted && (
                      <p
                        id="policy-error"
                        role={policyError ? "alert" : undefined}
                        className={`mt-2 flex items-center gap-1.5 pl-8 text-[12.5px] font-semibold ${
                          policyError ? "text-red-700" : "text-[#8A5A00]"
                        }`}
                      >
                        <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                        {policyError
                          ? "Please tick this box to agree before placing your order."
                          : "Tick this box to enable the order button."}
                      </p>
                    )}
                  </div>

                  <CartStockNotice />

                  {/* Submission Error Alert */}
                  {flow.submitError && (
                    <div
                      role="alert"
                      className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-900 sm:text-[13px]"
                    >
                      <AlertCircle
                        className="mt-0.5 h-4 w-4 shrink-0 text-red-700"
                        aria-hidden="true"
                      />
                      <span>{flow.submitError}</span>
                    </div>
                  )}
                </PaymentDeliveryMethodsCard>

                <CheckoutNavigation
                  backLabel="Back to Shipping"
                  onBack={flow.backToShipping}
                  primaryLabel={primaryConfirmLabel}
                  loadingLabel="Processing Order…"
                  primaryTone="burgundy"
                  showLock
                  loading={flow.placing}
                  disabled={flow.placing}
                  blocked={!flow.policyAccepted}
                  blockedLabel="Tick the terms box to place order"
                  primaryMobileOnly
                  onPrimary={confirmOrder}
                />
              </div>
            )}
          </div>

          {/* Right Column: Order Summary (present on both steps) */}
          <div className="order-1 min-w-0 lg:order-2">
            <StarTechOrderSummary
              items={flow.items}
              onUpdateQuantity={flow.updateQuantity}
              onRemoveItem={flow.removeItem}
              subtotal={flow.subtotal}
              shippingFee={flow.effectiveShippingFee}
              shippingQuote={flow.shippingQuote}
              shippingLoading={flow.shippingLoading}
              isFreeDelivery={Boolean(flow.shippingQuote?.isFree)}
              appliedPromo={flow.appliedPromo}
              discountAmount={flow.discountAmount}
              finalTotal={flow.finalTotal}
              paymentMethod={flow.checkoutStep === 2 ? activePaymentMethod : undefined}
              enablePromoCodes={enablePromoCodes}
              couponCode={flow.couponCode}
              setCouponCode={flow.setCouponCode}
              couponLoading={flow.couponLoading}
              couponMessage={flow.couponMessage}
              couponError={flow.couponError}
              onApplyCoupon={flow.handleApplyCoupon}
              onRemoveCoupon={flow.handleRemoveCoupon}
              footer={
                flow.checkoutStep === 1 ? (
                  <CheckoutPrimaryButton
                    fullWidth
                    primaryLabel="Continue to Payment"
                    primaryTone="burgundy"
                    showArrow
                    onPrimary={() => {
                      void flow.proceedToPayment();
                    }}
                  />
                ) : (
                  <CheckoutPrimaryButton
                    fullWidth
                    primaryLabel={primaryConfirmLabel}
                    loadingLabel="Processing Order…"
                    primaryTone="burgundy"
                    showLock
                    loading={flow.placing}
                    disabled={flow.placing}
                    blocked={!flow.policyAccepted}
                    blockedLabel="Tick the terms box to place order"
                    onPrimary={confirmOrder}
                  />
                )
              }
            />
          </div>
        </div>

        <CheckoutTrustStrip />
      </main>

      {/* Auth Modal (Login / Register) */}
      <AuthModal
        isOpen={flow.authModalOpen}
        initialView={flow.authModalView}
        onClose={() => flow.setAuthModalOpen(false)}
        onSuccess={flow.handleAuthSuccess}
      />

      {/* Fallback Email OTP Verification Dialog */}
      {flow.verifyDialog && (
        <EmailVerifyDialog
          email={flow.verifyDialog.email}
          name={flow.verifyDialog.name}
          phone={flow.verifyDialog.phone}
          initialResendAfter={flow.verifyDialog.resendAfter}
          onVerified={flow.handleVerifiedFallback}
          onClose={() => {
            flow.pendingOrderValues.current = null;
            flow.setVerifyDialog(null);
          }}
        />
      )}
    </div>
  );
}
