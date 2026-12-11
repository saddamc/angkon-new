import type {
  UseFormRegister,
  FieldErrors,
  UseFormSetValue,
  UseFormGetValues,
} from "react-hook-form";
import { MapPin, CheckCircle2, LogIn } from "lucide-react";
import { DIVISIONS } from "@/data/bangladesh-districts";
import type { CheckoutFormValues } from "../_types/checkout.types";

interface ShippingBillingCardProps {
  register: UseFormRegister<CheckoutFormValues>;
  errors: FieldErrors<CheckoutFormValues>;
  setValue: UseFormSetValue<CheckoutFormValues>;
  getValues: UseFormGetValues<CheckoutFormValues>;
  isLoggedIn: boolean;
  isEmailVerified: boolean;
  onOpenLogin?: () => void;
}

const INPUT_BASE =
  "h-11 w-full rounded-lg border bg-white px-3.5 text-[14px] font-medium text-[#271719] outline-none transition placeholder:font-normal placeholder:text-[#9A8D88] focus:border-[#781426] focus:bg-white focus:ring-[3px] focus:ring-[#781426]/12";

const INPUT_VALID = "border-[#DFCFC7] hover:border-[#C5AFA5]";
const INPUT_ERROR = "border-[#C81E1E] bg-[#FEF6F6] focus:border-[#C81E1E] focus:ring-[#C81E1E]/15";

