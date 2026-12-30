"use client";

import { useState, useEffect, useRef } from "react";
import { useForm } from "react-hook-form";
import { useCartStore } from "@/store/cart-store";
import { useShippingQuote } from "@/hooks/use-shipping-quote";
import { refreshCartStock, useCartStockSync } from "@/hooks/use-cart-stock-sync";
import { requestEmailCode, type VerifiedUser } from "@/components/checkout/email-verify-dialog";
import type { AuthModalUser } from "@/components/checkout/auth-modal";
import { trackInitiateCheckout, trackPurchase, getOrCreateFbc, getFbp } from "@/lib/fpixel";
import { playCheckoutSuccessSound } from "@/lib/sound-alert";
import { isOnlinePaymentMethod } from "@/lib/payment-methods";
import type {
  CheckoutFormValues,
  CheckoutConfig,
  AppliedPromo,
  ConfirmedCustomer,
  AccountInfo,
  VerifyDialogState,
  CheckoutPaymentMethod,
} from "../_types/checkout.types";

declare global {
  interface Window {
    __angkon_meta_test_code?: string;
  }
}

async function loadCheckoutConfig(): Promise<CheckoutConfig> {
  try {
    const res = await fetch("/api/checkout/config", { cache: "no-store" });
    if (res.ok) return (await res.json()) as CheckoutConfig;
  } catch {
    /* fall through */
  }
  return {
    requireEmailVerification: false,
    allowGuestCheckout: true,
    enablePromoCodes: true,
    onlinePaymentAvailable: false,
    supportedOnlineChannels: [],
    user: null,
  };
}

/** Shown when card or mobile payment could not be started and Cash on Delivery was selected instead. */
export const ONLINE_PAYMENT_FALLBACK_MESSAGE =
  "Online payment isn't available right now, so we've switched you to Cash on Delivery. Press Place order to confirm.";

