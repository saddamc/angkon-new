import { permanentRedirect } from "next/navigation";

/** Legacy address retained for old checkout links and search results. */
export default function TermsPage() {
  permanentRedirect("/terms-and-conditions");
}
