import type { SupportedOnlineChannel } from "../_types/checkout.types";

/**
 * Acceptance marks for the payment methods the SSLCOMMERZ store has enabled.
 * Only channels the server lists (SSLCOMMERZ_SUPPORTED_CHANNELS) are shown, so
 * the checkout never advertises a method the store cannot take.
 */

const CARD_CHANNELS: SupportedOnlineChannel[] = ["visa", "mastercard", "amex"];
const WALLET_CHANNELS: SupportedOnlineChannel[] = ["bkash", "nagad", "rocket", "upay"];

const NAMES: Record<SupportedOnlineChannel, string> = {
  visa: "Visa",
  mastercard: "Mastercard",
  amex: "American Express",
  bkash: "bKash",
  nagad: "Nagad",
  rocket: "Rocket",
  upay: "Upay",
};

function Mark({ channel }: { channel: SupportedOnlineChannel }) {
  switch (channel) {
    case "visa":
      return (
        <span className="font-sans text-[12px] font-black italic tracking-[-0.02em] text-[#1A1F71]">
          VISA
        </span>
      );
    case "mastercard":
      return (
        <svg viewBox="0 0 32 20" className="h-[18px] w-[28px]" aria-hidden="true">
          <circle cx="12" cy="10" r="8" fill="#EB001B" />
          <circle cx="20" cy="10" r="8" fill="#F79E1B" />
          <path d="M16 3.07a8 8 0 0 1 0 13.86 8 8 0 0 1 0-13.86Z" fill="#FF5F00" />
        </svg>
      );
    case "amex":
      return (
        <span className="flex h-full w-full items-center justify-center rounded-[5px] bg-[#1F72CD] font-sans text-[9.5px] font-extrabold tracking-wide text-white">
          AMEX
        </span>
      );
    case "bkash":
      return <span className="font-sans text-[11.5px] font-extrabold tracking-tight text-[#E2136E]">bKash</span>;
    case "nagad":
      return <span className="font-sans text-[11.5px] font-extrabold tracking-tight text-[#EC1C24]">Nagad</span>;
    case "rocket":
      return <span className="font-sans text-[11px] font-extrabold tracking-tight text-[#8C3494]">Rocket</span>;
    case "upay":
      return <span className="font-sans text-[11.5px] font-extrabold tracking-tight text-[#0D4C9C]">upay</span>;
  }
}

function Tile({ channel }: { channel: SupportedOnlineChannel }) {
  return (
    <li
      title={NAMES[channel]}
      className={`flex h-8 w-[56px] items-center justify-center overflow-hidden rounded-md border border-[#E6DDD8] bg-white shadow-[0_1px_2px_rgba(39,23,25,0.06)] ${
        channel === "amex" ? "p-[3px]" : "px-1.5"
      }`}
    >
      <span className="sr-only">{NAMES[channel]}</span>
      <span aria-hidden="true" className="flex h-full w-full items-center justify-center">
        <Mark channel={channel} />
      </span>
    </li>
  );
}

export function PaymentBrandMarks({ channels }: { channels: SupportedOnlineChannel[] }) {
  const cards = CARD_CHANNELS.filter((c) => channels.includes(c));
  const wallets = WALLET_CHANNELS.filter((c) => channels.includes(c));
  if (cards.length + wallets.length === 0) return null;

  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-2">
      {cards.length > 0 && (
        <ul aria-label="Accepted cards" className="flex flex-wrap items-center gap-1.5">
          {cards.map((c) => (
            <Tile key={c} channel={c} />
          ))}
        </ul>
      )}
      {cards.length > 0 && wallets.length > 0 && (
        <span aria-hidden="true" className="hidden h-5 w-px bg-[#E6DDD8] sm:block" />
      )}
      {wallets.length > 0 && (
        <ul aria-label="Accepted mobile banking" className="flex flex-wrap items-center gap-1.5">
          {wallets.map((c) => (
            <Tile key={c} channel={c} />
          ))}
        </ul>
      )}
    </div>
  );
}
