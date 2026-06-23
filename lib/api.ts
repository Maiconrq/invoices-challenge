import { NextResponse } from "next/server";
import { DomainError, NotFoundException } from "@/lib/errors";

export function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export function handleRouteError(error: unknown) {
  if (error instanceof NotFoundException) {
    return jsonError(error.message, 404);
  }

  if (error instanceof DomainError) {
    return jsonError(error.message, 422);
  }

  console.error(error);
  return jsonError("Internal server error", 500);
}