export function ShippingBillingCard({
  register,
  errors,
  setValue,
  getValues,
  isLoggedIn,
  isEmailVerified,
  onOpenLogin,
}: ShippingBillingCardProps) {
  const handleNameChange = () => {
    const first = getValues("firstName") || "";
    const last = getValues("lastName") || "";
    const combined = [first, last].filter(Boolean).join(" ").trim();
    setValue("name", combined, { shouldValidate: false });
  };

  return (
    <section
      aria-labelledby="shipping-heading"
      className="rounded-xl border border-[#E6D9D2] bg-white p-5 shadow-[0_1px_4px_rgba(39,23,25,0.04)] sm:p-7"
    >
      {/* Card Header */}
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3 border-b border-[#EFE5DF] pb-4">
        <div className="flex items-start gap-3">
          <span
            aria-hidden="true"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#EAD0CD] bg-[#F9EBEA] text-[#781426]"
          >
            <MapPin className="h-4.5 w-4.5" />
          </span>
          <div>
            <h2
              id="shipping-heading"
              className="font-serif text-lg font-semibold tracking-tight text-[#271719] sm:text-xl"
            >
              Shipping &amp; Delivery Details
            </h2>
            <p className="mt-0.5 text-xs text-[#77716E] sm:text-[13px]">
              Enter where you’d like your order delivered
            </p>
          </div>
        </div>

        {!isLoggedIn && onOpenLogin && (
          <button
            type="button"
            onClick={onOpenLogin}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#E9DCD5] bg-[#FAF7F3] px-3 py-1.5 text-xs font-semibold text-[#781426] transition hover:border-[#781426]/40 hover:bg-[#F9EBEA] cursor-pointer"
          >
            <LogIn aria-hidden="true" className="h-3.5 w-3.5" />
            <span>Have an account? Sign in</span>
          </button>
        )}
      </div>

      <div className="space-y-4">
        {/* Row 1: First Name & Last Name */}
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="checkout-first-name"
              className="mb-1.5 block text-xs font-semibold text-[#271719]"
            >
              First Name <span className="text-[#781426]">*</span>
            </label>
            <input
              id="checkout-first-name"
              type="text"
              autoComplete="given-name"
              placeholder="Enter your first name"
              aria-invalid={Boolean(errors.firstName)}
              aria-describedby={errors.firstName ? "checkout-first-name-error" : undefined}
              className={`${INPUT_BASE} ${errors.firstName ? INPUT_ERROR : INPUT_VALID}`}
              {...register("firstName", {
                required: "First Name must be between 1 and 32 characters!",
                minLength: { value: 1, message: "First Name must be between 1 and 32 characters!" },
                maxLength: { value: 32, message: "First Name must be between 1 and 32 characters!" },
                onChange: handleNameChange,
              })}
            />
            {errors.firstName && (
              <p id="checkout-first-name-error" className="mt-1 text-xs font-medium text-red-700">
                {errors.firstName.message}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="checkout-last-name"
              className="mb-1.5 block text-xs font-semibold text-[#271719]"
            >
              Last Name <span className="text-[#781426]">*</span>
            </label>
            <input
              id="checkout-last-name"
              type="text"
              autoComplete="family-name"
              placeholder="Enter your last name"
              aria-invalid={Boolean(errors.lastName)}
              aria-describedby={errors.lastName ? "checkout-last-name-error" : undefined}
              className={`${INPUT_BASE} ${errors.lastName ? INPUT_ERROR : INPUT_VALID}`}
              {...register("lastName", {
                required: "Last Name is required",
                maxLength: { value: 32, message: "Last Name must be within 32 characters!" },
                onChange: handleNameChange,
              })}
            />
            {errors.lastName && (
              <p id="checkout-last-name-error" className="mt-1 text-xs font-medium text-red-700">
                {errors.lastName.message}
              </p>
            )}
          </div>
        </div>

        {/* Hidden full name field kept synchronized for API and validation compatibility */}
        <input type="hidden" {...register("name")} />

        {/* Row 2: Address */}
        <div>
          <label
            htmlFor="checkout-address"
            className="mb-1.5 block text-xs font-semibold text-[#271719]"
          >
            Address <span className="text-[#781426]">*</span>
          </label>
          <input
            id="checkout-address"
            type="text"
            autoComplete="street-address"
            placeholder="House #12, Road #4, Block C, Banani"
            aria-invalid={Boolean(errors.streetAddress)}
            aria-describedby={errors.streetAddress ? "checkout-address-error" : undefined}
            className={`${INPUT_BASE} ${errors.streetAddress ? INPUT_ERROR : INPUT_VALID}`}
            {...register("streetAddress", {
              required: "Address must be between 3 and 128 characters!",
              minLength: { value: 3, message: "Address must be between 3 and 128 characters!" },
              maxLength: { value: 128, message: "Address must be between 3 and 128 characters!" },
            })}
          />
          {errors.streetAddress && (
            <p id="checkout-address-error" className="mt-1 text-xs font-medium text-red-700">
              {errors.streetAddress.message}
            </p>
          )}
        </div>

        {/* Row 3: Upazila / Thana & District */}
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="checkout-city"
              className="mb-1.5 block text-xs font-semibold text-[#271719]"
            >
              Upazila / Thana <span className="text-[#781426]">*</span>
            </label>
            <input
              id="checkout-city"
              type="text"
              autoComplete="address-level2"
              placeholder="e.g. Gulshan"
              aria-invalid={Boolean(errors.city)}
              aria-describedby={errors.city ? "checkout-city-error" : undefined}
              className={`${INPUT_BASE} ${errors.city ? INPUT_ERROR : INPUT_VALID}`}
              {...register("city", {
                required: "Upazila/Thana is required",
              })}
            />
            {errors.city && (
              <p id="checkout-city-error" className="mt-1 text-xs font-medium text-red-700">
                {errors.city.message}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="checkout-district"
              className="mb-1.5 block text-xs font-semibold text-[#271719]"
            >
              District <span className="text-[#781426]">*</span>
            </label>
            <select
              id="checkout-district"
              aria-invalid={Boolean(errors.district)}
              aria-describedby={errors.district ? "checkout-district-error" : undefined}
              className={`${INPUT_BASE} ${errors.district ? INPUT_ERROR : INPUT_VALID}`}
              {...register("district", { required: "Please select your district" })}
            >
              <option value="">Select District</option>
              {DIVISIONS.map((div) => (
                <optgroup key={div.name} label={`${div.name} Division`}>
                  {div.districts.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            {errors.district && (
              <p id="checkout-district-error" className="mt-1 text-xs font-medium text-red-700">
                {errors.district.message}
              </p>
            )}
          </div>
        </div>

        {/* Row 4: Mobile Number & Email */}
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="checkout-phone"
              className="mb-1.5 flex h-4 items-center text-xs font-semibold text-[#271719]"
            >
              Mobile <span className="ml-0.5 text-[#781426]">*</span>
            </label>
            <input
              id="checkout-phone"
              type="tel"
              autoComplete="tel"
              placeholder="01XXXXXXXXX"
              aria-invalid={Boolean(errors.phone)}
              aria-describedby={errors.phone ? "checkout-phone-error" : undefined}
              className={`${INPUT_BASE} ${errors.phone ? INPUT_ERROR : INPUT_VALID}`}
              {...register("phone", {
                required: "Phone number does not appear to be valid!",
                pattern: {
                  value: /^(?:\+?88)?01[3-9]\d{8}$/,
                  message: "Phone number does not appear to be valid! (e.g. 017XXXXXXXX)",
                },
              })}
            />
            {errors.phone && (
              <p id="checkout-phone-error" className="mt-1 text-xs font-medium text-red-700">
                {errors.phone.message}
              </p>
            )}
          </div>

          <div>
            <div className="mb-1.5 flex h-4 items-center justify-between gap-2">
              <label
                htmlFor="checkout-email"
                className="block text-xs font-semibold text-[#271719]"
              >
                Email <span className="text-[#781426]">*</span>
              </label>
              {isLoggedIn && isEmailVerified && (
                <span className="inline-flex items-center gap-1 rounded-full border border-[#CBE6D3] bg-[#EEF8F1] px-2 py-0.5 text-[10.5px] font-semibold text-[#166534]">
                  <CheckCircle2 aria-hidden="true" className="h-3 w-3 text-[#16A34A]" />
                  Verified
                </span>
              )}
            </div>
            <input
              id="checkout-email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              readOnly={isLoggedIn && isEmailVerified}
              aria-invalid={Boolean(errors.email)}
              aria-describedby={errors.email ? "checkout-email-error" : undefined}
              className={`${INPUT_BASE} ${
                isLoggedIn && isEmailVerified
                  ? "cursor-not-allowed border-[#E6D9D2] bg-[#FAF6F2] text-[#3A282B] hover:border-[#E6D9D2] "
                  : ""
              }${errors.email ? INPUT_ERROR : isLoggedIn && isEmailVerified ? "" : INPUT_VALID}`}
              {...register("email", {
                required: "Email is required",
                pattern: {
                  value: /^\S+@\S+\.\S+$/,
                  message: "Please enter a valid email address",
                },
              })}
            />
            {errors.email && (
              <p id="checkout-email-error" className="mt-1 text-xs font-medium text-red-700">
                {errors.email.message}
              </p>
            )}
          </div>
        </div>

        {/* Row 5: Comment (Optional) */}
        <div>
          <label
            htmlFor="checkout-notes"
            className="mb-1.5 block text-xs font-semibold text-[#271719]"
          >
            Comment <span className="font-normal text-[#77716E]">(Optional)</span>
          </label>
          <textarea
            id="checkout-notes"
            rows={2}
            placeholder="Any special requirement/instruction for us?"
            className="w-full rounded-lg border border-[#DFCFC7] bg-white p-3.5 text-[14px] font-medium text-[#271719] outline-none transition placeholder:font-normal placeholder:text-[#9A8D88] hover:border-[#C5AFA5] focus:border-[#781426] focus:ring-[3px] focus:ring-[#781426]/12"
            {...register("orderNotes")}
          />
        </div>
      </div>
    </section>
  );
}
