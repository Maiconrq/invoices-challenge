import { NextResponse } from "next/server";
import { handleRouteError, jsonError } from "@/lib/api";
import { sql } from "@/lib/db";
import {
  mapInvoiceItemRow,
  toInvoiceWithTotal,
  type InvoiceItem,
  type InvoiceRow,
} from "@/lib/invoices";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(_request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;

    const [invoice] = (await sql`
      SELECT id, customer_name, status, discount_cents, tax_rate, created_at
      FROM invoice
      WHERE id = ${id}
    `) as InvoiceRow[];

    if (!invoice) {
      return jsonError("Invoice not found", 404);
    }

    const itemRows = (await sql`
      SELECT id, invoice_id, description, quantity, unit_price_cents
      FROM invoice_item
      WHERE invoice_id = ${id}
      ORDER BY id
    `) as InvoiceItem[];

    const items = itemRows.map(mapInvoiceItemRow);

    return NextResponse.json({
      ...toInvoiceWithTotal(invoice, items),
      items,
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
