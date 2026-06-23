import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { handleRouteError, jsonError } from "@/lib/api";
import { sql } from "@/lib/db";
import {
  mapInvoiceItemRow,
  toInvoiceWithTotal,
  type InvoiceItem,
  type InvoiceItemInput,
  type InvoiceRow,
} from "@/lib/invoices";

type CreateInvoiceBody = {
  customer_name: string;
  discount_cents: number;
  tax_rate: number;
  items: InvoiceItemInput[];
};

function parseCreateInvoiceBody(body: unknown): CreateInvoiceBody | string {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return "Invalid request body";
  }

  const record = body as Record<string, unknown>;

  if ("total" in record || "total_cents" in record) {
    return "Total must not be provided";
  }

  if (typeof record.customer_name !== "string" || !record.customer_name.trim()) {
    return "customer_name is required";
  }

  const discountCents =
    record.discount_cents === undefined ? 0 : record.discount_cents;
  if (
    typeof discountCents !== "number" ||
    !Number.isInteger(discountCents) ||
    discountCents < 0
  ) {
    return "discount_cents must be a non-negative integer";
  }

  const taxRate = record.tax_rate === undefined ? 0 : record.tax_rate;
  if (typeof taxRate !== "number" || taxRate < 0) {
    return "tax_rate must be a non-negative number";
  }

  if (!Array.isArray(record.items) || record.items.length === 0) {
    return "items must be a non-empty array";
  }

  const items: InvoiceItemInput[] = [];

  for (const item of record.items) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return "Each item must be an object";
    }

    const itemRecord = item as Record<string, unknown>;

    if (
      typeof itemRecord.description !== "string" ||
      !itemRecord.description.trim()
    ) {
      return "Each item must include description";
    }

    if (
      typeof itemRecord.quantity !== "number" ||
      !Number.isInteger(itemRecord.quantity) ||
      itemRecord.quantity <= 0
    ) {
      return "Each item quantity must be a positive integer";
    }

    if (
      typeof itemRecord.unit_price_cents !== "number" ||
      !Number.isInteger(itemRecord.unit_price_cents) ||
      itemRecord.unit_price_cents < 0
    ) {
      return "Each item unit_price_cents must be a non-negative integer";
    }

    items.push({
      description: itemRecord.description.trim(),
      quantity: itemRecord.quantity,
      unit_price_cents: itemRecord.unit_price_cents,
    });
  }

  return {
    customer_name: record.customer_name.trim(),
    discount_cents: discountCents,
    tax_rate: taxRate,
    items,
  };
}

export async function GET() {
  try {
    const invoices = (await sql`
      SELECT
        i.id,
        i.customer_name,
        i.status,
        i.discount_cents,
        i.tax_rate,
        i.created_at,
        COALESCE(SUM(ii.quantity * ii.unit_price_cents), 0)::int AS items_subtotal_cents
      FROM invoice i
      LEFT JOIN invoice_item ii ON ii.invoice_id = i.id
      GROUP BY i.id
      ORDER BY i.created_at DESC
    `) as Array<InvoiceRow & { items_subtotal_cents: number }>;

    const result = invoices.map((invoice) => {
      const taxRate = Number(invoice.tax_rate);
      const itemsSubtotal = Number(invoice.items_subtotal_cents);

      return {
        id: invoice.id,
        customer_name: invoice.customer_name,
        status: invoice.status,
        discount_cents: invoice.discount_cents,
        tax_rate: taxRate,
        created_at: invoice.created_at,
        total_cents: Math.round(
          (itemsSubtotal - invoice.discount_cents) * (1 + taxRate),
        ),
      };
    });

    return NextResponse.json(result);
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    const parsed = parseCreateInvoiceBody(await request.json());

    if (typeof parsed === "string") {
      return jsonError(parsed, 400);
    }

    const invoiceId = randomUUID();
    const queries = [
      sql`
        INSERT INTO invoice (id, customer_name, discount_cents, tax_rate)
        VALUES (
          ${invoiceId},
          ${parsed.customer_name},
          ${parsed.discount_cents},
          ${parsed.tax_rate}
        )
        RETURNING id, customer_name, status, discount_cents, tax_rate, created_at
      `,
      ...parsed.items.map(
        (item) =>
          sql`
            INSERT INTO invoice_item (
              invoice_id,
              description,
              quantity,
              unit_price_cents
            )
            VALUES (
              ${invoiceId},
              ${item.description},
              ${item.quantity},
              ${item.unit_price_cents}
            )
            RETURNING id, invoice_id, description, quantity, unit_price_cents
          `,
      ),
    ];

    const results = await sql.transaction(queries);
    const [invoiceRows, ...itemRowGroups] = results as [
      InvoiceRow[],
      ...InvoiceItem[][],
    ];
    const invoice = invoiceRows[0];
    const items = itemRowGroups.flat().map(mapInvoiceItemRow);

    return NextResponse.json(
      {
        ...toInvoiceWithTotal(invoice, items),
        items,
      },
      { status: 201 },
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
