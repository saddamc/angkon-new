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
        <span className="relative inline-flex items-center pl-1">
          <svg
            viewBox="0 0 10 8"
            className="absolute left-0 top-[1px] h-[6px] w-[7px]"
            aria-hidden="true"
          >
            <polygon points="0,0 10,0 6.5,5.5 2.5,0" fill="#F79E1B" />
          </svg>
          <span className="font-sans text-[13px] font-black italic leading-none tracking-[-0.03em] text-[#1A1F71]">
            VISA
          </span>
        </span>
      );
    case "mastercard":
      return (
        <svg viewBox="0 0 34 22" className="h-[19px] w-[30px]" aria-hidden="true">
          <circle cx="12.5" cy="11" r="8.5" fill="#EB001B" />
          <circle cx="21.5" cy="11" r="8.5" fill="#F79E1B" />
          <path d="M17 3.87a8.5 8.5 0 0 1 0 14.26 8.5 8.5 0 0 1 0-14.26Z" fill="#FF5F00" />
        </svg>
      );
    case "amex":
      return (
        <span className="flex h-full w-full items-center justify-center rounded-[4px] bg-[#006FCF] px-2 font-sans text-[10px] font-black tracking-[0.04em] text-white">
          AMEX
        </span>
      );
    case "bkash":
      return (
        <span className="inline-flex items-center gap-1">
          <span className="font-sans text-[11.5px] font-bold tracking-tight text-[#E2136E]">
            bKash
          </span>
          {/* Origami bird mark */}
          <svg viewBox="0 0 24 22" className="h-[16px] w-[17px] shrink-0" aria-hidden="true">
            <polygon points="10,2 17,11 9,14" fill="#D11262" />
            <polygon points="10,2 3,6 9,14" fill="#E2136E" />
            <polygon points="9,14 17,11 22,9 14,17" fill="#F03D86" />
            <polygon points="9,14 14,17 6,21" fill="#C40F59" />
            <polygon points="17,11 22,9 19,12" fill="#9E0B47" />
          </svg>
        </span>
      );
    case "nagad":
      return (
        <span className="inline-flex items-center gap-1.5">
          {/* Nagad concentric flame-ring emblem */}
          <svg viewBox="0 0 24 24" className="h-[17px] w-[17px] shrink-0" aria-hidden="true">
            <circle cx="12" cy="13" r="8.5" fill="#F7941D" />
            <path
              d="M12 4.5a8.5 8.5 0 0 1 7.6 12.3A7.2 7.2 0 0 0 12 6.8a7.2 7.2 0 0 0-5.4 2.4A8.5 8.5 0 0 1 12 4.5Z"
              fill="#ED1C24"
            />
            <path
              d="M13.5 2.5c1.5 1.4 2.1 3.1 1.1 4.6-.4-.9-1.2-1.5-2.1-1.7.7-.8.9-1.8 1-2.9Z"
              fill="#ED1C24"
            />
            <circle cx="12" cy="13.5" r="4.2" fill="#FFFFFF" />
            <circle cx="12" cy="13.5" r="2.1" fill="#F7941D" />
          </svg>
          <span className="font-sans text-[11.5px] font-extrabold tracking-tight text-[#ED1C24]">
            Nagad
          </span>
        </span>
      );
    case "rocket":
      return (
        <span className="inline-flex flex-col items-center justify-center leading-none">
          {/* Rocket arc swoosh */}
          <svg viewBox="0 0 46 8" className="mb-[1px] h-[6px] w-[36px]" aria-hidden="true">
            <path
              d="M3 6.5C15 1.5 31 1.5 43 5.5"
              fill="none"
              stroke="#8C3494"
              strokeWidth="2.1"
              strokeLinecap="round"
            />
            <polygon points="40,3.2 45,5.8 39.5,6.8" fill="#8C3494" />
          </svg>
          <span className="font-sans text-[11px] font-extrabold tracking-tight text-[#8C3494]">
            Rocket
          </span>
        </span>
      );
    case "upay":
      return (
        <span className="inline-flex flex-col items-center justify-center leading-none">
          <svg viewBox="0 0 22 14" className="h-[12px] w-[19px]" aria-hidden="true">
            <circle cx="6.2" cy="2.3" r="1.7" fill="#FFC709" />
            <circle cx="15.8" cy="2.3" r="1.7" fill="#0D4C9C" />
            <path
              d="M6.2 5.2v3.6a4.8 4.8 0 0 0 4.8 4.8V10.8a2 2 0 0 1-2-2V5.2H6.2Z"
              fill="#FFC709"
            />
            <path
              d="M15.8 5.2v3.6a4.8 4.8 0 0 1-4.8 4.8V10.8a2 2 0 0 0 2-2V5.2h2.8Z"
              fill="#0D4C9C"
            />
          </svg>
          <span className="mt-[1px] font-sans text-[9.5px] font-extrabold tracking-tight text-[#0D4C9C]">
            upay
          </span>
        </span>
      );
  }
}

function Tile({ channel }: { channel: SupportedOnlineChannel }) {
  return (
    <li
      title={NAMES[channel]}
      className={`flex h-8 min-w-[50px] items-center justify-center overflow-hidden rounded-md border border-[#E6DDD8] bg-white shadow-[0_1px_2px_rgba(39,23,25,0.05)] ${
        channel === "amex" ? "w-[52px] p-[3px]" : "px-2"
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
    <div className="mt-3 flex flex-wrap items-center gap-1.5">
      {cards.length > 0 && (
        <ul aria-label="Accepted cards" className="flex flex-wrap items-center gap-1.5">
          {cards.map((c) => (
            <Tile key={c} channel={c} />
          ))}
        </ul>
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
