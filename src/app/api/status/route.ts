import { NextResponse } from "next/server";
import {
  VEO_API_ROOT,
  VEO_OPERATION_URL,
  normaliseVeoOperation,
  resolveOperationPath,
} from "@/lib/veo";

export async function GET(request: Request) {
  const apiKey = process.env.GOOGLE_VEO_API_KEY;

  if (!apiKey) {
    return NextResponse.json(
      {
        status: "failed",
        error:
          "Missing GOOGLE_VEO_API_KEY. Configure it to poll Veo operations.",
      },
      { status: 500 }
    );
  }

  const { searchParams } = new URL(request.url);
  const operationId = searchParams.get("operationId");

  if (!operationId) {
    return NextResponse.json(
      { error: "operationId query parameter is required." },
      { status: 400 }
    );
  }

  const path = resolveOperationPath(operationId);
  let url: string;

  if (path.startsWith("projects/")) {
    url = `${VEO_API_ROOT}/${path}?key=${apiKey}`;
  } else if (path.startsWith("operations/")) {
    url = `${VEO_OPERATION_URL}/${path.replace(/^operations\//, "")}?key=${apiKey}`;
  } else {
    url = `${VEO_OPERATION_URL}/${path}?key=${apiKey}`;
  }

  try {
    const response = await fetch(url, {
      cache: "no-store",
    });
    const result = await response.json();

    if (!response.ok) {
      return NextResponse.json(
        {
          error:
            result?.error?.message ??
            result?.message ??
            "Veo could not resolve the requested operation.",
          details: result,
        },
        { status: response.status }
      );
    }

    const normalised = normaliseVeoOperation(result);

    return NextResponse.json(
      {
        ...normalised,
        raw: result,
      },
      { status: 200 }
    );
  } catch (error) {
    return NextResponse.json(
      {
        status: "failed",
        error:
          error instanceof Error
            ? error.message
            : "Unexpected error while polling Veo operation.",
      },
      { status: 500 }
    );
  }
}
