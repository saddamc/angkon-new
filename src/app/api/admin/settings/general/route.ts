import { NextResponse } from "next/server";
import { getOrderNotificationEmails } from "@/server/integrations/resend";
import { getServerConfig } from "@/server/env/config";
import { withAdminRoute } from "@/server/http";

export const GET = withAdminRoute(
  async () => {
    const { email } = getServerConfig();
    return NextResponse.json(
      {
        orderEmails: getOrderNotificationEmails(),
        senderEmail: email.from,
        emailServiceConfigured: Boolean(email.resendApiKey),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  },
  { autoConnectDb: false }
);
