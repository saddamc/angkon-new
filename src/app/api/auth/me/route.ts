import { NextResponse } from "next/server";
import { getAccountOrders, publicUser } from "@/server/auth/account";
import { withCustomerRoute } from "@/server/http";

const NO_STORE = { "Cache-Control": "no-store, no-cache, must-revalidate" };

export const GET = withCustomerRoute(async (_request, context) => {
  if (!context.user) {
    return NextResponse.json(
      { authenticated: false, user: null, orders: [] },
      { status: 401, headers: NO_STORE }
    );
  }

  const orders = await getAccountOrders(context.user);

  return NextResponse.json(
    { authenticated: true, user: publicUser(context.user), orders },
    { headers: NO_STORE }
  );
});
