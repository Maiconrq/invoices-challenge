import { NextResponse } from "next/server";
import { handleRouteError } from "@/lib/api";
import { registerInvoicePayment } from "@/lib/invoices";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(_request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const invoice = await registerInvoicePayment(id);

    return NextResponse.json(invoice);
  } catch (error) {
    return handleRouteError(error);
  }
}
