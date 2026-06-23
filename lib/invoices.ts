import { getPool } from "@/lib/db";
import { DomainError, NotFoundException } from "@/lib/errors";

export type InvoiceStatus = "OPEN" | "PAID";

export type InvoiceItemInput = {
  description: string;
  quantity: number;
  unit_price_cents: number;
};

export type InvoiceItem = InvoiceItemInput & {
  id: string;
  invoice_id: string;
};

export type InvoiceRow = {
  id: string;
  customer_name: string;
  status: InvoiceStatus;
  discount_cents: number;
  tax_rate: number | string;
  created_at: Date | string;
};

export type InvoiceWithTotal = Omit<InvoiceRow, "tax_rate"> & {
  tax_rate: number;
  total_cents: number;
};

export type InvoiceWithItems = InvoiceWithTotal & {
  items: InvoiceItem[];
};

export function calculateItemsSubtotalCents(
  items: Pick<InvoiceItemInput, "quantity" | "unit_price_cents">[],
): number {
  return items.reduce(
    (sum, item) => sum + item.quantity * item.unit_price_cents,
    0,
  );
}

export function calculateTotalCents(
  items: Pick<InvoiceItemInput, "quantity" | "unit_price_cents">[],
  discountCents: number,
  taxRate: number,
): number {
  const subtotal = calculateItemsSubtotalCents(items);
  return Math.round((subtotal - discountCents) * (1 + taxRate));
}

export function parseTaxRate(taxRate: number | string): number {
  return typeof taxRate === "number" ? taxRate : Number(taxRate);
}

export function toInvoiceWithTotal(
  invoice: InvoiceRow,
  items: Pick<InvoiceItemInput, "quantity" | "unit_price_cents">[],
): InvoiceWithTotal {
  const taxRate = parseTaxRate(invoice.tax_rate);

  return {
    id: invoice.id,
    customer_name: invoice.customer_name,
    status: invoice.status,
    discount_cents: invoice.discount_cents,
    tax_rate: taxRate,
    created_at: invoice.created_at,
    total_cents: calculateTotalCents(items, invoice.discount_cents, taxRate),
  };
}

export function mapInvoiceItemRow(row: InvoiceItem): InvoiceItem {
  return {
    id: row.id,
    invoice_id: row.invoice_id,
    description: row.description,
    quantity: Number(row.quantity),
    unit_price_cents: Number(row.unit_price_cents),
  };
}

export async function registerInvoicePayment(
  invoiceId: string,
): Promise<InvoiceWithItems> {
  const pool = getPool();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const locked = await client.query<InvoiceRow>(
      `SELECT id, customer_name, status, discount_cents, tax_rate, created_at
       FROM invoice
       WHERE id = $1
       FOR UPDATE`,
      [invoiceId],
    );

    if (locked.rows.length === 0) {
      throw new NotFoundException("Invoice not found");
    }

    const invoice = locked.rows[0];

    if (invoice.status === "PAID") {
      throw new DomainError("Invoice is already paid");
    }

    const updated = await client.query<InvoiceRow>(
      `UPDATE invoice
       SET status = 'PAID'
       WHERE id = $1
       RETURNING id, customer_name, status, discount_cents, tax_rate, created_at`,
      [invoiceId],
    );

    const itemRows = await client.query<InvoiceItem>(
      `SELECT id, invoice_id, description, quantity, unit_price_cents
       FROM invoice_item
       WHERE invoice_id = $1
       ORDER BY id`,
      [invoiceId],
    );

    await client.query("COMMIT");

    const items = itemRows.rows.map(mapInvoiceItemRow);

    return {
      ...toInvoiceWithTotal(updated.rows[0], items),
      items,
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