export function useCheckoutFlow() {
  const [mounted, setMounted] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [accountInfo, setAccountInfo] = useState<AccountInfo | null>(null);

  // Submission & Confirmation state
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [orderId, setOrderId] = useState<string | number | null>(null);
  const [confirmedShippingFee, setConfirmedShippingFee] = useState<number | null>(null);
  const [confirmedSubtotal, setConfirmedSubtotal] = useState<number | null>(null);
  const [confirmedTotal, setConfirmedTotal] = useState<number | null>(null);
  const [confirmedDiscount, setConfirmedDiscount] = useState<number | null>(null);
  const [confirmedPromoCode, setConfirmedPromoCode] = useState<string | null>(null);
  const [confirmedCustomer, setConfirmedCustomer] = useState<ConfirmedCustomer | null>(null);

  // Payment method: Cash on Delivery by default
  const [paymentMethod, setPaymentMethod] = useState<CheckoutPaymentMethod>("cod");

  // Delivery method: Home Delivery by default, or Store Pickup
  const [deliveryMethod, setDeliveryMethod] = useState<"home" | "pickup">("home");
  const [pickupLocation, setPickupLocation] = useState("Niketan Showroom (Gulshan, Dhaka)");

  // Promo Code state
  const [couponCode, setCouponCode] = useState("");
  const [appliedPromo, setAppliedPromo] = useState<AppliedPromo | null>(null);
  const [couponLoading, setCouponLoading] = useState(false);
  const [couponMessage, setCouponMessage] = useState<string | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);

  // Auth Modal state
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalView, setAuthModalView] = useState<"login" | "register">("login");

  // Step state for clean two-step checkout wizard (1: Shipping & Delivery, 2: Payment & Confirm)
  const [checkoutStep, setCheckoutStep] = useState<1 | 2>(1);
  const [policyAccepted, setPolicyAccepted] = useState(false);


  // Cart store
  const items = useCartStore((state) => state.items);
  const subtotal = useCartStore((state) => state.subtotal());
  const clearCart = useCartStore((state) => state.clearCart);
  const updateQuantity = useCartStore((state) => state.updateQuantity);
  const removeItem = useCartStore((state) => state.removeItem);

  // Keep the bag in step with live stock while checking out.
  useCartStockSync();

  // Order submission in-flight flag
  const [placing, setPlacing] = useState(false);

  // Stable key for this checkout attempt. Reused on retries so a double-click
  // or a network retry cannot create a second order or gateway session.
  const idempotencyKeyRef = useRef<string | null>(null);

  // Optional OTP verification fallback when server demands it
  const [verifyDialog, setVerifyDialog] = useState<VerifyDialogState | null>(null);
  const pendingOrderValues = useRef<CheckoutFormValues | null>(null);

  // Checkout Config
  const [checkoutConfig, setCheckoutConfig] = useState<CheckoutConfig | null>(null);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    getValues,
    trigger,
    formState: { errors, isSubmitting },
  } = useForm<CheckoutFormValues>({
    defaultValues: {
      name: "",
      firstName: "",
      lastName: "",
      phone: "",
      email: "",
      streetAddress: "",
      district: "",
      city: "",
      postcode: "",
      orderNotes: "",
    },
  });

  const watchedDistrict = watch("district");
  const watchedCity = watch("city");

  useEffect(() => {
    setMounted(true);
    try {
      const errParam = new URLSearchParams(window.location.search).get("error");
      if (errParam === "payment_cancelled") {
        setSubmitError(
          "Your payment was cancelled. Your bag items are still saved — you can try paying again or choose Cash on Delivery."
        );
      } else if (errParam === "payment_failed") {
        setSubmitError(
          "Your payment could not be completed. Your bag items are still saved — you can retry or choose Cash on Delivery."
        );
      } else if (errParam === "payment_attempt_not_found") {
        setSubmitError(
          "We could not locate that payment session. Your bag items are still saved so you can try again."
        );
      }
    } catch {
      /* ignore */
    }
  }, []);

  // Pre-fill user data when signed in
  useEffect(() => {
    let cancelled = false;
    void loadCheckoutConfig().then((cfg) => {
      if (cancelled) return;
      setCheckoutConfig(cfg);
      const u = cfg.user;
      if (!u) return;

      const fill = (field: keyof CheckoutFormValues, value?: string) => {
        if (value && !getValues(field)) setValue(field, value);
      };

      if (u.name) {
        fill("name", u.name);
        const nameParts = u.name.trim().split(" ");
        fill("firstName", nameParts[0] || "");
        fill("lastName", nameParts.slice(1).join(" ") || "");
      }
      fill("phone", u.phone);
      fill("email", u.email);
      fill("streetAddress", u.address?.address);
      fill("city", u.address?.city);
      fill("district", u.address?.district);
      fill("postcode", u.address?.postalCode);
    });
    return () => {
      cancelled = true;
    };
  }, [getValues, setValue]);

  // Online payment is only selectable when the gateway is configured.
  useEffect(() => {
    if (checkoutConfig && checkoutConfig.onlinePaymentAvailable === false && paymentMethod !== "cod") {
      setPaymentMethod("cod");
    }
  }, [checkoutConfig, paymentMethod]);

  // Delivery fee dynamically calculated from server
  const { quote: shippingQuote, loading: shippingLoading } = useShippingQuote(
    items,
    watchedDistrict,
    watchedCity,
    appliedPromo?.discount ?? 0,
  );
  const effectiveShippingFee = deliveryMethod === "pickup" ? 0 : (shippingQuote?.zoneKnown ? shippingQuote.fee : 0);
  const shippingFee = effectiveShippingFee;

  // Track InitiateCheckout on checkout mount
  const checkoutTrackedRef = useRef(false);
  useEffect(() => {
    if (!checkoutTrackedRef.current && items.length > 0) {
      checkoutTrackedRef.current = true;
      trackInitiateCheckout({
        num_items: items.reduce((acc, i) => acc + i.quantity, 0),
        value: subtotal,
        currency: "BDT",
        content_ids: items.map((i) => i.productId),
      });
    }
  }, [items, subtotal]);

  // Restore coupon from localStorage or Cart on mount
  useEffect(() => {
    try {
      const stored = localStorage.getItem("angkon_applied_promo");
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed?.code) {
          setCouponCode(parsed.code);
          fetch("/api/promo/validate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ code: parsed.code, subtotal }),
          })
            .then((r) => r.json())
            .then((data) => {
              if (data?.valid) {
                setAppliedPromo({
                  code: data.code,
                  discount: Number(data.discount) || 0,
                  description: data.description,
                });
                setCouponMessage(data.message || `Promo code ${data.code} applied!`);
              } else {
                localStorage.removeItem("angkon_applied_promo");
              }
            })
            .catch(() => {});
        }
      }
    } catch {
      /* ignore */
    }
  }, [subtotal]);

  // Apply Coupon
  const handleApplyCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = couponCode.trim().toUpperCase();
    if (!code) return;
    setCouponLoading(true);
    setCouponMessage(null);
    setCouponError(null);
    try {
      const res = await fetch("/api/promo/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, subtotal }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.valid) {
        setAppliedPromo(null);
        localStorage.removeItem("angkon_applied_promo");
        setCouponError(data.error || "Invalid or expired promo code. Please try another.");
        return;
      }
      setAppliedPromo({
        code: data.code,
        discount: Number(data.discount) || 0,
        description: data.description,
      });
      localStorage.setItem(
        "angkon_applied_promo",
        JSON.stringify({ code: data.code, discount: data.discount, description: data.description })
      );
      setCouponMessage(data.message || `Promo code ${data.code} applied!`);
    } catch {
      setCouponError("Could not validate promo code. Please check your connection.");
    } finally {
      setCouponLoading(false);
    }
  };

  const handleRemoveCoupon = () => {
    setAppliedPromo(null);
    setCouponCode("");
    setCouponMessage(null);
    setCouponError(null);
    try {
      localStorage.removeItem("angkon_applied_promo");
    } catch {
      /* ignore */
    }
  };

  const discountAmount = appliedPromo?.discount ?? 0;
  const finalTotal = Math.max(0, subtotal - discountAmount) + shippingFee;

  // Handle successful login or registration from AuthModal
  const handleAuthSuccess = (user: AuthModalUser) => {
    setCheckoutConfig((c) => ({
      requireEmailVerification: c?.requireEmailVerification ?? false,
      allowGuestCheckout: c?.allowGuestCheckout ?? true,
      enablePromoCodes: c?.enablePromoCodes ?? true,
      onlinePaymentAvailable: c?.onlinePaymentAvailable ?? false,
      supportedOnlineChannels: c?.supportedOnlineChannels ?? [],
      user: {
        name: user.name || getValues("name") || "",
        email: user.email,
        phone: user.phone || getValues("phone") || "",
        emailVerified: user.emailVerified,
        address: user.addresses?.[0]
          ? {
              address: user.addresses[0].address,
              city: user.addresses[0].city,
              district: user.addresses[0].district,
              postalCode: user.addresses[0].postalCode,
            }
          : undefined,
      },
    }));

    // Pre-populate fields if currently blank
    if (!getValues("email")) setValue("email", user.email);
    if (user.name) {
      if (!getValues("name")) setValue("name", user.name);
      const parts = user.name.trim().split(/\s+/);
      if (!getValues("firstName") && parts[0]) setValue("firstName", parts[0]);
      if (!getValues("lastName") && parts.length > 1) setValue("lastName", parts.slice(1).join(" "));
    }
    if (user.phone && !getValues("phone")) setValue("phone", user.phone);

    const savedAddr = user.addresses?.find((a) => a.isDefault) || user.addresses?.[0];
    if (savedAddr) {
      if (!getValues("streetAddress") && savedAddr.address) setValue("streetAddress", savedAddr.address);
      if (!getValues("city") && savedAddr.city) setValue("city", savedAddr.city);
      if (!getValues("district") && savedAddr.district) setValue("district", savedAddr.district);
      if (!getValues("postcode") && savedAddr.postalCode) setValue("postcode", savedAddr.postalCode);
    }
  };

  // Sign out
  const handleSignOut = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      const cfg = await loadCheckoutConfig();
      setCheckoutConfig(cfg);
    }
  };

  // Validate Step 1 fields before advancing to Step 2 (Payment & Confirm)
  const proceedToPayment = async (): Promise<boolean> => {
    setSubmitError(null);
    const first = (getValues("firstName") || "").trim();
    const last = (getValues("lastName") || "").trim();
    const combined = [first, last].filter(Boolean).join(" ").trim();
    if (combined) {
      setValue("name", combined, { shouldValidate: false });
    }

    const valid = await trigger([
      "firstName",
      "lastName",
      "streetAddress",
      "city",
      "district",
      "phone",
      "email",
    ]);
    if (valid) {
      setCheckoutStep(2);
      if (typeof window !== "undefined") {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
      return true;
    }
    return false;
  };

  const backToShipping = () => {
    setSubmitError(null);
    setCheckoutStep(1);
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  // Submit Order
  const onSubmit = async (
    data: CheckoutFormValues,
    skipVerification = false,
    methodOverride?: CheckoutPaymentMethod
  ) => {
    const activePaymentMethod = methodOverride || paymentMethod;
    if (methodOverride && methodOverride !== paymentMethod) {
      setPaymentMethod(methodOverride);
    }
    setSubmitError(null);

    let config = checkoutConfig;
    if (!config) {
      config = await loadCheckoutConfig();
      setCheckoutConfig(config);
    }

    // Never attempt to initiate online payment when server configuration disallows it.
    if (isOnlinePaymentMethod(activePaymentMethod) && config.onlinePaymentAvailable === false) {
      setPaymentMethod("cod");
      setSubmitError("Online payment is temporarily unavailable. Please choose Cash on Delivery.");
      return;
    }

    // Last look at live stock before sending the order. If something sold out or
    // the quantity had to be lowered, the bag is already fixed: stop here and let
    // the shopper review it instead of sending an order that would be refused.
    const stockNotices = await refreshCartStock();
    if (stockNotices && stockNotices.length > 0) {
      setSubmitError("Your bag changed because stock is limited. Please review it, then place your order again.");
      return;
    }

    setPlacing(true);

    try {

      // If email verification is required and customer is not verified for this email, prompt code verification:
      const rawEmail = typeof data?.email === "string" ? data.email.trim().toLowerCase() : "";
      const userEmail = typeof config?.user?.email === "string" ? config.user.email.trim().toLowerCase() : "";
      const isVerifiedForEmail =
        skipVerification === true || Boolean(config?.user?.emailVerified && userEmail && userEmail === rawEmail);

      if (config?.requireEmailVerification && !isVerifiedForEmail) {
        pendingOrderValues.current = data;
        const sent = await requestEmailCode(data.email, data.name);
        setPlacing(false);
        if (!sent.ok) {
          setSubmitError(sent.error || "Unable to send verification code. Please check your email address or try again.");
          return;
        }
        setVerifyDialog({
          email: data.email,
          name: data.name,
          phone: data.phone,
          resendAfter: sent.resendAfter,
        });
        return;
      }

      const activeTestCode =
        (typeof window !== "undefined" && window.__angkon_meta_test_code) ||
        (typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("test_event_code") || undefined : undefined);

      // One idempotency key per checkout attempt; retained across retries.
      if (!idempotencyKeyRef.current) {
        idempotencyKeyRef.current =
          typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : `ck_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
      }

      const resolvedFullName =
        data.name ||
        [data.firstName, data.lastName].filter(Boolean).join(" ") ||
        "Valued Customer";
      const resolvedAddress =
        deliveryMethod === "pickup"
          ? `Store Pickup: ${pickupLocation}`
          : data.streetAddress;
      const resolvedDistrict =
        deliveryMethod === "pickup" ? "Dhaka" : (data.district || "Dhaka");
      const resolvedCity =
        deliveryMethod === "pickup" ? "Dhaka" : (data.city || data.district || "Dhaka");

      const response = await fetch("/api/orders", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKeyRef.current,
          ...(activeTestCode ? { "x-meta-test-code": activeTestCode } : {}),
        },
        body: JSON.stringify({
          fullName: resolvedFullName,
          address: resolvedAddress,
          city: resolvedCity,
          district: resolvedDistrict,
          postalCode: data.postcode || "",
          phone: data.phone,
          email: data.email,
          orderNotes: data.orderNotes || "",
          paymentMethod: activePaymentMethod,
          policyAccepted,
          policyVersion: "2026.1",
          promoCode: appliedPromo?.code || "",
          discount: discountAmount,
          testEventCode: activeTestCode,
          fbp: getFbp(),
          fbc: getOrCreateFbc(),
          items: items.map((item) => ({
            productId: item.productId,
            name: item.name,
            size: item.size || "",
            color: item.color || "",
            quantity: item.quantity,
            price: item.price,
            image: item.image,
            slug: item.slug,
          })),
          productIds: items.map((item) => item.productId),
        }),
      });

      const result = await response.json().catch(() => null);

      if (!response.ok) {
        if (result?.code === "EMAIL_VERIFICATION_REQUIRED") {
          pendingOrderValues.current = data;
          const sent = await requestEmailCode(data.email, data.name);
          setPlacing(false);
          if (!sent.ok) {
            setSubmitError(sent.error || "Unable to send verification code. Please try again.");
            return;
          }
          setVerifyDialog({
            email: data.email,
            name: data.name,
            phone: data.phone,
            resendAfter: sent.resendAfter,
          });
          return;
        }
        if (result?.code === "LOGIN_REQUIRED") {
          setSubmitError("Please log in or create an account to place this order.");
          setAuthModalView("login");
          setAuthModalOpen(true);
          return;
        }
        if (result?.code === "OUT_OF_STOCK" || result?.code === "INSUFFICIENT_STOCK") {
          // Someone else bought it between our check and the order. No order was
          // created, so a fresh attempt must not reuse this key. Fix the bag and explain.
          idempotencyKeyRef.current = null;
          await refreshCartStock();
          setSubmitError(
            `${result?.error || "Some items are no longer available."} We updated your bag, so please review it and try again.`
          );
          return;
        }
        if (result?.code === "PAYMENT_INIT_FAILED" || result?.orderNumber) {
          // That attempt already consumed this key on the server; clear it so
          // retrying or switching to Cash on Delivery starts a fresh order.
          idempotencyKeyRef.current = null;
        }
        if (result?.code === "PAYMENT_INIT_FAILED") {
          // The gateway refused to start a payment. Switch the shopper to Cash
          // on Delivery instead of showing the gateway's own error text.
          setPaymentMethod("cod");
          setSubmitError(ONLINE_PAYMENT_FALLBACK_MESSAGE);
          return;
        }
        setSubmitError(
          result?.error ||
            (response.status >= 500
              ? "Online payment or server processing failed. Please retry or choose Cash on Delivery."
              : "Failed to submit order. Please try again.")
        );
        return;
      }

      if (!result) {
        setSubmitError("Unexpected server response. Please try again.");
        return;
      }

      // A successful HTTP response is not enough for an online order — the
      // gateway session must exist. Never show the success screen otherwise.
      const isOnlineActive = activePaymentMethod !== "cod";
      if (isOnlineActive && !result.gatewayUrl) {
        setPaymentMethod("cod");
        setSubmitError(ONLINE_PAYMENT_FALLBACK_MESSAGE);
        return;
      }

      // This attempt completed; a future checkout starts with a fresh key.
      idempotencyKeyRef.current = null;

      setOrderId(result.orderNumber || result.orderId);
      if (result.account) setAccountInfo(result.account);
      if (typeof result.shippingFee === "number") setConfirmedShippingFee(result.shippingFee);
      if (typeof result.subtotal === "number") setConfirmedSubtotal(result.subtotal);
      if (typeof result.discount === "number") setConfirmedDiscount(result.discount);
      if (result.promoCode) setConfirmedPromoCode(result.promoCode);
      if (typeof result.total === "number") setConfirmedTotal(result.total);
      setConfirmedCustomer({
        name: data.name,
        phone: data.phone,
        address: `${data.streetAddress}, ${data.city || data.district}`,
      });

      if (result.gatewayUrl) {
        // Redirect customer to SSLCOMMERZ official hosted payment page (full-page redirect).
        // Do NOT clear the cart here: only clear it inside PaymentSuccess once the
        // server confirms payment, so cancelled/failed attempts preserve the customer's bag.
        window.location.assign(result.gatewayUrl);
        return;
      }

      setSubmitted(true);
      const confirmedOrderNum = result.orderNumber || result.orderId || orderId;
      trackPurchase({
        order_id: confirmedOrderNum,
        event_id: `order_${confirmedOrderNum}`,
        value: typeof result.total === "number" ? result.total : finalTotal,
        currency: "BDT",
        num_items: items.reduce((acc, item) => acc + item.quantity, 0),
        content_ids: items.map((item) => item.productId),
        contents: items.map((item) => ({
          id: String(item.productId),
          quantity: item.quantity,
          item_price: item.price,
        })),
      });
      clearCart();
      try {
        localStorage.removeItem("angkon_applied_promo");
      } catch {
        /* ignore */
      }
      playCheckoutSuccessSound();
    } catch {
      setSubmitError("Network error. Please check your connection and try again.");
    } finally {
      setPlacing(false);
    }
  };

  // Fallback verification callback
  const handleVerifiedFallback = (user: VerifiedUser) => {
    setVerifyDialog(null);
    setCheckoutConfig((c) => ({
      requireEmailVerification: c?.requireEmailVerification ?? false,
      allowGuestCheckout: c?.allowGuestCheckout ?? true,
      enablePromoCodes: c?.enablePromoCodes ?? true,
      onlinePaymentAvailable: c?.onlinePaymentAvailable ?? false,
      supportedOnlineChannels: c?.supportedOnlineChannels ?? [],
      user: {
        name: user.name,
        email: user.email,
        phone: user.phone || "",
        emailVerified: true,
      },
    }));
    if (pendingOrderValues.current) {
      void onSubmit(pendingOrderValues.current, true);
    }
  };

  const isLoggedIn = Boolean(checkoutConfig?.user);
  const loggedInEmail = checkoutConfig?.user?.email || "";
  const isEmailVerified = Boolean(checkoutConfig?.user?.emailVerified);
  const isGuestOrder = !checkoutConfig?.user || accountInfo?.status === "created";
  const guestEmail = accountInfo?.email || confirmedCustomer?.phone || "your email";

  return {
    mounted,
    submitted,
    accountInfo,
    submitError,
    orderId,
    confirmedShippingFee,
    confirmedSubtotal,
    confirmedTotal,
    confirmedDiscount,
    confirmedPromoCode,
    confirmedCustomer,
    paymentMethod,
    setPaymentMethod,
    couponCode,
    setCouponCode,
    appliedPromo,
    couponLoading,
    couponMessage,
    couponError,
    handleApplyCoupon,
    handleRemoveCoupon,
    authModalOpen,
    setAuthModalOpen,
    authModalView,
    setAuthModalView,
    handleAuthSuccess,
    handleSignOut,
    items,
    subtotal,
    clearCart,
    updateQuantity,
    removeItem,
    placing,
    verifyDialog,
    setVerifyDialog,
    pendingOrderValues,
    checkoutConfig,
    setCheckoutConfig,
    register,
    handleSubmit,
    errors,
    isSubmitting,
    shippingQuote,
    shippingLoading,
    shippingFee,
    effectiveShippingFee,
    deliveryMethod,
    setDeliveryMethod,
    pickupLocation,
    setPickupLocation,
    discountAmount,
    finalTotal,
    checkoutStep,
    setCheckoutStep,
    policyAccepted,
    setPolicyAccepted,
    proceedToPayment,
    backToShipping,
    getValues,
    setValue,
    watch,
    isLoggedIn,
    loggedInEmail,
    isEmailVerified,
    isGuestOrder,
    guestEmail,
    onSubmit,
    handleVerifiedFallback,
  };
}
